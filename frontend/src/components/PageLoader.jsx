import React from 'react'
import logo from '../assets/kcs-logo.webp'

// Full-screen loading state shown while a page's code or session is loading.
const PageLoader = ({ label = 'Loading…', tone = 'dark', accent = 'border-t-white' }) => (
  <div
    role='status'
    aria-live='polite'
    className={`h-screen flex flex-col items-center justify-center gap-5 ${tone === 'dark' ? 'bg-black text-white' : 'bg-slate-50 text-gray-900'}`}
  >
    <div className='relative h-16 w-16'>
      <div className={`absolute inset-0 rounded-full border-[3px] ${tone === 'dark' ? 'border-white/10' : 'border-gray-200'} ${accent} animate-spin`}></div>
      <img src={logo} alt='' className='absolute inset-2 h-12 w-12 rounded-full bg-white object-contain p-1' />
    </div>
    <p className={`text-sm font-medium ${tone === 'dark' ? 'text-white/60' : 'text-gray-500'}`}>{label}</p>
  </div>
)

export default PageLoader
