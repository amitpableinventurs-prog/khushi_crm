import React from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import Brand from './Brand'

const navLink = ({ isActive }) => `transition-colors ${isActive ? 'text-white' : 'text-gray-400 hover:text-white'}`

const Navbar = () => {
  const location = useLocation()
  const isDriver = location.pathname.includes('captain')
  const onLogin = location.pathname === '/login' || location.pathname === '/captain-login'
  const onSignup = location.pathname === '/signup' || location.pathname === '/captain-signup'

  return (
    <header className='sticky top-0 w-full z-50 border-b border-white/10 bg-black/80 backdrop-blur-md'>
      <div className='max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3'>
        <Brand accent={isDriver ? 'text-yellow-300' : 'text-blue-400'} />

        <nav className='hidden md:flex items-center gap-7 text-sm font-medium' aria-label='Main'>
          <NavLink to='/' end className={navLink}>Home</NavLink>
          <NavLink to='/signup' className={navLink}>Send Goods</NavLink>
          <NavLink to='/captain-signup' className={navLink}>Drive With Us</NavLink>
        </nav>

        <div className='flex items-center gap-2 sm:gap-3'>
          <Link
            to={isDriver ? '/login' : '/captain-login'}
            className='inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs sm:text-sm font-medium text-gray-200 transition-colors hover:bg-white/10 hover:text-white'
          >
            <i className={isDriver ? 'ri-user-3-line' : 'ri-steering-2-line'}></i>
            <span className='hidden sm:inline'>Switch to</span> {isDriver ? 'Customer' : 'Driver'}
          </Link>
          {!onLogin && (
            <Link
              to={isDriver ? '/captain-login' : '/login'}
              className='hidden sm:inline text-sm font-medium text-gray-200 transition-colors hover:text-white'
            >
              Log in
            </Link>
          )}
          {!onSignup && (
            <Link
              to={isDriver ? '/captain-signup' : '/signup'}
              className={`hidden sm:inline-flex whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold transition-transform duration-200 hover:scale-[1.03] active:scale-95 ${isDriver ? 'bg-yellow-400 text-black' : 'bg-white text-black'}`}
            >
              Sign up
            </Link>
          )}
        </div>
      </div>
    </header>
  )
}

export default Navbar
