import React, { useState } from 'react'
import { api, apiError, fullName, formatMoney } from '../api'
import { vehicleLabel } from '../vehicles'
import { StarPicker } from './StarRating'

const PRAISE = [ 'On time', 'Careful with goods', 'Helped with loading', 'Polite' ]
const ISSUES = [ 'Late to pickup', 'Goods not handled carefully', 'Asked for extra money', 'Rude behaviour' ]

// Customer rates the driver of a delivered order.
// onRated(result) after saving; onSkip() for "Not now" (left out where skipping makes no sense).
const RateDriver = ({ ride, onRated, onSkip }) => {
  const [ stars, setStars ] = useState(0)
  const [ tags, setTags ] = useState([])
  const [ note, setNote ] = useState('')
  const [ saving, setSaving ] = useState(false)
  const [ error, setError ] = useState('')
  const [ done, setDone ] = useState(false)

  const chips = stars >= 4 ? PRAISE : stars ? ISSUES : []
  const toggle = (tag) => setTags(list => list.includes(tag) ? list.filter(t => t !== tag) : [ ...list, tag ])

  const submit = async (e) => {
    e.preventDefault()
    if (!stars) return
    setSaving(true)
    setError('')
    // only the tags that match the chosen stars, then the typed note
    const comment = [ ...tags.filter(t => chips.includes(t)), note.trim() ].filter(Boolean).join('. ').slice(0, 300)
    try {
      const { data } = await api.post(`/rides/${ride._id}/rate`, { stars, comment: comment || undefined })
      setDone(true)
      setTimeout(() => onRated?.(data), 1200)
    } catch (err) {
      setError(apiError(err, 'Could not save your rating.'))
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <div className='flex flex-col items-center text-center py-8 animate-fade-in'>
        <div className='h-16 w-16 rounded-full bg-green-50 flex items-center justify-center mb-3'>
          <i className='ri-heart-3-fill text-3xl text-green-500'></i>
        </div>
        <h3 className='text-xl font-bold text-gray-900'>Thanks for your feedback!</h3>
        <p className='text-sm text-gray-500 mt-1'>It helps us keep deliveries safe and on time.</p>
      </div>
    )
  }

  const driver = ride?.captain
  return (
    <form onSubmit={submit}>
      <h3 className='text-xl font-bold text-gray-900 text-center'>How was your delivery?</h3>
      <p className='text-xs text-gray-500 text-center mt-1 mb-4'>
        {formatMoney(ride?.fare)} · {ride?.destination?.split(',')[ 0 ]}
      </p>

      <div className='flex items-center gap-3 bg-gray-50 rounded-2xl p-3 mb-5'>
        <div className='h-11 w-11 rounded-full bg-gray-900 text-white flex items-center justify-center font-bold shrink-0'>
          {(driver?.fullname?.firstname || 'D').charAt(0).toUpperCase()}
        </div>
        <div className='min-w-0'>
          <p className='font-bold text-gray-900 capitalize truncate'>{fullName(driver) || 'Your driver'}</p>
          <p className='text-xs text-gray-500 truncate'>{vehicleLabel(driver?.vehicle?.vehicleType)} · {driver?.vehicle?.plate}</p>
        </div>
      </div>

      <StarPicker value={stars} onChange={setStars} />

      {chips.length > 0 && (
        <div className='flex flex-wrap justify-center gap-2 mt-4 animate-fade-in'>
          {chips.map(tag => (
            <button
              key={tag}
              type='button'
              aria-pressed={tags.includes(tag)}
              onClick={() => toggle(tag)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${tags.includes(tag) ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {stars > 0 && (
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={200}
          rows={2}
          placeholder='Anything else? (optional)'
          aria-label='Comment'
          className='mt-4 w-full resize-none bg-gray-50 border border-gray-200 rounded-2xl px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-900 focus:bg-white animate-fade-in'
        />
      )}

      {error && <p role='alert' className='text-sm text-red-600 text-center mt-3'>{error}</p>}

      <button
        type='submit'
        disabled={!stars || saving}
        className='mt-5 w-full py-4 rounded-2xl font-bold text-base transition-[background-color,transform] active:scale-[0.98] bg-gray-900 text-white hover:bg-black disabled:bg-gray-100 disabled:text-gray-400 disabled:active:scale-100'
      >
        {saving ? 'Saving…' : 'Submit rating'}
      </button>
      {onSkip && (
        <button type='button' onClick={onSkip} className='mt-2 w-full py-3 text-sm font-semibold text-gray-500 hover:text-gray-900'>
          Not now
        </button>
      )}
    </form>
  )
}

export default RateDriver
