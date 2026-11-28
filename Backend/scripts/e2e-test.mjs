// End-to-end test of the delivery flow against a running backend (default http://localhost:5050).
// Usage: npm run test:e2e        (backend running, demo data seeded with `npm run seed-demo`)
//        API=http://localhost:5055 npm run test:e2e
//
// It logs in as the admin, one demo customer and two demo drivers, uploads placeholder KYC
// documents and approves them for those two drivers if needed, then books, accepts, starts,
// finishes, rates and cancels orders. Orders it creates carry the note 'E2E test' and are
// deleted again at the end.
import 'dotenv/config'
import mongoose from 'mongoose'
const API = process.env.API || 'http://localhost:5050'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
let pass = 0, fail = 0
const results = []
const check = (name, ok, detail = '') => {
  ok ? pass++ : fail++
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}
const call = async (method, path, { token, body, form } = {}) => {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  let payload
  if (form) payload = form
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(API + path, { method, headers, body: payload })
  let data = null
  try { data = await res.json() } catch {}
  return { status: res.status, data }
}
const login = async (path, email, password) => (await call('POST', path, { body: { email, password } })).data?.token

const PW = 'Demo@1234'
const admin = await login('/admin/login', 'admin@khushitransport.local', 'Admin@1234')
const user = await login('/users/login', 'priya.verma@demo.khushitransport.local', PW)
const capA = await login('/captains/login', 'ramesh.chauhan@demo.khushitransport.local', PW)
const capB = await login('/captains/login', 'suresh.kumar@demo.khushitransport.local', PW)
check('logins (admin, customer, 2 drivers)', admin && user && capA && capB)

// KYC: drivers upload documents, admin approves
for (const [ name, token ] of [ [ 'Ramesh', capA ], [ 'Suresh', capB ] ]) {
  const profile = (await call('GET', '/captains/profile', { token })).data
  const cap = profile.captain || profile
  if (cap.kyc?.status !== 'verified') {
    const form = new FormData()
    form.append('license', new Blob([ PNG ], { type: 'image/png' }), 'license.png')
    form.append('identity', new Blob([ PNG ], { type: 'image/png' }), 'id.png')
    const up = await call('POST', '/captains/kyc', { token, form })
    check(`${name}: upload KYC documents`, up.status < 300, `HTTP ${up.status} ${up.data?.message || ''}`)
    const rv = await call('PATCH', `/admin/captains/${cap._id}/kyc`, { token: admin, body: { status: 'verified' } })
    check(`${name}: admin approves KYC`, rv.status < 300, `HTTP ${rv.status} ${rv.data?.message || ''}`)
  }
}

// clear leftovers for this customer
const leftover = (await call('GET', '/rides/user-active-ride', { token: user })).data
if (leftover?._id && leftover.status !== 'ongoing') await call('POST', '/rides/cancel', { token: user, body: { rideId: leftover._id } })

const pickup = 'Karol Bagh, New Delhi', destination = 'Nehru Place, New Delhi'
const fare = await call('GET', `/rides/get-fare?pickup=${encodeURIComponent(pickup)}&destination=${encodeURIComponent(destination)}`, { token: user })
check('fare for every vehicle', fare.status === 200 && fare.data.mini_truck > 0, JSON.stringify(fare.data).slice(0, 120))

const quote = await call('POST', '/rides/quote', { token: user, body: { pickup, destination, vehicleType: 'mini_truck', helpers: 1 } })
check('quote with 1 helper', quote.status === 200 && quote.data.fare > 0 && quote.data.commission === undefined, `fare ${quote.data?.fare}`)

const badWeight = await call('POST', '/rides/create', { token: user, body: { pickup, destination, vehicleType: 'two_wheeler', goodsType: 'Other', goodsWeight: 500, receiverName: 'Test', receiverPhone: '9876543210' } })
check('overweight booking rejected', badWeight.status === 400)

const booking = { pickup, destination, vehicleType: 'mini_truck', goodsType: 'Furniture / Home items', goodsWeight: 120, receiverName: 'Rahul Test', receiverPhone: '9876543210', helpers: 1, notes: 'E2E test' }
const created = await call('POST', '/rides/create', { token: user, body: booking })
const ride = created.data
check('customer books a mini truck', created.status === 201 && ride?._id, `fare ₹${ride?.fare}`)

