import React, { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import adminApi, { errorMessage, useAdminData } from '../api'
import { formatDateTime, formatDistance, formatDuration, formatMoney, formatName, VEHICLE_LABELS } from '../format'
import { Button, Card, DetailList, ErrorBanner, Modal, PageHeader, PaymentBadge, Spinner, StatusBadge, SuccessBanner } from '../ui'

const STEPS = [
  { status: 'pending', label: 'Requested', icon: 'ri-time-line' },
  { status: 'accepted', label: 'Driver accepted', icon: 'ri-user-follow-line' },
  { status: 'ongoing', label: 'Delivery started (OTP verified)', icon: 'ri-steering-2-line' },
  { status: 'completed', label: 'Completed', icon: 'ri-checkbox-circle-line' },
]

const Row = ({ label, value, sub, strong, tone = '' }) => (
  <div className={`flex justify-between gap-3 ${strong ? 'font-semibold text-[#f0efec]' : 'text-[#c3c2b7]'}`}>
    <span>{label}{sub && <span className='block text-xs text-[#898781] font-normal'>{sub}</span>}</span>
    <span className={`tabular-nums whitespace-nowrap ${tone}`}>{value}</span>
  </div>
)

// Older orders were placed before discounts and commission existed: the driver kept the whole fare
const PriceBreakdown = ({ ride }) => {
  const waiting = ride.waitingCharge || 0
  const before = ride.fareBeforeDiscount ?? (ride.fare + (ride.discount || 0) - waiting)
  const hasSplit = ride.commission !== undefined && ride.commission !== null
  return (
    <div className='space-y-2 text-sm'>
      <Row label='Vehicle fare' value={formatMoney(before - (ride.helperCharge || 0))} />
      {ride.helperCharge > 0 && <Row label={`Loading helpers × ${ride.helpers}`} value={formatMoney(ride.helperCharge)} />}
      {waiting > 0 && (
        <Row
          label={`Waiting charge · ${ride.waitingMinutes} min × ${formatMoney(ride.waitingRatePerMin)}`}
          sub={`After ${ride.waitingFreeMinutes} free min from the pickup OTP${ride.waitingChargeInCash ? ' · collected in cash' : ''}`}
          value={formatMoney(waiting)}
        />
      )}
      {ride.discount > 0 && (
        <Row
          label={ride.promoKind === 'coupon' ? `Coupon ${ride.couponCode}` : 'Offer'}
          sub={ride.promoTitle}
          value={`− ${formatMoney(ride.discount)}`}
          tone='text-emerald-300'
        />
      )}
      <div className='border-t border-white/10 pt-2'><Row label='Customer pays' value={formatMoney(ride.fare)} strong /></div>
      {hasSplit ? (
        <>
          <Row label={`Commission (${ride.commissionPercent}%)`} sub={ride.commissionRule === 'Default' ? 'Default rate' : `Time slot: ${ride.commissionRule}`} value={formatMoney(ride.commission)} />
          <Row label='Driver earning' value={formatMoney(ride.driverEarning)} strong />
        </>
      ) : <p className='text-xs text-[#898781]'>Placed before commission was set up, so the driver keeps the full fare.</p>}
    </div>
  )
}

const RideDetail = () => {
  const { id } = useParams()
  const { data: ride, setData, error } = useAdminData(`/rides/${id}`)
  const [ showCancel, setShowCancel ] = useState(false)
  const [ showRefund, setShowRefund ] = useState(false)
  const [ reason, setReason ] = useState('')
  const [ actionError, setActionError ] = useState('')
  const [ notice, setNotice ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)

  if (!ride) return <><PageHeader title='Order' back={{ to: '/admin/rides', label: 'Orders' }} /><ErrorBanner>{error}</ErrorBanner>{!error && <Spinner />}</>

  const canCancel = [ 'pending', 'accepted', 'ongoing' ].includes(ride.status)
  const canRefund = ride.paymentMethod === 'online' && ride.paymentStatus === 'paid' && ride.paymentID

  const refundRide = async () => {
    setIsSaving(true)
    setActionError('')
    try {
      const response = await adminApi.post(`/rides/${id}/refund`)
      setData(response.data)
      setShowRefund(false)
      setNotice(`Refund of ${formatMoney(ride.fare)} started. Razorpay usually returns the money in 5–7 working days.`)
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }
  const reached = STEPS.findIndex(s => s.status === ride.status)

  const cancelRide = async () => {
    setIsSaving(true)
    setActionError('')
    try {
      const response = await adminApi.post(`/rides/${id}/cancel`, { reason })
      setData(response.data)
      setShowCancel(false)
      setNotice('Order cancelled. The customer and driver have been notified if they are online.')
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title={`Order · ${formatMoney(ride.fare)}`}
        subtitle={`ID ${ride._id}`}
        back={{ to: '/admin/rides', label: 'Orders' }}
        actions={(
          <>
            <StatusBadge status={ride.status} />
            {canCancel && <Button variant='danger' icon='ri-close-circle-line' onClick={() => setShowCancel(true)}>Cancel order</Button>}
          </>
        )}
      />
      <SuccessBanner>{notice}</SuccessBanner>

      <div className='grid grid-cols-1 lg:grid-cols-3 gap-4'>
        <div className='lg:col-span-2 space-y-4'>
          <Card title='Trip'>
            <div className='space-y-3 mb-5'>
              <div className='flex gap-3'>
                <i className='ri-map-pin-2-fill text-emerald-400 text-lg'></i>
                <div><p className='text-xs text-[#898781]'>Pickup</p><p>{ride.pickup}</p></div>
              </div>
              <div className='flex gap-3'>
                <i className='ri-flag-2-fill text-red-400 text-lg'></i>
                <div><p className='text-xs text-[#898781]'>Drop</p><p>{ride.destination}</p></div>
              </div>
            </div>
            <DetailList items={[
              [ 'Vehicle type', VEHICLE_LABELS[ ride.vehicleType ] || 'Not recorded' ],
              [ 'Distance', formatDistance(ride.distance) ],
              [ 'Estimated duration', formatDuration(ride.duration) ],
              ride.startedAt && ride.completedAt && [ 'OTP to delivery', `${Math.floor((new Date(ride.completedAt) - new Date(ride.startedAt)) / 60000)} min` ],
              Number.isFinite(ride.waitingFreeMinutes) && [ 'Waiting rule', `${ride.waitingFreeMinutes} min free after OTP, then ${formatMoney(ride.waitingRatePerMin)}/min` ],
              ride.status === 'cancelled' && [ 'Cancelled by', ride.cancelledBy === 'admin' ? 'Admin' : 'Customer' ],
              ride.status === 'cancelled' && ride.cancelReason && [ 'Cancel reason', ride.cancelReason ],
            ]} />
          </Card>

          <Card title='Goods & receiver'>
            <DetailList items={[
              [ 'Goods', ride.goodsType || 'Not recorded' ],
              [ 'Weight', ride.goodsWeight ? `${ride.goodsWeight} kg` : 'Not given' ],
              [ 'Loading helpers', ride.helpers || 'None' ],
              [ 'Receiver', ride.receiverName || 'Not recorded' ],
              ride.receiverPhone && [ 'Receiver phone', <a key='rp' className='hover:underline' href={`tel:${ride.receiverPhone.replace(/[^\d+]/g, '')}`}>{ride.receiverPhone}</a> ],
              ride.notes && [ 'Note for driver', ride.notes ],
            ]} />
          </Card>

          <Card title='Timeline'>
            <ol className='space-y-3'>
              {STEPS.map((step, i) => {
                const done = ride.status !== 'cancelled' && i <= reached
                return (
                  <li key={step.status} className={`flex items-center gap-3 text-sm ${done ? 'text-[#f0efec]' : 'text-[#898781]'}`}>
                    <span className={`h-8 w-8 rounded-full flex items-center justify-center ${done ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5'}`}>
                      <i className={done ? 'ri-check-line' : step.icon}></i>
                    </span>
                    <span className='flex-1'>{step.label}</span>
                    {step.status === 'pending' && <span className='text-xs text-[#898781]'>{formatDateTime(ride.createdAt)}</span>}
                    {step.status === 'ongoing' && ride.startedAt && <span className='text-xs text-[#898781]'>{formatDateTime(ride.startedAt)}</span>}
                    {step.status === 'completed' && ride.completedAt && <span className='text-xs text-[#898781]'>{formatDateTime(ride.completedAt)}</span>}
                  </li>
                )
              })}
              {ride.status === 'cancelled' && (
                <li className='flex items-center gap-3 text-sm text-red-200'>
                  <span className='h-8 w-8 rounded-full flex items-center justify-center bg-red-500/15'><i className='ri-close-line'></i></span>
                  <span className='flex-1'>Cancelled by {ride.cancelledBy === 'admin' ? 'admin' : 'rider'}</span>
                  <span className='text-xs text-[#898781]'>{formatDateTime(ride.updatedAt)}</span>
                </li>
              )}
            </ol>
          </Card>
        </div>

        <div className='space-y-4'>
          <Card title='Price breakdown'>
            <PriceBreakdown ride={ride} />
          </Card>
          <Card
            title='Payment'
            actions={canRefund && <Button variant='danger' icon='ri-refund-2-line' onClick={() => { setActionError(''); setShowRefund(true) }}>Refund</Button>}
          >
            <div className='mb-3'><PaymentBadge ride={ride} /></div>
            <DetailList items={[
              [ 'Method', ride.paymentMethod === 'online' ? 'Online (Razorpay)' : ride.paymentMethod === 'cash' ? 'Cash' : 'Not paid yet' ],
              ride.paidAt && [ 'Paid at', formatDateTime(ride.paidAt) ],
              ride.paymentID && [ 'Razorpay payment ID', <a key='p' className='hover:underline break-all' href={`https://dashboard.razorpay.com/app/payments/${ride.paymentID}`} target='_blank' rel='noreferrer'>{ride.paymentID} <i className='ri-external-link-line'></i></a> ],
              ride.orderId && [ 'Razorpay order ID', <span key='o' className='break-all'>{ride.orderId}</span> ],
              ride.refundId && [ 'Refund ID', <span key='r' className='break-all'>{ride.refundId}</span> ],
              ride.refundedAt && [ 'Refunded at', formatDateTime(ride.refundedAt) ],
            ]} />
          </Card>
          <Card title='Customer'>
            {ride.user ? (
              <div className='space-y-1 text-sm'>
                <p className='font-medium'>{formatName(ride.user.fullname)}</p>
                <p className='text-[#c3c2b7]'>{ride.user.email}</p>
                <Link to={`/admin/riders/${ride.user._id}`} className='inline-block mt-2 text-emerald-300 hover:underline'>View customer →</Link>
              </div>
            ) : <p className='text-sm text-[#898781]'>This customer account was deleted.</p>}
          </Card>
          <Card title='Driver'>
            {ride.captain ? (
              <div className='space-y-1 text-sm'>
                <p className='font-medium'>{formatName(ride.captain.fullname)}</p>
                <p className='text-[#c3c2b7]'>{ride.captain.email}</p>
                <p className='text-[#c3c2b7] capitalize'>{VEHICLE_LABELS[ ride.captain.vehicle?.vehicleType ]} · {ride.captain.vehicle?.color} · {ride.captain.vehicle?.plate}</p>
                {ride.vendor && <p className='text-[#c3c2b7]'>Fleet: <Link to={`/admin/fleet-owners/${ride.vendor._id}`} className='hover:underline'>{ride.vendor.businessName}</Link></p>}
                <Link to={`/admin/captains/${ride.captain._id}`} className='inline-block mt-2 text-emerald-300 hover:underline'>View driver →</Link>
              </div>
            ) : <p className='text-sm text-[#898781]'>{ride.status === 'pending' ? 'No driver has accepted yet.' : 'No driver assigned.'}</p>}
          </Card>
          {ride.status === 'completed' && ride.captain && (
            <Card title="Customer's rating">
              {ride.rating?.stars ? (
                <div className='space-y-1.5 text-sm'>
                  <p className='text-amber-300 text-lg leading-none' aria-label={`${ride.rating.stars} out of 5 stars`}>
                    {[ 1, 2, 3, 4, 5 ].map(n => <i key={n} className={n <= ride.rating.stars ? 'ri-star-fill' : 'ri-star-line text-[#4a4a48]'}></i>)}
                  </p>
                  {ride.rating.comment && <p className='text-[#f0efec]'>“{ride.rating.comment}”</p>}
                  <p className='text-xs text-[#898781]'>Rated {formatDateTime(ride.rating.ratedAt)}</p>
                </div>
              ) : <p className='text-sm text-[#898781]'>The customer hasn't rated this delivery.</p>}
            </Card>
          )}
        </div>
      </div>

      {showRefund && (
        <Modal
          title={`Refund ${formatMoney(ride.fare)}?`}
          onClose={() => setShowRefund(false)}
          footer={(
            <>
              <Button variant='ghost' onClick={() => setShowRefund(false)}>Keep payment</Button>
              <Button variant='danger' onClick={refundRide} disabled={isSaving}>{isSaving ? 'Refunding…' : 'Refund in full'}</Button>
            </>
          )}
        >
          <ErrorBanner>{actionError}</ErrorBanner>
          <p className='text-sm text-[#c3c2b7]'>The full fare goes back to the customer’s original payment method through Razorpay. This can’t be undone.</p>
        </Modal>
      )}

      {showCancel && (
        <Modal
          title='Cancel this order?'
          onClose={() => setShowCancel(false)}
          footer={(
            <>
              <Button variant='ghost' onClick={() => setShowCancel(false)}>Keep order</Button>
              <Button variant='danger' onClick={cancelRide} disabled={isSaving}>{isSaving ? 'Cancelling…' : 'Cancel order'}</Button>
            </>
          )}
        >
          <ErrorBanner>{actionError}</ErrorBanner>
          <p className='text-sm text-[#c3c2b7] mb-4'>The order will be marked as cancelled by admin and the customer and driver will be notified. This can’t be undone.</p>
          <label className='flex flex-col gap-1.5 text-sm'>
            <span className='text-xs font-medium text-[#c3c2b7]'>Reason (optional)</span>
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              maxLength={300}
              rows={3}
              className='bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500'
              placeholder='e.g. Customer requested by phone'
            />
          </label>
        </Modal>
      )}
    </div>
  )
}

export default RideDetail
