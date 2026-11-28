import React from 'react'

// Slide-up panel used for every booking step. It moves with a CSS transform,
// which the browser animates off the main thread, so it stays smooth while
// the page polls the server or the map loads. When closed it is also made
// invisible, so its shadow does not peek out and its buttons can't be tabbed to.
//
// onClose: makes the grab handle a button that closes the sheet. Leave it out
// where closing would lose something (for example a booking in progress).
// side: on wide screens the sheet floats over the left side of the map.
const BottomSheet = ({ open, onClose, children, className = '', z = 'z-[100]', side = false, label }) => (
  <div
    role='dialog'
    aria-label={label}
    aria-hidden={!open}
    className={`fixed inset-x-0 bottom-0 mx-auto w-full max-w-lg ${z} bg-white rounded-t-[28px] shadow-sheet
      transition-[transform,visibility] duration-500 ease-sheet will-change-transform
      ${side ? 'md:inset-x-auto md:left-4 md:bottom-4 md:w-[400px] md:rounded-[28px] md:shadow-2xl' : ''}
      ${open ? 'translate-y-0 visible' : `translate-y-full ${side ? 'md:translate-y-[calc(100%_+_2rem)]' : ''} invisible`}
      ${className}`}
  >
    {onClose ? (
      <button
        type='button'
        onClick={onClose}
        aria-label='Close'
        className='group absolute top-0 inset-x-0 mx-auto flex h-7 w-24 items-center justify-center'
      >
        <span className='h-1.5 w-11 rounded-full bg-gray-200 transition-colors group-hover:bg-gray-300'></span>
      </button>
    ) : (
      <span aria-hidden='true' className='absolute top-2.5 inset-x-0 mx-auto block h-1.5 w-11 rounded-full bg-gray-200'></span>
    )}
    {children}
  </div>
)

export default BottomSheet
