import React, { useContext, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useVendorData } from '../api'
import { VendorDataContext } from '../../pages/VendorProtectWrapper'
import { ChartTableToggle, ColumnChart } from '../../admin/charts'
import { formatDateTime, formatDayShort, formatMoney, formatName, plural, timeAgo, VEHICLE_LABELS } from '../../admin/format'
import { Card, ErrorBanner, PageHeader, PersonCell, RouteCell, Spinner, StatTile, StatusBadge, Table, Td } from '../../admin/ui'
import { deliveries, FleetCode, PeriodToggle, WaitingNote } from '../shared'

// First steps for a fleet with no drivers yet
const GettingStarted = ({ vendor, hasVehicles }) => (
  <Card title='Set up your fleet' subtitle='Three steps and your drivers can start taking orders' className='mb-4'>
    <ol className='grid grid-cols-1 md:grid-cols-3 gap-3 text-sm'>
      <li className='rounded-xl border border-white/10 bg-white/5 p-4'>
        <p className='font-semibold'><span className='text-yellow-300'>1.</span> Add your vehicles</p>
        <p className='text-[#c3c2b7] mt-1'>Number plate, type and load capacity of each vehicle you own.</p>
        <Link to='/vendor/vehicles' className='inline-block mt-3 text-yellow-300 hover:underline'>{hasVehicles ? 'Add more vehicles →' : 'Add a vehicle →'}</Link>
      </li>
      <li className='rounded-xl border border-white/10 bg-white/5 p-4'>
        <p className='font-semibold'><span className='text-yellow-300'>2.</span> Add your drivers</p>
        <p className='text-[#c3c2b7] mt-1'>Create a login for each driver and give them a vehicle.</p>
        <Link to='/vendor/drivers' className='inline-block mt-3 text-yellow-300 hover:underline'>Add a driver →</Link>
      </li>
      <li className='rounded-xl border border-white/10 bg-white/5 p-4'>
        <p className='font-semibold'><span className='text-yellow-300'>3.</span> Or share your fleet code</p>
        <p className='text-[#c3c2b7] mt-1 mb-3'>Drivers who already use the app join your fleet with this code.</p>
        <FleetCode code={vendor.fleetCode} />
      </li>
    </ol>
  </Card>
)

