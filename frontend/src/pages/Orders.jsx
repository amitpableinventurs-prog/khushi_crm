import React, { useCallback, useContext, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, apiError, formatMoney, formatDateTime, fullName, orderNumber, ORDER_STATUS } from '../api'
import { UserDataContext } from '../context/UserContext'
import { VEHICLE_BY_KEY, goodsLine, vehicleLabel } from '../vehicles'
import BottomSheet from '../components/BottomSheet'
import RateDriver from '../components/RateDriver'
import Receipt from '../components/Receipt'
import { Stars } from '../components/StarRating'

const ACTIVE = [ 'pending', 'accepted', 'ongoing' ]

const SummaryTile = ({ icon, label, value, tone }) => (
  <div className='bg-white rounded-2xl border border-gray-100 p-3.5 shadow-sm'>
    <div className={`h-8 w-8 rounded-xl flex items-center justify-center mb-2 ${tone}`}>
      <i className={`${icon} text-base`}></i>
    </div>
    <p className='font-display text-lg font-bold text-gray-900 leading-tight tabular-nums'>{value}</p>
    <p className='text-[11px] text-gray-500 mt-0.5'>{label}</p>
  </div>
)

const OrderCard = ({ order, onRate, onReceipt, onTrack }) => {
  const status = ORDER_STATUS[ order.status ] || ORDER_STATUS.pending
  const vehicle = VEHICLE_BY_KEY[ order.vehicleType ]
  const canRate = order.status === 'completed' && order.captain && !order.rating?.stars

  return (
    <article className='bg-white rounded-3xl border border-gray-100 shadow-sm p-4 animate-fade-up'>
      <div className='flex items-start justify-between gap-3'>
        <div className='flex items-center gap-3 min-w-0'>
          <div className='h-11 w-11 rounded-2xl bg-gray-900 flex items-center justify-center shrink-0'>
            <i className={`${vehicle?.icon || 'ri-truck-fill'} text-white text-lg`}></i>
          </div>
          <div className='min-w-0'>
            <p className='font-semibold text-gray-900 truncate'>{vehicleLabel(order.vehicleType)}</p>
            <p className='text-xs text-gray-500'>{formatDateTime(order.createdAt)} · <span className='font-mono'>{orderNumber(order._id)}</span></p>
          </div>
        </div>
        <div className='text-right shrink-0'>
          <p className={`font-display font-bold tabular-nums ${order.status === 'cancelled' ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{formatMoney(order.fare)}</p>
          <span className={`inline-block mt-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${status.className}`}>{status.label}</span>
        </div>
      </div>

      <div className='relative mt-4 pl-6 space-y-2.5'>
        <span className='absolute left-[5px] top-2 bottom-2 w-px bg-gray-200'></span>
        <div className='relative'>
          <span className='absolute -left-6 top-1.5 h-2.5 w-2.5 rounded-full bg-gray-900 ring-4 ring-white'></span>
          <p className='text-sm text-gray-800 line-clamp-1'>{order.pickup}</p>
        </div>
        <div className='relative'>
          <span className='absolute -left-6 top-1.5 h-2.5 w-2.5 rounded-[3px] bg-blue-600 ring-4 ring-white'></span>
          <p className='text-sm text-gray-800 line-clamp-1'>{order.destination}</p>
        </div>
      </div>

      {(goodsLine(order) || order.captain) && (
        <div className='mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500'>
          {goodsLine(order) && <span><i className='ri-box-3-line'></i> {goodsLine(order)}</span>}
          {order.captain && <span className='capitalize'><i className='ri-steering-2-line'></i> {fullName(order.captain)} · {order.captain.vehicle?.plate}</span>}
        </div>
      )}

      {order.rating?.stars && (
        <div className='mt-3 flex items-center gap-2 text-xs text-gray-500'>
          <Stars value={order.rating.stars} className='text-sm' />
          {order.rating.comment && <span className='truncate'>“{order.rating.comment}”</span>}
        </div>
      )}

      {(ACTIVE.includes(order.status) || order.status === 'completed') && (
        <div className='mt-4 flex gap-2'>
          {ACTIVE.includes(order.status) && (
            <button type='button' onClick={() => onTrack(order)} className='flex-1 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-bold hover:bg-black flex items-center justify-center gap-1.5'>
              <i className='ri-map-pin-time-line'></i> Track order
            </button>
          )}
          {canRate && (
            <button type='button' onClick={() => onRate(order)} className='flex-1 py-2.5 rounded-xl bg-amber-400 text-gray-900 text-sm font-bold hover:bg-amber-300 flex items-center justify-center gap-1.5'>
              <i className='ri-star-smile-line'></i> Rate driver
            </button>
          )}
          {order.status === 'completed' && (
            <button type='button' onClick={() => onReceipt(order)} className='flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-800 text-sm font-semibold hover:bg-gray-200 flex items-center justify-center gap-1.5'>
              <i className='ri-receipt-line'></i> Receipt
            </button>
          )}
        </div>
      )}
    </article>
  )
}

const Skeleton = () => (
  <div className='bg-white rounded-3xl border border-gray-100 p-4 space-y-3'>
    <div className='flex gap-3'>
      <div className='h-11 w-11 rounded-2xl skeleton'></div>
      <div className='flex-1 space-y-2 py-1'>
        <div className='h-3 w-1/3 rounded skeleton'></div>
        <div className='h-3 w-1/2 rounded skeleton'></div>
      </div>
    </div>
    <div className='h-3 w-4/5 rounded skeleton'></div>
    <div className='h-3 w-3/5 rounded skeleton'></div>
  </div>
)

// Customer's order history with receipts and driver ratings
const Orders = () => {
  const navigate = useNavigate()
  const { user } = useContext(UserDataContext)
  const [ orders, setOrders ] = useState([])
  const [ summary, setSummary ] = useState(null)
  const [ page, setPage ] = useState(1)
  const [ pages, setPages ] = useState(1)
  const [ loading, setLoading ] = useState(true)
  const [ error, setError ] = useState('')
  const [ rating, setRating ] = useState(null) // order being rated
  const [ receipt, setReceipt ] = useState(null) // order whose receipt is open

  const load = useCallback(async (nextPage) => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get('/rides/history', { params: { page: nextPage } })
      setOrders(list => nextPage === 1 ? data.orders : [ ...list, ...data.orders ])
      setSummary(data.summary)
      setPage(data.page)
      setPages(data.pages)
    } catch (err) {
      setError(apiError(err, 'Could not load your orders.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(1) }, [ load ])

  const onRated = (result) => {
    setOrders(list => list.map(o => o._id === rating._id ? { ...o, rating: result.rating } : o))
    setRating(null)
  }

  return (
    <div className='min-h-screen bg-slate-50'>
      <header className='sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100'>
        <div className='max-w-2xl mx-auto px-4 h-16 flex items-center gap-3'>
          <Link to='/home' aria-label='Back to booking' className='h-10 w-10 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 transition-colors'>
            <i className='ri-arrow-left-s-line text-xl'></i>
          </Link>
          <div className='min-w-0'>
            <h1 className='text-lg font-bold text-gray-900 leading-tight'>My orders</h1>
            <p className='text-xs text-gray-500'>Deliveries, receipts and ratings</p>
          </div>
          <Link to='/home' className='ml-auto px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-bold hover:bg-black flex items-center gap-1.5'>
            <i className='ri-add-line'></i> <span className='sm:hidden'>Book</span><span className='hidden sm:inline'>New booking</span>
          </Link>
        </div>
      </header>

      <main className='max-w-2xl mx-auto px-4 py-5 space-y-4 pb-safe'>
        {summary && (
          <div className='grid grid-cols-3 gap-2.5 animate-fade-in'>
            <SummaryTile icon='ri-checkbox-circle-line' tone='bg-green-50 text-green-600' label='Delivered' value={summary.delivered} />
            <SummaryTile icon='ri-wallet-3-line' tone='bg-blue-50 text-blue-600' label='Total spent' value={formatMoney(summary.spent)} />
            <SummaryTile icon='ri-price-tag-3-line' tone='bg-amber-50 text-amber-600' label='Saved with offers' value={formatMoney(summary.saved)} />
          </div>
        )}

        {error && (
          <div role='alert' className='bg-red-50 border border-red-200 text-red-700 text-sm rounded-2xl p-4 flex items-center justify-between gap-3'>
            {error}
            <button type='button' onClick={() => load(1)} className='font-bold underline'>Retry</button>
          </div>
        )}

        {orders.map(order => (
          <OrderCard
            key={order._id}
            order={order}
            onRate={setRating}
            onReceipt={setReceipt}
            onTrack={(o) => navigate(o.status === 'ongoing' ? '/riding' : '/home')}
          />
        ))}

        {loading && (orders.length === 0 ? [ 0, 1, 2 ].map(i => <Skeleton key={i} />) : <Skeleton />)}

        {!loading && !error && orders.length === 0 && (
          <div className='text-center py-16 animate-fade-up'>
            <div className='h-20 w-20 mx-auto rounded-3xl bg-white border border-gray-100 shadow-sm flex items-center justify-center mb-4'>
              <i className='ri-truck-line text-4xl text-gray-300'></i>
            </div>
            <h2 className='text-lg font-bold text-gray-900'>No orders yet</h2>
            <p className='text-sm text-gray-500 mt-1 mb-5'>Your deliveries will show up here.</p>
            <Link to='/home' className='inline-flex px-5 py-3 rounded-2xl bg-gray-900 text-white text-sm font-bold'>Book your first delivery</Link>
          </div>
        )}

        {!loading && page < pages && (
          <button type='button' onClick={() => load(page + 1)} className='w-full py-3 rounded-2xl bg-white border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50'>
            Load more
          </button>
        )}
      </main>

      <BottomSheet open={Boolean(rating)} onClose={() => setRating(null)} label='Rate your driver' className='px-5 pt-8 pb-safe'>
        {rating && <RateDriver key={rating._id} ride={rating} onRated={onRated} />}
      </BottomSheet>

      {receipt && <Receipt ride={receipt} customer={user} onClose={() => setReceipt(null)} />}
    </div>
  )
}

export default Orders
