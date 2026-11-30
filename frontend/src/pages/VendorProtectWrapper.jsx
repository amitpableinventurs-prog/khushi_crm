import { createContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import vendorApi from '../vendor/api'

export const VendorDataContext = createContext({ vendor: null, setVendor: () => {} })

// Signed-in fleet owners only; shares the owner's account with every panel page
const VendorProtectWrapper = ({ children }) => {
  const navigate = useNavigate()
  const [ vendor, setVendor ] = useState(null)

  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token || localStorage.getItem('role') !== 'vendor') {
      navigate('/vendor-login', { replace: true })
      return
    }

    vendorApi.get('/profile')
      .then(response => setVendor(response.data.vendor))
      .catch(() => {
        localStorage.removeItem('token')
        localStorage.removeItem('role')
        navigate('/vendor-login', { replace: true })
      })
  }, [ navigate ])

  if (!vendor) {
    return (
      <div className='h-screen flex flex-col items-center justify-center bg-[#0d0d0d] text-white'>
        <div className='w-12 h-12 border-4 border-white/20 border-t-yellow-400 rounded-full animate-spin mb-4'></div>
        <p className='text-white/60 text-sm'>Opening your fleet panel…</p>
      </div>
    )
  }

  return (
    <VendorDataContext.Provider value={{ vendor, setVendor }}>
      {children}
    </VendorDataContext.Provider>
  )
}

export default VendorProtectWrapper
