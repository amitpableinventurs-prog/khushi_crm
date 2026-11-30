import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdminData } from '../api'
import { useFilters } from '../useFilters'
import { formatDate, formatMoney, formatName } from '../format'
import { Button, Card, ErrorBanner, Input, PageHeader, Pagination, PersonCell, Select, Spinner, StatusBadge, Table, Td } from '../ui'

const DEFAULTS = { search: '', blocked: '' }

// Fleet owners: businesses that own vehicles and have drivers working for them
const Vendors = () => {
  const navigate = useNavigate()
  const { filters, page, setFilter, setPage, reset } = useFilters(DEFAULTS)
  const [ search, setSearch ] = useState(filters.search)
  const { data, error, isLoading } = useAdminData('/vendors', { ...filters, page })

  useEffect(() => { setSearch(filters.search) }, [ filters.search ])
  const hasFilters = Object.values(filters).some(Boolean)

  return (
    <div>
      <PageHeader title='Fleet owners' subtitle='Owners of vehicles whose drivers take orders on the platform' />
      <ErrorBanner>{error}</ErrorBanner>

      <form
        onSubmit={e => { e.preventDefault(); setFilter('search', search.trim()) }}
        className='grid grid-cols-1 sm:grid-cols-[2fr_1fr_auto] gap-3 items-end mb-4'
      >
        <Input label='Search' type='search' placeholder='Business, owner, phone, city, fleet code or plate' value={search} onChange={e => setSearch(e.target.value)} />
        <Select label='Account' value={filters.blocked} onChange={e => setFilter('blocked', e.target.value)} options={[
          { value: '', label: 'All accounts' }, { value: 'false', label: 'Allowed' }, { value: 'true', label: 'Blocked' },
        ]} />
        <div className='flex gap-2'>
          <Button type='submit' variant='primary' icon='ri-search-line'>Search</Button>
          {hasFilters && <Button variant='ghost' onClick={() => { setSearch(''); reset() }}>Clear</Button>}
        </div>
      </form>

      <Card padded={false} className={isLoading && data ? 'opacity-70 transition-opacity' : ''}>
        {!data ? <Spinner /> : (
          <>
            <Table
              columns={[ 'Business', 'Owner', 'Fleet code', 'Drivers', 'Vehicles', 'Completed orders', 'Fleet earnings', 'Today', 'Account', 'Joined' ]}
              items={data.items}
              empty={hasFilters ? 'No fleet owners match these filters.' : 'No fleet owners registered yet.'}
              onRowClick={v => navigate(`/admin/fleet-owners/${v._id}`)}
              minWidth={1150}
              renderCells={v => (
                <>
                  <Td><PersonCell name={v.businessName} sub={v.city || v.email} /></Td>
                  <Td><PersonCell name={formatName(v.fullname)} sub={v.phone} /></Td>
                  <Td className='font-mono text-xs tracking-wider'>{v.fleetCode || '—'}</Td>
                  <Td className='tabular-nums'>{v.drivers.total}<span className='text-xs text-[#898781]'> · {v.drivers.online} online</span></Td>
                  <Td className='tabular-nums'>{v.vehicleCount}</Td>
                  <Td className='tabular-nums'>{v.stats.completedRides}</Td>
                  <Td className='font-medium tabular-nums'>{formatMoney(v.stats.totalEarning)}</Td>
                  <Td className='tabular-nums text-[#c3c2b7] whitespace-nowrap'>{v.stats.todayRides} · {formatMoney(v.stats.todayEarning)}</Td>
                  <Td>{v.isBlocked ? <StatusBadge status='blocked' /> : <span className='text-[#c3c2b7]'>Allowed</span>}</Td>
                  <Td className='whitespace-nowrap text-[#c3c2b7]'>{formatDate(v.createdAt)}</Td>
                </>
              )}
            />
            <Pagination page={data.page} pages={data.pages} total={data.total} onChange={setPage} />
          </>
        )}
      </Card>
    </div>
  )
}

export default Vendors
