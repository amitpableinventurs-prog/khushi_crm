import React, { useContext, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import vendorApi, { errorMessage, useVendorData } from '../api'
import { VendorDataContext } from '../../pages/VendorProtectWrapper'
import { formatCapacity, formatDate, formatMoney, formatName, VEHICLE_LABELS } from '../../admin/format'
import { Button, Card, ErrorBanner, Input, Modal, PageHeader, PersonCell, Select, Spinner, StatusBadge, SuccessBanner, Table, Td } from '../../admin/ui'
import { FleetCode, RatingText } from '../shared'

const FILE_TYPES = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'
const fileClass = 'block w-full text-sm text-[#c3c2b7] file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-white'

// The owner creates the driver's login and gives them one of the free fleet vehicles
export const AddDriver = ({ freeVehicles, onClose, onAdded }) => {
  const [ form, setForm ] = useState({ firstname: '', lastname: '', email: '', phone: '', password: '', vehicleId: freeVehicles[ 0 ]?._id || '' })
  const [ license, setLicense ] = useState(null)
  const [ identity, setIdentity ] = useState(null)
  const [ error, setError ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  const set = (key) => (e) => setForm({ ...form, [ key ]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setError('')
    if (Boolean(license) !== Boolean(identity)) {
      setError('Upload both KYC documents, or leave both empty for the driver to upload later.')
      return
    }
    setIsSaving(true)
    try {
      const body = new FormData()
      body.append('fullname[firstname]', form.firstname.trim())
      body.append('fullname[lastname]', form.lastname.trim())
      body.append('email', form.email.trim())
      body.append('phone', form.phone.trim())
      body.append('password', form.password)
      body.append('vehicleId', form.vehicleId)
      if (license) body.append('license', license)
      if (identity) body.append('identity', identity)
      const response = await vendorApi.post('/drivers', body)
      onAdded(response.data.driver)
    } catch (err) {
      setError(errorMessage(err, 'Could not add the driver.'))
      setIsSaving(false)
    }
  }

  return (
    <Modal
      title='Add a driver'
      onClose={onClose}
      footer={(
        <>
          <Button variant='ghost' onClick={onClose}>Cancel</Button>
          <Button variant='primary' type='submit' form='add-driver' disabled={isSaving || !freeVehicles.length}>{isSaving ? 'Adding…' : 'Add driver'}</Button>
        </>
      )}
    >
      <ErrorBanner>{error}</ErrorBanner>
      {!freeVehicles.length ? (
        <p className='text-sm text-[#c3c2b7]'>
          Every vehicle in your fleet already has a driver. <Link to='/vendor/vehicles' className='text-yellow-300 hover:underline'>Add a vehicle</Link> first, then add the driver.
        </p>
      ) : (
        <form id='add-driver' onSubmit={save} className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
          <Input label='First name' required minLength={3} value={form.firstname} onChange={set('firstname')} />
          <Input label='Last name' minLength={3} value={form.lastname} onChange={set('lastname')} />
          <Input label='Mobile number' type='tel' required minLength={10} maxLength={16} placeholder='+91 98765 43210' value={form.phone} onChange={set('phone')} />
          <Input label='Email (driver signs in with it)' type='email' required value={form.email} onChange={set('email')} />
          <Input label='Password for the driver' type='text' required minLength={8} autoComplete='new-password' placeholder='At least 8 characters' value={form.password} onChange={set('password')} className='sm:col-span-2' />
          <Select
            label='Vehicle'
            className='sm:col-span-2'
            value={form.vehicleId}
            onChange={set('vehicleId')}
            options={freeVehicles.map(v => ({ value: v._id, label: `${v.plate} · ${VEHICLE_LABELS[ v.vehicleType ]} · ${formatCapacity(v.capacity)}` }))}
          />
          <div className='sm:col-span-2 border-t border-white/10 pt-3'>
            <p className='text-xs font-medium text-[#c3c2b7]'>KYC documents <span className='text-[#898781]'>(optional — the driver can upload them after signing in)</span></p>
            <div className='grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2'>
              <label className='text-xs text-[#898781] space-y-1'>Driving licence<input type='file' accept={FILE_TYPES} onChange={e => setLicense(e.target.files?.[ 0 ] || null)} className={fileClass} /></label>
              <label className='text-xs text-[#898781] space-y-1'>Government ID<input type='file' accept={FILE_TYPES} onChange={e => setIdentity(e.target.files?.[ 0 ] || null)} className={fileClass} /></label>
            </div>
            <p className='text-xs text-[#898781] mt-2'>The driver can take orders once an admin approves the KYC.</p>
          </div>
        </form>
      )}
    </Modal>
  )
}

const PRESENCE = [ { value: '', label: 'All drivers' }, { value: 'active', label: 'Online' }, { value: 'busy', label: 'On a delivery' }, { value: 'inactive', label: 'Offline' }, { value: 'blocked', label: 'Blocked' } ]

const Drivers = () => {
  const navigate = useNavigate()
  const { vendor } = useContext(VendorDataContext)
  const { data, error, isLoading, reload } = useVendorData('/drivers', null, { refreshMs: 30000 })
  const { data: vehicleData, reload: reloadVehicles } = useVendorData('/vehicles')
  const [ search, setSearch ] = useState('')
  const [ presence, setPresence ] = useState('')
  const [ adding, setAdding ] = useState(false)
  const [ notice, setNotice ] = useState('')

  const items = useMemo(() => {
    const text = search.trim().toLowerCase()
    return (data?.items || []).filter(d =>
      (!presence || d.presence === presence) &&
      (!text || [ formatName(d.fullname), d.phone, d.email, d.vehicle?.plate ].some(v => String(v || '').toLowerCase().includes(text))))
  }, [ data, search, presence ])

  const freeVehicles = (vehicleData?.vehicles || []).filter(v => !v.driver)

  return (
    <div>
      <PageHeader
        title='Drivers'
        subtitle='Drivers working for your fleet, with their orders and earnings in your fleet'
        actions={<Button variant='primary' icon='ri-user-add-line' onClick={() => { setNotice(''); setAdding(true) }}>Add driver</Button>}
      />
      <SuccessBanner>{notice}</SuccessBanner>
      <ErrorBanner>{error}</ErrorBanner>

      <div className='flex flex-wrap items-center justify-between gap-3 mb-4 rounded-2xl border border-yellow-400/20 bg-yellow-400/5 px-4 py-3'>
        <p className='text-sm text-[#c3c2b7]'><i className='ri-team-line text-yellow-300'></i> Driver already on Khushi Transport? Ask them to enter your fleet code in the driver app (Profile → Fleet).</p>
        <FleetCode code={vendor.fleetCode} />
      </div>

      <div className='grid grid-cols-1 sm:grid-cols-[2fr_1fr] gap-3 mb-4'>
        <Input label='Search' type='search' placeholder='Name, phone, email or number plate' value={search} onChange={e => setSearch(e.target.value)} />
        <Select label='Status' value={presence} onChange={e => setPresence(e.target.value)} options={PRESENCE} />
      </div>

      <Card padded={false} className={isLoading && data ? 'opacity-80 transition-opacity' : ''}>
        {!data ? <Spinner /> : (
          <Table
            columns={[ 'Driver', 'Vehicle', 'Status', 'KYC', 'Rating', 'Deliveries', 'Earnings', 'Today', 'In fleet since' ]}
            items={items}
            empty={data.items.length ? 'No drivers match.' : 'No drivers yet. Add one, or share your fleet code.'}
            onRowClick={d => navigate(`/vendor/drivers/${d._id}`)}
            minWidth={1050}
            renderCells={d => (
              <>
                <Td><PersonCell name={formatName(d.fullname)} sub={d.phone || d.email} /></Td>
                <Td>
                  <p>{d.vehicle?.plate}</p>
                  <p className='text-xs text-[#898781]'>{VEHICLE_LABELS[ d.vehicle?.vehicleType ]} · {formatCapacity(d.vehicle?.capacity)}</p>
                </Td>
                <Td><StatusBadge status={d.presence} /></Td>
                <Td><StatusBadge status={d.kyc?.status || 'pending'} /></Td>
                <Td><RatingText rating={d.rating} /></Td>
                <Td className='tabular-nums'>{d.stats.completedRides}</Td>
                <Td className='font-medium tabular-nums'>{formatMoney(d.stats.totalEarning)}</Td>
                <Td className='tabular-nums text-[#c3c2b7] whitespace-nowrap'>{d.stats.todayRides} · {formatMoney(d.stats.todayEarning)}</Td>
                <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDate(d.vendorJoinedAt)}</Td>
              </>
            )}
          />
        )}
      </Card>

      {adding && (
        <AddDriver
          freeVehicles={freeVehicles}
          onClose={() => setAdding(false)}
          onAdded={(driver) => {
            setAdding(false)
            setNotice(`${formatName(driver.fullname)} added. Share the email and password with them so they can sign in on the driver app.`)
            reload()
            reloadVehicles()
          }}
        />
      )}
    </div>
  )
}

export default Drivers
