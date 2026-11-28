import React, { useEffect, useRef, useState, useContext } from 'react'
import axios from 'axios'
import 'remixicon/fonts/remixicon.css'
import LocationSearchPanel from '../components/LocationSearchPanel'
import VehiclePanel from '../components/VehiclePanel'
import ConfirmRide from '../components/ConfirmRide'
import LookingForDriver from '../components/LookingForDriver'
import WaitingForDriver from '../components/WaitingForDriver'
import BottomSheet from '../components/BottomSheet'
import Brand from '../components/Brand'
import { SocketContext } from '../context/SocketContext'
import { UserDataContext } from '../context/UserContext'
import PushNotificationButton from '../components/PushNotificationButton'
import { useNavigate, Link } from 'react-router-dom'
import LiveTracking from '../components/LiveTracking'
import RateDriver from '../components/RateDriver'
import { api } from '../api'

const EMPTY_GOODS = { goodsType: '', goodsWeight: '', receiverName: '', receiverPhone: '', helpers: 0, notes: '' }

const QUICK_PLACES = [
    { icon: 'ri-map-pin-2-line', label: 'Connaught Place' },
    { icon: 'ri-building-4-line', label: 'Cyber Hub' },
    { icon: 'ri-store-2-line', label: 'Karol Bagh' },
    { icon: 'ri-building-2-line', label: 'Nehru Place' },
]

const locationInput = 'bg-gray-50 pl-10 pr-4 py-3.5 text-sm rounded-2xl w-full border border-gray-200 focus:border-gray-900 focus:bg-white focus:ring-4 focus:ring-gray-900/5 focus:outline-none transition-[border-color,background-color,box-shadow] duration-200 text-gray-900 font-semibold placeholder:text-gray-400 placeholder:font-medium'

