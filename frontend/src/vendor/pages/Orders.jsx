import React, { useState } from 'react'
import { downloadVendorFile, errorMessage, useVendorData } from '../api'
import { useFilters } from '../../admin/useFilters'
import { formatDateTime, formatMoney, formatName, RIDE_STATUSES, VEHICLE_LABELS } from '../../admin/format'
import { Button, Card, DetailList, ErrorBanner, Input, Modal, PageHeader, Pagination, PaymentBadge, PersonCell, RouteCell, Select, Spinner, StatTile, StatusBadge, Table, Td } from '../../admin/ui'
import { deliveries, orderNumber, WaitingNote } from '../shared'

const DEFAULTS = { status: '', captain: '', from: '', to: '' }
const STATUS_LABELS = { pending: 'Finding driver', accepted: 'Going to pickup', ongoing: 'In transit', completed: 'Delivered', cancelled: 'Cancelled' }

const OrderDetail = ({ order, onClose }) => {
  const completed = order.status === 'completed'
  return (
    <Modal title={`Order ${orderNumber(order._id)}`} onClose={onClose}>
      <div className='space-y-4'>
        <div className='flex flex-wrap gap-2'><StatusBadge status={order.status} /><PaymentBadge ride={order} /></div>
        <RouteCell pickup={order.pickup} destination={order.destination} />
        <DetailList items={[
          [ 'Driver', `${formatName(order.captain?.fullname)} · ${order.captain?.vehicle?.plate || ''}` ],
          [ 'Customer', order.user?.fullname?.firstname || '—' ],
          [ 'Vehicle', VEHICLE_LABELS[ order.vehicleType ] ],
          [ 'Goods', [ order.goodsType, order.goodsWeight ? `${order.goodsWeight} kg` : '' ].filter(Boolean).join(' · ') || '—' ],
          [ 'Receiver', order.receiverName || '—' ],
          [ 'Helpers', order.helpers ? `${order.helpers}` : 'None' ],
          [ 'Booked', formatDateTime(order.createdAt) ],
          [ 'Pickup OTP entered', formatDateTime(order.startedAt) ],
          [ 'Delivered', formatDateTime(order.completedAt) ],
          [ 'Distance', order.distance ? `${(order.distance / 1000).toFixed(1)} km` : '—' ],
        ]} />
        <div className='rounded-xl border border-white/10 bg-white/5 p-3 text-sm space-y-1.5'>
          {order.discount > 0 && <p className='flex justify-between'><span className='text-[#c3c2b7]'>Discount ({order.promoTitle || 'offer'})</span><span>−{formatMoney(order.discount)}</span></p>}
          {order.helperCharge > 0 && <p className='flex justify-between'><span className='text-[#c3c2b7]'>Loading helpers</span><span>{formatMoney(order.helperCharge)}</span></p>}
          {order.waitingCharge > 0 && (
            <p className='flex justify-between'>
              <span className='text-[#c3c2b7]'>Waiting {order.waitingMinutes} min × {formatMoney(order.waitingRatePerMin)}{order.waitingChargeInCash ? ' (collected in cash)' : ''}</span>
              <span>{formatMoney(order.waitingCharge)}</span>
            </p>
          )}
          <p className='flex justify-between font-semibold'><span>Customer paid</span><span>{formatMoney(order.fare)}</span></p>
          {completed && <p className='flex justify-between'><span className='text-[#c3c2b7]'>Platform fee{order.commissionPercent ? ` (${order.commissionPercent}%)` : ''}</span><span>−{formatMoney(order.commission || 0)}</span></p>}
          {completed && <p className='flex justify-between font-semibold text-emerald-200 border-t border-white/10 pt-1.5'><span>Fleet earning</span><span>{formatMoney(order.driverEarning ?? order.fare)}</span></p>}
        </div>
        {order.rating?.stars && (
          <p className='text-sm'><i className='ri-star-fill text-yellow-400'></i> {order.rating.stars} / 5{order.rating.comment ? ` — “${order.rating.comment}”` : ''}</p>
        )}
        {order.status === 'cancelled' && order.cancelReason && <p className='text-sm text-[#c3c2b7]'>Cancelled: {order.cancelReason}</p>}
      </div>
    </Modal>
  )
}

