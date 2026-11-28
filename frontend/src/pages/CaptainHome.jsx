import React, { useState, useEffect, useContext } from 'react'
import { Link } from 'react-router-dom'
import CaptainDetails from '../components/CaptainDetails'
import RidePopUp from '../components/RidePopUp'
import ConfirmRidePopUp from '../components/ConfirmRidePopUp'
import { SocketContext } from '../context/SocketContext'
import { CaptainDataContext } from '../context/CapatainContext'
import axios from 'axios'
import LiveTracking from '../components/LiveTracking'
import PushNotificationButton from '../components/PushNotificationButton'
import CaptainKycStatus from '../components/CaptainKycStatus'
import BottomSheet from '../components/BottomSheet'
import Brand from '../components/Brand'

const CaptainHome = () => {
    const [ridePopupPanel, setRidePopupPanel] = useState(false)
    const [confirmRidePopupPanel, setConfirmRidePopupPanel] = useState(false)

    const [ride, setRide] = useState(null)

    const { socket } = useContext(SocketContext)
    const { captain } = useContext(CaptainDataContext)

    useEffect(() => {
        if (!captain?._id || captain.kyc?.status !== 'verified') return

        const registerCaptain = () => {
            socket.emit('join', {
                userId: captain._id,
                userType: 'captain'
            })
        }

        registerCaptain()

        // Re-register on reconnect (critical after backend restarts)
        socket.on('connect', registerCaptain)

        const updateLocation = () => {
            if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(position => {
                    socket.emit('update-location-captain', {
                        userId: captain._id,
                        location: {
                            ltd: position.coords.latitude,
                            lng: position.coords.longitude
                        }
                    })
                })
            }
        }

        const locationInterval = setInterval(updateLocation, 10000)
        updateLocation()

        const fetchPendingRides = async () => {
            try {
                const response = await axios.get(`${import.meta.env.VITE_BASE_URL}/rides/pending`, {
                    headers: {
                        Authorization: `Bearer ${localStorage.getItem('token')}`
                    }
                })
                if (response.data && response.data.length > 0) {
                    const latestRide = response.data[0]
                    setRide(prev => {
                        if (!prev || prev._id !== latestRide._id) {
                            setRidePopupPanel(true)
                            return latestRide
                        }
                        return prev
                    })
                }
            } catch {
                // Ignore silent polling errors
            }
        }

        const pollInterval = setInterval(fetchPendingRides, 3000)
        fetchPendingRides()

        const handleNewRide = (data) => {
            setRide(data)
            setRidePopupPanel(true)
        }

        const handleRideCancelled = (data) => {
            setRide(prev => {
                if (prev && prev._id === data.rideId) {
                    setRidePopupPanel(false)
                    setConfirmRidePopupPanel(false)
                    return null
                }
                return prev
            })
        }

        socket.on('new-ride', handleNewRide)
        socket.on('ride-cancelled', handleRideCancelled)

        return () => {
            clearInterval(locationInterval)
            clearInterval(pollInterval)
            socket.off('connect', registerCaptain)
            socket.off('new-ride', handleNewRide)
            socket.off('ride-cancelled', handleRideCancelled)
        }
    }, [captain, socket])

    const [accepting, setAccepting] = useState(false)
    const [notice, setNotice] = useState('')
    useEffect(() => {
        if (!notice) return
        const timer = setTimeout(() => setNotice(''), 4500)
        return () => clearTimeout(timer)
    }, [notice])

    // The OTP screen opens only once the server confirms this driver got the order;
    // another driver may have taken it, or the customer cancelled, a moment earlier
    async function confirmRide() {
        if (!ride?._id || accepting) return
        setAccepting(true)
        try {
            await axios.post(`${import.meta.env.VITE_BASE_URL}/rides/confirm`, {
                rideId: ride._id,
                captainId: captain._id,
            }, {
                headers: {
                    Authorization: `Bearer ${localStorage.getItem('token')}`
                }
            })

            setRidePopupPanel(false)
            setConfirmRidePopupPanel(true)
        } catch (err) {
            setRidePopupPanel(false)
            setRide(null)
            setNotice(err.response?.data?.message || 'Could not accept this order. Please try again.')
        } finally {
            setAccepting(false)
        }
    }

    return (
        <div className='h-screen flex flex-col justify-between overflow-hidden relative bg-slate-100'>
            {notice && (
                <div role='alert' className='fixed top-20 inset-x-4 z-[600] mx-auto max-w-md animate-fade-up'>
                    <div className='bg-gray-900 text-white rounded-2xl px-4 py-3 shadow-2xl flex items-center gap-3'>
                        <i className='ri-information-line text-xl text-yellow-300'></i>
                        <p className='text-sm flex-1'>{notice}</p>
                        <button type='button' onClick={() => setNotice('')} aria-label='Dismiss' className='h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center'>
                            <i className='ri-close-line'></i>
                        </button>
                    </div>
                </div>
            )}
            {/* Modern Floating Captain Top Bar */}
            <header className='fixed top-3 inset-x-3 z-50 flex items-center justify-between gap-3 pl-3 pr-2 py-2 bg-white/90 backdrop-blur-md rounded-2xl shadow-float border border-white/70'>
                <div className='flex items-center gap-3 min-w-0'>
                    <Brand to='/captain-home' tone='dark' size='sm' compact accent='text-blue-600' />
                    <span className='hidden sm:block h-5 w-px bg-gray-200'></span>
                    <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border whitespace-nowrap ${captain?.kyc?.status === 'verified' ? 'bg-green-50 border-green-200' : 'bg-yellow-50 border-yellow-200'}`}>
                        <span className={`h-2 w-2 rounded-full ${captain?.kyc?.status === 'verified' ? 'bg-green-500 animate-pulse' : 'bg-yellow-500'}`}></span>
                        <span className={`text-[11px] font-bold uppercase tracking-wider ${captain?.kyc?.status === 'verified' ? 'text-green-700' : 'text-yellow-700'}`}>
                            {captain?.kyc?.status === 'verified' ? 'Driver Online' : 'KYC ' + (captain?.kyc?.status || 'pending')}
                        </span>
                    </div>
                </div>

                <div className='flex items-center gap-2'>
                    {captain?.kyc?.status === 'verified' && <PushNotificationButton />}
                    {captain?.kyc?.status === 'verified' && (
                        <Link
                            to='/captain-orders'
                            className='h-9 w-9 sm:w-auto sm:px-3 bg-gray-100 hover:bg-gray-900 hover:text-white flex items-center justify-center gap-1.5 rounded-xl transition-colors duration-200 text-gray-700'
                            title='Earnings & deliveries'
                            aria-label='Earnings and deliveries'
                        >
                            <i className="ri-wallet-3-line text-sm"></i>
                            <span className='hidden sm:inline text-xs font-semibold'>Earnings</span>
                        </Link>
                    )}
                    <Link
                        to='/captain-profile'
                        className='h-9 w-9 bg-gray-100 hover:bg-gray-900 hover:text-white flex items-center justify-center rounded-xl transition-colors duration-200 text-gray-700'
                        title='Profile'
                        aria-label='Profile'
                    >
                        <i className="ri-user-settings-line text-sm"></i>
                    </Link>
                    <Link
                        to='/captain/logout'
                        className='h-9 w-9 bg-red-50 hover:bg-red-500 hover:text-white flex items-center justify-center rounded-xl transition-colors duration-200 text-red-600'
                        title='Log out'
                        aria-label='Log out'
                    >
                        <i className="ri-logout-box-r-line text-sm"></i>
                    </Link>
                </div>
            </header>

            {captain?.kyc?.status === 'verified' ? (
                <>
                    <div className='absolute inset-0 bottom-[38%]'>
                        <LiveTracking controlsClassName='top-[84px] right-3' />
                    </div>
                    <div className='absolute inset-x-0 bottom-0 h-[42%] z-10 mx-auto w-full max-w-2xl bg-white rounded-t-[28px] shadow-sheet overflow-y-auto overscroll-contain px-5 pt-3 pb-safe'>
                        <div className='w-11 h-1.5 bg-gray-200 rounded-full mx-auto mb-4'></div>
                        <CaptainDetails />
                    </div>
                </>
            ) : (
                <main className='flex-1 overflow-y-auto bg-slate-950 px-4 pb-8 pt-[84px]'>
                    <CaptainKycStatus />
                </main>
            )}

            {/* Ride Request Panel */}
            {captain?.kyc?.status === 'verified' && <BottomSheet
                open={ridePopupPanel}
                onClose={() => setRidePopupPanel(false)}
                label='New delivery request'
                className='px-4 pt-8 pb-safe max-h-[92vh] overflow-y-auto'
            >
                <RidePopUp
                    ride={ride}
                    setRidePopupPanel={setRidePopupPanel}
                    setConfirmRidePopupPanel={setConfirmRidePopupPanel}
                    confirmRide={confirmRide}
                    accepting={accepting}
                />
            </BottomSheet>}

            {/* OTP Confirmation Panel */}
            {captain?.kyc?.status === 'verified' && <BottomSheet
                open={confirmRidePopupPanel}
                label='Load goods and start'
                className='px-4 pt-8 pb-safe max-h-[92vh] overflow-y-auto'
            >
                <ConfirmRidePopUp
                    ride={ride}
                    setConfirmRidePopupPanel={setConfirmRidePopupPanel}
                    setRidePopupPanel={setRidePopupPanel}
                />
            </BottomSheet>}
        </div>
    )
}

export default CaptainHome