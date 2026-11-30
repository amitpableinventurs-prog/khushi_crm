import React, { useCallback, useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, apiError, formatMoney, formatDateTime, fullName, orderNumber, ORDER_STATUS } from '../api'
import { CaptainDataContext } from '../context/CapatainContext'
import { goodsLine } from '../vehicles'
import { RatingBadge, Stars } from '../components/StarRating'

const dayLabel = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })

// Earnings of the last 7 days as simple bars
const WeekChart = ({ week }) => {
  const max = Math.max(...week.map(d => d.earned), 1)
  const total = week.reduce((sum, d) => sum + d.earned, 0)
  const trips = week.reduce((sum, d) => sum + d.count, 0)
  return (
    <section className='bg-gray-900 text-white rounded-3xl p-5 shadow-xl animate-fade-up'>
      <div className='flex items-end justify-between gap-3'>
        <div>
          <p className='text-xs text-gray-400'>Last 7 days</p>
          <p className='font-display text-3xl font-bold tabular-nums mt-0.5'>{formatMoney(total)}</p>
        </div>
        <p className='text-xs text-gray-400'>{trips} deliver{trips === 1 ? 'y' : 'ies'}</p>
      </div>
      <div className='mt-5 grid grid-cols-7 gap-2 items-end h-32' role='list' aria-label='Earnings per day'>
        {week.map((d, i) => (
          <div key={d.date} role='listitem' className='flex flex-col items-center gap-1.5 h-full justify-end' title={`${dayLabel(d.date)}: ${formatMoney(d.earned)} from ${d.count} deliveries`}>
            <span className='text-[10px] text-gray-400 tabular-nums'>{d.earned ? Math.round(d.earned) : ''}</span>
            <div
              className={`w-full rounded-lg transition-[height] duration-700 ease-out-expo ${i === week.length - 1 ? 'bg-yellow-400' : 'bg-white/25'}`}
              style={{ height: `${Math.max(4, (d.earned / max) * 100)}%` }}
            ></div>
            <span className={`text-[11px] ${i === week.length - 1 ? 'text-yellow-300 font-bold' : 'text-gray-400'}`}>{i === week.length - 1 ? 'Today' : dayLabel(d.date)}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

const DeliveryCard = ({ order }) => {
  const status = ORDER_STATUS[ order.status ] || ORDER_STATUS.completed
  const cancelled = order.status === 'cancelled'
  return (
    <article className='bg-white rounded-3xl border border-gray-100 shadow-sm p-4 animate-fade-up'>
      <div className='flex items-start justify-between gap-3'>
        <div className='min-w-0'>
          <p className='text-xs text-gray-500'>{formatDateTime(order.completedAt || order.createdAt)} · <span className='font-mono'>{orderNumber(order._id)}</span></p>
          <p className='font-semibold text-gray-900 capitalize mt-0.5 truncate'>{fullName(order.user) || 'Customer'}</p>
        </div>
        <div className='text-right shrink-0'>
          {cancelled ? (
            <span className={`inline-block text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${status.className}`}>{status.label}</span>
          ) : (
            <>
              <p className='font-display font-bold text-green-700 tabular-nums'>+{formatMoney(order.driverEarning ?? order.fare)}</p>
              <p className='text-[11px] text-gray-400 tabular-nums'>
                Fare {formatMoney(order.fare)}{order.commission ? ` · fee ${formatMoney(order.commission)}` : ''}{order.waitingCharge ? ` · incl. waiting ${formatMoney(order.waitingCharge)}` : ''}
              </p>
            </>
          )}
        </div>
      </div>

      <div className='relative mt-3 pl-6 space-y-2'>
        <span className='absolute left-[5px] top-2 bottom-2 w-px bg-gray-200'></span>
        <div className='relative'>
          <span className='absolute -left-6 top-1.5 h-2.5 w-2.5 rounded-full bg-gray-900 ring-4 ring-white'></span>
          <p className='text-sm text-gray-800 line-clamp-1'>{order.pickup}</p>
        </div>
        <div className='relative'>
          <span className='absolute -left-6 top-1.5 h-2.5 w-2.5 rounded-[3px] bg-yellow-500 ring-4 ring-white'></span>
          <p className='text-sm text-gray-800 line-clamp-1'>{order.destination}</p>
        </div>
      </div>

      <div className='mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-gray-500'>
        {goodsLine(order) && <span><i className='ri-box-3-line'></i> {goodsLine(order)}</span>}
        {!cancelled && <span><i className={order.paymentMethod === 'online' ? 'ri-bank-card-line' : 'ri-money-rupee-circle-line'}></i> {order.paymentMethod === 'online' ? 'Paid online' : 'Cash'}</span>}
      </div>

      {order.rating?.stars && (
        <div className='mt-3 rounded-2xl bg-amber-50 px-3 py-2 flex items-center gap-2 text-xs text-amber-900'>
          <Stars value={order.rating.stars} className='text-sm' />
          <span className='truncate'>{order.rating.comment ? `“${order.rating.comment}”` : 'Rated by the customer'}</span>
        </div>
      )}
    </article>
  )
}

// Driver's past deliveries, earnings and ratings
const CaptainOrders = () => {
  const { captain } = useContext(CaptainDataContext)
  const [ data, setData ] = useState(null)
  const [ orders, setOrders ] = useState([])
  const [ loading, setLoading ] = useState(true)
  const [ error, setError ] = useState('')

  const load = useCallback(async (page) => {
    setLoading(true)
    setError('')
    try {
      const { data: res } = await api.get('/rides/captain-history', { params: { page } })
      setData(res)
      setOrders(list => page === 1 ? res.orders : [ ...list, ...res.orders ])
    } catch (err) {
      setError(apiError(err, 'Could not load your deliveries.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(1) }, [ load ])

  return (
    <div className='min-h-screen bg-slate-50'>
      <header className='sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100'>
        <div className='max-w-2xl mx-auto px-4 h-16 flex items-center gap-3'>
          <Link to='/captain-home' aria-label='Back to driver home' className='h-10 w-10 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 transition-colors'>
            <i className='ri-arrow-left-s-line text-xl'></i>
          </Link>
          <div className='min-w-0'>
            <h1 className='text-lg font-bold text-gray-900 leading-tight'>Earnings & deliveries</h1>
            <p className='text-xs text-gray-500'>Your share after the platform fee</p>
          </div>
        </div>
      </header>

      <main className='max-w-2xl mx-auto px-4 py-5 space-y-4 pb-safe'>
        {data && <WeekChart week={data.week} />}

        {data && (
          <div className='grid grid-cols-3 gap-2.5 animate-fade-in'>
            <div className='bg-white rounded-2xl border border-gray-100 p-3.5 shadow-sm'>
              <p className='font-display text-lg font-bold text-gray-900 tabular-nums'>{formatMoney(data.summary.earned)}</p>
              <p className='text-[11px] text-gray-500'>Total earned</p>
            </div>
            <div className='bg-white rounded-2xl border border-gray-100 p-3.5 shadow-sm'>
              <p className='font-display text-lg font-bold text-gray-900 tabular-nums'>{data.summary.delivered}</p>
              <p className='text-[11px] text-gray-500'>Deliveries</p>
            </div>
            <div className='bg-white rounded-2xl border border-gray-100 p-3.5 shadow-sm'>
              <div className='h-7 flex items-center'><RatingBadge rating={captain?.rating} className='!text-sm' /></div>
              <p className='text-[11px] text-gray-500'>Your rating</p>
            </div>
          </div>
        )}

        {error && (
          <div role='alert' className='bg-red-50 border border-red-200 text-red-700 text-sm rounded-2xl p-4 flex items-center justify-between gap-3'>
            {error}
            <button type='button' onClick={() => load(1)} className='font-bold underline'>Retry</button>
          </div>
        )}

        {orders.length > 0 && <h2 className='text-sm font-bold text-gray-500 uppercase tracking-wider pt-2'>Deliveries</h2>}
        {orders.map(order => <DeliveryCard key={order._id} order={order} />)}

        {loading && (
          <div className='bg-white rounded-3xl border border-gray-100 p-4 space-y-3'>
            <div className='h-3 w-1/3 rounded skeleton'></div>
            <div className='h-3 w-4/5 rounded skeleton'></div>
            <div className='h-3 w-3/5 rounded skeleton'></div>
          </div>
        )}

        {!loading && !error && orders.length === 0 && (
          <div className='text-center py-12'>
            <i className='ri-road-map-line text-4xl text-gray-300'></i>
            <p className='font-bold text-gray-900 mt-2'>No deliveries yet</p>
            <p className='text-sm text-gray-500'>Go online on the home screen to get orders.</p>
          </div>
        )}

        {!loading && data && data.page < data.pages && (
          <button type='button' onClick={() => load(data.page + 1)} className='w-full py-3 rounded-2xl bg-white border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50'>
            Load more
          </button>
        )}
      </main>
    </div>
  )
}

export default CaptainOrders
