import React, { useEffect } from 'react'
import logo from '../assets/kcs-logo.webp'
import { formatMoney, formatDateTime, fullName, orderNumber } from '../api'
import { goodsLine, vehicleLabel } from '../vehicles'

const Row = ({ label, value, strong, className = '' }) => (
  <div className={`flex justify-between gap-4 py-1.5 ${strong ? 'font-bold text-gray-900 text-base' : 'text-sm text-gray-600'} ${className}`}>
    <span>{label}</span>
    <span className='text-right tabular-nums'>{value}</span>
  </div>
)

// Printable receipt of a delivered order. "Print / Save as PDF" uses the
// browser's print dialog; the print stylesheet in index.css prints only this.
const Receipt = ({ ride, customer, onClose }) => {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ onClose ])

  if (!ride) return null
  const helperCharge = ride.helperCharge || 0
  const discount = ride.discount || 0
  const waitingCharge = ride.waitingCharge || 0
  // booking subtotal; the waiting charge is added at delivery on top of it
  const subtotal = ride.fareBeforeDiscount || (ride.fare + discount - waitingCharge)
  const vehicleFare = subtotal - helperCharge
  const paid = ride.paymentStatus === 'paid' || ride.paymentStatus === 'refunded'

  return (
    <div className='fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/50 animate-fade-in print-modal' role='dialog' aria-modal='true' aria-label='Receipt' onClick={onClose}>
      <div className='print-area w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl' onClick={e => e.stopPropagation()}>
        <div className='p-6 sm:p-7'>
          <div className='flex items-start justify-between gap-4 pb-5 border-b border-dashed border-gray-200'>
            <div className='flex items-center gap-3'>
              <img src={logo} alt='' className='h-11 w-11 rounded-xl object-contain ring-1 ring-black/5' />
              <div>
                <p className='font-display font-bold text-gray-900 leading-tight'>Khushi Transport</p>
                <p className='text-xs text-gray-500'>Goods delivery receipt</p>
              </div>
            </div>
            <div className='text-right'>
              <p className='text-xs text-gray-400'>Order</p>
              <p className='font-mono text-sm font-bold text-gray-900'>{orderNumber(ride._id)}</p>
            </div>
          </div>

          <div className='py-5 border-b border-dashed border-gray-200 space-y-3 text-sm'>
            <div className='grid grid-cols-2 gap-3'>
              <div>
                <p className='text-xs text-gray-400'>Booked</p>
                <p className='font-semibold text-gray-800'>{formatDateTime(ride.createdAt)}</p>
              </div>
              <div>
                <p className='text-xs text-gray-400'>Delivered</p>
                <p className='font-semibold text-gray-800'>{formatDateTime(ride.completedAt)}</p>
              </div>
              <div>
                <p className='text-xs text-gray-400'>Customer</p>
                <p className='font-semibold text-gray-800 capitalize'>{fullName(customer) || '—'}</p>
              </div>
              <div>
                <p className='text-xs text-gray-400'>Driver</p>
                <p className='font-semibold text-gray-800 capitalize'>{fullName(ride.captain) || '—'}</p>
                <p className='text-xs text-gray-500'>{vehicleLabel(ride.vehicleType)} · {ride.captain?.vehicle?.plate}</p>
              </div>
            </div>
            <div>
              <p className='text-xs text-gray-400'>Pickup</p>
              <p className='font-semibold text-gray-800'>{ride.pickup}</p>
            </div>
            <div>
              <p className='text-xs text-gray-400'>Drop</p>
              <p className='font-semibold text-gray-800'>{ride.destination}</p>
            </div>
            {(goodsLine(ride) || ride.receiverName) && (
              <div className='grid grid-cols-2 gap-3'>
                {goodsLine(ride) && <div><p className='text-xs text-gray-400'>Goods</p><p className='font-semibold text-gray-800'>{goodsLine(ride)}</p></div>}
                {ride.receiverName && <div><p className='text-xs text-gray-400'>Received by</p><p className='font-semibold text-gray-800'>{ride.receiverName}</p></div>}
              </div>
            )}
          </div>

          <div className='py-4'>
            <Row label={`${vehicleLabel(ride.vehicleType)} fare`} value={formatMoney(vehicleFare)} />
            {helperCharge > 0 && <Row label={`Loading helpers × ${ride.helpers}`} value={formatMoney(helperCharge)} />}
            {discount > 0 && <Row label={ride.couponCode ? `Coupon ${ride.couponCode}` : (ride.promoTitle || 'Offer')} value={`− ${formatMoney(discount)}`} className='!text-green-700' />}
            {waitingCharge > 0 && <Row label={`Waiting charge (${ride.waitingMinutes} min × ₹${ride.waitingRatePerMin ?? 2})`} value={formatMoney(waitingCharge)} />}
            <Row label='Total' value={formatMoney(ride.fare)} strong className='mt-2 pt-3 border-t border-gray-200' />
            <div className='mt-3 flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2.5 text-xs'>
              <span className='font-semibold text-gray-600'>
                {ride.paymentStatus === 'refunded' ? 'Refunded' : paid ? `Paid by ${ride.paymentMethod === 'online' ? 'UPI / card' : 'cash'}` : 'Payment pending'}
              </span>
              {ride.paymentID && <span className='font-mono text-gray-400'>{ride.paymentID}</span>}
            </div>
          </div>

          <p className='text-center text-[11px] text-gray-400'>Thank you for choosing Khushi Transport.</p>

          <div className='no-print mt-5 grid grid-cols-2 gap-2'>
            <button type='button' onClick={onClose} className='py-3 rounded-2xl text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200'>Close</button>
            <button type='button' onClick={() => window.print()} className='py-3 rounded-2xl text-sm font-bold bg-gray-900 text-white hover:bg-black flex items-center justify-center gap-1.5'>
              <i className='ri-printer-line'></i> Print / PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Receipt
