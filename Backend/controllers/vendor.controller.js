const vendorModel = require('../models/vendor.model')
const captainModel = require('../models/captain.model')
const rideModel = require('../models/ride.model')
const { validationResult } = require('express-validator')
const blackListTokenModel = require('../models/blackListToken.model')
const { VEHICLE_TYPES, vehicleLabel } = require('../config/vehicles')
const { isValidDocument } = require('../middlewares/kycUpload.middleware')
const vendorService = require('../services/vendor.service')

const validate = (req, res) => {
    const errors = validationResult(req)
    if (errors.isEmpty()) return true
    res.status(400).json({ errors: errors.array(), message: errors.array()[ 0 ].msg })
    return false
}

// Validates, then turns thrown errors into JSON (err.status, or 500)
const handle = (fn) => async (req, res) => {
    try {
        if (!validate(req, res)) return
        await fn(req, res)
    } catch (err) {
        if (!err.status) console.error('Fleet owner API error:', err)
        if (!res.headersSent) res.status(err.status || 500).json({ message: err.message || 'Something went wrong' })
    }
}

const publicVendor = (vendor) => {
    const result = vendor.toObject()
    delete result.password
    return result
}

const cleanPlate = (plate) => String(plate).trim().toUpperCase()

// A plate may be on one fleet list only
const plateTaken = (plate, exceptVehicleId) => vendorModel.exists({
    vehicles: { $elemMatch: { plate, ...(exceptVehicleId ? { _id: { $ne: exceptVehicleId } } : {}) } },
})

const fleetDriver = async (vendor, id) => {
    const captain = await captainModel.findOne({ _id: id, vendor: vendor._id })
    if (!captain) throw vendorService.httpError('Driver not found in your fleet.', 404)
    return captain
}

// ---------- Account ----------

module.exports.register = handle(async (req, res) => {
    const email = req.body.email.toLowerCase().trim()
    if (await vendorModel.exists({ email })) {
        return res.status(409).json({ message: 'A fleet owner account already uses this email.' })
    }

    const password = await vendorModel.hashPassword(req.body.password)
    const vendor = await vendorModel.create({
        fullname: req.body.fullname,
        businessName: req.body.businessName.trim(),
        email,
        phone: req.body.phone.trim(),
        city: req.body.city?.trim() || undefined,
        password,
    })
    const token = vendor.generateAuthToken()
    return res.status(201).json({ token, vendor: publicVendor(vendor) })
})

module.exports.login = handle(async (req, res) => {
    const vendor = await vendorModel.findOne({ email: req.body.email.toLowerCase().trim() }).select('+password')
    if (!vendor || !(await vendor.comparePassword(req.body.password))) {
        return res.status(401).json({ message: 'Invalid email or password.' })
    }
    if (vendor.isBlocked) return res.status(403).json({ message: 'This fleet owner account has been blocked. Please contact support.' })

    const token = vendor.generateAuthToken()
    res.cookie('token', token)
    return res.status(200).json({ token, vendor: publicVendor(vendor) })
})

module.exports.profile = handle(async (req, res) => {
    // accounts made before fleet codes existed get one now
    if (!req.vendor.fleetCode) await req.vendor.save()
    return res.status(200).json({ vendor: req.vendor })
})

module.exports.updateProfile = handle(async (req, res) => {
    const vendor = req.vendor
    const { fullname, businessName, email, phone, address, city, gstin } = req.body

    if (email) {
        const cleanEmail = email.toLowerCase().trim()
        if (await vendorModel.exists({ email: cleanEmail, _id: { $ne: vendor._id } })) {
            return res.status(409).json({ message: 'Another fleet owner account already uses this email.' })
        }
        vendor.email = cleanEmail
    }
    if (fullname?.firstname !== undefined) vendor.fullname.firstname = fullname.firstname.trim()
    if (fullname?.lastname !== undefined) vendor.fullname.lastname = fullname.lastname.trim() || undefined
    if (businessName !== undefined) vendor.businessName = businessName.trim()
    if (phone !== undefined) vendor.phone = phone.trim()
    if (address !== undefined) vendor.address = address.trim() || undefined
    if (city !== undefined) vendor.city = city.trim() || undefined
    if (gstin !== undefined) vendor.gstin = gstin.trim() || undefined

    await vendor.save()
    return res.status(200).json({ vendor: publicVendor(vendor), message: 'Business details saved.' })
})

module.exports.changePassword = handle(async (req, res) => {
    const vendor = await vendorModel.findById(req.vendor._id).select('+password')
    if (!(await vendor.comparePassword(req.body.currentPassword))) {
        return res.status(400).json({ message: 'Current password is wrong.' })
    }
    vendor.password = await vendorModel.hashPassword(req.body.newPassword)
    await vendor.save()
    return res.status(200).json({ message: 'Password changed.' })
})

module.exports.logout = handle(async (req, res) => {
    await blackListTokenModel.create({ token: req.token })
    res.clearCookie('token')
    return res.status(200).json({ message: 'Signed out.' })
})

// ---------- Dashboard ----------

