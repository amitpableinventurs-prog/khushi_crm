import React, { useEffect, useState } from 'react'

// Same rule as the backend (ride.service waitingChargeFor): the free minutes after the pickup OTP
// cost nothing, then every full minute until delivery costs the per-minute rate.
// Defaults match the backend defaults for orders booked before the rule existed.
export function useWaitingCharge(ride) {
  const [ now, setNow ] = useState(() => Date.now())
  const running = Boolean(ride?.startedAt) && ride?.status !== 'completed' && ride?.status !== 'cancelled'

  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [ running ])

  if (!ride?.startedAt) return null
  const freeMinutes = Number.isFinite(ride.waitingFreeMinutes) ? ride.waitingFreeMinutes : 60
  const perMinute = Number.isFinite(ride.waitingRatePerMin) ? ride.waitingRatePerMin : 2
  if (!running) {
    return { freeMinutes, perMinute, elapsed: null, freeLeft: 0, minutes: ride.waitingMinutes || 0, charge: ride.waitingCharge || 0, done: true }
  }
  const elapsed = Math.max(0, Math.floor((now - new Date(ride.startedAt).getTime()) / 60000))
  const minutes = Math.max(0, elapsed - freeMinutes)
  return { freeMinutes, perMinute, elapsed, freeLeft: Math.max(0, freeMinutes - elapsed), minutes, charge: Math.round(minutes * perMinute), done: false }
}

// Live meter on the trip screens: free time left, or the waiting charge so far
const WaitingMeter = ({ ride, role = 'customer', className = '' }) => {
  const waiting = useWaitingCharge(ride)
  if (!waiting || waiting.done) return null
  const over = waiting.minutes > 0

  return (
    <div className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-sm ${over ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-gray-50 border-gray-100 text-gray-700'} ${className}`} role='status'>
      <i className={`text-lg ${over ? 'ri-timer-flash-line text-amber-600' : 'ri-timer-line text-gray-500'}`}></i>
      <div className='flex-1 min-w-0'>
        {over ? (
          <>
            <p className='font-semibold'>Waiting charge ₹{waiting.charge} so far</p>
            <p className='text-xs opacity-80'>
              {waiting.minutes} min over the free {waiting.freeMinutes} min × ₹{waiting.perMinute}/min ·
              {role === 'driver' ? ' added to the fare when you finish' : ' added to your fare at delivery'}
            </p>
          </>
        ) : (
          <>
            <p className='font-semibold'>{waiting.freeLeft} min of free time left</p>
            <p className='text-xs text-gray-500'>{waiting.freeMinutes} min free after the pickup OTP, then ₹{waiting.perMinute}/min waiting charge</p>
          </>
        )}
      </div>
    </div>
  )
}

export default WaitingMeter
