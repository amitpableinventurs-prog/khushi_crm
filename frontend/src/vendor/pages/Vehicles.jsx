import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import vendorApi, { errorMessage, useVendorData } from '../api'
import { formatCapacity, formatDate, formatName, VEHICLE_LABELS, VEHICLES } from '../../admin/format'
import { VEHICLE_BY_KEY } from '../../vehicles'
import { Button, Card, ErrorBanner, Input, Modal, PageHeader, PersonCell, Select, Spinner, StatTile, StatusBadge, SuccessBanner, Table, Td } from '../../admin/ui'

const EMPTY = { color: '', plate: '', capacity: String(VEHICLES[ 0 ].capacityKg), vehicleType: VEHICLES[ 0 ].key }

// Add (vehicle = null) or edit a fleet vehicle
const VehicleForm = ({ vehicle, onClose, onSaved }) => {
  const [ form, setForm ] = useState(vehicle
    ? { color: vehicle.color, plate: vehicle.plate, capacity: String(vehicle.capacity), vehicleType: vehicle.vehicleType }
    : EMPTY)
  const [ error, setError ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  const set = (key) => (e) => setForm({ ...form, [ key ]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setIsSaving(true)
    setError('')
    try {
      const body = { ...form, capacity: Number(form.capacity) }
      const response = vehicle
        ? await vendorApi.put(`/vehicles/${vehicle._id}`, body)
        : await vendorApi.post('/vehicles', body)
      onSaved(response.data.vehicles, vehicle ? `${body.plate.toUpperCase()} saved.` : `${body.plate.toUpperCase()} added to your fleet.`)
    } catch (err) {
      setError(errorMessage(err, 'Could not save the vehicle.'))
      setIsSaving(false)
    }
  }

  return (
    <Modal
      title={vehicle ? `Edit ${vehicle.plate}` : 'Add a vehicle'}
      onClose={onClose}
      footer={(
        <>
          <Button variant='ghost' onClick={onClose}>Cancel</Button>
          <Button variant='primary' type='submit' form='vehicle-form' disabled={isSaving}>{isSaving ? 'Saving…' : vehicle ? 'Save' : 'Add vehicle'}</Button>
        </>
      )}
    >
      <ErrorBanner>{error}</ErrorBanner>
      <form id='vehicle-form' onSubmit={save} className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
        <Select
          label='Vehicle type'
          className='sm:col-span-2'
          value={form.vehicleType}
          onChange={e => setForm({ ...form, vehicleType: e.target.value, capacity: String(VEHICLE_BY_KEY[ e.target.value ]?.capacityKg || form.capacity) })}
          options={VEHICLES.map(v => ({ value: v.key, label: `${v.label} (up to ${formatCapacity(v.capacityKg)})` }))}
        />
        <Input label='Number plate' required minLength={3} maxLength={20} placeholder='DL 1L AB 1234' value={form.plate} onChange={set('plate')} className='uppercase' />
        <Input label='Color' required minLength={3} maxLength={50} placeholder='White' value={form.color} onChange={set('color')} />
        <Input label='Load capacity (kg)' type='number' required min={1} max={50000} value={form.capacity} onChange={set('capacity')} className='sm:col-span-2' />
        {vehicle?.driver && <p className='sm:col-span-2 text-xs text-[#898781]'>{formatName(vehicle.driver.fullname)} drives this vehicle; their driver app is updated too.</p>}
      </form>
    </Modal>
  )
}

const Vehicles = () => {
  const navigate = useNavigate()
  const { data, setData, error } = useVendorData('/vehicles')
  const [ editing, setEditing ] = useState(null) // null | 'new' | vehicle
  const [ deleting, setDeleting ] = useState(null)
  const [ actionError, setActionError ] = useState('')
  const [ notice, setNotice ] = useState('')

  const saved = (vehicles, message) => {
    setData({ vehicles })
    setEditing(null)
    setNotice(message)
  }

  const remove = async () => {
    setActionError('')
    try {
      const response = await vendorApi.delete(`/vehicles/${deleting._id}`)
      setData(response.data)
      setNotice(`${deleting.plate} removed from your fleet.`)
      setDeleting(null)
    } catch (err) {
      setActionError(errorMessage(err, 'Could not remove the vehicle.'))
    }
  }

  const vehicles = data?.vehicles || []
  const byType = VEHICLES.map(v => ({ ...v, count: vehicles.filter(x => x.vehicleType === v.key).length })).filter(v => v.count)

  return (
    <div>
      <PageHeader
        title='Vehicles'
        subtitle='Vehicles you own. Give each one to a driver from the Drivers page.'
        actions={<Button variant='primary' icon='ri-add-line' onClick={() => { setNotice(''); setEditing('new') }}>Add vehicle</Button>}
      />
      <SuccessBanner>{notice}</SuccessBanner>
      <ErrorBanner>{error}</ErrorBanner>

      {data && (
        <div className='grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4'>
          <StatTile label='Vehicles' value={vehicles.length} icon='ri-truck-line' hint={byType.map(v => `${v.count} ${v.label}`).join(' · ') || 'None added yet'} />
          <StatTile label='With a driver' value={vehicles.filter(v => v.driver).length} icon='ri-steering-2-line' />
          <StatTile label='Without a driver' value={vehicles.filter(v => !v.driver).length} icon='ri-parking-box-line' hint='Earning nothing right now' />
          <StatTile label='Total load capacity' value={formatCapacity(vehicles.reduce((sum, v) => sum + (v.capacity || 0), 0))} icon='ri-scales-3-line' />
        </div>
      )}

      <Card padded={false}>
        {!data ? <Spinner /> : (
          <Table
            columns={[ 'Vehicle', 'Type', 'Color', 'Load capacity', 'Driver', 'Added', '' ]}
            items={vehicles}
            empty='No vehicles yet. Add the vehicles you own, then add drivers for them.'
            minWidth={860}
            renderCells={v => (
              <>
                <Td className='font-semibold font-mono tracking-wide'>{v.plate}</Td>
                <Td>{VEHICLE_LABELS[ v.vehicleType ]}</Td>
                <Td className='capitalize text-[#c3c2b7]'>{v.color}</Td>
                <Td className='tabular-nums'>{formatCapacity(v.capacity)}</Td>
                <Td>
                  {v.driver ? (
                    <div className='flex items-center gap-2'>
                      <PersonCell name={formatName(v.driver.fullname)} sub={v.driver.phone} to={`/vendor/drivers/${v.driver._id}`} />
                      <StatusBadge status={v.driver.isBlocked ? 'blocked' : v.driver.status} />
                    </div>
                  ) : (
                    <button type='button' onClick={() => navigate('/vendor/drivers')} className='text-sm text-yellow-300 hover:underline'>No driver — add one</button>
                  )}
                </Td>
                <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDate(v.createdAt)}</Td>
                <Td className='whitespace-nowrap text-right'>
                  <Button variant='ghost' icon='ri-edit-line' aria-label={`Edit ${v.plate}`} onClick={() => { setNotice(''); setEditing(v) }} />
                  <Button variant='ghost' icon='ri-delete-bin-line' aria-label={`Remove ${v.plate}`} disabled={Boolean(v.driver)} title={v.driver ? 'Give the driver another vehicle first' : 'Remove'} onClick={() => { setActionError(''); setDeleting(v) }} />
                </Td>
              </>
            )}
          />
        )}
      </Card>

      {editing && <VehicleForm vehicle={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={saved} />}
      {deleting && (
        <Modal
          title={`Remove ${deleting.plate}?`}
          onClose={() => setDeleting(null)}
          footer={(
            <>
              <Button variant='ghost' onClick={() => setDeleting(null)}>Cancel</Button>
              <Button variant='danger' onClick={remove}>Remove vehicle</Button>
            </>
          )}
        >
          <ErrorBanner>{actionError}</ErrorBanner>
          <p className='text-sm text-[#c3c2b7]'>The vehicle is taken off your fleet list. Past orders are not affected.</p>
        </Modal>
      )}
    </div>
  )
}

export default Vehicles
