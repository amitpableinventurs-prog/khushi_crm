import React, { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import adminApi, { errorMessage, useAdminData } from '../api'
import AccountActions from '../AccountActions'
import { ChartTableToggle, ColumnChart } from '../charts'
import { formatCapacity, formatDate, formatDateTime, formatDayShort, formatMoney, formatName, plural, VEHICLE_LABELS } from '../format'
import { Button, Card, DetailList, ErrorBanner, Input, Modal, PageHeader, PersonCell, RouteCell, Spinner, StatTile, StatusBadge, SuccessBanner, Table, Td } from '../ui'

const EditVendor = ({ vendor, onClose, onSaved }) => {
  const [ form, setForm ] = useState({
    businessName: vendor.businessName || '',
    firstname: vendor.fullname?.firstname || '',
    lastname: vendor.fullname?.lastname || '',
    email: vendor.email || '',
    phone: vendor.phone || '',
    address: vendor.address || '',
    city: vendor.city || '',
    gstin: vendor.gstin || '',
  })
  const [ error, setError ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  const set = (key) => (e) => setForm({ ...form, [ key ]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setIsSaving(true)
    setError('')
    try {
      const { firstname, lastname, ...rest } = form
      const response = await adminApi.patch(`/vendors/${vendor._id}`, { ...rest, fullname: { firstname, lastname } })
      onSaved(response.data)
    } catch (err) {
      setError(errorMessage(err))
      setIsSaving(false)
    }
  }

  return (
    <Modal
      title='Edit fleet owner'
      onClose={onClose}
      footer={(
        <>
          <Button variant='ghost' onClick={onClose}>Cancel</Button>
          <Button variant='primary' type='submit' form='edit-vendor' disabled={isSaving}>{isSaving ? 'Saving…' : 'Save changes'}</Button>
        </>
      )}
    >
      <ErrorBanner>{error}</ErrorBanner>
      <form id='edit-vendor' onSubmit={save} className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
        <Input label='Business name' required minLength={2} value={form.businessName} onChange={set('businessName')} className='sm:col-span-2' />
        <Input label='Owner first name' required minLength={3} value={form.firstname} onChange={set('firstname')} />
        <Input label='Owner last name' value={form.lastname} onChange={set('lastname')} />
        <Input label='Email' type='email' required value={form.email} onChange={set('email')} />
        <Input label='Phone' type='tel' required value={form.phone} onChange={set('phone')} />
        <Input label='Address' value={form.address} onChange={set('address')} className='sm:col-span-2' />
        <Input label='City' value={form.city} onChange={set('city')} />
        <Input label='GSTIN' value={form.gstin} onChange={set('gstin')} className='uppercase' />
      </form>
    </Modal>
  )
}

const VendorDetail = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, setData, error } = useAdminData(`/vendors/${id}`)
  const [ editing, setEditing ] = useState(false)
  const [ notice, setNotice ] = useState('')

  if (!data) return <><PageHeader title='Fleet owner' back={{ to: '/admin/fleet-owners', label: 'Fleet owners' }} /><ErrorBanner>{error}</ErrorBanner>{!error && <Spinner />}</>

  const { stats, last30Days } = data
  const merge = (updated, message) => { setData({ ...data, ...updated }); setNotice(message) }
  const daily = last30Days.daily.map(d => ({ ...d, key: d.date, label: formatDayShort(d.date) }))
  const online = data.drivers.filter(d => [ 'active', 'busy' ].includes(d.presence)).length

  return (
    <div>
      <PageHeader
        title={data.businessName}
        subtitle={`${formatName(data.fullname)} · ${data.email}`}
        back={{ to: '/admin/fleet-owners', label: 'Fleet owners' }}
        actions={(
          <>
            {data.isBlocked && <StatusBadge status='blocked' />}
            <Button icon='ri-edit-line' onClick={() => setEditing(true)}>Edit</Button>
            <AccountActions kind='vendors' noun='Fleet owner' person={data} onChange={merge} listPath='/admin/fleet-owners' />
          </>
        )}
      />
      <SuccessBanner>{notice}</SuccessBanner>

      <div className='grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4'>
        <StatTile label='Fleet earnings' value={formatMoney(stats.totalEarning)} hint={`${plural(stats.completedRides, 'completed order')} · ${formatMoney(stats.totalCommission)} commission`} />
        <StatTile label="Today's earnings" value={formatMoney(stats.todayEarning)} hint={`${plural(stats.todayRides, 'order')} today`} />
        <StatTile label='Last 30 days' value={formatMoney(last30Days.summary.earning)} hint={`Fares ${formatMoney(last30Days.summary.fare)}`} />
        <StatTile label='Drivers' value={data.drivers.length} hint={`${online} online now`} icon='ri-steering-2-line' />
        <StatTile label='Vehicles' value={data.vehicles.length} hint={`${data.vehicles.filter(v => !v.driver).length} without a driver`} icon='ri-truck-line' />
      </div>

      <div className='grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4'>
        <Card title='Business'>
          <DetailList items={[
            [ 'Business name', data.businessName ],
            [ 'Owner', formatName(data.fullname) ],
            [ 'Phone', data.phone ],
            [ 'Email', data.email ],
            [ 'Address', data.address || 'Not added' ],
            [ 'City', data.city || 'Not added' ],
            [ 'GSTIN', data.gstin || 'Not added' ],
            [ 'Fleet code', <span key='code' className='font-mono tracking-wider'>{data.fleetCode || '—'}</span> ],
            [ 'Joined', formatDate(data.createdAt) ],
            [ 'Account', data.isBlocked ? 'Blocked' : 'Allowed' ],
          ]} />
        </Card>
        <Card title='Fleet earnings per day' subtitle="Drivers' share of completed orders, last 30 days">
          <ChartTableToggle
            chart={<ColumnChart data={daily.map(d => ({ ...d, value: d.earning }))} formatValue={formatMoney} ariaLabel='Fleet earnings per day' />}
            columns={[ 'Date', 'Orders', 'Earnings' ]}
            rows={daily.map(d => [ d.label, d.orders, formatMoney(d.earning) ])}
          />
        </Card>
      </div>

      <Card title='Drivers' subtitle='Orders and earnings count only while they work for this fleet' padded={false} className='mb-4'
        actions={<button onClick={() => navigate(`/admin/captains?vendor=${data._id}`)} className='text-sm text-[#c3c2b7] hover:text-white'>In drivers list →</button>}>
        <Table
          columns={[ 'Driver', 'Vehicle', 'Status', 'KYC', 'Completed', 'Earnings', 'In fleet since' ]}
          items={data.drivers}
          empty='No drivers in this fleet yet.'
          onRowClick={d => navigate(`/admin/captains/${d._id}`)}
          renderCells={d => (
            <>
              <Td><PersonCell name={formatName(d.fullname)} sub={d.phone || d.email} /></Td>
              <Td><p>{d.vehicle?.plate}</p><p className='text-xs text-[#898781]'>{VEHICLE_LABELS[ d.vehicle?.vehicleType ]}</p></Td>
              <Td><StatusBadge status={d.presence} /></Td>
              <Td><StatusBadge status={d.kyc?.status || 'pending'} /></Td>
              <Td className='tabular-nums'>{d.stats.completedRides}</Td>
              <Td className='tabular-nums font-medium'>{formatMoney(d.stats.totalEarning)}</Td>
              <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDate(d.vendorJoinedAt)}</Td>
            </>
          )}
        />
      </Card>

      <Card title='Vehicles' padded={false} className='mb-4'>
        <Table
          columns={[ 'Number plate', 'Type', 'Color', 'Load capacity', 'Driver', 'Added' ]}
          items={data.vehicles}
          empty='No vehicles added yet.'
          renderCells={v => (
            <>
              <Td className='font-mono font-semibold'>{v.plate}</Td>
              <Td>{VEHICLE_LABELS[ v.vehicleType ]}</Td>
              <Td className='capitalize text-[#c3c2b7]'>{v.color}</Td>
              <Td className='tabular-nums'>{formatCapacity(v.capacity)}</Td>
              <Td>{v.driver ? <PersonCell name={formatName(v.driver.fullname)} sub={v.driver.phone} to={`/admin/captains/${v.driver._id}`} /> : <span className='text-[#898781]'>No driver</span>}</Td>
              <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDate(v.createdAt)}</Td>
            </>
          )}
        />
      </Card>

      <Card title='Recent orders' subtitle='Last 20 orders taken by this fleet' padded={false}>
        <Table
          columns={[ 'Requested', 'Customer', 'Driver', 'Route', 'Fare', 'Status' ]}
          items={data.recentRides}
          empty='This fleet has not taken any orders yet.'
          onRowClick={r => navigate(`/admin/rides/${r._id}`)}
          renderCells={r => (
            <>
              <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDateTime(r.createdAt)}</Td>
              <Td>{formatName(r.user?.fullname)}</Td>
              <Td>{r.captain ? <PersonCell name={formatName(r.captain.fullname)} sub={r.captain.vehicle?.plate} /> : '—'}</Td>
              <Td><RouteCell pickup={r.pickup} destination={r.destination} /></Td>
              <Td className='font-medium tabular-nums'>{formatMoney(r.fare)}</Td>
              <Td><StatusBadge status={r.status} /></Td>
            </>
          )}
        />
      </Card>

      {editing && <EditVendor vendor={data} onClose={() => setEditing(false)} onSaved={(v) => { setEditing(false); merge(v, 'Fleet owner details saved.') }} />}
    </div>
  )
}

export default VendorDetail