const Home = () => {
    const [pickup, setPickup] = useState('')
    const [destination, setDestination] = useState('')
    const [panelOpen, setPanelOpen] = useState(false)

    const [vehiclePanel, setVehiclePanel] = useState(false)
    const [confirmRidePanel, setConfirmRidePanel] = useState(false)
    const [vehicleFound, setVehicleFound] = useState(false)
    const [waitingForDriver, setWaitingForDriver] = useState(false)
    const [pickupSuggestions, setPickupSuggestions] = useState([])
    const [destinationSuggestions, setDestinationSuggestions] = useState([])
    const [activeField, setActiveField] = useState(null)
    const [fare, setFare] = useState({})
    const [vehicleType, setVehicleType] = useState(null)
    const [ride, setRide] = useState(null)
    const [isFindingFare, setIsFindingFare] = useState(false)
    const [goods, setGoods] = useState(EMPTY_GOODS)
    const [isBooking, setIsBooking] = useState(false)
    const [bookingError, setBookingError] = useState('')
    const [couponCode, setCouponCode] = useState('') // code the customer applied
    const [quote, setQuote] = useState(null) // price breakdown from the server for the confirm screen
    const [promos, setPromos] = useState([]) // offers and public coupons to show

    const navigate = useNavigate()
    const { socket } = useContext(SocketContext)
    const { user } = useContext(UserDataContext)

    const pickupTimerRef = useRef(null)
    const destTimerRef = useRef(null)

    // Socket setup + reconnect logic
    useEffect(() => {
        const registerUser = () => {
            socket.emit("join", { userType: "user", userId: user._id })
        }
        registerUser()
        socket.on('connect', registerUser)

        const handleRideConfirmed = (ride) => {
            setVehicleFound(false)
            setWaitingForDriver(true)
            setRide(ride)
        }
        const handleRideStarted = (ride) => {
            setWaitingForDriver(false)
            navigate('/riding', { state: { ride } })
        }

        socket.on('ride-confirmed', handleRideConfirmed)
        socket.on('ride-started', handleRideStarted)

        return () => {
            socket.off('connect', registerUser)
            socket.off('ride-confirmed', handleRideConfirmed)
            socket.off('ride-started', handleRideStarted)
        }
    }, [user, socket, navigate])

    // Active ride recovery and polling (persists state on window refresh/switch & handles serverless)
    useEffect(() => {
        if (!user?._id) return

        const checkActiveRide = async () => {
            try {
                const response = await axios.get(`${import.meta.env.VITE_BASE_URL}/rides/user-active-ride`, {
                    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
                })
                const activeRide = response.data
                if (activeRide) {
                    setRide(activeRide)
                    if (activeRide.pickup) setPickup(activeRide.pickup)
                    if (activeRide.destination) setDestination(activeRide.destination)

                    if (activeRide.status === 'pending') {
                        setVehicleFound(true)
                        setWaitingForDriver(false)
                    } else if (activeRide.status === 'accepted') {
                        setVehicleFound(false)
                        setWaitingForDriver(true)
                    } else if (activeRide.status === 'ongoing') {
                        setWaitingForDriver(false)
                        setVehicleFound(false)
                        navigate('/riding', { state: { ride: activeRide } })
                    }
                }
            } catch (err) {
                // Ignore silent errors
            }
        }

        checkActiveRide()
        const activePoll = setInterval(checkActiveRide, 3000)

        return () => clearInterval(activePoll)
    }, [user, navigate])

    // Offers and coupon codes the customer can use
    useEffect(() => {
        if (!user?._id) return
        axios.get(`${import.meta.env.VITE_BASE_URL}/rides/offers`, {
            headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
        }).then(res => setPromos(res.data || [])).catch(() => setPromos([]))
    }, [user])

    // Live price on the confirm screen: helpers, best offer, applied coupon
    useEffect(() => {
        if (!confirmRidePanel || !vehicleType || !pickup || !destination) return
        let stale = false
        const timer = setTimeout(async () => {
            try {
                const res = await axios.post(`${import.meta.env.VITE_BASE_URL}/rides/quote`, {
                    pickup, destination, vehicleType, helpers: goods.helpers, couponCode: couponCode || undefined
                }, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
                if (!stale) setQuote(res.data)
            } catch {
                if (!stale) setQuote(null)
            }
        }, 200)
        return () => { stale = true; clearTimeout(timer) }
    }, [confirmRidePanel, vehicleType, pickup, destination, goods.helpers, couponCode])

    // Location search handlers (debounced for instant typing)
    const fetchSuggestions = async (input) => {
        if (!input || input.length < 2) return []
        try {
            const response = await axios.get(`${import.meta.env.VITE_BASE_URL}/maps/get-suggestions`, {
                params: { input },
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            })
            return response.data || []
        } catch {
            return [
                `${input}, Connaught Place, New Delhi`,
                `${input}, Cyber Hub, Gurugram`,
                `${input}, Hauz Khas Village, New Delhi`,
                `${input}, Indiranagar, Bengaluru`,
            ]
        }
    }

    const handlePickupChange = (e) => {
        const val = e.target.value
        setPickup(val)

        if (!val || val.length < 2) {
            setPickupSuggestions([])
            return
        }

        setPickupSuggestions([
            `${val}, Connaught Place, New Delhi`,
            `${val}, Cyber Hub, Gurugram`,
            `${val}, Hauz Khas Village, New Delhi`,
            `${val}, IGI Airport, New Delhi`,
        ])

        if (pickupTimerRef.current) clearTimeout(pickupTimerRef.current)
        pickupTimerRef.current = setTimeout(async () => {
            const suggestions = await fetchSuggestions(val)
            if (suggestions && suggestions.length > 0) {
                setPickupSuggestions(suggestions)
            }
        }, 300)
    }

    const handleDestinationChange = (e) => {
        const val = e.target.value
        setDestination(val)

        if (!val || val.length < 2) {
            setDestinationSuggestions([])
            return
        }

        setDestinationSuggestions([
            `${val}, Connaught Place, New Delhi`,
            `${val}, Cyber Hub, Gurugram`,
            `${val}, Hauz Khas Village, New Delhi`,
            `${val}, IGI Airport, New Delhi`,
        ])

        if (destTimerRef.current) clearTimeout(destTimerRef.current)
        destTimerRef.current = setTimeout(async () => {
            const suggestions = await fetchSuggestions(val)
            if (suggestions && suggestions.length > 0) {
                setDestinationSuggestions(suggestions)
            }
        }, 300)
    }

    const submitHandler = (e) => e.preventDefault()

    // Delivered order the customer hasn't rated yet: asked once, right after delivery
    const [toRate, setToRate] = useState(null)
    useEffect(() => {
        if (!user?._id) return
        api.get('/rides/unrated').then(res => setToRate(res.data || null)).catch(() => {})
    }, [user])
    const skipRating = () => {
        if (toRate) api.post(`/rides/${toRate._id}/skip-rating`).catch(() => {})
        setToRate(null)
    }

    // any booking step on screen hides the search drawer
    const anySheetOpen = vehiclePanel || confirmRidePanel || vehicleFound || waitingForDriver || Boolean(toRate)

    async function findTrip() {
        setIsFindingFare(true)
        try {
            const response = await axios.get(`${import.meta.env.VITE_BASE_URL}/rides/get-fare`, {
                params: { pickup, destination },
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            })
            setFare(response.data)
            setVehiclePanel(true)
            setPanelOpen(false)
        } catch (err) {
            console.error(err)
        } finally {
            setIsFindingFare(false)
        }
    }

    async function createRide() {
        setIsBooking(true)
        setBookingError('')
        try {
            const response = await axios.post(`${import.meta.env.VITE_BASE_URL}/rides/create`, {
                pickup,
                destination,
                vehicleType,
                goodsType: goods.goodsType,
                goodsWeight: goods.goodsWeight ? Number(goods.goodsWeight) : undefined,
                receiverName: goods.receiverName.trim(),
                receiverPhone: goods.receiverPhone.trim(),
                helpers: goods.helpers,
                notes: goods.notes.trim() || undefined,
                // only a coupon the server accepted; a rejected code must not block the booking
                couponCode: quote?.promo?.kind === 'coupon' ? couponCode : undefined
            }, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            })
            setRide(response.data)
            setConfirmRidePanel(false)
            setVehiclePanel(false)
            setVehicleFound(true)
            setGoods(EMPTY_GOODS)
            setCouponCode('')
            setQuote(null)
        } catch (err) {
            const data = err.response?.data
            setBookingError(data?.errors?.[0]?.msg || data?.message || 'Could not place the booking. Please try again.')
        } finally {
            setIsBooking(false)
        }
    }

    async function handleCancelRide() {
        if (ride?._id) {
            try {
                await axios.post(`${import.meta.env.VITE_BASE_URL}/rides/cancel`, {
                    rideId: ride._id
                }, {
                    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
                })
            } catch (err) {
                console.error("Error cancelling ride:", err)
            }
        }
        setVehicleFound(false)
        setWaitingForDriver(false)
        setConfirmRidePanel(false)
        setVehiclePanel(false)
        setRide(null)
    }

    const getCurrentLocation = () => {
        if (!navigator.geolocation) return
        navigator.geolocation.getCurrentPosition(async (pos) => {
            const { latitude, longitude } = pos.coords
            try {
                // goes through the backend so it follows Admin > Integrations (Google Maps / OpenStreetMap)
                const res = await axios.get(`${import.meta.env.VITE_BASE_URL}/maps/reverse-geocode`, {
                    params: { lat: latitude, lng: longitude },
                    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
                })
                if (res.data && res.data.address) {
                    setPickup(res.data.address)
                } else {
                    setPickup(`Current Location (${latitude.toFixed(4)}° N, ${longitude.toFixed(4)}° E)`)
                }
            } catch {
                setPickup(`Current Location (${latitude.toFixed(4)}° N, ${longitude.toFixed(4)}° E)`)
            }
        })
    }

    return (
        <div className='h-screen relative overflow-hidden bg-slate-100'>
            {/* Floating top bar */}
            <header className='fixed top-3 inset-x-3 z-50 flex items-center justify-between gap-3 pl-3 pr-2 py-2 bg-white/90 backdrop-blur-md rounded-2xl shadow-float border border-white/70'>
                <div className='flex items-center gap-3 min-w-0'>
                    <Brand to='/home' tone='dark' size='sm' accent='text-blue-600' />
                    <span className='hidden sm:block h-5 w-px bg-gray-200'></span>
                    <span className='hidden sm:block text-xs font-semibold text-gray-500'>Goods Delivery</span>
                </div>

                <div className='flex items-center gap-1.5'>
                    <div className='text-right hidden sm:block mr-1.5'>
                        <p className='text-[10px] uppercase tracking-wider text-gray-400 font-semibold'>Logged in as</p>
                        <p className='text-xs font-bold capitalize text-gray-800'>{user?.fullname?.firstname || 'Customer'}</p>
                    </div>
                    <PushNotificationButton />
                    <Link
                        to='/orders'
                        className='h-9 w-9 sm:w-auto sm:px-3 bg-gray-100 hover:bg-gray-900 hover:text-white flex items-center justify-center gap-1.5 rounded-xl transition-colors duration-200 text-gray-700'
                        title='My orders'
                        aria-label='My orders'
                    >
                        <i className="ri-file-list-3-line text-sm"></i>
                        <span className='hidden sm:inline text-xs font-semibold'>My orders</span>
                    </Link>
                    <Link
                        to='/profile'
                        className='h-9 w-9 bg-gray-100 hover:bg-gray-900 hover:text-white flex items-center justify-center rounded-xl transition-colors duration-200 text-gray-700'
                        title='Profile'
                        aria-label='Profile'
                    >
                        <i className="ri-user-3-line text-sm"></i>
                    </Link>
                    <Link
                        to='/user/logout'
                        className='h-9 w-9 bg-red-50 hover:bg-red-500 hover:text-white flex items-center justify-center rounded-xl transition-colors duration-200 text-red-600'
                        title='Log out'
                        aria-label='Log out'
                    >
                        <i className="ri-logout-box-r-line text-sm"></i>
                    </Link>
                </div>
            </header>

            {/* Map, full screen behind the floating bars */}
            <div className='absolute inset-0'>
                <LiveTracking hideControls={panelOpen} controlsClassName='top-[84px] right-3' />
            </div>

            {/* Booking card: a bottom drawer on phones, a floating panel on the left on wide screens */}
            <div
                className={`absolute inset-x-0 bottom-0 top-[76px] z-20 flex flex-col justify-end pointer-events-none
                    md:inset-x-auto md:left-4 md:top-[88px] md:bottom-4 md:w-[400px] md:justify-start
                    transition-[opacity,transform,visibility] duration-300 ease-out
                    ${anySheetOpen ? 'opacity-0 translate-y-6 invisible' : 'opacity-100 translate-y-0 visible'}`}
            >
                <div className='pointer-events-auto flex max-h-full flex-col bg-white rounded-t-[28px] md:rounded-[28px] shadow-sheet md:shadow-2xl'>
                    <div className='shrink-0 px-5 pt-3 md:pt-5'>
                        <div className='w-11 h-1.5 bg-gray-200 rounded-full mx-auto mb-4 md:hidden'></div>

                        <div className='flex items-start justify-between gap-3 mb-4'>
                            <div className='min-w-0'>
                                <h2 className='text-xl font-bold text-gray-900 leading-tight'>Send goods anywhere</h2>
                                <p className='text-xs text-gray-500 mt-0.5'>Enter pickup and drop to see vehicle prices</p>
                            </div>
                            {panelOpen && (
                                <button
                                    type='button'
                                    onClick={() => setPanelOpen(false)}
                                    aria-label='Close search'
                                    title='Close search'
                                    className='h-8 w-8 shrink-0 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 animate-fade-in'
                                >
                                    <i className="ri-arrow-down-s-line text-lg"></i>
                                </button>
                            )}
                        </div>

                        <form onSubmit={submitHandler} className='space-y-2.5 relative'>
                            <div className="absolute h-[26px] w-0.5 top-[34px] left-[19px] bg-gray-300 rounded-full z-10"></div>

                            <div className='relative'>
                                <div className='absolute left-3.5 top-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full bg-gray-900 z-10 ring-4 ring-gray-900/10'></div>
                                <input
                                    onFocus={() => {
                                        setPanelOpen(true)
                                        setActiveField('pickup')
                                    }}
                                    value={pickup}
                                    onChange={handlePickupChange}
                                    className={`${locationInput} pr-12`}
                                    type="text"
                                    placeholder='Pickup location'
                                    aria-label='Pickup location'
                                    autoComplete='off'
                                />
                                <button
                                    onClick={getCurrentLocation}
                                    type='button'
                                    title='Use my current location'
                                    aria-label='Use my current location as pickup'
                                    className='absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-xl flex items-center justify-center text-green-600 hover:bg-green-50 active:scale-90 transition-[background-color,transform] duration-150'
                                >
                                    <i className="ri-crosshair-2-fill text-lg"></i>
                                </button>
                            </div>

                            <div className='relative'>
                                <div className='absolute left-3.5 top-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-[3px] bg-blue-600 z-10 ring-4 ring-blue-600/10'></div>
                                <input
                                    onFocus={() => {
                                        setPanelOpen(true)
                                        setActiveField('destination')
                                    }}
                                    value={destination}
                                    onChange={handleDestinationChange}
                                    className={locationInput}
                                    type="text"
                                    placeholder='Drop location'
                                    aria-label='Drop location'
                                    autoComplete='off'
                                />
                            </div>
                        </form>
                    </div>

                    {/* Search suggestions: open while a location field is in use */}
                    <div className={`grid min-h-0 transition-[grid-template-rows] duration-500 ease-sheet ${panelOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                        <div className='min-h-0 overflow-y-auto overscroll-contain px-2'>
                            <LocationSearchPanel
                                suggestions={activeField === 'pickup' ? pickupSuggestions : destinationSuggestions}
                                setPanelOpen={setPanelOpen}
                                setVehiclePanel={setVehiclePanel}
                                setPickup={setPickup}
                                setDestination={setDestination}
                                activeField={activeField}
                            />
                        </div>
                    </div>

                    {/* Quick places + price button: shown while the search is closed */}
                    <div className={`grid shrink-0 transition-[grid-template-rows] duration-500 ease-sheet ${panelOpen ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'}`}>
                        <div className='min-h-0 overflow-hidden'>
                            <div className='px-5 pb-safe md:pb-5'>
                                <div className='flex items-center gap-2 mt-3 overflow-x-auto no-scrollbar pb-1'>
                                    {QUICK_PLACES.map((chip) => (
                                        <button
                                            key={chip.label}
                                            type='button'
                                            onClick={() => {
                                                setDestination(`${chip.label}, New Delhi`)
                                                setPanelOpen(true)
                                                setActiveField('destination')
                                            }}
                                            className='flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-900 hover:text-white text-gray-700 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors duration-150'
                                        >
                                            <i className={`${chip.icon} text-xs`}></i>
                                            {chip.label}
                                        </button>
                                    ))}
                                </div>

                                <button
                                    onClick={findTrip}
                                    disabled={!pickup || !destination || isFindingFare}
                                    className={`mt-4 py-4 rounded-2xl w-full font-bold text-base transition-[background-color,transform,box-shadow] duration-200 flex items-center justify-center gap-2 ${
                                        pickup && destination && !isFindingFare
                                            ? 'bg-gray-900 text-white hover:bg-black active:scale-[0.98] shadow-lg shadow-gray-900/20'
                                            : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                    }`}
                                >
                                    {isFindingFare ? (
                                        <><span className='w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin'></span> Getting prices...</>
                                    ) : (
                                        <><i className="ri-truck-line"></i> See Vehicles & Prices</>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Vehicle Selection Panel */}
            <BottomSheet open={vehiclePanel} onClose={() => setVehiclePanel(false)} side label='Choose a vehicle' className='px-4 pt-8 pb-safe'>
                <VehiclePanel
                    selectVehicle={setVehicleType}
                    fare={fare}
                    setConfirmRidePanel={setConfirmRidePanel}
                    setVehiclePanel={setVehiclePanel}
                />
            </BottomSheet>

            {/* Confirm Ride Panel */}
            <BottomSheet open={confirmRidePanel} onClose={() => setConfirmRidePanel(false)} side label='Goods and receiver' className='px-4 pt-8 pb-safe'>
                <ConfirmRide
                    createRide={createRide}
                    pickup={pickup}
                    destination={destination}
                    fare={fare}
                    vehicleType={vehicleType}
                    setConfirmRidePanel={setConfirmRidePanel}
                    goods={goods}
                    setGoods={setGoods}
                    isBooking={isBooking}
                    error={bookingError}
                    quote={quote?.vehicleFare !== undefined ? quote : null}
                    couponCode={couponCode}
                    setCouponCode={setCouponCode}
                    promos={promos}
                />
            </BottomSheet>

            {/* Looking For Driver Panel: no close handle, cancelling is an explicit button */}
            <BottomSheet open={vehicleFound && !waitingForDriver} side label='Finding a driver' className='px-4 pt-8 pb-safe max-h-[85vh] overflow-y-auto'>
                <LookingForDriver
                    pickup={pickup}
                    destination={destination}
                    fare={fare}
                    vehicleType={vehicleType}
                    ride={ride}
                    setVehicleFound={setVehicleFound}
                    onCancel={handleCancelRide}
                />
            </BottomSheet>

            {/* Rate the driver of the last delivery */}
            <BottomSheet open={Boolean(toRate) && !vehicleFound && !waitingForDriver} onClose={skipRating} side z='z-[102]' label='Rate your delivery' className='px-5 pt-8 pb-safe max-h-[90vh] overflow-y-auto'>
                {toRate && <RateDriver key={toRate._id} ride={toRate} onRated={() => setToRate(null)} onSkip={skipRating} />}
            </BottomSheet>

            {/* Waiting For Driver Panel */}
            <BottomSheet open={waitingForDriver} onClose={() => setWaitingForDriver(false)} side z='z-[101]' label='Driver on the way' className='px-4 pt-8 pb-safe max-h-[85vh] overflow-y-auto'>
                <WaitingForDriver
                    ride={ride}
                    setVehicleFound={setVehicleFound}
                    setWaitingForDriver={setWaitingForDriver}
                    waitingForDriver={waitingForDriver}
                    onCancel={handleCancelRide}
                />
            </BottomSheet>
        </div>
    )
}

export default Home
