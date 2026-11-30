import React, { useEffect, useState } from 'react'
import adminApi, { errorMessage, useAdminData } from '../api'
import { formatCapacity, formatMoney, VEHICLES } from '../format'
import { Button, Card, ErrorBanner, Input, PageHeader, Spinner, SuccessBanner, Toggle } from '../ui'

const FIELDS = [
  { key: 'baseFare', label: 'Base fare (₹)', step: '1' },
  { key: 'perKm', label: 'Per km (₹)', step: '0.5' },
  { key: 'perMinute', label: 'Per minute (₹)', step: '0.5' },
]

const fareFor = (rate, km, minutes) => Math.round(Number(rate.baseFare) + km * Number(rate.perKm) + minutes * Number(rate.perMinute))

const FareSettings = () => {
  const { data, setData, error } = useAdminData('/settings/fares')
  const [ form, setForm ] = useState(null)
  const [ previewKm, setPreviewKm ] = useState(10)
  const [ previewMin, setPreviewMin ] = useState(25)
  const [ saveError, setSaveError ] = useState('')
  const [ notice, setNotice ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)

  useEffect(() => { if (data) setForm(data) }, [ data ])

  if (!form) return <><PageHeader title='Fare settings' /><ErrorBanner>{error}</ErrorBanner>{!error && <Spinner />}</>

  const isDirty = JSON.stringify(form) !== JSON.stringify(data)
  const set = (type, key) => (e) => setForm({ ...form, [ type ]: { ...form[ type ], [ key ]: e.target.value } })

  const save = async (e) => {
    e.preventDefault()
    setIsSaving(true)
    setSaveError('')
    setNotice('')
    try {
      const response = await adminApi.put('/settings/fares', { ...form, waitingAddsDriveTime: Boolean(form.waitingAddsDriveTime) })
      setData(response.data)
      setNotice('Fares saved. New bookings use these rates right away; existing orders keep their fare and waiting rule.')
    } catch (err) {
      setSaveError(errorMessage(err))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div>
      <PageHeader title='Fare settings' subtitle='Fare = base fare + (distance × per-km rate) + (time × per-minute rate), rounded to the nearest rupee. Loading helpers are added on top, and a waiting charge at delivery if the order takes longer than the free time.' />
      <SuccessBanner>{notice}</SuccessBanner>
      <ErrorBanner>{saveError}</ErrorBanner>

      <form onSubmit={save}>
        <div className='grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-4'>
          {VEHICLES.map(({ key: type, label, capacityKg }) => (
            <Card key={type} title={label} subtitle={`Carries up to ${formatCapacity(capacityKg)}`}>
              <div className='space-y-3'>
                {FIELDS.map(f => (
                  <Input
                    key={f.key}
                    label={f.label}
                    type='number'
                    min='0'
                    step={f.step}
                    required
                    value={form[ type ][ f.key ]}
                    onChange={set(type, f.key)}
                  />
                ))}
              </div>
              <p className='text-sm text-[#c3c2b7] mt-4 pt-3 border-t border-white/10'>
                {previewKm} km, {previewMin} min trip: <span className='font-semibold text-[#f0efec]'>{formatMoney(fareFor(form[ type ], previewKm, previewMin))}</span>
                {isDirty && <span className='text-xs text-[#898781]'> (now {formatMoney(fareFor(data[ type ], previewKm, previewMin))})</span>}
              </p>
            </Card>
          ))}
          <Card title='Loading helpers' subtitle='Charged per helper the customer adds to an order'>
            <Input
              label='Charge per helper (₹)'
              type='number'
              min='0'
              step='10'
              required
              value={form.helperCharge}
              onChange={e => setForm({ ...form, helperCharge: e.target.value })}
            />
            <p className='text-sm text-[#c3c2b7] mt-4 pt-3 border-t border-white/10'>
              2 helpers add <span className='font-semibold text-[#f0efec]'>{formatMoney(2 * (Number(form.helperCharge) || 0))}</span> to the fare
            </p>
          </Card>
          <Card title='Waiting charge' subtitle='Counted from the pickup OTP until the driver marks the order delivered'>
            <div className='grid grid-cols-2 gap-3'>
              <Input
                label='Free time (minutes)'
                type='number'
                min='0'
                max='1440'
                step='5'
                required
                value={form.waitingFreeMinutes}
                onChange={e => setForm({ ...form, waitingFreeMinutes: e.target.value })}
              />
              <Input
                label='Charge per minute (₹)'
                type='number'
                min='0'
                step='0.5'
                required
                value={form.waitingChargePerMin}
                onChange={e => setForm({ ...form, waitingChargePerMin: e.target.value })}
              />
            </div>
            <div className='mt-3'>
              <Toggle
                label='Add the trip’s drive time to the free time'
                hint='Off: the free time is counted from the OTP. On: each order gets its estimated drive time on top, so only delays are charged.'
                checked={Boolean(form.waitingAddsDriveTime)}
                onChange={v => setForm({ ...form, waitingAddsDriveTime: v })}
              />
            </div>
            <p className='text-sm text-[#c3c2b7] mt-4 pt-3 border-t border-white/10'>
              Delivered {Number(form.waitingFreeMinutes || 0) + 30} min after the OTP{form.waitingAddsDriveTime ? ' (plus drive time)' : ''}: <span className='font-semibold text-[#f0efec]'>{formatMoney(30 * (Number(form.waitingChargePerMin) || 0))}</span> extra (30 min × {formatMoney(form.waitingChargePerMin)})
            </p>
          </Card>
        </div>

        <Card title='Preview trip' subtitle='Change the sample trip to see what customers would pay'>
          <div className='flex flex-wrap items-end gap-3'>
            <Input label='Distance (km)' type='number' min='0' step='0.5' value={previewKm} onChange={e => setPreviewKm(Number(e.target.value) || 0)} className='w-36' />
            <Input label='Duration (min)' type='number' min='0' step='1' value={previewMin} onChange={e => setPreviewMin(Number(e.target.value) || 0)} className='w-36' />
            <div className='flex-1'></div>
            {isDirty && <Button variant='ghost' onClick={() => setForm(data)}>Discard changes</Button>}
            <Button type='submit' variant='primary' icon='ri-save-line' disabled={!isDirty || isSaving}>{isSaving ? 'Saving…' : 'Save fares'}</Button>
          </div>
        </Card>
      </form>
    </div>
  )
}

export default FareSettings
