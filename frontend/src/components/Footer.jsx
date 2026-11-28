import React from 'react'
import { Link } from 'react-router-dom'
import Brand from './Brand'

const Footer = () => {
  return (
    <footer className='mt-auto w-full border-t border-white/10 bg-black px-4 sm:px-6 py-8 text-sm text-gray-400'>
      <div className='max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6'>
        <div className='flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-center'>
          <Brand size='sm' />
          <span className='text-xs text-gray-500'>© 2026 Khushi Transport. All rights reserved.</span>
        </div>

        <nav className='flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs' aria-label='Footer'>
          <Link to='/' className='hover:text-white transition-colors'>Home</Link>
          <Link to='/signup' className='hover:text-white transition-colors'>Customer Signup</Link>
          <Link to='/captain-signup' className='hover:text-white transition-colors'>Driver Signup</Link>
          <a href='#' className='hover:text-white transition-colors'>Privacy Policy</a>
          <a href='#' className='hover:text-white transition-colors'>Terms of Service</a>
        </nav>

        <div className='flex items-center gap-2'>
          {[ 'ri-twitter-x-fill', 'ri-instagram-fill', 'ri-linkedin-fill' ].map((icon) => (
            <a key={icon} href='#' aria-label={icon.split('-')[1]} className='h-9 w-9 rounded-full bg-white/5 border border-white/10 hover:bg-white/15 flex items-center justify-center text-white transition-colors'>
              <i className={`${icon} text-sm`}></i>
            </a>
          ))}
        </div>
      </div>
    </footer>
  )
}

export default Footer
