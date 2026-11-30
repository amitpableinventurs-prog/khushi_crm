// End-to-end test of the fleet owner panel and the waiting charge, against a running backend
// (default http://localhost:5050).
// Usage: npm run test:e2e-owner        (backend running, demo data seeded with `npm run seed-demo`)
//        API=http://localhost:5055 npm run test:e2e-owner
//
// It registers a throw-away fleet owner, adds vehicles and a driver, books and delivers an order
// with that driver (moving the OTP time back 70 minutes so a waiting charge applies), checks what the
// owner and the admin see, then deletes everything it created.
import 'dotenv/config'
import mongoose from 'mongoose'

const API = process.env.API || 'http://localhost:5050'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const STAMP = Date.now()
const OWNER_EMAIL = `e2e.owner.${STAMP}@test.khushitransport.local`
const DRIVER_EMAIL = `e2e.fleetdriver.${STAMP}@test.khushitransport.local`
const JOINER_EMAIL = `e2e.joiner.${STAMP}@test.khushitransport.local`
const NOTE = 'E2E owner test'

let pass = 0, fail = 0
const results = []
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}
const call = async (method, path, { token, body, form, raw } = {}) => {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  let payload
  if (form) payload = form
  else if (body !== undefined) { headers[ 'Content-Type' ] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(API + path, { method, headers, body: payload })
  if (raw) return { status: res.status, text: await res.text(), type: res.headers.get('content-type') }
  let data = null
  try { data = await res.json() } catch {}
  return { status: res.status, data }
}
const login = async (path, email, password) => (await call('POST', path, { body: { email, password } })).data?.token

const created = { rides: [], captains: [], vendor: null }
try {
  const admin = await login('/admin/login', 'admin@khushitransport.local', 'Admin@1234')
  const user = await login('/users/login', 'priya.verma@demo.khushitransport.local', 'Demo@1234')
  check('admin and customer log in', admin && user)

  // ---------- owner account ----------
  const reg = await call('POST', '/vendors/register', { body: { fullname: { firstname: 'Test', lastname: 'Owner' }, businessName: 'E2E Fleet Co', email: OWNER_EMAIL, phone: '+919000099999', city: 'Delhi', password: 'Owner@1234' } })
  const owner = reg.data?.token
  created.vendor = reg.data?.vendor?._id
  check('owner registers and gets a fleet code', reg.status === 201 && /^KT[A-Z0-9]{6}$/.test(reg.data?.vendor?.fleetCode || ''), reg.data?.vendor?.fleetCode || `HTTP ${reg.status}`)
  const fleetCode = reg.data?.vendor?.fleetCode

  const v1 = await call('POST', '/vendors/vehicles', { token: owner, body: { color: 'White', plate: `E2E ${STAMP % 10000} A`, capacity: 750, vehicleType: 'mini_truck' } })
  const v2 = await call('POST', '/vendors/vehicles', { token: owner, body: { color: 'Blue', plate: `E2E ${STAMP % 10000} B`, capacity: 1500, vehicleType: 'pickup' } })
  check('owner adds two vehicles', v1.status === 201 && v2.data?.vehicles?.length === 2)
  const dupe = await call('POST', '/vendors/vehicles', { token: owner, body: { color: 'White', plate: `e2e ${STAMP % 10000} a`, capacity: 750, vehicleType: 'mini_truck' } })
  check('same plate cannot be added twice', dupe.status === 409, `HTTP ${dupe.status}`)
  const [ miniTruck, pickupVan ] = v2.data.vehicles

  // ---------- owner adds a driver ----------
  const form = new FormData()
  form.append('fullname[firstname]', 'Fleet')
  form.append('fullname[lastname]', 'Driver')
  form.append('email', DRIVER_EMAIL)
  form.append('phone', '+919000088888')
  form.append('password', 'Driver@1234')
  form.append('vehicleId', miniTruck._id)
  form.append('license', new Blob([ PNG ], { type: 'image/png' }), 'license.png')
  form.append('identity', new Blob([ PNG ], { type: 'image/png' }), 'id.png')
  const added = await call('POST', '/vendors/drivers', { token: owner, form })
  const driverId = added.data?.driver?._id
  if (driverId) created.captains.push(driverId)
  check('owner adds a driver with KYC documents', added.status === 201 && added.data.driver.vehicle?.plate === miniTruck.plate && added.data.driver.kyc?.documentsSubmitted, `HTTP ${added.status} ${added.data?.message || ''}`)
  check('owner never receives KYC files', added.data?.driver?.kyc?.documents === undefined)

  const sameVehicle = new FormData()
  for (const [ k, v ] of [ [ 'fullname[firstname]', 'Second' ], [ 'email', `x${DRIVER_EMAIL}` ], [ 'phone', '+919000077777' ], [ 'password', 'Driver@1234' ], [ 'vehicleId', miniTruck._id ] ]) sameVehicle.append(k, v)
  const taken = await call('POST', '/vendors/drivers', { token: owner, form: sameVehicle })
  check('a vehicle with a driver cannot get a second one', taken.status === 409, `HTTP ${taken.status}`)

  const rv = await call('PATCH', `/admin/captains/${driverId}/kyc`, { token: admin, body: { status: 'verified' } })
  check('admin approves the fleet driver KYC', rv.status === 200)
  const driver = await login('/captains/login', DRIVER_EMAIL, 'Driver@1234')
  check('fleet driver signs in on the driver app', Boolean(driver))
  const fleetInfo = await call('GET', '/captains/fleet', { token: driver })
  check('driver sees their fleet owner', fleetInfo.data?.fleet?.businessName === 'E2E Fleet Co', JSON.stringify(fleetInfo.data))

  const delAssigned = await call('DELETE', `/vendors/vehicles/${miniTruck._id}`, { token: owner })
  check('an assigned vehicle cannot be deleted', delAssigned.status === 409, `HTTP ${delAssigned.status}`)

  // ---------- an order by the fleet driver, with a waiting charge ----------
  const fares = (await call('GET', '/admin/settings/fares', { token: admin })).data
  const leftover = (await call('GET', '/rides/user-active-ride', { token: user })).data
  if (leftover?._id && leftover.status !== 'ongoing') await call('POST', '/rides/cancel', { token: user, body: { rideId: leftover._id } })

  const pickup = 'Karol Bagh, New Delhi', destination = 'Nehru Place, New Delhi'
  const fareInfo = await call('GET', `/rides/get-fare?pickup=${encodeURIComponent(pickup)}&destination=${encodeURIComponent(destination)}`, { token: user })
  check('fare estimate carries the waiting rule', fareInfo.data?.waitingChargePerMin === fares.waitingChargePerMin && fareInfo.data?.waitingFreeMinutes === fares.waitingFreeMinutes,
    `${fareInfo.data?.waitingFreeMinutes} min free, ₹${fareInfo.data?.waitingChargePerMin}/min`)
  check('waiting settings are not treated as vehicle offers', !('waitingChargePerMin' in (fareInfo.data?.offers || {})))

  const booking = { pickup, destination, vehicleType: 'mini_truck', goodsType: 'Furniture / Home items', goodsWeight: 100, receiverName: 'E2E Receiver', receiverPhone: '9876543210', helpers: 0, notes: NOTE }
  const order = (await call('POST', '/rides/create', { token: user, body: booking })).data
  if (order?._id) created.rides.push(order._id)
  check('customer books a mini truck', Boolean(order?._id) && Number.isFinite(order.waitingRatePerMin), `fare ₹${order?.fare}`)

  const accept = await call('POST', '/rides/confirm', { token: driver, body: { rideId: order._id } })
  check('fleet driver accepts the order', accept.status === 200 && accept.data.vendor === created.vendor, `vendor ${accept.data?.vendor}`)

  const dashActive = (await call('GET', '/vendors/dashboard', { token: owner })).data
  check('owner dashboard shows the order on the road', dashActive.activeOrders?.some(r => r._id === order._id) && dashActive.drivers.busy === 1, `busy ${dashActive.drivers?.busy}`)
  check('owner does not see the OTP or receiver phone', dashActive.activeOrders?.every(r => r.otp === undefined && r.receiverPhone === undefined))
  const lockedVehicle = await call('PATCH', `/vendors/drivers/${driverId}/vehicle`, { token: owner, body: { vehicleId: pickupVan._id } })
  check('vehicle cannot change during a delivery', lockedVehicle.status === 409, `HTTP ${lockedVehicle.status}`)

  const otp = (await call('GET', '/rides/user-active-ride', { token: user })).data?.otp
  const start = await call('GET', `/rides/start-ride?rideId=${order._id}&otp=${otp}`, { token: driver })
  check('driver starts with the OTP and the start time is saved', start.status === 200 && Boolean(start.data?.startedAt), `HTTP ${start.status}`)

  // pretend the OTP was entered 70 minutes ago
  await mongoose.connect(process.env.MONGODB_URI)
  const { default: rideModel } = await import('../models/ride.model.js')
  const { default: captainModel } = await import('../models/captain.model.js')
  const { default: vendorModel } = await import('../models/vendor.model.js')
  await rideModel.updateOne({ _id: order._id }, { startedAt: new Date(Date.now() - 70 * 60 * 1000 - 5000) })

  const end = await call('POST', '/rides/end-ride', { token: driver, body: { rideId: order._id } })
  const expectedMinutes = 70 - order.waitingFreeMinutes
  const expectedCharge = Math.round(Math.max(0, expectedMinutes) * order.waitingRatePerMin)
  check('waiting charge added at delivery', end.status === 200 && end.data.waitingMinutes === Math.max(0, expectedMinutes) && end.data.waitingCharge === expectedCharge,
    `${end.data?.waitingMinutes} min, ₹${end.data?.waitingCharge} (expected ${expectedMinutes} min, ₹${expectedCharge})`)
  check('fare includes the waiting charge', end.data?.fare === order.fare + expectedCharge, `₹${order.fare} -> ₹${end.data?.fare}`)
  check('commission + driver earning still add up to the fare', Math.abs((end.data?.commission + end.data?.driverEarning) - end.data?.fare) <= 1,
    `${end.data?.commission} + ${end.data?.driverEarning} vs ${end.data?.fare}`)
  const endAgain = await call('POST', '/rides/end-ride', { token: driver, body: { rideId: order._id } })
  const afterAgain = await rideModel.findById(order._id).lean()
  check('finishing twice does not add the charge twice', endAgain.status === 400 && afterAgain.fare === end.data?.fare, `HTTP ${endAgain.status}, fare ₹${afterAgain.fare}`)

  // ---------- what the owner sees ----------
  const orders = (await call('GET', '/vendors/orders', { token: owner })).data
  const mine = orders.items?.find(r => r._id === order._id)
  check('order is in the owner order list with its earning', mine?.status === 'completed' && mine.driverEarning === end.data.driverEarning && orders.totals.earning === end.data.driverEarning,
    `earning ₹${mine?.driverEarning}, totals ${JSON.stringify(orders.totals)}`)
  check('customer is shown by first name only', mine?.user?.fullname?.firstname && mine.user.fullname.lastname === undefined && mine.user.email === undefined)
  const filtered = (await call('GET', `/vendors/orders?captain=${driverId}&status=cancelled`, { token: owner })).data
  check('order filters work', filtered.total === 0, `total ${filtered.total}`)
  const csv = await call('GET', '/vendors/orders/export', { token: owner, raw: true })
  check('orders export as CSV', csv.status === 200 && csv.type?.includes('text/csv') && csv.text.includes('Fleet earning') && csv.text.includes(String(end.data.driverEarning)))

  const detail = (await call('GET', `/vendors/drivers/${driverId}`, { token: owner })).data
  check('driver detail shows earnings in this fleet', detail.stats?.completedRides === 1 && detail.stats.totalEarning === end.data.driverEarning && detail.last14Days?.daily?.length === 14,
    `${detail.stats?.completedRides} done, ₹${detail.stats?.totalEarning}`)
  const dash = (await call('GET', '/vendors/dashboard?days=7', { token: owner })).data
  check('dashboard counts today', dash.today?.orders === 1 && dash.today.earning === end.data.driverEarning && dash.topDrivers?.[ 0 ]?.inFleet, JSON.stringify(dash.today))

  // other owners can't see this fleet's drivers
  const other = await login('/vendors/login', 'rakesh.sharma@demo.khushitransport.local', 'Demo@1234')
  if (other) {
    const peek = await call('GET', `/vendors/drivers/${driverId}`, { token: other })
    check("another owner can't open this driver", peek.status === 404, `HTTP ${peek.status}`)
  }

  // ---------- vehicles and drivers ----------
  const swap = await call('PATCH', `/vendors/drivers/${driverId}/vehicle`, { token: owner, body: { vehicleId: pickupVan._id } })
  check('owner gives the driver another vehicle', swap.status === 200 && swap.data.vehicle?.vehicleType === 'pickup', `HTTP ${swap.status}`)
  const vehicles = (await call('GET', '/vendors/vehicles', { token: owner })).data.vehicles
  check('the old vehicle is free again', vehicles.find(v => v._id === miniTruck._id)?.driver === null && vehicles.find(v => v._id === pickupVan._id)?.driver?._id === driverId)
  const edit = await call('PUT', `/vendors/vehicles/${pickupVan._id}`, { token: owner, body: { color: 'Red', plate: pickupVan.plate, capacity: 1400, vehicleType: 'pickup' } })
  const driverAfterEdit = await captainModel.findById(driverId).lean()
  check("editing a vehicle updates the driver's copy", edit.status === 200 && driverAfterEdit.vehicle.color === 'Red' && driverAfterEdit.vehicle.capacity === 1400)

  // a driver with their own account joins with the fleet code
  const joinForm = new FormData()
  for (const [ k, v ] of [ [ 'fullname[firstname]', 'Joining' ], [ 'fullname[lastname]', 'Driver' ], [ 'email', JOINER_EMAIL ], [ 'password', 'Joiner@1234' ],
    [ 'vehicle[color]', 'Green' ], [ 'vehicle[plate]', `E2E ${STAMP % 10000} J` ], [ 'vehicle[capacity]', '500' ], [ 'vehicle[vehicleType]', 'three_wheeler' ], [ 'fleetCode', 'KTNOPE00' ] ]) joinForm.append(k, v)
  joinForm.append('license', new Blob([ PNG ], { type: 'image/png' }), 'license.png')
  joinForm.append('identity', new Blob([ PNG ], { type: 'image/png' }), 'id.png')
  const badCode = await call('POST', '/captains/register', { form: joinForm })
  check('signup with a wrong fleet code is rejected', badCode.status === 400, `HTTP ${badCode.status}`)
  joinForm.delete('fleetCode')
  const joinerReg = await call('POST', '/captains/register', { form: joinForm })
  const joiner = joinerReg.data?.token
  if (joinerReg.data?.captain?._id) created.captains.push(joinerReg.data.captain._id)
  const join = await call('POST', '/captains/fleet', { token: joiner, body: { fleetCode: fleetCode.toLowerCase() } })
  check('independent driver joins with the fleet code', join.status === 200 && join.data.fleet?.businessName === 'E2E Fleet Co', `HTTP ${join.status} ${join.data?.message || ''}`)
  const list = (await call('GET', '/vendors/drivers', { token: owner })).data.items
  check('owner sees both drivers', list.length === 2, `${list.length} drivers`)
  const joinAgain = await call('POST', '/captains/fleet', { token: joiner, body: { fleetCode } })
  check('joining a second time is refused', joinAgain.status === 409)
  const leave = await call('DELETE', '/captains/fleet', { token: joiner })
  const listAfter = (await call('GET', '/vendors/drivers', { token: owner })).data.items
  check('driver leaves the fleet', leave.status === 200 && listAfter.length === 1)

  // ---------- admin ----------
  const adminList = (await call('GET', `/admin/vendors?search=${encodeURIComponent('E2E Fleet')}`, { token: admin })).data
  const row = adminList.items?.find(v => v._id === created.vendor)
  check('admin lists the fleet owner with counts', row?.drivers?.total === 1 && row.vehicleCount === 2 && row.stats.completedRides === 1, JSON.stringify({ drivers: row?.drivers, vehicles: row?.vehicleCount, done: row?.stats?.completedRides }))
  const adminDetail = (await call('GET', `/admin/vendors/${created.vendor}`, { token: admin })).data
  check('admin fleet owner page has drivers, vehicles and orders', adminDetail.drivers?.length === 1 && adminDetail.vehicles?.length === 2 && adminDetail.recentRides?.length === 1)
  const adminRide = (await call('GET', `/admin/rides/${order._id}`, { token: admin })).data
  check('admin order shows the fleet', adminRide.vendor?.businessName === 'E2E Fleet Co')
  const fleetDrivers = (await call('GET', `/admin/captains?vendor=${created.vendor}`, { token: admin })).data
  check('admin driver list filters by fleet owner', fleetDrivers.total === 1 && fleetDrivers.items[ 0 ].vendor?.businessName === 'E2E Fleet Co')
  const move = await call('PATCH', `/admin/captains/${joinerReg.data.captain._id}/vendor`, { token: admin, body: { vendorId: created.vendor } })
  check('admin adds a driver to the fleet', move.status === 200 && move.data.vendor?._id === created.vendor)
  const unmove = await call('PATCH', `/admin/captains/${joinerReg.data.captain._id}/vendor`, { token: admin, body: { vendorId: null } })
  check('admin makes the driver independent again', unmove.status === 200 && !unmove.data.vendor)

  const block = await call('PATCH', `/admin/vendors/${created.vendor}/block`, { token: admin, body: { blocked: true } })
  const blockedLogin = await call('POST', '/vendors/login', { body: { email: OWNER_EMAIL, password: 'Owner@1234' } })
  const blockedPanel = await call('GET', '/vendors/dashboard', { token: owner })
  check('a blocked owner is locked out', block.status === 200 && blockedLogin.status === 403 && blockedPanel.status === 401, `login ${blockedLogin.status}, panel ${blockedPanel.status}`)

  const del = await call('DELETE', `/admin/vendors/${created.vendor}`, { token: admin })
  const orphan = await captainModel.findById(driverId).lean()
  check('deleting the owner keeps the driver as independent', del.status === 200 && orphan && !orphan.vendor)
  if (del.status === 200) created.vendor = null

} catch (err) {
  check('test ran without crashing', false, err.stack)
} finally {
  // clean up everything this test created, also after a failure
  if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI)
  const { default: rideModel } = await import('../models/ride.model.js')
  const { default: captainModel } = await import('../models/captain.model.js')
  const { default: vendorModel } = await import('../models/vendor.model.js')
  await rideModel.deleteMany({ $or: [ { _id: { $in: created.rides } }, { notes: NOTE } ] })
  await captainModel.deleteMany({ $or: [ { _id: { $in: created.captains } }, { email: { $in: [ DRIVER_EMAIL, JOINER_EMAIL ] } } ] })
  await vendorModel.deleteMany({ email: OWNER_EMAIL })
  await mongoose.disconnect()
}

console.log(results.join('\n'))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
