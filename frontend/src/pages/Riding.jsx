import React, { useEffect, useContext, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { SocketContext } from '../context/SocketContext'
import LiveTracking from '../components/LiveTracking'
import axios from 'axios'
import { goodsLine, vehicleLabel } from '../vehicles'
import { RatingBadge } from '../components/StarRating'
import WaitingMeter from '../components/WaitingMeter'

// Remembers on this device that the customer already paid for an order,
// so a page refresh doesn't ask them to pay again
const PAID_KEY = (rideId) => `khushi:paid:${rideId}`
const savedPayment = (ride) => {
    if (!ride?._id) return null
    if (ride.paymentStatus === 'paid') return { method: ride.paymentMethod || 'online' }
    try { return JSON.parse(localStorage.getItem(PAID_KEY(ride._id))) } catch { return null }
}

const Riding = () => {
    const location = useLocation()
    const { socket } = useContext(SocketContext)
    const navigate = useNavigate()

    const [currentRide, setCurrentRide] = useState(location.state?.ride || null)
    const ride = currentRide

    // step: 'riding' | 'pay' | 'paid'
    const [step, setStep] = useState(() => (savedPayment(location.state?.ride) ? 'paid' : 'riding'))

    // Payment options come from Admin > Integrations (Razorpay on/off, cash allowed)
    const [payConfig, setPayConfig] = useState({ online: false, allowCash: true })
    const [method, setMethod] = useState('cash')
    const [paidMethod, setPaidMethod] = useState(() => savedPayment(location.state?.ride)?.method || 'cash')
    const [paymentId, setPaymentId] = useState(() => savedPayment(location.state?.ride)?.paymentId || '')
    const [isPaying, setIsPaying] = useState(false)
    const [payError, setPayError] = useState('')

    useEffect(() => {
        axios.get(`${import.meta.env.VITE_BASE_URL}/payments/config`, {
            headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
        }).then(res => {
            setPayConfig(res.data)
            setMethod(res.data.online ? 'online' : 'cash')
        }).catch(() => {})
    }, [])

    useEffect(() => {
        if (!currentRide) {
            axios.get(`${import.meta.env.VITE_BASE_URL}/rides/user-active-ride`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            }).then(res => {
                if (res.data && (res.data.status === 'ongoing' || res.data.status === 'accepted')) {
                    setCurrentRide(res.data)
                    const saved = savedPayment(res.data)
                    if (saved) {
                        setPaidMethod(saved.method)
                        setPaymentId(saved.paymentId || '')
                        setStep('paid')
                    }
                } else {
                    navigate('/home')
                }
            }).catch(() => navigate('/home'))
        }

        const handleRideEnded = () => {
            // Only navigate home after captain finishes the ride
            navigate('/home')
        }
        socket.on('ride-ended', handleRideEnded)
        return () => socket.off('ride-ended', handleRideEnded)
    }, [socket, navigate, currentRide])

    // After paying, wait here until the driver finishes the delivery (the socket
    // event can be missed if the connection dropped, so also check every few seconds)
    useEffect(() => {
        if (step !== 'paid' || !currentRide?._id) return
        const timer = setInterval(() => {
            axios.get(`${import.meta.env.VITE_BASE_URL}/rides/user-active-ride`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            }).then(res => {
                if (!res.data || res.data._id !== currentRide._id) {
                    localStorage.removeItem(PAID_KEY(currentRide._id))
                    navigate('/home')
                }
            }).catch(() => {})
        }, 4000)
        return () => clearInterval(timer)
    }, [step, currentRide, navigate])

    const markPaid = (paidWith, id = '') => {
        localStorage.setItem(PAID_KEY(ride?._id), JSON.stringify({ method: paidWith, paymentId: id }))
        setPaidMethod(paidWith)
        setPaymentId(id)
        setStep('paid')
    }

    const handlePay = () => {
        if (method === 'online') {
            payOnline()
            return
        }
        // Notify captain that payment has been made
        socket.emit('payment-made', {
            rideId: ride?._id,
            captainId: ride?.captain?._id
        })
        markPaid('cash')
    }

    const loadCheckout = () => new Promise((resolve, reject) => {
        if (window.Razorpay) return resolve()
        const script = document.createElement('script')
        script.src = 'https://checkout.razorpay.com/v1/checkout.js'
        script.onload = resolve
        script.onerror = () => reject(new Error('Could not load Razorpay. Check your internet connection.'))
        document.body.appendChild(script)
    })

    // Razorpay Checkout: backend creates the order, the popup takes payment, backend verifies the signature
    const payOnline = async () => {
        setPayError('')
        setIsPaying(true)
        const headers = { Authorization: `Bearer ${localStorage.getItem('token')}` }
        try {
            const { data: order } = await axios.post(`${import.meta.env.VITE_BASE_URL}/payments/create-order`, { rideId: ride?._id }, { headers })
            await loadCheckout()

            const checkout = new window.Razorpay({
                key: order.keyId,
                order_id: order.orderId,
                amount: order.amount,
                currency: order.currency,
                name: payConfig.businessName || 'Khushi Transport',
                description: `Ride to ${ride?.destination?.split(',')[0] || 'destination'}`,
                prefill: order.prefill,
                theme: { color: '#000000' },
                handler: async (response) => {
                    try {
                        await axios.post(`${import.meta.env.VITE_BASE_URL}/payments/verify`, { rideId: ride?._id, ...response }, { headers })
                        markPaid('online', response.razorpay_payment_id)
                    } catch (err) {
                        setPayError(err.response?.data?.message || 'We could not confirm the payment. If money was deducted, it will be refunded.')
                    } finally {
                        setIsPaying(false)
                    }
                },
                modal: { ondismiss: () => setIsPaying(false) },
            })
            checkout.on('payment.failed', (response) => {
                setPayError(response.error?.description || 'Payment failed. Please try again or choose cash.')
                setIsPaying(false)
            })
            checkout.open()
        } catch (err) {
            setPayError(err.response?.data?.message || err.message || 'Could not start the payment.')
            setIsPaying(false)
        }
    }

    // Step: paid confirmation screen
    if (step === 'paid') {
        return (
            <div className='h-screen flex flex-col items-center justify-center bg-gray-50 px-6 py-8 overflow-y-auto'>
                {/* Success animation */}
                <div className='mb-4 relative'>
                    <div className='h-24 w-24 rounded-full bg-green-100 flex items-center justify-center'>
                        <i className="ri-check-double-fill text-5xl text-green-500"></i>
                    </div>
                    <div className='absolute -top-1 -right-1 h-5 w-5 rounded-full bg-green-400 animate-ping'></div>
                </div>
                <h2 className='text-2xl font-black text-gray-900 mb-1 text-center'>Payment Confirmed!</h2>
                <p className='text-gray-500 text-sm text-center mb-1'>You paid <span className='font-bold text-gray-800'>₹{ride?.fare}</span> {paidMethod === 'online' ? 'online' : 'cash'}</p>
                <p className='text-gray-400 text-xs text-center mb-6'>
                    {paidMethod === 'online' ? `Payment ID ${paymentId} · your driver has been notified` : 'Waiting for the driver to confirm receipt...'}
                </p>

                {/* Ride summary */}
                <div className='w-full max-w-sm bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden mb-4'>
                    <div className='flex items-center gap-3 p-3.5 border-b border-gray-50'>
                        <div className='h-8 w-8 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0'>
                            <i className="ri-circle-fill text-green-500 text-xs"></i>
                        </div>
                        <div className='flex-1 min-w-0'>
                            <p className='text-xs text-gray-400'>Pickup</p>
                            <p className='text-xs font-semibold text-gray-800 truncate'>{ride?.pickup}</p>
                        </div>
                    </div>
                    <div className='flex items-center gap-3 p-3.5'>
                        <div className='h-8 w-8 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0'>
                            <i className="ri-map-pin-fill text-red-500 text-xs"></i>
                        </div>
                        <div className='flex-1 min-w-0'>
                            <p className='text-xs text-gray-400'>Drop</p>
                            <p className='text-xs font-semibold text-gray-800 truncate'>{ride?.destination}</p>
                        </div>
                    </div>
                </div>

                {/* Captain info */}
                <div className='w-full max-w-sm bg-white rounded-2xl shadow-sm border border-gray-100 p-3.5 flex items-center gap-3 mb-6'>
                    <div className='h-11 w-11 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 border-2 border-gray-200'>
                        <i className="ri-user-3-fill text-gray-500 text-lg"></i>
                    </div>
                    <div>
                        <p className='text-[10px] text-gray-400 uppercase font-semibold'>Your Driver</p>
                        <h4 className='font-bold text-sm capitalize text-gray-900'>{ride?.captain?.fullname?.firstname} {ride?.captain?.fullname?.lastname}</h4>
                        <p className='text-xs text-gray-500 uppercase tracking-wider'>{ride?.captain?.vehicle?.plate}</p>
                    </div>
                    <div className='ml-auto flex items-center gap-1 bg-green-50 px-2.5 py-1 rounded-xl'>
                        <i className="ri-money-rupee-circle-fill text-green-500 text-sm"></i>
                        <span className='text-sm font-black text-green-700'>₹{ride?.fare}</span>
                    </div>
                </div>

                <div className='w-full max-w-sm flex flex-col items-center gap-3'>
                    <p className='text-xs text-gray-500 flex items-center gap-2'>
                        <span className='h-3.5 w-3.5 rounded-full border-2 border-green-200 border-t-green-500 animate-spin'></span>
                        Waiting for the driver to finish the delivery…
                    </p>
                    <button
                        onClick={() => setStep('riding')}
                        className='w-full bg-black text-white font-bold py-3.5 rounded-2xl text-base hover:bg-gray-900 transition-colors shadow-lg active:scale-98 flex items-center justify-center gap-2'
                    >
                        <i className='ri-map-2-line'></i> Track on map
                    </button>
                </div>
            </div>
        )
    }

    // Step: pay
    if (step === 'pay') {
        return (
            <div className='h-screen flex flex-col bg-gray-50'>
                <div className='p-5 bg-white shadow-sm flex items-center gap-4 border-b border-gray-100'>
                    <button
                        onClick={() => setStep('riding')}
                        className='h-10 w-10 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200 transition-colors'
                    >
                        <i className="ri-arrow-left-s-line text-lg text-gray-700"></i>
                    </button>
                    <h2 className='text-xl font-bold'>Complete Payment</h2>
                </div>

                <div className='flex-1 overflow-y-auto p-5 space-y-4'>
                    {/* Fare summary */}
                    <div className='bg-white rounded-2xl p-5 shadow-sm border border-gray-100'>
                        <h3 className='font-bold text-base mb-4 text-gray-800'>Delivery Summary</h3>
                        <div className='space-y-3 text-sm'>
                            <div className='flex justify-between text-gray-500'>
                                <span>From</span>
                                <span className='font-medium text-gray-800 text-right max-w-[200px] truncate'>{ride?.pickup}</span>
                            </div>
                            <div className='flex justify-between text-gray-500'>
                                <span>To</span>
                                <span className='font-medium text-gray-800 text-right max-w-[200px] truncate'>{ride?.destination}</span>
                            </div>
                            {goodsLine(ride) && (
                                <div className='flex justify-between text-gray-500'>
                                    <span>Goods</span>
                                    <span className='font-medium text-gray-800 text-right max-w-[200px] truncate'>{goodsLine(ride)}</span>
                                </div>
                            )}
                            {ride?.receiverName && (
                                <div className='flex justify-between text-gray-500'>
                                    <span>Receiver</span>
                                    <span className='font-medium text-gray-800 text-right max-w-[200px] truncate'>{ride.receiverName}</span>
                                </div>
                            )}
                            <div className='border-t pt-3 flex justify-between font-bold text-base'>
                                <span>Total Fare</span>
                                <span className='text-green-600 text-xl'>₹{ride?.fare}</span>
                            </div>
                            <WaitingMeter ride={ride} />
                        </div>
                    </div>

                    {/* Captain info */}
                    <div className='bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-center gap-4'>
                        <div className='h-12 w-12 rounded-full bg-gray-100 flex items-center justify-center border-2 border-gray-200'>
                            <i className="ri-user-3-fill text-gray-400 text-xl"></i>
                        </div>
                        <div>
                            <h4 className='font-bold capitalize'>{ride?.captain?.fullname?.firstname}</h4>
                            <p className='text-sm text-gray-400'>{vehicleLabel(ride?.captain?.vehicle?.vehicleType)} · {ride?.captain?.vehicle?.plate}</p>
                        </div>
                    </div>

                    {/* Payment method */}
                    <div className='bg-white rounded-2xl p-5 shadow-sm border border-gray-100'>
                        <h3 className='font-bold mb-4 text-gray-800'>Payment Method</h3>
                        <div className='space-y-3'>
                            {[
                                payConfig.online && { key: 'online', icon: 'ri-bank-card-fill', label: 'UPI / Card / Netbanking', sub: 'Secure online payment by Razorpay', color: 'text-blue-500' },
                                payConfig.allowCash && { key: 'cash', icon: 'ri-money-rupee-circle-fill', label: 'Cash', sub: 'Pay driver directly', color: 'text-green-500' },
                            ].filter(Boolean).map(option => ({ ...option, active: method === option.key })).map((m) => (
                                <button type='button' key={m.key} onClick={() => setMethod(m.key)} aria-pressed={m.active} className={`w-full text-left flex items-center gap-4 p-3.5 rounded-xl border-2 cursor-pointer ${m.active ? 'border-black bg-gray-50' : 'border-gray-100'}`}>
                                    <div className='h-10 w-10 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0'>
                                        <i className={`${m.icon} text-xl ${m.color}`}></i>
                                    </div>
                                    <div className='flex-1'>
                                        <p className='font-semibold text-sm'>{m.label}</p>
                                        <p className='text-xs text-gray-400'>{m.sub}</p>
                                    </div>
                                    {m.active && <i className="ri-check-line text-black font-bold text-lg"></i>}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Confirm payment */}
                <div className='p-5 bg-white border-t border-gray-100'>
                    {payError && <p role='alert' className='text-red-500 text-xs text-center font-medium mb-3'>{payError}</p>}
                    <button
                        onClick={handlePay}
                        disabled={isPaying}
                        className='w-full bg-black text-white font-bold py-4 rounded-2xl text-base flex items-center justify-center gap-2 hover:bg-gray-800 active:scale-[0.98] transition-all disabled:opacity-60'
                    >
                        <i className={method === 'online' ? 'ri-secure-payment-fill text-lg' : 'ri-check-double-fill text-lg'}></i>
                        {method === 'online' ? (isPaying ? 'Opening payment…' : `Pay ₹${ride?.fare} online`) : `Confirm Cash Payment — ₹${ride?.fare}`}
                    </button>
                    <p className='text-center text-xs text-gray-400 mt-3'>
                        {method === 'online' ? 'You will pay securely on Razorpay. Your driver is told as soon as it goes through.' : 'By confirming, you agree the cash has been paid to the captain.'}
                    </p>
                </div>
            </div>
        )
    }

    // Default: riding view
    return (
        <div className='h-screen flex flex-col overflow-hidden'>
            {/* Map */}
            <div className='flex-1 relative'>
                <LiveTracking from={ride?.pickup} to={ride?.destination} controlsClassName='top-3 right-3' />

                {/* Status badge */}
                <div className='absolute bottom-10 left-1/2 -translate-x-1/2 bg-gray-900/90 text-white px-5 py-2 rounded-full flex items-center gap-2 text-sm font-semibold z-10 shadow-float whitespace-nowrap'>
                    <span className='h-2 w-2 rounded-full bg-green-400 animate-pulse'></span>
                    Delivery in progress
                </div>
            </div>

            {/* Bottom info card */}
            <div className='relative z-10 -mt-6 bg-white rounded-t-[28px] shadow-sheet px-5 pt-3 pb-safe w-full max-w-lg mx-auto animate-fade-up'>
                <div className='w-11 h-1.5 bg-gray-200 rounded-full mx-auto mb-4'></div>

                {/* Enjoy trip banner */}
                <div className='bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl p-4 mb-4 flex items-center gap-3'>
                    <div className='h-10 w-10 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0'>
                        <i className="ri-truck-fill text-white text-xl"></i>
                    </div>
                    <div>
                        <p className='text-white font-bold'>Your goods are on the way</p>
                        <p className='text-green-100 text-xs'>Heading to {ride?.destination?.split(',')[0]}</p>
                    </div>
                </div>

                {/* Driver card */}
                <div className='flex items-center justify-between bg-gray-50 rounded-2xl p-4 mb-4'>
                    <div className='flex items-center gap-3'>
                        <div className='h-12 w-12 rounded-full bg-gray-200 flex items-center justify-center border-2 border-gray-300'>
                            <i className="ri-user-3-fill text-gray-400 text-xl"></i>
                        </div>
                        <div>
                            <h2 className='font-bold capitalize'>{ride?.captain?.fullname?.firstname}</h2>
                            <p className='text-xs text-gray-500'>{vehicleLabel(ride?.captain?.vehicle?.vehicleType)} · {ride?.captain?.vehicle?.color}</p>
                            <RatingBadge rating={ride?.captain?.rating} className='mt-0.5' />
                        </div>
                    </div>
                    <div className='text-right'>
                        <h4 className='text-lg font-black tracking-wider'>{ride?.captain?.vehicle?.plate}</h4>
                        <p className='text-xs text-gray-400'>Vehicle plate</p>
                    </div>
                </div>

                {/* Fare + CTA */}
                <div className='flex items-center justify-between mb-4 px-1'>
                    <div className='flex items-center gap-2'>
                        <i className="ri-map-pin-fill text-red-500 text-sm"></i>
                        <p className='text-sm text-gray-600 truncate max-w-[200px]'>{ride?.destination}</p>
                    </div>
                    <p className='font-black text-lg text-gray-900'>₹{ride?.fare}</p>
                </div>

                <WaitingMeter ride={ride} className='mb-4' />

                {savedPayment(ride) ? (
                    <button
                        onClick={() => setStep('paid')}
                        className='w-full bg-green-50 text-green-700 border border-green-200 font-bold py-4 rounded-2xl flex items-center justify-center gap-2 text-base'
                    >
                        <i className="ri-checkbox-circle-fill text-xl"></i>
                        Paid · waiting for the driver to finish
                    </button>
                ) : (
                    <button
                        onClick={() => setStep('pay')}
                        className='w-full bg-green-500 hover:bg-green-600 active:scale-[0.98] text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 text-base transition-all'
                    >
                        <i className="ri-money-rupee-circle-fill text-xl"></i>
                        Pay ₹{ride?.fare}
                    </button>
                )}

            </div>
        </div>
    )
}

export default Riding