const pend = await call('GET', '/rides/pending', { token: capA })
check('driver sees the pending order', pend.status === 200 && pend.data.some?.(r => r._id === ride._id))
check('pending order hides the OTP from drivers', pend.data.every?.(r => r.otp === undefined))

const confirm = await call('POST', '/rides/confirm', { token: capA, body: { rideId: ride._id } })
check('driver A accepts', confirm.status === 200 && confirm.data.status === 'accepted')
check('accept response does not reveal the OTP to the driver', confirm.data?.otp === undefined, confirm.data?.otp ? `otp ${confirm.data.otp} leaked` : '')

const steal = await call('POST', '/rides/confirm', { token: capB, body: { rideId: ride._id } })
const afterSteal = (await call('GET', '/rides/user-active-ride', { token: user })).data
check('driver B cannot take an order already accepted', steal.status >= 400 && afterSteal.captain?._id === confirm.data.captain?._id,
  `HTTP ${steal.status}, captain now ${afterSteal.captain?.fullname?.firstname}`)

const otp = afterSteal.otp
check('customer sees the OTP', /^\d{6}$/.test(otp || ''))

const wrongOtp = await call('GET', `/rides/start-ride?rideId=${ride._id}&otp=000000`, { token: capA })
check('wrong OTP rejected', wrongOtp.status === 400, `HTTP ${wrongOtp.status}`)
const otherDriver = await call('GET', `/rides/start-ride?rideId=${ride._id}&otp=${otp}`, { token: capB })
check('other driver cannot start it', otherDriver.status === 404, `HTTP ${otherDriver.status}`)
const start = await call('GET', `/rides/start-ride?rideId=${ride._id}&otp=${otp}`, { token: capA })
check('driver starts with the right OTP', start.status === 200, `HTTP ${start.status}`)

const cancelOngoing = await call('POST', '/rides/cancel', { token: user, body: { rideId: ride._id } })
check('customer cannot cancel once goods are loaded', cancelOngoing.status >= 400)

const end = await call('POST', '/rides/end-ride', { token: capA, body: { rideId: ride._id } })
check('driver finishes the delivery', end.status === 200, `HTTP ${end.status} ${end.data?.message || ''}`)
const endAgain = await call('POST', '/rides/end-ride', { token: capA, body: { rideId: ride._id } })
check('finishing twice is rejected', endAgain.status >= 400 && endAgain.status < 500, `HTTP ${endAgain.status}`)

const adminRide = (await call('GET', `/admin/rides/${ride._id}`, { token: admin })).data
const r = adminRide.ride || adminRide
check('admin sees it completed and paid (cash)', r.status === 'completed' && r.paymentStatus === 'paid' && r.paymentMethod === 'cash', `${r.status}/${r.paymentStatus}/${r.paymentMethod}`)
check('commission + driver earning add up to the fare', Math.abs((r.commission + r.driverEarning) - r.fare) <= 1, `${r.commission} + ${r.driverEarning} vs ${r.fare}`)

const stats = await call('GET', '/rides/captain-stats', { token: capA })
check('driver stats count today', stats.status === 200 && stats.data.todayRides >= 1, JSON.stringify(stats.data))

// ratings
const unrated = await call('GET', '/rides/unrated', { token: user })
check('rating prompt offers the delivered order', unrated.data?._id === ride._id, `got ${unrated.data?._id}`)
const badStars = await call('POST', `/rides/${ride._id}/rate`, { token: user, body: { stars: 7 } })
check('7 stars rejected', badStars.status === 400)
const otherUser = await login('/users/login', 'rohan.gupta@demo.khushitransport.local', PW)
const notMine = await call('POST', `/rides/${ride._id}/rate`, { token: otherUser, body: { stars: 1 } })
check("another customer can't rate my order", notMine.status === 404, `HTTP ${notMine.status}`)
const capBefore = (await call('GET', '/captains/profile', { token: capA })).data
const rate = await call('POST', `/rides/${ride._id}/rate`, { token: user, body: { stars: 4, comment: 'Careful with the sofa' } })
check('customer rates the driver 4 stars', rate.status === 200 && rate.data.rating.stars === 4, JSON.stringify(rate.data?.captainRating))
const rateAgain = await call('POST', `/rides/${ride._id}/rate`, { token: user, body: { stars: 5 } })
check('second rating rejected', rateAgain.status === 409, `HTTP ${rateAgain.status}`)
const capAfter = (await call('GET', '/captains/profile', { token: capA })).data
const ca = (capAfter.captain || capAfter).rating, cb = (capBefore.captain || capBefore).rating
check('driver rating count goes up', ca?.count === (cb?.count || 0) + 1, `${cb?.count} -> ${ca?.count}, avg ${ca?.average}`)
const unrated2 = await call('GET', '/rides/unrated', { token: user })
check('no rating prompt after rating', unrated2.data === null || unrated2.data._id !== ride._id)

