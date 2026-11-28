import React from 'react'
import { Link } from 'react-router-dom'
import logo from '../assets/kcs-logo.webp'

// Logo mark + "Khushi Transport" wordmark, used in every app header.
// tone: 'light' on dark backgrounds, 'dark' on white ones.
// compact: wordmark only from the sm breakpoint up, logo alone on phones.
const Brand = ({ to = '/', tone = 'light', compact = false, size = 'md', accent = 'text-blue-400', className = '' }) => {
  const mark = size === 'lg' ? 'h-10 w-10' : size === 'sm' ? 'h-8 w-8' : 'h-9 w-9'
  const text = size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-[15px]' : 'text-[17px]'
  const color = tone === 'light' ? 'text-white' : 'text-gray-900'

  const content = (
    <>
      <img
        src={logo}
        alt=''
        width={40}
        height={40}
        className={`${mark} shrink-0 rounded-xl bg-white object-contain p-0.5 ring-1 ring-black/5 shadow-sm`}
      />
      <span className={`${compact ? 'hidden sm:inline' : ''} font-display font-bold leading-none tracking-tight whitespace-nowrap ${text} ${color}`}>
        Khushi<span className={accent}> Transport</span>
      </span>
    </>
  )

  const classes = `flex items-center gap-2.5 min-w-0 shrink-0 ${className}`
  if (!to) return <span className={classes}>{content}</span>
  return (
    <Link to={to} className={classes} aria-label='Khushi Transport home'>
      {content}
    </Link>
  )
}

export default Brand
