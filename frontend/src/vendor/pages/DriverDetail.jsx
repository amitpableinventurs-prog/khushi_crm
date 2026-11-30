import React, { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import vendorApi, { errorMessage, useVendorData } from '../api'
import { ChartTableToggle, ColumnChart } from '../../admin/charts'
import { formatCapacity, formatDate, formatDateTime, formatDayShort, formatMoney, formatName, plural, timeAgo, VEHICLE_LABELS } from '../../admin/format'
import { Button, Card, DetailList, ErrorBanner, Modal, PageHeader, PaymentBadge, RouteCell, Select, Spinner, StatTile, StatusBadge, SuccessBanner, Table, Td } from '../../admin/ui'
import { deliveries, LocationLink, orderNumber, WaitingNote } from '../shared'

const KYC_TEXT = {
  verified: 'Approved — can take orders',
  rejected: 'Rejected — the driver must upload new documents',
  pending: 'Waiting for admin review',
}

const ChangeVehicle = ({ driver, onClose, onSaved }) => {
  const { data } = useVendorData('/vehicles')
  const [ vehicleId, setVehicleId ] = useState('')
  const [ error, setError ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  // free vehicles plus the one this driver has now
  const choices = (data?.vehicles || []).filter(v => !v.driver || v.driver._id === driver._id)
  const current = choices.find(v => v.driver?._id === driver._id)
  const selected = vehicleId || current?._id || choices[ 0 ]?._id || ''

  const save = async () => {
    setIsSaving(true)
    setError('')
    try {
      const response = await vendorApi.patch(`/drivers/${driver._id}/vehicle`, { vehicleId: selected })
      onSaved(response.data)
    } catch (err) {
      setError(errorMessage(err, 'Could not change the vehicle.'))
      setIsSaving(false)
    }
  }

  return (
    <Modal
      title={`Vehicle for ${formatName(driver.fullname)}`}
      onClose={onClose}
      footer={(
        <>
          <Button variant='ghost' onClick={onClose}>Cancel</Button>
          <Button variant='primary' onClick={save} disabled={isSaving || !selected || selected === current?._id}>{isSaving ? 'Saving…' : 'Give this vehicle'}</Button>
        </>
      )}
    >
      <ErrorBanner>{error}</ErrorBanner>
      {!data ? <Spinner /> : choices.length ? (
        <>
          <Select
            label='Fleet vehicle'
            value={selected}
            onChange={e => setVehicleId(e.target.value)}
            options={choices.map(v => ({ value: v._id, label: `${v.plate} · ${VEHICLE_LABELS[ v.vehicleType ]} · ${formatCapacity(v.capacity)}${v._id === current?._id ? ' (current)' : ''}` }))}
          />
          <p className='text-xs text-[#898781] mt-3'>Only vehicles without a driver are listed. The driver gets order requests for the new vehicle type straight away.</p>
        </>
      ) : <p className='text-sm text-[#c3c2b7]'>All your vehicles have a driver. Add a vehicle on the Vehicles page first.</p>}
    </Modal>
  )
}

const RemoveDriver = ({ driver, onClose, onRemoved }) => {
  const [ error, setError ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  const remove = async () => {
    setIsSaving(true)
    setError('')
    try {
      await vendorApi.delete(`/drivers/${driver._id}`)
      onRemoved()
    } catch (err) {
      setError(errorMessage(err, 'Could not remove the driver.'))
      setIsSaving(false)
    }
  }
  return (
    <Modal
      title={`Remove ${formatName(driver.fullname)} from your fleet?`}
      onClose={onClose}
      footer={(
        <>
          <Button variant='ghost' onClick={onClose}>Cancel</Button>
          <Button variant='danger' onClick={remove} disabled={isSaving}>{isSaving ? 'Removing…' : 'Remove from fleet'}</Button>
        </>
      )}
    >
      <ErrorBanner>{error}</ErrorBanner>
      <p className='text-sm text-[#c3c2b7]'>Their vehicle becomes free for another driver and new orders they take no longer count for your fleet. Orders they already did stay in your history. Their driver account is not deleted.</p>
    </Modal>
  )
}

const DriverDetail = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, setData, error } = useVendorData(`/drivers/${id}`, null, { refreshMs: 30000 })
  const [ modal, setModal ] = useState(null)
  const [ notice, setNotice ] = useState('')

  if (!data) return <><PageHeader title='Driver' back={{ to: '/vendor/drivers', label: 'Drivers' }} /><ErrorBanner>{error}</ErrorBanner>{!error && <Spinner />}</>

  const { stats, last14Days, activeOrder } = data
  const daily = last14Days.daily.map(d => ({ ...d, key: d.date, label: formatDayShort(d.date) }))

  return (
    <div>
      <PageHeader
        title={formatName(data.fullname)}
        subtitle={[ data.phone, data.email ].filter(Boolean).join(' · ')}
        back={{ to: '/vendor/drivers', label: 'Drivers' }}
        actions={(
          <>
            <StatusBadge status={data.presence} />
            {data.phone && <a href={`tel:${data.phone.replace(/\s/g, '')}`} className='inline-flex items-center gap-2 h-9 px-3.5 rounded-xl text-sm font-semibold bg-white/10 hover:bg-white/20'><i className='ri-phone-line'></i> Call</a>}
            <Button icon='ri-truck-line' onClick={() => { setNotice(''); setModal('vehicle') }}>Change vehicle</Button>
            <Button variant='danger' icon='ri-user-unfollow-line' onClick={() => setModal('remove')}>Remove</Button>
          </>
        )}
      />
      <SuccessBanner>{notice}</SuccessBanner>
      <ErrorBanner>{error}</ErrorBanner>

      {data.kyc?.status !== 'verified' && (
        <p role='status' className='flex items-start gap-2 bg-yellow-500/10 border border-yellow-500/30 text-yellow-100 text-sm rounded-xl px-4 py-3 mb-4'>
          <i className='ri-shield-user-line mt-0.5'></i>
          <span>
            {data.kyc?.status === 'rejected'
              ? <>KYC was rejected{data.kyc.reviewNote ? `: “${data.kyc.reviewNote}”` : ''}. The driver must upload new documents in the driver app before taking orders.</>
              : data.kyc?.documentsSubmitted
                ? 'KYC documents are waiting for admin review. The driver can take orders once they are approved.'
                : 'KYC documents are not uploaded yet. The driver uploads them after signing in to the driver app.'}
          </span>
        </p>
      )}

      <div className='grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-4'>
        <StatTile label='Total earnings' value={formatMoney(stats.totalEarning)} hint={`In your fleet · fee ${formatMoney(stats.totalCommission)}`} icon='ri-wallet-3-line' />
        <StatTile label="Today's earnings" value={formatMoney(stats.todayEarning)} hint={`${deliveries(stats.todayRides)} today`} icon='ri-money-rupee-circle-line' />
        <StatTile label='Last 14 days' value={formatMoney(last14Days.summary.earning)} hint={deliveries(last14Days.summary.orders)} icon='ri-calendar-line' />
        <StatTile label='Deliveries' value={stats.completedRides} hint={`${stats.cancelledRides} cancelled of ${stats.totalRides}`} icon='ri-checkbox-circle-line' />
        <StatTile label='Average fare' value={formatMoney(stats.completedRides ? stats.totalFare / stats.completedRides : 0)} icon='ri-price-tag-3-line' />
        <StatTile
          label='Customer rating'
          icon='ri-star-line'
          value={data.rating?.count ? `★ ${Number(data.rating.average).toFixed(1)}` : 'No ratings'}
          hint={data.rating?.count ? `from ${plural(data.rating.count, 'rating')}` : 'Customers rate after delivery'}
        />
      </div>

      {activeOrder && (
        <Card title='On a delivery now' subtitle={`${orderNumber(activeOrder._id)} · booked ${timeAgo(activeOrder.createdAt)}`} className='mb-4'>
          <div className='grid grid-cols-1 md:grid-cols-[2fr_1fr_1fr] gap-4 items-start'>
            <RouteCell pickup={activeOrder.pickup} destination={activeOrder.destination} />
            <div className='text-sm'>
              <StatusBadge status={activeOrder.status} />
              <p className='text-[#c3c2b7] mt-1'>{activeOrder.goodsType}{activeOrder.goodsWeight ? ` · ${activeOrder.goodsWeight} kg` : ''}</p>
            </div>
            <div className='text-sm'>
              <p className='font-semibold tabular-nums'>{formatMoney(activeOrder.fare)}</p>
              <p className='text-xs text-[#898781]'>{activeOrder.startedAt ? `Loaded ${timeAgo(activeOrder.startedAt)}` : 'Going to pickup'}</p>
            </div>
          </div>
        </Card>
      )}

      <div className='grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4'>
        <Card title='Driver'>
          <DetailList items={[
            [ 'Name', formatName(data.fullname) ],
            [ 'Mobile', data.phone || 'Not added' ],
            [ 'Email (login)', data.email ],
            [ 'KYC', KYC_TEXT[ data.kyc?.status || 'pending' ] ],
            [ 'In your fleet since', formatDate(data.vendorJoinedAt) ],
            [ 'On Khushi Transport since', formatDate(data.createdAt) ],
            [ 'Last order', stats.lastRideAt ? formatDateTime(stats.lastRideAt) : 'No orders yet' ],
            [ 'Account', data.isBlocked ? 'Blocked by admin' : 'Active' ],
          ]} />
        </Card>
        <Card title='Vehicle' actions={<button onClick={() => setModal('vehicle')} className='text-sm text-[#c3c2b7] hover:text-white'>Change →</button>}>
          <DetailList items={[
            [ 'Type', VEHICLE_LABELS[ data.vehicle?.vehicleType ] ],
            [ 'Number plate', data.vehicle?.plate ],
            [ 'Color', data.vehicle?.color ],
            [ 'Load capacity', formatCapacity(data.vehicle?.capacity) ],
            [ 'Last location', <LocationLink key='loc' location={data.location} /> ],
            [ 'Last seen', timeAgo(data.updatedAt) ],
          ]} />
        </Card>
        <Card title='Earnings, last 14 days' subtitle="Driver's share after the platform fee">
          <ChartTableToggle
            chart={<ColumnChart data={daily.map(d => ({ ...d, value: d.earning }))} formatValue={formatMoney} height={190} ariaLabel='Earnings per day' />}
            columns={[ 'Date', 'Deliveries', 'Earnings' ]}
            rows={daily.map(d => [ d.label, d.orders, formatMoney(d.earning) ])}
          />
        </Card>
      </div>

      <Card title='Recent orders' subtitle='Last 20 orders this driver did for your fleet' padded={false}
        actions={<button onClick={() => navigate(`/vendor/orders?captain=${data._id}`)} className='text-sm text-[#c3c2b7] hover:text-white'>All orders →</button>}>
        <Table
          columns={[ 'Requested', 'Route', 'Customer', 'Fare', 'Earning', 'Payment', 'Status', 'Rating' ]}
          items={data.recentOrders}
          empty='This driver has not done any orders for your fleet yet.'
          minWidth={940}
          renderCells={r => (
            <>
              <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDateTime(r.createdAt)}<p className='font-mono text-xs text-[#898781]'>{orderNumber(r._id)}</p></Td>
              <Td><RouteCell pickup={r.pickup} destination={r.destination} /></Td>
              <Td className='capitalize'>{r.user?.fullname?.firstname || '—'}</Td>
              <Td className='font-medium tabular-nums whitespace-nowrap'>{formatMoney(r.fare)}<WaitingNote order={r} /></Td>
              <Td className='tabular-nums whitespace-nowrap text-emerald-200'>{r.status === 'completed' ? formatMoney(r.driverEarning ?? r.fare) : '—'}</Td>
              <Td><PaymentBadge ride={r} /></Td>
              <Td><StatusBadge status={r.status} /></Td>
              <Td className='whitespace-nowrap'>{r.rating?.stars ? <span title={r.rating.comment || ''}><i className='ri-star-fill text-yellow-400'></i> {r.rating.stars}</span> : <span className='text-[#898781]'>—</span>}</Td>
            </>
          )}
        />
      </Card>

      {modal === 'vehicle' && (
        <ChangeVehicle
          driver={data}
          onClose={() => setModal(null)}
          onSaved={(updated) => { setModal(null); setData(updated); setNotice(`${formatName(updated.fullname)} now drives ${updated.vehicle?.plate}.`) }}
        />
      )}
      {modal === 'remove' && (
        <RemoveDriver driver={data} onClose={() => setModal(null)} onRemoved={() => navigate('/vendor/drivers', { replace: true })} />
      )}
    </div>
  )
}

export default DriverDetail