module.exports.dashboard = handle(async (req, res) => {
    const days = [ 7, 30, 90 ].includes(Number(req.query.days)) ? Number(req.query.days) : 7
    return res.status(200).json(await vendorService.dashboard(req.vendor, days))
})

// ---------- Drivers ----------

module.exports.listDrivers = handle(async (req, res) => {
    return res.status(200).json({ items: await vendorService.listDrivers(req.vendor._id) })
})

module.exports.getDriver = handle(async (req, res) => {
    const driver = await vendorService.driverDetail(req.vendor._id, req.params.id)
    if (!driver) return res.status(404).json({ message: 'Driver not found in your fleet.' })
    return res.status(200).json(driver)
})

// The owner creates the driver's login; the driver signs in with it on the driver app
module.exports.createDriver = handle(async (req, res) => {
    const vendor = req.vendor
    const email = req.body.email.toLowerCase().trim()
    if (await captainModel.exists({ email })) {
        return res.status(409).json({ message: 'A driver account already uses this email. Ask the driver to join with your fleet code instead.' })
    }

    const vehicle = vendor.vehicles.id(req.body.vehicleId)
    if (!vehicle) return res.status(400).json({ message: 'Choose a vehicle from your fleet. Add one on the Vehicles page first.' })
    if (vehicle.driver) return res.status(409).json({ message: `${vehicle.plate} already has a driver. Choose a free vehicle.` })

    const license = req.files?.license?.[ 0 ]
    const identity = req.files?.identity?.[ 0 ]
    if (Boolean(license) !== Boolean(identity)) {
        return res.status(400).json({ message: 'Upload both the driving licence and the government ID, or neither (the driver can upload them after signing in).' })
    }
    if (license && (!isValidDocument(license) || !isValidDocument(identity))) {
        return res.status(400).json({ message: 'Upload a valid driving licence and government ID (PDF, JPG, or PNG; max 3 MB each).' })
    }

    const now = new Date()
    const captain = await captainModel.create({
        fullname: { firstname: req.body.fullname.firstname.trim(), lastname: req.body.fullname.lastname?.trim() || undefined },
        email,
        phone: req.body.phone.trim(),
        password: await captainModel.hashPassword(req.body.password),
        status: 'inactive',
        vehicle: { color: vehicle.color, plate: vehicle.plate, capacity: vehicle.capacity, vehicleType: vehicle.vehicleType },
        vendor: vendor._id,
        vendorJoinedAt: now,
        kyc: license
            ? {
                status: 'pending',
                documentsSubmitted: true,
                submittedAt: now,
                documents: {
                    license: { content: license.buffer, contentType: license.mimetype },
                    identity: { content: identity.buffer, contentType: identity.mimetype },
                },
            }
            : { status: 'pending', documentsSubmitted: false, submittedAt: now },
    })

    vehicle.driver = captain._id
    await vendor.save()
    return res.status(201).json({ driver: await vendorService.driverDetail(vendor._id, captain._id) })
})

module.exports.assignDriverVehicle = handle(async (req, res) => {
    const captain = await fleetDriver(req.vendor, req.params.id)
    await vendorService.assignVehicle(req.vendor, captain, req.body.vehicleId)
    return res.status(200).json(await vendorService.driverDetail(req.vendor._id, captain._id))
})

module.exports.removeDriver = handle(async (req, res) => {
    const captain = await fleetDriver(req.vendor, req.params.id)
    captain.status = 'inactive'
    await vendorService.unlinkDriver(captain)
    return res.status(200).json({ message: 'Driver removed from your fleet. Their past orders stay in your order history.' })
})

// ---------- Vehicles ----------

module.exports.listVehicles = handle(async (req, res) => {
    return res.status(200).json({ vehicles: await vendorService.vehiclesWithDrivers(req.vendor) })
})

module.exports.addVehicle = handle(async (req, res) => {
    const plate = cleanPlate(req.body.plate)
    if (!VEHICLE_TYPES.includes(req.body.vehicleType)) {
        return res.status(400).json({ message: 'Select a supported vehicle type.' })
    }
    if (await plateTaken(plate)) {
        return res.status(409).json({ message: 'This vehicle plate is already registered.' })
    }

    const vendor = req.vendor
    vendor.vehicles.push({
        color: req.body.color.trim(),
        plate,
        capacity: Number(req.body.capacity),
        vehicleType: req.body.vehicleType,
        ownerCommissionPercent: Number(req.body.ownerCommissionPercent) || 0,
    })
    await vendor.save()
    return res.status(201).json({ vehicles: await vendorService.vehiclesWithDrivers(vendor) })
})

