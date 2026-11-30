import React, { useEffect, useState } from 'react'
import { api, apiError, formatDateTime } from '../api'

// Driver profile: the fleet owner this driver works for, or a box to join one with a fleet code
const CaptainFleetCard = () => {
  const [ fleet, setFleet ] = useState(undefined) // undefined while loading, null when independent
  const [ code, setCode ] = useState('')
  const [ error, setError ] = useState('')
  const [ notice, setNotice ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  const [ confirmLeave, setConfirmLeave ] = useState(false)

  useEffect(() => {
    api.get('/captains/fleet')
      .then(({ data }) => setFleet(data.fleet))
      .catch(err => { setFleet(null); setError(apiError(err, 'Could not load your fleet.')) })
  }, [])

  const join = async (e) => {
    e.preventDefault()
    setIsSaving(true)
    setError('')
    setNotice('')
    try {
      const { data } = await api.post('/captains/fleet', { fleetCode: code.trim().toUpperCase() })
      setFleet(data.fleet)
      setCode('')
      setNotice(data.message)
    } catch (err) {
      setError(apiError(err, 'Could not join the fleet.'))
    } finally {
      setIsSaving(false)
    }
  }

  const leave = async () => {
    setIsSaving(true)
    setError('')
    try {
      const { data } = await api.delete('/captains/fleet')
      setFleet(null)
      setConfirmLeave(false)
      setNotice(data.message || 'You left the fleet.')
    } catch (err) {
      setError(apiError(err, 'Could not leave the fleet.'))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className='bg-white rounded-2xl p-5 shadow-sm border border-gray-100'>
      <h3 className='text-sm font-bold text-gray-500 uppercase tracking-wider mb-4'>Fleet</h3>

      {fleet === undefined && <div className='h-12 rounded-xl skeleton'></div>}

      {fleet && (
        <div className='space-y-3'>
          <div className='flex items-center gap-3'>
            <span className='h-11 w-11 rounded-xl bg-yellow-50 text-yellow-600 flex items-center justify-center shrink-0'><i className='ri-building-2-line text-xl'></i></span>
            <div className='min-w-0'>
              <p className='font-bold text-gray-900 truncate'>{fleet.businessName}</p>
              <p className='text-xs text-gray-500 truncate capitalize'>Owner {fleet.ownerName}{fleet.city ? ` · ${fleet.city}` : ''}</p>
            </div>
          </div>
          <p className='text-xs text-gray-500'>Your fleet owner sees your deliveries and earnings from orders you take{fleet.joinedAt ? ` since ${formatDateTime(fleet.joinedAt)}` : ''}.</p>
          <div className='flex flex-wrap gap-2'>
            {fleet.phone && (
              <a href={`tel:${fleet.phone.replace(/\s/g, '')}`} className='inline-flex items-center gap-1.5 text-sm font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl px-3 py-2'>
                <i className='ri-phone-line'></i> Call owner
              </a>
            )}
            {!confirmLeave ? (
              <button type='button' onClick={() => setConfirmLeave(true)} className='text-sm font-semibold text-red-600 hover:bg-red-50 rounded-xl px-3 py-2'>Leave fleet</button>
            ) : (
              <span className='inline-flex items-center gap-2 text-sm'>
                <span className='text-gray-600'>Leave {fleet.businessName}?</span>
                <button type='button' disabled={isSaving} onClick={leave} className='font-semibold text-white bg-red-600 hover:bg-red-500 rounded-xl px-3 py-2 disabled:opacity-60'>Yes, leave</button>
                <button type='button' onClick={() => setConfirmLeave(false)} className='font-semibold text-gray-600 hover:bg-gray-100 rounded-xl px-3 py-2'>No</button>
              </span>
            )}
          </div>
        </div>
      )}

      {fleet === null && (
        <form onSubmit={join} className='space-y-3'>
          <p className='text-sm text-gray-600'>You drive independently. If you drive for a fleet owner, enter the fleet code they gave you.</p>
          <div className='flex gap-2'>
            <input
              value={code}
              onChange={e => setCode(e.target.value)}
              required
              minLength={4}
              maxLength={12}
              autoCapitalize='characters'
              placeholder='KTXXXXXX'
              aria-label='Fleet code'
              className='flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-gray-900 focus:outline-none focus:border-black focus:bg-white text-sm uppercase tracking-widest font-mono placeholder:text-gray-300'
            />
            <button disabled={isSaving} className='bg-black text-white font-bold px-4 rounded-xl text-sm hover:bg-gray-800 disabled:opacity-60'>{isSaving ? 'Joining…' : 'Join'}</button>
          </div>
        </form>
      )}

      {error && <p role='alert' className='mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5'>{error}</p>}
      {notice && <p role='status' className='mt-3 text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-2.5'>{notice}</p>}
    </div>
  )
}

export default CaptainFleetCard
