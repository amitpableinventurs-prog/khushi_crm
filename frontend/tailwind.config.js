/** @type {import('tailwindcss').Config} */
import defaultTheme from 'tailwindcss/defaultTheme'

const sans = [ '"Plus Jakarta Sans"', ...defaultTheme.fontFamily.sans ]
const display = [ 'Sora', '"Plus Jakarta Sans"', ...defaultTheme.fontFamily.sans ]

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        // Plus Jakarta Sans for all text, Sora for headings and big numbers
        sans,
        admin: sans,
        display,
      },
      // h-screen / min-h-screen follow the visible viewport on phones
      // (100vh hides the bottom of the page behind the browser toolbar)
      height: {
        screen: [ '100vh', '100dvh' ],
      },
      minHeight: {
        screen: [ '100vh', '100dvh' ],
      },
      scale: {
        98: '.98',
      },
      transitionTimingFunction: {
        // iOS-style sheet curve: fast start, long soft landing
        sheet: 'cubic-bezier(0.32, 0.72, 0, 1)',
        'out-expo': 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      boxShadow: {
        float: '0 8px 30px rgb(15 23 42 / 0.08), 0 1px 2px rgb(15 23 42 / 0.06)',
        sheet: '0 -12px 40px rgb(15 23 42 / 0.12)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          from: { backgroundPosition: '200% 0' },
          to: { backgroundPosition: '-200% 0' },
        },
      },
      animation: {
        'fade-in': 'fade-in .3s ease-out both',
        'fade-up': 'fade-up .5s cubic-bezier(0.16, 1, 0.3, 1) both',
        shimmer: 'shimmer 1.6s linear infinite',
      },
    },
  },
  plugins: [],
}
