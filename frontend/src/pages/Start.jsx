import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import Brand from '../components/Brand'

// Customer / Driver switch; shown in the header on desktop and above the headline on phones
const ModeToggle = ({ mode, setMode, className = '' }) => (
  <div className={`items-center bg-white/10 rounded-full p-1 border border-white/15 ${className}`} role='group' aria-label='Show the page for'>
    <button
      type='button'
      onClick={() => setMode('user')}
      aria-pressed={mode === 'user'}
      className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors duration-300 ${mode === 'user' ? 'bg-white text-black shadow' : 'text-gray-400 hover:text-white'}`}
    >
      Customer
    </button>
    <button
      type='button'
      onClick={() => setMode('captain')}
      aria-pressed={mode === 'captain'}
      className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors duration-300 ${mode === 'captain' ? 'bg-yellow-400 text-black shadow' : 'text-gray-400 hover:text-white'}`}
    >
      Driver
    </button>
  </div>
)

const Start = () => {
  const [mode, setMode] = useState('user') // 'user' or 'captain'

  return (
    <div className='min-h-screen bg-black text-white'>

      {/* ── HEADER ── */}
      <header className='fixed top-0 left-0 right-0 z-50 h-16 px-4 sm:px-6 flex items-center justify-between gap-3 bg-black/70 backdrop-blur-md border-b border-white/10'>
        <Brand accent={mode === 'captain' ? 'text-yellow-300' : 'text-blue-400'} />
        <nav className='hidden lg:flex items-center gap-7 text-sm font-medium text-gray-300' aria-label='Sections'>
          <a href='#features' className='hover:text-white transition-colors'>Features</a>
          <a href='#safety' className='hover:text-white transition-colors'>Safety</a>
          <a href='#footer' className='hover:text-white transition-colors'>Company</a>
        </nav>
        <div className='flex items-center gap-2 sm:gap-3'>
          <ModeToggle mode={mode} setMode={setMode} className='hidden md:flex' />
          <Link to='/vendor-login' className='hidden xl:inline text-sm font-medium text-yellow-300 hover:text-yellow-200'>
            Fleet owners
          </Link>
          <Link
            to={mode === 'user' ? '/login' : '/captain-login'}
            className='whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold text-gray-200 hover:text-white transition-colors'
          >
            Log in
          </Link>
          <Link
            to={mode === 'user' ? '/signup' : '/captain-signup'}
            className={`whitespace-nowrap px-4 py-2 rounded-full text-sm font-bold transition-transform duration-200 hover:scale-[1.03] active:scale-95 ${mode === 'captain' ? 'bg-yellow-400 text-black hover:bg-yellow-300' : 'bg-white text-black hover:bg-gray-100'}`}
          >
            Sign up
          </Link>
        </div>
      </header>

      {/* ── HERO ── */}
      <section className='relative min-h-[100svh] flex flex-col items-center justify-center text-center px-5 sm:px-6 pt-24 pb-28 overflow-hidden bg-zinc-950'>
        {/* Background photo, sized for the screen instead of a 2.5k original, faded in once loaded */}
        <img
          src='https://images.unsplash.com/photo-1619059558110-c45be64b73ae?q=70&w=1920&auto=format&fit=crop'
          srcSet='https://images.unsplash.com/photo-1619059558110-c45be64b73ae?q=70&w=828&auto=format&fit=crop 828w, https://images.unsplash.com/photo-1619059558110-c45be64b73ae?q=70&w=1920&auto=format&fit=crop 1920w'
          sizes='100vw'
          alt=''
          decoding='async'
          className='absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-700'
          onLoad={(e) => e.currentTarget.classList.replace('opacity-0', 'opacity-100')}
        />
        {/* Overlay */}
        <div className='absolute inset-0 bg-gradient-to-b from-black/75 via-black/55 to-black'></div>
        <div className={`absolute -top-40 left-1/2 -translate-x-1/2 h-[480px] w-[480px] rounded-full blur-3xl transition-colors duration-700 ${mode === 'captain' ? 'bg-yellow-500/15' : 'bg-blue-600/20'}`}></div>

        <div key={mode} className='relative z-10 max-w-3xl mx-auto animate-fade-up'>
          <ModeToggle mode={mode} setMode={setMode} className='inline-flex md:hidden mb-6' />
          {mode === 'user' ? (
            <>
              <div className='inline-flex items-center gap-2 bg-white/10 backdrop-blur border border-white/20 rounded-full px-4 py-2 mb-6 text-sm text-gray-300'>
                <span className='h-2 w-2 bg-green-400 rounded-full animate-pulse'></span>
                Available in your city
              </div>
              <h1 className='text-[2.6rem] sm:text-6xl md:text-7xl font-extrabold mb-6 leading-[1.05]'>
                Send anything,<br />
                <span className='bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text text-transparent'>
                  anywhere in the city.
                </span>
              </h1>
              <p className='text-base sm:text-lg md:text-xl text-gray-300 mb-10 max-w-xl mx-auto leading-relaxed'>
                Book a 2 wheeler, tempo or truck in minutes. Khushi Transport moves
                your goods with upfront prices, loading helpers and live tracking.
              </p>
              <div className='flex flex-col sm:flex-row items-center justify-center gap-4'>
                <Link
                  to='/signup'
                  className='bg-white text-black font-bold px-8 py-4 rounded-full text-lg hover:bg-gray-100 transition-all duration-300 hover:scale-105 shadow-2xl'
                >
                  Book a Vehicle
                </Link>
                <Link
                  to='/login'
                  className='border border-white/30 text-white font-medium px-8 py-4 rounded-full text-lg hover:bg-white/10 transition-all duration-300'
                >
                  Sign in
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className='inline-flex items-center gap-2 bg-yellow-400/20 backdrop-blur border border-yellow-400/40 rounded-full px-4 py-2 mb-6 text-sm text-yellow-300'>
                <span className='h-2 w-2 bg-yellow-400 rounded-full animate-pulse'></span>
                Earn on your schedule
              </div>
              <h1 className='text-[2.6rem] sm:text-6xl md:text-7xl font-extrabold mb-6 leading-[1.05]'>
                Attach your vehicle<br />
                <span className='bg-gradient-to-r from-yellow-400 to-orange-400 bg-clip-text text-transparent'>
                  and earn.
                </span>
              </h1>
              <p className='text-base sm:text-lg md:text-xl text-gray-300 mb-10 max-w-xl mx-auto leading-relaxed'>
                Join as a driver partner with your 2 wheeler, tempo or truck.
                Get delivery orders near you and earn on your own schedule.
              </p>
              <div className='flex flex-col sm:flex-row items-center justify-center gap-4'>
                <Link
                  to='/captain-signup'
                  className='bg-yellow-400 text-black font-bold px-8 py-4 rounded-full text-lg hover:bg-yellow-300 transition-all duration-300 hover:scale-105 shadow-2xl shadow-yellow-500/30'
                >
                  Register Your Vehicle
                </Link>
                <Link
                  to='/captain-login'
                  className='border border-white/30 text-white font-medium px-8 py-4 rounded-full text-lg hover:bg-white/10 transition-all duration-300'
                >
                  Driver Login
                </Link>
                <Link
                  to='/vendor-register'
                  className='border border-yellow-400/40 text-yellow-200 font-medium px-6 py-4 rounded-full text-lg hover:bg-yellow-400/10 transition-all duration-300'
                >
                  Register a Fleet
                </Link>
              </div>
            </>
          )}
        </div>

        {/* Scroll hint */}
        <a href='#features' className='absolute bottom-8 left-1/2 -translate-x-1/2 hidden sm:flex flex-col items-center gap-2 text-gray-400 hover:text-white text-xs animate-bounce'>
          <span>Scroll to explore</span>
          <i className="ri-arrow-down-line text-lg"></i>
        </a>
      </section>

      {/* ── FEATURES ── */}
      <section id='features' className='py-24 px-6 bg-black'>
        <div className='max-w-5xl mx-auto'>
          <h2 className='text-3xl md:text-5xl font-extrabold text-center mb-4'>
            Why choose <span className='text-blue-400'>Khushi Transport?</span>
          </h2>
          <p className='text-center text-gray-400 mb-16 max-w-xl mx-auto'>
            Goods delivery that is simple to book, fairly priced and tracked end to end.
          </p>

          <div className='grid md:grid-cols-3 gap-6'>
            {[
              {
                icon: 'ri-flashlight-fill',
                color: 'from-blue-500 to-indigo-600',
                title: 'Vehicle in Minutes',
                desc: 'Your booking goes to nearby driver partners with the vehicle size you picked.'
              },
              {
                icon: 'ri-shield-check-fill',
                color: 'from-green-500 to-emerald-600',
                title: 'Safe Handover',
                desc: 'Live tracking, OTP at pickup and the receiver contact shared with the driver.'
              },
              {
                icon: 'ri-money-rupee-circle-fill',
                color: 'from-yellow-500 to-orange-500',
                title: 'Upfront Prices',
                desc: 'See the fare for every vehicle before you book. Add loading helpers if you need them.'
              }
            ].map((f, i) => (
              <div
                key={i}
                className='group bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/20 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2'
              >
                <div className={`inline-flex h-14 w-14 rounded-2xl bg-gradient-to-br ${f.color} items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300`}>
                  <i className={`${f.icon} text-2xl text-white`}></i>
                </div>
                <h3 className='text-xl font-bold mb-3'>{f.title}</h3>
                <p className='text-gray-400 text-sm leading-relaxed'>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── SAFETY SECTION ── */}
      <section id='safety' className='py-24 px-6 bg-zinc-950'>
        <div className='max-w-5xl mx-auto flex flex-col md:flex-row items-center gap-16'>
          <div className='flex-1'>
            <span className='text-green-400 text-sm font-semibold uppercase tracking-wider'>Safety first</span>
            <h2 className='text-3xl md:text-5xl font-extrabold mt-3 mb-6'>Your goods are in <span className='text-green-400'>safe hands</span></h2>
            <p className='text-gray-400 mb-8 leading-relaxed'>
              Loading starts only after the driver enters your OTP, and you can follow the vehicle on the map until the goods reach the receiver.
            </p>
            <ul className='space-y-4'>
              {['OTP-verified pickup', 'Live GPS tracking', 'Receiver name and phone on every order', 'Cash or online payment'].map((item, i) => (
                <li key={i} className='flex items-center gap-3 text-gray-300'>
                  <span className='h-6 w-6 rounded-full bg-green-500/20 flex items-center justify-center flex-shrink-0'>
                    <i className="ri-check-line text-green-400 text-xs"></i>
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className='flex-1 flex justify-center'>
            <div className='relative w-64 h-64'>
              <div className='absolute inset-0 bg-gradient-to-br from-green-500/20 to-emerald-500/10 rounded-full animate-pulse'></div>
              <div className='absolute inset-6 bg-gradient-to-br from-green-500/30 to-emerald-500/20 rounded-full'></div>
              <div className='absolute inset-0 flex items-center justify-center'>
                <i className="ri-shield-check-fill text-8xl text-green-400"></i>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── STATS ── */}
      <section className='py-20 px-6 bg-gradient-to-r from-blue-900/30 to-indigo-900/30 border-y border-white/10'>
        <div className='max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-8 text-center'>
          {[
            { value: '5', label: 'Vehicle sizes' },
            { value: '2.5 ton', label: 'Biggest load' },
            { value: '2', label: 'Loading helpers on request' },
            { value: 'OTP', label: 'Verified pickup' },
          ].map((s, i) => (
            <div key={i}>
              <div className='font-display text-3xl md:text-4xl font-bold text-white mb-2'>{s.value}</div>
              <div className='text-sm text-gray-400'>{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer id='footer' className='bg-black border-t border-white/10 py-16 px-6'>
        <div className='max-w-5xl mx-auto'>
          <div className='flex flex-col md:flex-row justify-between gap-12 mb-12'>
            <div className='max-w-xs'>
              <Brand size='lg' className='mb-4' />

              <p className='text-gray-400 text-sm leading-relaxed'>
                Reliable goods transport for homes, shops and businesses.
              </p>
            </div>
            <div className='grid grid-cols-2 md:grid-cols-3 gap-8 text-sm'>
              <div>
                <h4 className='font-semibold mb-4 text-white'>Company</h4>
                <ul className='space-y-2 text-gray-400'>
                  <li><a href='#' className='hover:text-white transition-colors'>About Us</a></li>
                  <li><a href='#' className='hover:text-white transition-colors'>Careers</a></li>
                  <li><a href='#' className='hover:text-white transition-colors'>Press</a></li>
                </ul>
              </div>
              <div>
                <h4 className='font-semibold mb-4 text-white'>Products</h4>
                <ul className='space-y-2 text-gray-400'>
                  <li><Link to='/signup' className='hover:text-white transition-colors'>Send Goods</Link></li>
                  <li><Link to='/captain-signup' className='hover:text-white transition-colors'>Drive With Us</Link></li>
                  <li><Link to='/vendor-register' className='hover:text-white transition-colors'>Register a Fleet</Link></li>
                  <li><Link to='/vendor-login' className='hover:text-white transition-colors'>Fleet Owner Login</Link></li>
                  <li><a href='#' className='hover:text-white transition-colors'>Business</a></li>
                </ul>
              </div>
              <div>
                <h4 className='font-semibold mb-4 text-white'>Support</h4>
                <ul className='space-y-2 text-gray-400'>
                  <li><a href='#' className='hover:text-white transition-colors'>Help Center</a></li>
                  <li><a href='#' className='hover:text-white transition-colors'>Safety</a></li>
                  <li><a href='#' className='hover:text-white transition-colors'>Terms</a></li>
                </ul>
              </div>
            </div>
          </div>
          <div className='border-t border-white/10 pt-8 flex flex-col md:flex-row items-center justify-between gap-4'>
            <p className='text-gray-500 text-sm'>© 2026 Khushi Transport. All rights reserved.</p>
            <div className='flex gap-4'>
              {['ri-twitter-fill', 'ri-instagram-fill', 'ri-linkedin-fill', 'ri-github-fill'].map((icon, i) => (
                <a key={i} href='#' className='h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors'>
                  <i className={`${icon} text-sm`}></i>
                </a>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default Start