import React, { useState, useEffect, useContext } from 'react'
import { Link, useLocation } from 'react-router-dom'
import FinishRide from '../components/FinishRide'
import { useWaitingCharge } from '../components/WaitingMeter'
import LiveTracking from '../components/LiveTracking'
import { SocketContext } from '../context/SocketContext'
import BottomSheet from '../components/BottomSheet'
import Brand from '../components/Brand'

const CaptainRiding = () => {
    const [finishRidePanel, setFinishRidePanel] = useState(false)
    const [paymentReceived, setPaymentReceived] = useState(false)
    const [showPaymentAlert, setShowPaymentAlert] = useState(false)
    const [paymentMethod, setPaymentMethod] = useState('cash')
    const location = useLocation()
    const rideData = location.state?.ride
    const waiting = useWaitingCharge(rideData)
    const { socket } = useContext(SocketContext)

    useEffect(() => {
        const handlePaymentReceived = (data) => {
            const method = data?.method === 'online' ? 'online' : 'cash'
            setPaymentMethod(method)
            setPaymentReceived(true)
            setShowPaymentAlert(true)
            setFinishRidePanel(true)

            // Browser notification
            const notifBody = method === 'online'
                ? `Rider paid ₹${rideData?.fare} online. Tap to finish the ride.`
                : `Rider confirmed ₹${rideData?.fare} cash. Tap to confirm and finish ride.`
            if ('Notification' in window) {
                if (Notification.permission === 'granted') {
                    new Notification('💰 Payment Received!', { body: notifBody })
                } else if (Notification.permission !== 'denied') {
                    Notification.requestPermission().then(perm => {
                        if (perm === 'granted') new Notification('💰 Payment Received!', { body: notifBody })
                    })
                }
            }
        }
        socket.on('payment-received', handlePaymentReceived)
        return () => socket.off('payment-received', handlePaymentReceived)
    }, [socket, rideData])

    return (
        <div className='h-screen flex flex-col overflow-hidden'>

            {/* Payment Alert Toast Banner */}
            {showPaymentAlert && (
                <div className='fixed top-4 inset-x-4 z-[600] mx-auto max-w-lg animate-fade-up'>
                    <div className='bg-green-500 text-white rounded-2xl p-4 shadow-2xl flex items-center gap-3'>
                        <div className='h-11 w-11 rounded-full bg-white/25 flex items-center justify-center flex-shrink-0 animate-bounce'>
                            <i className="ri-money-rupee-circle-fill text-xl"></i>
                        </div>
                        <div className='flex-1 min-w-0'>
                            <p className='font-black text-base leading-tight'>Payment Received! 💰</p>
                            <p className='text-green-100 text-xs mt-0.5'>{paymentMethod === 'online' ? `Customer paid ₹${rideData?.fare} online — you can finish the delivery` : `Customer paid ₹${rideData?.fare} cash — confirm to finish the delivery`}</p>
                        </div>
                        <button
                            onClick={() => setShowPaymentAlert(false)}
                            className='h-8 w-8 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0 hover:bg-white/30 active:scale-95 transition-all'
                        >
                            <i className="ri-close-line text-lg"></i>
                        </button>
                    </div>
                </div>
            )}

            {/* Top — Map */}
            <div className='h-[75%] relative'>
                <div className='fixed top-3 inset-x-3 z-10 flex items-center justify-between gap-3 pl-3 pr-2 py-2 bg-white/90 backdrop-blur-md rounded-2xl shadow-float border border-white/70'>
                    <Brand to='/captain-home' tone='dark' size='sm' accent='text-yellow-500' />
                    <Link to='/captain-home' aria-label='Driver home' title='Driver home' className='h-9 w-9 bg-gray-100 flex items-center justify-center rounded-xl hover:bg-gray-900 hover:text-white text-gray-700 transition-colors'>
                        <i className="text-base ri-home-5-line"></i>
                    </Link>
                </div>
                <LiveTracking from={rideData?.pickup} to={rideData?.destination} controlsClassName='top-[84px] right-3' />
            </div>

            {/* Bottom controls */}
            <div
                className={`h-[25%] -mt-6 z-10 rounded-t-[28px] shadow-sheet relative cursor-pointer flex flex-col justify-center px-5 sm:px-8 pb-safe transition-colors duration-500 ${paymentReceived ? 'bg-green-400' : 'bg-yellow-400'}`}
                onClick={() => setFinishRidePanel(true)}
            >
                <h5 className='absolute top-2 left-1/2 -translate-x-1/2 w-12 h-1.5 bg-black/10 rounded-full'></h5>

                {paymentReceived ? (
                    <div className='flex items-center justify-between mt-2'>
                        <div>
                            <div className='flex items-center gap-2 mb-1'>
                                <i className="ri-check-double-fill text-white text-lg"></i>
                                <h4 className='text-xl font-black text-white'>Payment Received!</h4>
                            </div>
                            <p className='text-sm font-medium text-green-900 flex items-center gap-1'>
                                <i className="ri-money-rupee-circle-fill"></i>
                                Customer paid ₹{rideData?.fare} · Tap to finish
                            </p>
                        </div>
                        <button className='bg-white text-green-700 font-black py-3 px-6 rounded-2xl shadow-xl flex items-center gap-2'>
                            Finish <i className="ri-flag-fill"></i>
                        </button>
                    </div>
                ) : (
                    <div className='flex items-center justify-between mt-2'>
                        <div>
                            <h4 className='text-2xl font-black text-gray-900'>In Progress</h4>
                            <p className='text-sm font-medium text-yellow-800 mt-1 flex items-center gap-1'>
                                <i className="ri-map-pin-user-fill"></i> Heading to destination
                            </p>
                            {waiting && !waiting.done && (
                                <p className='text-xs font-semibold text-yellow-900/80 mt-0.5 flex items-center gap-1'>
                                    <i className={waiting.minutes ? 'ri-timer-flash-line' : 'ri-timer-line'}></i>
                                    {waiting.minutes ? `Waiting charge ₹${waiting.charge} so far` : `${waiting.freeLeft} min free time left`}
                                </p>
                            )}
                        </div>
                        <button className='bg-black text-white font-bold py-3 px-5 sm:px-8 rounded-2xl shadow-xl shadow-black/20 hover:bg-gray-900 active:scale-95 transition-[background-color,transform] flex items-center gap-2 whitespace-nowrap'>
                            Complete <span className='hidden sm:inline'>Delivery</span> <i className="ri-arrow-right-line"></i>
                        </button>
                    </div>
                )}
            </div>

            {/* Sliding Finish Ride Panel */}
            <BottomSheet
                open={finishRidePanel}
                onClose={() => setFinishRidePanel(false)}
                z='z-[500]'
                label='Finish delivery'
                className='px-4 pt-8 pb-safe max-h-[92vh] overflow-y-auto'
            >
                <FinishRide
                    ride={rideData}
                    setFinishRidePanel={setFinishRidePanel}
                    paymentReceived={paymentReceived}
                    paymentMethod={paymentMethod}
                />
            </BottomSheet>
        </div>
    )
}

export default CaptainRiding