// End-to-end test of the delivery flow against a running backend (default http://localhost:5050).
// Usage: npm run test:e2e        (backend running, demo data seeded with `npm run seed-demo`)
//        API=http://localhost:5055 npm run test:e2e
//
// Covers: Aadhaar check before booking, wallet top-ups, the payment schedule (nothing upfront for short
// trips, 20% advance for long ones, 80% before departure, the rest at delivery), loading/unloading
// overtime, unpaid dues (negative wallet), the platform/owner/driver split, two-way ratings and
// milestone rewards. Everything it creates or changes (orders, wallet entries, balances, settings)
// is put back at the end.
import 'dotenv/config'
import mongoose from 'mongoose'

const API = process.env.API || 'http://localhost:5050'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const NOTE = 'E2E test'
const STARTED = new Date()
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
  else if (body !== undefined) { headers[ 'Content-Type' ] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(API + path, { method, headers, body: payload })
  let data = null
  try { data = await res.json() } catch {}
  return { status: res.status, data }
}
const login = async (path, email, password) => (await call('POST', path, { body: { email, password } })).data?.token
const minutesAgo = (m) => new Date(Date.now() - m * 60 * 1000 - 5000)

await mongoose.connect(process.env.MONGODB_URI)
const { default: rideModel } = await import('../models/ride.model.js')
const { default: userModel } = await import('../models/user.model.js')
const { default: captainModel } = await import('../models/captain.model.js')
const { default: walletTransactionModel } = await import('../models/walletTransaction.model.js')
const { default: milestoneModel } = await import('../models/milestone.model.js')
const { default: milestoneRewardModel } = await import('../models/milestoneReward.model.js')
const { default: rideService } = await import('../services/ride.service.js')
const { default: overtimeService } = await import('../services/overtime.service.js')

const PW = 'Demo@1234'
const EMAIL = { priya: 'priya.verma@demo.khushitransport.local', karan: 'karan.mehta@demo.khushitransport.local', rahul: 'rahul.yadav@demo.khushitransport.local' }
const people = await userModel.find({ email: { $in: Object.values(EMAIL) } }).select('+aadhaar.hash').lean()
const saved = Object.fromEntries(people.map(p => [ p.email, { balance: p.wallet?.balance || 0, aadhaar: p.aadhaar } ]))
const createdMilestones = []
let rulesBefore = null
let tempUserId = null

