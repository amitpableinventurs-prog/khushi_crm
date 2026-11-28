import React, { useState, useEffect, useMemo } from 'react'

const defaultCenter = { lat: 28.6139, lng: 77.2090 }

// Distance in metres between two points (haversine)
const metresBetween = (a, b) => {
    const R = 6371000
    const toRad = (d) => (d * Math.PI) / 180
    const dLat = toRad(b.lat - a.lat)
    const dLng = toRad(b.lng - a.lng)
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
    return 2 * R * Math.asin(Math.sqrt(h))
}

// A GPS fix closer than this to the map centre doesn't move the map.
// Every change of the embed URL reloads the whole map, so small GPS jitter
// would make it flash again and again.
const RECENTER_METRES = 150

const MAP_TYPES = [
    { id: 'm', label: 'Map', icon: 'ri-map-2-fill', color: 'text-gray-900' },
    { id: 'k', label: 'Satellite', icon: 'ri-earth-fill', color: 'text-blue-500' },
    { id: 'h', label: 'Hybrid', icon: 'ri-road-map-fill', color: 'text-emerald-500' },
]

// Google Maps embed. With `from` and `to` (addresses) it shows the route of
// the delivery; otherwise it is centred on the device's location.
const LiveTracking = ({ from, to, hideControls, controlsClassName = 'top-3 right-3' }) => {
    const [center, setCenter] = useState(defaultCenter)
    // mapType: 'm' (Roadmap), 'k' (Satellite), 'h' (Hybrid)
    const [mapType, setMapType] = useState('m')
    const [loaded, setLoaded] = useState(false)
    const showRoute = Boolean(from && to)

    useEffect(() => {
        if (showRoute || !navigator.geolocation) return
        const update = (pos) => {
            const p = { lat: Number(pos.coords.latitude.toFixed(5)), lng: Number(pos.coords.longitude.toFixed(5)) }
            setCenter(prev => (metresBetween(prev, p) < RECENTER_METRES && prev !== defaultCenter ? prev : p))
        }
        navigator.geolocation.getCurrentPosition(update, () => {}, { maximumAge: 60000, timeout: 10000 })
        const watchId = navigator.geolocation.watchPosition(update, () => {}, { maximumAge: 30000 })
        return () => navigator.geolocation.clearWatch(watchId)
    }, [showRoute])

    const mapUrl = useMemo(() => {
        if (showRoute) {
            return `https://maps.google.com/maps?saddr=${encodeURIComponent(from)}&daddr=${encodeURIComponent(to)}&t=${mapType}&output=embed`
        }
        return `https://maps.google.com/maps?q=${center.lat},${center.lng}&t=${mapType}&z=15&output=embed`
    }, [showRoute, from, to, center, mapType])

    // show the placeholder again while a new map loads
    useEffect(() => { setLoaded(false) }, [mapUrl])

    return (
        <div className='relative w-full h-full min-h-[300px] bg-slate-200 overflow-hidden'>
            {/* placeholder while the map loads */}
            <div aria-hidden='true' className={`absolute inset-0 skeleton transition-opacity duration-500 ${loaded ? 'opacity-0' : 'opacity-100'}`}>
                <div className='absolute inset-0 flex items-center justify-center'>
                    <i className='ri-map-pin-2-fill text-4xl text-slate-400 animate-pulse'></i>
                </div>
            </div>

            <iframe
                key={mapUrl}
                title='Live Tracking Map'
                width='100%'
                height='100%'
                style={{ border: 0, minHeight: '100%' }}
                allowFullScreen
                referrerPolicy='no-referrer-when-downgrade'
                src={mapUrl}
                onLoad={() => setLoaded(true)}
                className={`absolute inset-0 w-full h-full border-0 transition-opacity duration-500 ${loaded ? 'opacity-100' : 'opacity-0'}`}
            ></iframe>

            {/* Map type switch (hidden while the location search is open) */}
            <div
                role='group'
                aria-label='Map type'
                className={`absolute ${controlsClassName} z-30 bg-white/95 border border-gray-200/80 p-1 rounded-2xl flex items-center gap-0.5 shadow-float transition-opacity duration-200 ${hideControls ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
            >
                {MAP_TYPES.map(type => (
                    <button
                        key={type.id}
                        type='button'
                        onClick={() => setMapType(type.id)}
                        aria-pressed={mapType === type.id}
                        title={type.label}
                        className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-colors duration-200 flex items-center gap-1.5 ${
                            mapType === type.id
                                ? 'bg-gray-900 text-white'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                        }`}
                    >
                        <i className={`${type.icon} text-sm ${mapType === type.id ? '' : type.color}`}></i>
                        <span className='hidden sm:inline'>{type.label}</span>
                    </button>
                ))}
            </div>
        </div>
    )
}

export default LiveTracking
