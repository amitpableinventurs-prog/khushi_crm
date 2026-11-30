import axios from 'axios'
import { createDataHook, downloadFile } from '../admin/api'

// Fleet owner panel API (/vendors). Uses the shared login token with role 'vendor'.
const vendorApi = axios.create({ baseURL: `${import.meta.env.VITE_BASE_URL}/vendors` })

vendorApi.interceptors.request.use(config => {
  const token = localStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// An expired or blocked session goes back to the sign-in page
vendorApi.interceptors.response.use(
  response => response,
  error => {
    const isAuthCall = [ '/login', '/register' ].includes(error.config?.url)
    if (error.response?.status === 401 && !isAuthCall) {
      localStorage.removeItem('token')
      localStorage.removeItem('role')
      window.location.assign('/vendor-login')
    }
    return Promise.reject(error)
  }
)

export default vendorApi

export const useVendorData = createDataHook(vendorApi)

export const downloadVendorFile = (path, params, filename) => downloadFile(path, params, filename, vendorApi)

export { errorMessage } from '../admin/api'