const Dashboard = () => {
  const navigate = useNavigate()
  const { vendor } = useContext(VendorDataContext)
  const [ days, setDays ] = useState(7)
  const { data, error, isLoading, reload } = useVendorData('/dashboard', { days }, { refreshMs: 30000 })

  if (!data) return <><PageHeader title='Dashboard' /><ErrorBanner>{error}</ErrorBanner>{!error && <Spinner />}</>

  const { period, today, drivers, vehicles } = data
  const daily = period.daily.map(d => ({ ...d, key: d.date, label: formatDayShort(d.date) }))
  const finished = period.summary.orders + period.summary.cancelled

  return (
    <div className={isLoading ? 'opacity-80 transition-opacity' : 'transition-opacity'}>
      <PageHeader
        title={`Namaste, ${vendor.fullname?.firstname || 'there'}`}
        subtitle={`${vendor.businessName} · updates every 30 seconds`}
        actions={(
          <>
            <PeriodToggle value={days} onChange={setDays} />
            <button onClick={reload} className='h-9 w-9 rounded-xl bg-white/10 hover:bg-white/20' aria-label='Refresh'>
              <i className={`ri-refresh-line ${isLoading ? 'animate-spin inline-block' : ''}`}></i>
            </button>
          </>
        )}
      />
      <ErrorBanner>{error}</ErrorBanner>

      {drivers.total === 0 && <GettingStarted vendor={vendor} hasVehicles={vehicles.total > 0} />}

      <div className='grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-6'>
        <StatTile label="Today's earnings" value={formatMoney(today.earning)} hint={`${deliveries(today.orders)} today`} icon='ri-money-rupee-circle-line' />
        <StatTile label={`Earnings, ${days} days`} value={formatMoney(period.summary.earning)} hint={`Fares ${formatMoney(period.summary.fare)} · fee ${formatMoney(period.summary.commission)}`} icon='ri-line-chart-line' />
        <StatTile label='Drivers online' value={`${drivers.online + drivers.busy} / ${drivers.total}`} hint={`${drivers.busy} on a delivery${drivers.kycPending ? ` · ${drivers.kycPending} KYC pending` : ''}`} icon='ri-steering-2-line' />
        <StatTile label='Vehicles' value={`${vehicles.assigned} / ${vehicles.total}`} hint={vehicles.free ? `${vehicles.free} without a driver` : 'All have a driver'} icon='ri-truck-line' />
        <StatTile
          label='Completion rate'
          value={finished ? `${Math.round((period.summary.orders / finished) * 100)}%` : '—'}
          hint={`${period.summary.cancelled} cancelled in ${days} days`}
          icon='ri-checkbox-circle-line'
        />
        <StatTile
          label='Fleet rating'
          value={data.rating.count ? `★ ${data.rating.average.toFixed(1)}` : 'No ratings'}
          hint={data.rating.count ? `from ${plural(data.rating.count, 'rating')}` : 'Customers rate after delivery'}
          icon='ri-star-line'
        />
      </div>

      <div className='grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4'>
        <Card title='Fleet earnings per day' subtitle={`Drivers' share after the platform fee, last ${days} days`}>
          <ChartTableToggle
            chart={<ColumnChart data={daily.map(d => ({ ...d, value: d.earning }))} formatValue={formatMoney} ariaLabel='Fleet earnings per day' />}
            columns={[ 'Date', 'Deliveries', 'Fares', 'Earnings' ]}
            rows={daily.map(d => [ d.label, d.orders, formatMoney(d.fare), formatMoney(d.earning) ])}
          />
        </Card>
        <Card title='Deliveries per day' subtitle={`Completed, last ${days} days`}>
          <ChartTableToggle
            chart={<ColumnChart data={daily.map(d => ({ ...d, value: d.orders }))} formatValue={deliveries} ariaLabel='Deliveries per day' />}
            columns={[ 'Date', 'Deliveries' ]}
            rows={daily.map(d => [ d.label, d.orders ])}
          />
        </Card>
      </div>

      <div className='grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4'>
        <Card title='On the road now' subtitle='Orders your drivers are carrying' className='lg:col-span-2' padded={false}>
          <Table
            columns={[ 'Driver', 'Status', 'Route', 'Goods', 'Since' ]}
            items={data.activeOrders}
            empty='No driver is on a delivery right now.'
            onRowClick={r => r.captain && navigate(`/vendor/drivers/${r.captain._id}`)}
            minWidth={640}
            renderCells={r => (
              <>
                <Td><PersonCell name={formatName(r.captain?.fullname)} sub={r.captain?.vehicle?.plate} /></Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td><RouteCell pickup={r.pickup} destination={r.destination} /></Td>
                <Td className='text-[#c3c2b7]'>{r.goodsType || VEHICLE_LABELS[ r.vehicleType ]}{r.goodsWeight ? ` · ${r.goodsWeight} kg` : ''}</Td>
                <Td className='whitespace-nowrap text-[#c3c2b7]'>{timeAgo(r.startedAt || r.updatedAt)}</Td>
              </>
            )}
          />
        </Card>
        <Card title='Top drivers' subtitle={`By earnings, last ${days} days`}>
          {data.topDrivers.length ? (
            <ol className='space-y-3 text-sm'>
              {data.topDrivers.map((t, i) => (
                <li key={t.captain} className='flex items-center gap-3'>
                  <span className='w-5 text-[#898781] tabular-nums'>{i + 1}</span>
                  <div className='flex-1 min-w-0'>
                    <PersonCell
                      name={formatName(t.driver?.fullname)}
                      sub={t.inFleet ? t.driver?.vehicle?.plate : 'Left your fleet'}
                      to={t.inFleet ? `/vendor/drivers/${t.captain}` : undefined}
                    />
                  </div>
                  <div className='text-right'>
                    <p className='font-medium tabular-nums'>{formatMoney(t.earning)}</p>
                    <p className='text-xs text-[#898781]'>{plural(t.orders, 'order')}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : <p className='text-sm text-[#898781] py-6 text-center'>No completed deliveries in this period.</p>}
        </Card>
      </div>

      <Card title='Latest orders' padded={false} actions={<button onClick={() => navigate('/vendor/orders')} className='text-sm text-[#c3c2b7] hover:text-white'>All orders →</button>}>
        <Table
          columns={[ 'Requested', 'Driver', 'Route', 'Fare', 'Earning', 'Status' ]}
          items={data.recentOrders}
          empty='No orders yet. Orders your drivers accept show up here.'
          onRowClick={r => navigate(`/vendor/orders?captain=${r.captain?._id || ''}`)}
          renderCells={r => (
            <>
              <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDateTime(r.createdAt)}</Td>
              <Td><PersonCell name={formatName(r.captain?.fullname)} sub={r.captain?.vehicle?.plate} /></Td>
              <Td><RouteCell pickup={r.pickup} destination={r.destination} /></Td>
              <Td className='font-medium whitespace-nowrap tabular-nums'>{formatMoney(r.fare)}<WaitingNote order={r} /></Td>
              <Td className='whitespace-nowrap tabular-nums text-emerald-200'>{r.status === 'completed' ? formatMoney(r.driverEarning ?? r.fare) : '—'}</Td>
              <Td><StatusBadge status={r.status} /></Td>
            </>
          )}
        />
      </Card>
    </div>
  )
}

export default Dashboard
