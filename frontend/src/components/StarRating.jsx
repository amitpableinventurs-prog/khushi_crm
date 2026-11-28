import React from 'react'

// Read-only stars, rounded to the nearest half
export const Stars = ({ value = 0, className = 'text-sm' }) => {
  const rounded = Math.round(Number(value) * 2) / 2
  return (
    <span className={`inline-flex items-center gap-px text-amber-400 ${className}`} aria-label={`${rounded} out of 5 stars`} role='img'>
      {[ 1, 2, 3, 4, 5 ].map(n => (
        <i key={n} className={rounded >= n ? 'ri-star-fill' : rounded >= n - 0.5 ? 'ri-star-half-line' : 'ri-star-line text-gray-300'}></i>
      ))}
    </span>
  )
}

// "★ 4.6 (128)" for a driver, or "New driver" before their first rating
export const RatingBadge = ({ rating, className = '', dark = false }) => {
  if (!rating?.count) {
    return <span className={`inline-flex items-center gap-1 text-xs font-semibold ${dark ? 'text-gray-300' : 'text-gray-500'} ${className}`}><i className='ri-seedling-line text-green-500'></i> New driver</span>
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${dark ? 'text-white' : 'text-gray-700'} ${className}`} title={`${rating.average} average from ${rating.count} rating${rating.count === 1 ? '' : 's'}`}>
      <i className='ri-star-fill text-amber-400'></i>
      {Number(rating.average).toFixed(1)}
      <span className={`font-medium ${dark ? 'text-gray-400' : 'text-gray-400'}`}>({rating.count})</span>
    </span>
  )
}

const LABELS = [ '', 'Terrible', 'Bad', 'Okay', 'Good', 'Excellent' ]

// Five large tappable stars
export const StarPicker = ({ value, onChange }) => (
  <div className='flex flex-col items-center gap-2'>
    <div className='flex items-center gap-1.5' role='radiogroup' aria-label='Rating'>
      {[ 1, 2, 3, 4, 5 ].map(n => (
        <button
          key={n}
          type='button'
          role='radio'
          aria-checked={value === n}
          aria-label={`${n} star${n === 1 ? '' : 's'}`}
          onClick={() => onChange(n)}
          className={`text-[40px] leading-none transition-transform duration-150 hover:scale-110 active:scale-95 ${n <= value ? 'text-amber-400' : 'text-gray-200 hover:text-amber-200'}`}
        >
          <i className={n <= value ? 'ri-star-fill' : 'ri-star-line'}></i>
        </button>
      ))}
    </div>
    <p className={`h-5 text-sm font-semibold transition-colors ${value ? 'text-gray-900' : 'text-gray-400'}`}>{value ? LABELS[ value ] : 'Tap a star to rate'}</p>
  </div>
)