module.exports.updateVehicle = handle(async (req, res) => {
    const vendor = req.vendor
    const vehicle = vendor.vehicles.id(req.params.vehicleId)
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found in your fleet.' })

    const plate = cleanPlate(req.body.plate)
    if (plate !== vehicle.plate && await plateTaken(plate, vehicle._id)) {
        return res.status(409).json({ message: 'This vehicle plate is already registered.' })
    }
    const typeChanges = req.body.vehicleType !== vehicle.vehicleType
    if (vehicle.driver && typeChanges && await rideModel.exists({ captain: vehicle.driver, status: { $in: [ 'accepted', 'ongoing' ] } })) {
        return res.status(409).json({ message: 'The driver of this vehicle is on a delivery. Change the vehicle type after it is finished.' })
    }

    // a new owner share applies to orders accepted from now on; past orders keep theirs
    Object.assign(vehicle, {
        color: req.body.color.trim(), plate, capacity: Number(req.body.capacity), vehicleType: req.body.vehicleType,
        ownerCommissionPercent: Number(req.body.ownerCommissionPercent) || 0,
    })
    await vendor.save()
    // the driver's copy is what orders are matched on, so keep it in step
    if (vehicle.driver) {
        await captainModel.updateOne({ _id: vehicle.driver, vendor: vendor._id }, {
            vehicle: { color: vehicle.color, plate: vehicle.plate, capacity: vehicle.capacity, vehicleType: vehicle.vehicleType },
        }, { runValidators: true })
    }
    return res.status(200).json({ vehicles: await vendorService.vehiclesWithDrivers(vendor) })
})

module.exports.deleteVehicle = handle(async (req, res) => {
    const vendor = req.vendor
    const vehicle = vendor.vehicles.id(req.params.vehicleId)
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found in your fleet.' })
    if (vehicle.driver) {
        return res.status(409).json({ message: `${vehicle.plate} is assigned to a driver. Give the driver another vehicle or remove them first.` })
    }
    vehicle.deleteOne()
    await vendor.save()
    return res.status(200).json({ vehicles: await vendorService.vehiclesWithDrivers(vendor) })
})

// ---------- Orders & earnings ----------

module.exports.listOrders = handle(async (req, res) => {
    return res.status(200).json(await vendorService.listOrders(req.vendor._id, req.query))
})

const csvCell = (value) => {
    const text = value === undefined || value === null ? '' : String(value)
    // a leading = + - @ would run as a formula in Excel
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
const name = (p) => p ? [ p.fullname?.firstname, p.fullname?.lastname ].filter(Boolean).join(' ') : ''
const day = (d) => d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''

module.exports.exportOrders = handle(async (req, res) => {
    const rides = await vendorService.withPeople(
        rideModel.find(vendorService.orderFilter(req.vendor._id, req.query)).sort({ createdAt: -1 }).limit(5000)
    ).select(vendorService.ORDER_FIELDS).lean()

    const header = [ 'Order', 'Requested', 'Completed', 'Driver', 'Vehicle', 'Plate', 'Pickup', 'Drop', 'Distance (km)', 'Goods', 'Weight (kg)', 'Status', 'Payment', 'Fare', 'Overtime', 'Platform commission', 'Owner commission', 'Driver payout', 'Rating' ]
    const rows = rides.map(r => [
        String(r._id).slice(-8).toUpperCase(),
        day(r.createdAt),
        day(r.completedAt),
        name(r.captain),
        vehicleLabel(r.vehicleType),
        r.captain?.vehicle?.plate,
        r.pickup,
        r.destination,
        r.distance ? Math.round(r.distance / 100) / 10 : '',
        r.goodsType,
        r.goodsWeight,
        r.status,
        r.status === 'completed' ? `${r.paymentMethod || ''} ${r.paymentStatus || ''}`.trim() : '',
        r.fare,
        r.overtimeCharge || '',
        r.status === 'completed' ? (r.commission ?? 0) : '',
        r.status === 'completed' ? (r.ownerCommission ?? 0) : '',
        r.status === 'completed' ? (r.driverEarning ?? r.fare) : '',
        r.rating?.stars || '',
    ])
    const csv = [ header, ...rows ].map(row => row.map(csvCell).join(',')).join('\n')
    res.set('Content-Type', 'text/csv; charset=utf-8')
    res.set('Content-Disposition', `attachment; filename="fleet-orders-${new Date().toISOString().slice(0, 10)}.csv"`)
    return res.status(200).send('﻿' + csv)
})

// ---------- Live map, earnings, driver documents ----------

module.exports.live = handle(async (req, res) => {
    return res.status(200).json(await vendorService.liveFleet(req.vendor))
})

module.exports.earnings = handle(async (req, res) => {
    return res.status(200).json(await vendorService.earnings(req.vendor._id, req.query))
})

// A fleet driver's licence or ID (the owner employs them, so they may check the documents)
module.exports.driverDocument = handle(async (req, res) => {
    const type = req.params.document
    if (![ 'license', 'identity' ].includes(type)) return res.status(404).json({ message: 'Document not found.' })
    const captain = await captainModel.findOne({ _id: req.params.id, vendor: req.vendor._id })
        .select(`+kyc.documents.${type} +kyc.documents.${type}.content`)
    const document = captain?.kyc?.documents?.[ type ]
    if (!document?.content || !document.contentType) return res.status(404).json({ message: 'This document has not been uploaded yet.' })
    res.set('Content-Type', document.contentType)
    res.set('Cache-Control', 'private, no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    return res.status(200).send(document.content)
})