try {
  const admin = await login('/admin/login', 'admin@khushitransport.local', 'Admin@1234')
  const user = await login('/users/login', EMAIL.priya, PW)
  const capA = await login('/captains/login', 'ramesh.chauhan@demo.khushitransport.local', PW)
  const capB = await login('/captains/login', 'suresh.kumar@demo.khushitransport.local', PW)
  check('logins (admin, customer, 2 drivers)', admin && user && capA && capB)

  // KYC: drivers upload documents, admin approves
  for (const [ name, token ] of [ [ 'Ramesh', capA ], [ 'Suresh', capB ] ]) {
    const cap = (await call('GET', '/captains/profile', { token })).data.captain
    if (cap.kyc?.status !== 'verified') {
      const form = new FormData()
      form.append('license', new Blob([ PNG ], { type: 'image/png' }), 'license.png')
      form.append('identity', new Blob([ PNG ], { type: 'image/png' }), 'id.png')
      await call('POST', '/captains/kyc', { token, form })
      const rv = await call('PATCH', `/admin/captains/${cap._id}/kyc`, { token: admin, body: { status: 'verified' } })
      check(`${name}: admin approves KYC`, rv.status < 300, `HTTP ${rv.status} ${rv.data?.message || ''}`)
    }
  }
  const ramesh = (await call('GET', '/captains/profile', { token: capA })).data.captain

  // test top-ups on for this run, rules back to the defaults
  rulesBefore = (await call('GET', '/admin/settings/payments', { token: admin })).data
  const rules = { ...rulesBefore, longTripKm: 100, advancePercent: 20, beforeDeparturePercent: 80, cancellationFeePercent: 0, testTopups: true }
  check('admin saves payment rules', (await call('PUT', '/admin/settings/payments', { token: admin, body: rules })).status === 200)
  const fares = (await call('GET', '/admin/settings/fares', { token: admin })).data

  // ---------- Aadhaar ----------
  const rahul = await login('/users/login', EMAIL.rahul, PW)
  const booking = { pickup: 'Karol Bagh, New Delhi', destination: 'Nehru Place, New Delhi', vehicleType: 'mini_truck', goodsType: 'Furniture / Home items', goodsWeight: 120, receiverName: 'Rahul Test', receiverPhone: '9876543210', helpers: 1, notes: NOTE }
  const noKyc = await call('POST', '/rides/create', { token: rahul, body: booking })
  check('booking needs a verified Aadhaar', noKyc.status === 403 && noKyc.data?.code === 'AADHAAR_REQUIRED', `HTTP ${noKyc.status} ${noKyc.data?.code}`)
  const badNumber = await call('POST', '/users/aadhaar/otp', { token: rahul, body: { number: '123412341234' } })
  check('invalid Aadhaar number rejected', badNumber.status === 400, `HTTP ${badNumber.status}`)
  const aadhaarNo = '999941057058' // valid test number (checksum ok)
  const otpReq = await call('POST', '/users/aadhaar/otp', { token: rahul, body: { number: aadhaarNo } })
  check('Aadhaar OTP sent (sandbox shows it)', otpReq.status === 200 && /^\d{6}$/.test(otpReq.data?.sandboxOtp || '') && otpReq.data.masked === 'XXXX-XXXX-7058', JSON.stringify(otpReq.data))
  const wrongOtp = await call('POST', '/users/aadhaar/verify', { token: rahul, body: { otp: otpReq.data.sandboxOtp === '111111' ? '222222' : '111111' } })
  check('wrong Aadhaar OTP rejected', wrongOtp.status === 400, `HTTP ${wrongOtp.status}`)
  const verified = await call('POST', '/users/aadhaar/verify', { token: rahul, body: { otp: otpReq.data.sandboxOtp } })
  check('Aadhaar verified', verified.status === 200 && verified.data.status === 'verified', JSON.stringify(verified.data))
  const stored = await userModel.findOne({ email: EMAIL.rahul }).select('+aadhaar.hash +aadhaarOtp').lean()
  check('only masked number and a hash are stored', stored.aadhaar.masked === 'XXXX-XXXX-7058' && stored.aadhaar.hash?.length === 64 && !JSON.stringify(stored).includes(aadhaarNo))
  const temp = await call('POST', '/users/register', { body: { fullname: { firstname: 'Tempo', lastname: 'Tester' }, email: `e2e.${Date.now()}@test.local`, password: 'Temp@1234' } })
  tempUserId = temp.data?.user?._id
  const reuse = await call('POST', '/users/aadhaar/otp', { token: temp.data?.token, body: { number: aadhaarNo } })
  check('one Aadhaar can only be linked to one account', reuse.status === 409 && reuse.data?.code === 'AADHAAR_TAKEN', `HTTP ${reuse.status}`)

  // ---------- wallet top-up ----------
  const w0 = (await call('GET', '/users/wallet', { token: user })).data
  const top = await call('POST', '/users/wallet/topup', { token: user, body: { amount: 500 } })
  const w1 = (await call('GET', '/users/wallet', { token: user })).data
  check('test top-up adds to the wallet', top.status === 200 && w1.balance === w0.balance + 500 && w1.items[ 0 ].kind === 'topup', `${w0.balance} -> ${w1.balance}`)

  // ---------- short trip: nothing upfront, 80% after loading, rest + overtime at delivery ----------
  const leftover = (await call('GET', '/rides/user-active-ride', { token: user })).data
  if (leftover?._id && leftover.status !== 'ongoing') await call('POST', '/rides/cancel', { token: user, body: { rideId: leftover._id } })

  const quote = await call('POST', '/rides/quote', { token: user, body: { pickup: booking.pickup, destination: booking.destination, vehicleType: 'mini_truck', helpers: 1 } })
  check('quote shows the payment plan and overtime rule', quote.status === 200 && quote.data.paymentPlan?.advance === 0 && quote.data.paymentPlan.loading + quote.data.paymentPlan.delivery === quote.data.fare && quote.data.overtime?.perMinute === fares.overtimePerMinute,
    JSON.stringify(quote.data.paymentPlan))
  check('quote hides the commission from customers', quote.data.commission === undefined && quote.data.driverEarning === undefined)

  const overweight = await call('POST', '/rides/create', { token: user, body: { ...booking, vehicleType: 'two_wheeler', goodsWeight: 500 } })
  check('overweight booking rejected', overweight.status === 400)

  const created = await call('POST', '/rides/create', { token: user, body: booking })
  const ride = created.data
  const w2 = (await call('GET', '/users/wallet', { token: user })).data
  check('short trip: nothing taken at booking', created.status === 201 && ride.amountPaid === 0 && w2.balance === w1.balance, `paid ${ride?.amountPaid}`)

  const pend = await call('GET', '/rides/pending', { token: capA })
  const seen = pend.data?.find?.(r => r._id === ride._id)
  check('driver sees the order with the customer rating, not the OTP', Boolean(seen) && seen.otp === undefined && seen.user?.rating !== undefined && seen.user.email === undefined)

  const accept = await call('POST', '/rides/confirm', { token: capA, body: { rideId: ride._id } })
  check('driver accepts; stage "to pickup"', accept.status === 200 && accept.data.stage === 'to_pickup' && accept.data.otp === undefined)
  const steal = await call('POST', '/rides/confirm', { token: capB, body: { rideId: ride._id } })
  check('another driver cannot take it', steal.status === 409 && steal.data?.code === 'ORDER_TAKEN')
  const split1 = await rideModel.findById(ride._id).lean()
  check('three-way split adds up', split1.commission + split1.ownerCommission + split1.driverEarning === split1.fare,
    `platform ${split1.commission} (${split1.commissionPercent}%) + owner ${split1.ownerCommission} (${split1.ownerCommissionPercent}%) + driver ${split1.driverEarning} = ${split1.fare}`)
  if (ramesh.vendor) check("fleet driver's order carries the owner's share", split1.ownerCommissionPercent > 0 && String(split1.vendor) === String(ramesh.vendor))

  const active = (await call('GET', '/rides/captain-active', { token: capA })).data
  check('driver app can restore the order after a refresh', active?._id === ride._id && active.otp === undefined)

  const otp = (await call('GET', '/rides/user-active-ride', { token: user })).data.otp
  check('wrong OTP rejected', (await call('GET', `/rides/start-ride?rideId=${ride._id}&otp=000000`, { token: capA })).status === 400)
  check('other driver cannot start it', (await call('GET', `/rides/start-ride?rideId=${ride._id}&otp=${otp}`, { token: capB })).status === 404)
  const start = await call('GET', `/rides/start-ride?rideId=${ride._id}&otp=${otp}`, { token: capA })
  check('OTP verified at pickup: loading starts', start.status === 200 && start.data.stage === 'loading' && Boolean(start.data.reachedPickupAt))
  check('customer cannot cancel once at pickup', (await call('POST', '/rides/cancel', { token: user, body: { rideId: ride._id } })).status === 409)
  check('trip cannot start during loading', (await call('POST', `/rides/${ride._id}/depart`, { token: capA })).status === 409)

  // overtime alert: 52 minutes into loading -> "10 minutes left"
  await rideModel.updateOne({ _id: ride._id }, { reachedPickupAt: minutesAgo(52) })
  await overtimeService.tick()
  const warned = await rideModel.findById(ride._id).lean()
  check('customer warned when 10 min of free loading time are left', Boolean(warned.overtimeAlerts?.loadingWarned) && !warned.overtimeAlerts?.loadingStarted)

  // loading took 1 h 15 min -> 15 min overtime
  await rideModel.updateOne({ _id: ride._id }, { reachedPickupAt: minutesAgo(75) })
  await overtimeService.tick()
  const started = await rideModel.findById(ride._id).lean()
  check('customer told when loading overtime starts', Boolean(started.overtimeAlerts?.loadingStarted))
  const loaded = await call('POST', `/rides/${ride._id}/loading-complete`, { token: capA })
  const expectLoadingOT = 15 * fares.overtimePerMinute
  check('loading complete: 15 min overtime recorded, 80% due', loaded.status === 200 && loaded.data.stage === 'awaiting_payment' && loaded.data.loadingOvertimeMinutes === 15 && loaded.data.loadingOvertimeCharge === expectLoadingOT && loaded.data.payment.loading === Math.round(ride.fare * 0.8),
    `${loaded.data?.loadingOvertimeMinutes} min, ₹${loaded.data?.loadingOvertimeCharge}; due ₹${loaded.data?.payment?.loading} of ₹${ride.fare}`)
  const blocked = await call('POST', `/rides/${ride._id}/depart`, { token: capA })
  check('driver cannot start before the 80% is paid', blocked.status === 409 && blocked.data?.code === 'PAYMENT_PENDING')

  const pay = await call('POST', `/rides/${ride._id}/pay`, { token: user })
  const w3 = (await call('GET', '/users/wallet', { token: user })).data
  check('customer pays 80% from the wallet', pay.status === 200 && pay.data.stage === 'ready' && w3.balance === w2.balance - loaded.data.payment.loading, `${w2.balance} -> ${w3.balance}`)
  check('paying twice is refused', (await call('POST', `/rides/${ride._id}/pay`, { token: user })).status === 409)
  check('driver starts the trip', (await call('POST', `/rides/${ride._id}/depart`, { token: capA })).data?.stage === 'in_transit')
  check('end needs "reached drop" first', (await call('POST', '/rides/end-ride', { token: capA, body: { rideId: ride._id } })).status === 409)
  const drop = await call('POST', `/rides/${ride._id}/reached-drop`, { token: capA })
  check('reached drop: unloading starts', drop.data?.stage === 'unloading' && Boolean(drop.data.reachedDropAt))

  // unloading took 50 min -> no overtime; the customer's wallet is emptied first to test unpaid dues
  await rideModel.updateOne({ _id: ride._id }, { reachedDropAt: minutesAgo(50) })
  const priya = await userModel.findOne({ email: EMAIL.priya }).lean()
  await call('POST', `/admin/users/${priya._id}/wallet`, { token: admin, body: { amount: -w3.balance, note: 'E2E: empty the wallet' } })
  const end = await call('POST', '/rides/end-ride', { token: capA, body: { rideId: ride._id } })
  const finalFare = ride.fare + expectLoadingOT
  const delivery = finalFare - loaded.data.payment.loading
  check('unloading complete: overtime added to the fare', end.status === 200 && end.data.status === 'completed' && end.data.fare === finalFare && end.data.overtimeCharge === expectLoadingOT && end.data.unloadingOvertimeMinutes === 0,
    `fare ₹${end.data?.fare}, overtime ₹${end.data?.overtimeCharge}`)
  check('split recalculated on the final fare', end.data.commission + end.data.ownerCommission + end.data.driverEarning === end.data.fare)
  const w4 = (await call('GET', '/users/wallet', { token: user })).data
  check('unpaid delivery amount makes the wallet negative', w4.balance === -delivery && end.data.payment.unpaid === delivery && w4.dues === delivery && w4.duesFrom?.ride?._id === ride._id,
    `balance ${w4.balance}, unpaid ${end.data?.payment?.unpaid}`)
  check('finishing twice is rejected', (await call('POST', '/rides/end-ride', { token: capA, body: { rideId: ride._id } })).status >= 400)

  const duesBlock = await call('POST', '/rides/create', { token: user, body: booking })
  check('no new booking while there are dues', duesBlock.status === 402 && duesBlock.data?.code === 'WALLET_DUES', `HTTP ${duesBlock.status}`)
  await call('POST', '/users/wallet/topup', { token: user, body: { amount: delivery + 300 } })
  const w5 = (await call('GET', '/users/wallet', { token: user })).data
  check('a top-up clears the dues first', w5.balance === 300, `balance ${w5.balance}`)

  // ---------- ratings, both ways ----------
  const tags = (await call('GET', '/rides/rating-tags')).data
  const unrated = await call('GET', '/rides/unrated', { token: user })
  check('customer is asked to rate the driver', unrated.data?._id === ride._id)
  check('7 stars rejected', (await call('POST', `/rides/${ride._id}/rate`, { token: user, body: { stars: 7 } })).status === 400)
  const rate = await call('POST', `/rides/${ride._id}/rate`, { token: user, body: { stars: 4, comment: 'Careful with the sofa', tags: [ tags.driver[ 0 ], 'Made-up tag' ] } })
  check('customer rates the driver with a tag (unknown tags dropped)', rate.status === 200 && rate.data.rating.tags.length === 1 && rate.data.rating.tags[ 0 ] === tags.driver[ 0 ])
  check('second rating rejected', (await call('POST', `/rides/${ride._id}/rate`, { token: user, body: { stars: 5 } })).status === 409)
  const capUnrated = await call('GET', '/rides/captain-unrated', { token: capA })
  check('driver is asked to rate the customer', capUnrated.data?._id === ride._id)
  const userBefore = await userModel.findById(priya._id).lean()
  const rateCust = await call('POST', `/rides/${ride._id}/rate-customer`, { token: capA, body: { stars: 2, comment: 'Kept me waiting', tags: [ 'Delayed loading' ] } })
  const userAfter = await userModel.findById(priya._id).lean()
  check('driver rates the customer; customer average updates', rateCust.status === 200 && userAfter.rating.count === (userBefore.rating?.count || 0) + 1, `${userBefore.rating?.count} -> ${userAfter.rating.count}, avg ${userAfter.rating.average}`)
  check('driver cannot rate the same order twice', (await call('POST', `/rides/${ride._id}/rate-customer`, { token: capA, body: { stars: 5 } })).status === 409)

  // skip: asked once more, then not again
  const r2 = (await rideModel.create({ user: priya._id, captain: ramesh._id, pickup: 'A', destination: 'B', fare: 100, otp: '123456', status: 'completed', completedAt: new Date(), notes: NOTE }))
  await call('POST', `/rides/${r2._id}/skip-rating`, { token: user })
  const again = (await call('GET', '/rides/unrated', { token: user })).data
  await call('POST', `/rides/${r2._id}/skip-rating`, { token: user })
  const gone = (await call('GET', '/rides/unrated', { token: user })).data
  check('rating prompt comes back once after "Not now"', again?._id === String(r2._id) && gone?._id !== String(r2._id))

  // admin moderation
  const list = await call('GET', '/admin/ratings?side=customer&withComment=true', { token: admin })
  check('admin sees driver → customer ratings', list.data?.items?.some(i => i._id === ride._id))
  const removed = await call('PATCH', `/admin/rides/${ride._id}/rating`, { token: admin, body: { side: 'customer' } })
  check('admin removes an abusive comment, stars stay', removed.status === 200 && removed.data.review.commentRemoved && !removed.data.review.comment && removed.data.review.stars === 2)
  check('admin flagged list works', (await call('GET', '/admin/ratings/flagged', { token: admin })).status === 200)

  // ---------- long trip: 20% advance at booking; cancellation refunds ----------
  await call('PUT', '/admin/settings/payments', { token: admin, body: { ...rules, longTripKm: 5, cancellationFeePercent: 10 } })
  await call('POST', '/users/wallet/topup', { token: user, body: { amount: 5000 } })
  const wl0 = (await call('GET', '/users/wallet', { token: user })).data
  const long = (await call('POST', '/rides/create', { token: user, body: booking })).data
  const wl1 = (await call('GET', '/users/wallet', { token: user })).data
  check('long trip: 20% advance taken at booking', long.payment?.longTrip && long.amountPaid === Math.round(long.fare * 0.2) && wl1.balance === wl0.balance - long.amountPaid,
    `advance ₹${long.amountPaid} of ₹${long.fare}`)
  check('long trip: 60% due after loading', long.payment.loading === Math.round(long.fare * 0.8) - long.amountPaid)
  const c1 = await call('POST', '/rides/cancel', { token: user, body: { rideId: long._id } })
  const wl2 = (await call('GET', '/users/wallet', { token: user })).data
  check('cancel before a driver accepts: full advance back', c1.status === 200 && c1.data.refunded === long.amountPaid && wl2.balance === wl0.balance, `refunded ${c1.data?.refunded}`)
  const long2 = (await call('POST', '/rides/create', { token: user, body: booking })).data
  await call('POST', '/rides/confirm', { token: capA, body: { rideId: long2._id } })
  const c2 = await call('POST', '/rides/cancel', { token: user, body: { rideId: long2._id } })
  check('cancel after a driver accepted: cancellation fee kept', c2.data?.cancellationFee === Math.round(long2.amountPaid * 0.1) && c2.data.refunded === long2.amountPaid - c2.data.cancellationFee,
    `fee ₹${c2.data?.cancellationFee}, refunded ₹${c2.data?.refunded}`)
  const poor = await login('/users/login', EMAIL.karan, PW)
  const karanWallet = (await call('GET', '/users/wallet', { token: poor })).data
  check('demo customer with unpaid dues is blocked from booking', karanWallet.balance >= 0 || (await call('POST', '/rides/create', { token: poor, body: booking })).data?.code === 'WALLET_DUES')
  await call('PUT', '/admin/settings/payments', { token: admin, body: rules })

  // ---------- milestones ----------
  const ms = await call('POST', '/admin/milestones', { token: admin, body: { title: 'E2E 1 km bonus', distanceKm: 1, reward: 111, repeating: false } })
  createdMilestones.push(ms.data?._id)
  const capWallet0 = (await call('GET', '/captains/wallet', { token: capA })).data
  const order3 = (await call('POST', '/rides/create', { token: user, body: booking })).data
  await call('POST', '/rides/confirm', { token: capA, body: { rideId: order3._id } })
  const otp3 = (await call('GET', '/rides/user-active-ride', { token: user })).data.otp
  await call('GET', `/rides/start-ride?rideId=${order3._id}&otp=${otp3}`, { token: capA })
  await call('POST', `/rides/${order3._id}/loading-complete`, { token: capA })
  await call('POST', `/rides/${order3._id}/pay`, { token: user })
  await call('POST', `/rides/${order3._id}/depart`, { token: capA })
  await call('POST', `/rides/${order3._id}/reached-drop`, { token: capA })
  await call('POST', '/rides/end-ride', { token: capA, body: { rideId: order3._id } })
  await new Promise(r => setTimeout(r, 800)) // the reward is paid just after the response
  const capWallet1 = (await call('GET', '/captains/wallet', { token: capA })).data
  const milestone = capWallet1.milestones?.milestones?.find(m => m._id === ms.data._id)
  // other demo milestones may pay out on the same delivery, so look for this reward specifically
  check('milestone reward credited to the driver wallet', capWallet1.balance >= capWallet0.balance + 111 && capWallet1.items.some(i => i.kind === 'reward' && i.amount === 111) && milestone?.finished, `${capWallet0.balance} -> ${capWallet1.balance}`)
  const order3Doc = await rideModel.findById(order3._id).lean()
  check('reward is not part of the fare split', order3Doc.commission + order3Doc.ownerCommission + order3Doc.driverEarning === order3Doc.fare)
  if (ramesh.vendor) {
    const owner = await login('/vendors/login', 'rakesh.sharma@demo.khushitransport.local', PW)
    if (owner) {
      const d = (await call('GET', `/vendors/drivers/${ramesh._id}`, { token: owner })).data
      check('owner sees the reward only as a record', d.rewards?.some(r => r.reward === 111) && d.stats !== undefined)
    }
  }

  // ---------- history ----------
  const hist = await call('GET', '/rides/history', { token: user })
  const mine = hist.data?.orders?.find(o => o._id === ride._id)
  check('order in customer history, commission hidden', mine && mine.commission === undefined && mine.driverEarning === undefined)
  const capHist = await call('GET', '/rides/captain-history', { token: capA })
  const capMine = capHist.data?.orders?.find(o => o._id === ride._id)
  check('driver history shows the payout and hides the receiver phone', capMine?.driverEarning > 0 && capMine.receiverPhone === undefined && capMine.otp === undefined)

  // language for driver notifications
  const lang = await call('PATCH', '/captains/language', { token: capA, body: { language: 'hi' } })
  check('driver language saved', lang.status === 200 && (await captainModel.findById(ramesh._id).lean()).language === 'hi')
  await call('PATCH', '/captains/language', { token: capA, body: { language: ramesh.language || 'en' } })
} catch (err) {
  check('test ran without crashing', false, err.stack)
} finally {
  // put everything back: orders, wallet entries and balances, Aadhaar, rules, milestones, ratings
  const testRides = await rideModel.find({ notes: NOTE }).select('_id captain user').lean()
  const rideIds = testRides.map(r => r._id)
  await rideModel.deleteMany({ _id: { $in: rideIds } })
  await walletTransactionModel.deleteMany({ $or: [ { ride: { $in: rideIds } }, { createdAt: { $gte: STARTED }, accountId: { $in: people.map(p => p._id) } } ] })
  for (const p of people) {
    await userModel.updateOne({ _id: p._id }, { 'wallet.balance': saved[ p.email ].balance, aadhaar: saved[ p.email ].aadhaar || { status: 'unverified' }, $unset: { aadhaarOtp: '' } })
    await rideService.refreshUserRating(p._id)
  }
  if (tempUserId) await userModel.deleteOne({ _id: tempUserId })
  for (const id of createdMilestones.filter(Boolean)) {
    const rewards = await milestoneRewardModel.find({ milestone: id }).lean()
    for (const r of rewards) await captainModel.updateOne({ _id: r.captain }, { $inc: { 'wallet.balance': -r.reward } })
    await walletTransactionModel.deleteMany({ milestone: id })
    await milestoneRewardModel.deleteMany({ milestone: id })
    await milestoneModel.deleteOne({ _id: id })
  }
  for (const id of new Set(testRides.filter(r => r.captain).map(r => String(r.captain)))) {
    await rideService.refreshCaptainRating(new mongoose.Types.ObjectId(id))
  }
  if (rulesBefore) {
    const { _id, ...rest } = rulesBefore
    await (await import('../services/setting.service.js')).default.updatePaymentRules(rest)
  }
  await mongoose.disconnect()
}

console.log(results.join('\n'))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