const Orders = () => {
  const { filters, page, setFilter, setPage, reset } = useFilters(DEFAULTS)
  const { data, error, isLoading } = useVendorData('/orders', { ...filters, page })
  const { data: drivers } = useVendorData('/drivers')
  const [ open, setOpen ] = useState(null)
  const [ exportError, setExportError ] = useState('')
  const [ isExporting, setIsExporting ] = useState(false)
  const hasFilters = Object.values(filters).some(Boolean)

  const exportCsv = async () => {
    setExportError('')
    setIsExporting(true)
    try {
      await downloadVendorFile('/orders/export', filters, `fleet-orders-${new Date().toISOString().slice(0, 10)}.csv`)
    } catch (err) {
      setExportError(errorMessage(err, 'Could not export the orders.'))
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title='Orders & earnings'
        subtitle='Every order your drivers took for your fleet. Earnings are the drivers’ share after the platform fee.'
        actions={<Button icon='ri-download-2-line' onClick={exportCsv} disabled={isExporting}>{isExporting ? 'Exporting…' : 'Export CSV'}</Button>}
      />
      <ErrorBanner>{error || exportError}</ErrorBanner>

      <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-3 items-end mb-4'>
        <Select label='Driver' value={filters.captain} onChange={e => setFilter('captain', e.target.value)} options={[
          { value: '', label: 'All drivers' },
          ...(drivers?.items || []).map(d => ({ value: d._id, label: `${formatName(d.fullname)} · ${d.vehicle?.plate}` })),
          ...(filters.captain && drivers && !drivers.items.some(d => d._id === filters.captain) ? [ { value: filters.captain, label: 'Former driver' } ] : []),
        ]} />
        <Select label='Status' value={filters.status} onChange={e => setFilter('status', e.target.value)} options={[
          { value: '', label: 'All statuses' }, ...RIDE_STATUSES.filter(s => s !== 'pending').map(s => ({ value: s, label: STATUS_LABELS[ s ] })),
        ]} />
        <Input label='Booked from' type='date' value={filters.from} max={filters.to || undefined} onChange={e => setFilter('from', e.target.value)} />
        <Input label='Booked to' type='date' value={filters.to} min={filters.from || undefined} onChange={e => setFilter('to', e.target.value)} />
        {hasFilters ? <Button variant='ghost' onClick={reset}>Clear</Button> : <span></span>}
      </div>

      {data && (
        <div className='grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4'>
          <StatTile label='Delivered' value={deliveries(data.totals.completed)} hint={hasFilters ? 'Matching these filters' : 'All time'} icon='ri-checkbox-circle-line' />
          <StatTile label='Fares collected' value={formatMoney(data.totals.fare)} icon='ri-money-rupee-circle-line' />
          <StatTile label='Platform fee' value={formatMoney(data.totals.commission)} icon='ri-percent-line' />
          <StatTile label='Fleet earnings' value={formatMoney(data.totals.earning)} icon='ri-wallet-3-line' />
        </div>
      )}

      <Card padded={false} className={isLoading && data ? 'opacity-80 transition-opacity' : ''}>
        {!data ? <Spinner /> : (
          <>
            <Table
              columns={[ 'Booked', 'Driver', 'Route', 'Fare', 'Fee', 'Earning', 'Payment', 'Status' ]}
              items={data.items}
              empty={hasFilters ? 'No orders match these filters.' : 'No orders yet. Orders appear here once your drivers accept them.'}
              onRowClick={setOpen}
              minWidth={960}
              renderCells={r => {
                const completed = r.status === 'completed'
                return (
                  <>
                    <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDateTime(r.createdAt)}<p className='font-mono text-xs text-[#898781]'>{orderNumber(r._id)}</p></Td>
                    <Td className='whitespace-nowrap'><PersonCell name={formatName(r.captain?.fullname)} sub={r.captain?.vehicle?.plate} /></Td>
                    <Td><RouteCell pickup={r.pickup} destination={r.destination} /></Td>
                    <Td className='font-medium tabular-nums whitespace-nowrap'>{formatMoney(r.fare)}<WaitingNote order={r} /></Td>
                    <Td className='tabular-nums text-[#c3c2b7]'>{completed ? formatMoney(r.commission || 0) : '—'}</Td>
                    <Td className='tabular-nums font-medium text-emerald-200'>{completed ? formatMoney(r.driverEarning ?? r.fare) : '—'}</Td>
                    <Td><PaymentBadge ride={r} /></Td>
                    <Td><StatusBadge status={r.status} /></Td>
                  </>
                )
              }}
            />
            <Pagination page={data.page} pages={data.pages} total={data.total} onChange={setPage} />
          </>
        )}
      </Card>

      {open && <OrderDetail order={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

export default Orders
