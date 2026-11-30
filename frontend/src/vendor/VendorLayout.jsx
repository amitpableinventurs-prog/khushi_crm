import React, { Suspense, useContext, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import vendorApi from './api'
import { VendorDataContext } from '../pages/VendorProtectWrapper'
import { FleetCode } from './shared'
import logo from '../assets/kcs-logo.webp'

const MENU = [
  { to: '/vendor', label: 'Dashboard', icon: 'ri-dashboard-line', end: true },
  { to: '/vendor/drivers', label: 'Drivers', icon: 'ri-steering-2-line' },
  { to: '/vendor/vehicles', label: 'Vehicles', icon: 'ri-truck-line' },
  { to: '/vendor/orders', label: 'Orders & earnings', icon: 'ri-wallet-3-line' },
  { to: '/vendor/account', label: 'Business account', icon: 'ri-building-2-line' },
]

const ownerName = (vendor) => [ vendor.fullname?.firstname, vendor.fullname?.lastname ].filter(Boolean).join(' ')

const Sidebar = ({ vendor, onNavigate, onLogout }) => (
  <div className='flex flex-col h-full'>
    <div className='flex items-center gap-3 px-5 h-16 border-b border-white/10 shrink-0'>
      <img src={logo} alt='' className='h-10 w-10 shrink-0 rounded-xl bg-white object-contain p-0.5' />
      <div className='min-w-0'>
        <p className='font-display font-bold leading-tight text-white truncate'>{vendor.businessName}</p>
        <p className='text-xs text-[#898781]'>Fleet owner panel</p>
      </div>
    </div>

    <nav className='flex-1 overflow-y-auto px-3 py-4' aria-label='Fleet owner'>
      <ul className='space-y-0.5'>
        {MENU.map(item => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) => `flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${isActive ? 'bg-white/10 text-white' : 'text-[#c3c2b7] hover:text-white hover:bg-white/5'}`}
            >
              {({ isActive }) => (
                <>
                  <i className={`${item.icon} text-lg ${isActive ? 'text-yellow-400' : ''}`}></i>
                  {item.label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>

      <div className='mt-6 mx-1 rounded-2xl border border-yellow-400/20 bg-yellow-400/5 p-3'>
        <p className='text-xs font-semibold text-yellow-200'>Your fleet code</p>
        <p className='text-[11px] text-[#898781] mt-0.5 mb-2'>Drivers enter it in the driver app to join your fleet.</p>
        <FleetCode code={vendor.fleetCode} />
      </div>
    </nav>

    <div className='border-t border-white/10 p-3 shrink-0'>
      <div className='flex items-center gap-3 px-2 py-2'>
        <span className='h-8 w-8 shrink-0 rounded-full bg-yellow-400/15 text-yellow-200 flex items-center justify-center text-sm font-semibold'>
          {(vendor.fullname?.firstname || vendor.email).charAt(0).toUpperCase()}
        </span>
        <div className='min-w-0 flex-1'>
          <p className='text-sm font-medium text-white truncate capitalize'>{ownerName(vendor)}</p>
          <p className='text-xs text-[#898781] truncate'>{vendor.email}</p>
        </div>
        <button onClick={onLogout} className='p-2 rounded-lg text-[#c3c2b7] hover:text-white hover:bg-white/10' aria-label='Sign out' title='Sign out'>
          <i className='ri-logout-box-r-line text-lg'></i>
        </button>
      </div>
    </div>
  </div>
)

// Shell of the fleet owner panel: sidebar on desktop, drawer on phones
const VendorLayout = () => {
  const { vendor } = useContext(VendorDataContext)
  const navigate = useNavigate()
  const location = useLocation()
  const [ menuOpen, setMenuOpen ] = useState(false)

  useEffect(() => { setMenuOpen(false) }, [ location.pathname ])

  const logout = async () => {
    try {
      await vendorApi.get('/logout')
    } catch (err) {
      console.error('Fleet owner logout error:', err)
    }
    localStorage.removeItem('token')
    localStorage.removeItem('role')
    navigate('/vendor-login')
  }

  return (
    <div className='admin-ui min-h-screen bg-[#0d0d0d] text-[#f0efec]'>
      <aside className='hidden lg:block fixed inset-y-0 left-0 w-64 bg-[#141413] border-r border-white/10'>
        <Sidebar vendor={vendor} onLogout={logout} />
      </aside>

      {menuOpen && (
        <div className='lg:hidden fixed inset-0 z-40' role='dialog' aria-modal='true'>
          <div className='absolute inset-0 bg-black/70' onClick={() => setMenuOpen(false)}></div>
          <aside className='absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-[#141413] border-r border-white/10'>
            <Sidebar vendor={vendor} onNavigate={() => setMenuOpen(false)} onLogout={logout} />
          </aside>
        </div>
      )}

      <div className='lg:pl-64'>
        <header className='lg:hidden sticky top-0 z-30 flex items-center gap-3 h-14 px-4 bg-[#141413]/95 backdrop-blur border-b border-white/10'>
          <button onClick={() => setMenuOpen(true)} className='p-2 -ml-2 rounded-lg hover:bg-white/10' aria-label='Open menu'>
            <i className='ri-menu-line text-xl'></i>
          </button>
          <img src={logo} alt='' className='h-8 w-8 rounded-lg bg-white object-contain p-0.5' />
          <p className='font-display font-semibold truncate'>{vendor.businessName} <span className='font-admin font-normal text-[#898781]'>· Fleet</span></p>
        </header>

        <main className='max-w-7xl mx-auto px-4 sm:px-6 py-6'>
          <Suspense fallback={<div role='status' className='flex justify-center py-24'><span className='h-8 w-8 rounded-full border-2 border-white/15 border-t-yellow-400 animate-spin'></span><span className='sr-only'>Loading…</span></div>}>
            <div key={location.pathname} className='animate-fade-in'>
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
    </div>
  )
}

export default VendorLayout