// history
const hist = await call('GET', '/rides/history', { token: user })
const mine = hist.data?.orders?.find(o => o._id === ride._id)
check('order appears in customer history', hist.status === 200 && !!mine, `total ${hist.data?.total}, delivered ${hist.data?.summary?.delivered}`)
check('history hides commission from the customer', mine && mine.commission === undefined && mine.driverEarning === undefined)
check('history shows driver and rating', mine?.captain?.fullname && mine?.rating?.stars === 4)
const capHist = await call('GET', '/rides/captain-history', { token: capA })
const capMine = capHist.data?.orders?.find(o => o._id === ride._id)
check('order appears in driver history with earning', capHist.status === 200 && capMine?.driverEarning > 0, `earned total ₹${capHist.data?.summary?.earned}`)
check('driver week chart has 7 days', capHist.data?.week?.length === 7 && capHist.data.week.at(-1).count >= 1, JSON.stringify(capHist.data?.week?.at(-1)))
check('driver history hides receiver phone and OTP', capMine && capMine.receiverPhone === undefined && capMine.otp === undefined)

// profile save
const before = (await call('GET', '/users/profile', { token: user })).data
const prof = await call('PATCH', '/users/profile', { token: user, body: { fullname: { firstname: 'Priya', lastname: 'Verma' }, email: before.email, phone: '+91 98111 22233' } })
const after = (await call('GET', '/users/profile', { token: user })).data
check('customer profile save persists on the server', prof.status === 200 && after.phone === '+91 98111 22233', `HTTP ${prof.status} phone ${after.phone}`)
const dupe = await call('PATCH', '/users/profile', { token: user, body: { fullname: { firstname: 'Priya' }, email: 'aarav.sharma@demo.khushitransport.local' } })
check("can't take another account's email", dupe.status === 409, `HTTP ${dupe.status}`)
await call('PATCH', '/users/profile', { token: user, body: { fullname: before.fullname, email: before.email, phone: before.phone || '' } })
const capProf = await call('PATCH', '/captains/profile', { token: capA, body: { fullname: { firstname: 'Ramesh', lastname: 'Chauhan' }, email: 'ramesh.chauhan@demo.khushitransport.local', phone: 'abc' } })
check('invalid phone rejected for drivers', capProf.status === 400)

// cancel flow
const c2 = (await call('POST', '/rides/create', { token: user, body: booking })).data
const cancel = await call('POST', '/rides/cancel', { token: user, body: { rideId: c2._id } })
check('customer cancels a pending order', cancel.status === 200)
const lateAccept = await call('POST', '/rides/confirm', { token: capA, body: { rideId: c2._id } })
const c2After = (await call('GET', `/admin/rides/${c2._id}`, { token: admin })).data
const c2r = c2After.ride || c2After
check('driver cannot accept a cancelled order', lateAccept.status >= 400 && c2r.status === 'cancelled', `HTTP ${lateAccept.status}, status now ${c2r.status}`)

// clean up: cancel the order again if the bug revived it
if (c2r.status !== 'cancelled') await call('POST', '/rides/cancel', { token: user, body: { rideId: c2._id } })

// clean up the orders this test created and the driver ratings they changed
await mongoose.connect(process.env.MONGODB_URI)
const { default: rideModel } = await import('../models/ride.model.js')
const { default: rideService } = await import('../services/ride.service.js')
const testOrders = await rideModel.find({ notes: 'E2E test' }).select('captain')
await rideModel.deleteMany({ notes: 'E2E test' })
for (const id of new Set(testOrders.filter(r => r.captain).map(r => String(r.captain)))) {
  await rideService.refreshCaptainRating(new mongoose.Types.ObjectId(id))
}
await mongoose.disconnect()

console.log(results.join('\n'))
console.log(`\n${pass} passed, ${fail} failed (${testOrders.length} test orders removed)`)
process.exit(fail ? 1 : 0)
