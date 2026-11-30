import React, { useState } from 'react'
import { formatMoney } from '../admin/format'

// Small pieces shared by the fleet owner pages

// '1 delivery', '3 deliveries'
export const deliveries = (count) => `${(Number(count) || 0).toLocaleString('en-IN')} deliver${Number(count) === 1 ? 'y' : 'ies'}`

export const orderNumber = (id) => `#${String(id || '').slice(-8).toUpperCase()}`

// The fleet code with a copy button
export const FleetCode = ({ code, large = false }) => {
  const [ copied, setCopied ] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard blocked (e.g. plain http on a phone): the code stays selectable
    }
  }
  return (
    <div className='flex items-center gap-2'>
      <code className={`select-all font-mono font-bold tracking-widest text-yellow-200 bg-black/40 border border-white/10 rounded-lg px-2.5 ${large ? 'text-xl py-1.5' : 'text-sm py-1'}`}>{code || '—'}</code>
      <button type='button' onClick={copy} disabled={!code} className='h-8 px-2.5 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white disabled:opacity-50' aria-live='polite'>
        <i className={copied ? 'ri-check-line' : 'ri-file-copy-line'}></i> {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

export const RatingText = ({ rating }) => rating?.count
  ? <span className='whitespace-nowrap'><i className='ri-star-fill text-yellow-400'></i> {Number(rating.average).toFixed(1)} <span className='text-[#898781]'>({rating.count})</span></span>
  : <span className='text-[#898781]'>No ratings</span>

// "₹40 waiting (20 min)" under a fare, when the order had a waiting charge
export const WaitingNote = ({ order }) => order?.waitingCharge > 0
  ? <p className='text-xs text-amber-200 whitespace-nowrap'>incl. {formatMoney(order.waitingCharge)} waiting ({order.waitingMinutes} min)</p>
  : null

export const PeriodToggle = ({ value, onChange, options = [ 7, 30, 90 ] }) => (
  <div className='flex bg-white/5 border border-white/10 rounded-xl p-0.5' role='group' aria-label='Period'>
    {options.map(p => (
      <button
        key={p}
        type='button'
        onClick={() => onChange(p)}
        aria-pressed={value === p}
        className={`px-3 h-8 rounded-lg text-sm font-medium ${value === p ? 'bg-white text-black' : 'text-[#c3c2b7] hover:text-white'}`}
      >
        {p} days
      </button>
    ))}
  </div>
)

// Opens Google Maps at the driver's last shared position
export const LocationLink = ({ location }) => location?.ltd
  ? <a className='hover:underline' href={`https://www.google.com/maps?q=${location.ltd},${location.lng}`} target='_blank' rel='noreferrer'>{location.ltd.toFixed(4)}, {location.lng.toFixed(4)} <i className='ri-external-link-line'></i></a>
  : 'Not shared yet'
