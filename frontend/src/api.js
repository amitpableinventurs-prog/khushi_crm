import axios from 'axios'

// Customer / driver API client: adds the saved login token to every request
export const api = axios.create({ baseURL: import.meta.env.VITE_BASE_URL })

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// First validation message or the server's message, else the fallback
export const apiError = (err, fallback = 'Something went wrong. Please try again.') =>
  err?.response?.data?.errors?.[0]?.msg || err?.response?.data?.message || fallback

export const formatMoney = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`

export const formatDateTime = (value) => value
  ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  : '—'

export const fullName = (person) => [ person?.fullname?.firstname, person?.fullname?.lastname ].filter(Boolean).join(' ')

// Short order number shown to people, e.g. #A1B2C3D4
export const orderNumber = (id) => `#${String(id || '').slice(-8).toUpperCase()}`

export const ORDER_STATUS = {
  pending: { label: 'Finding driver', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  accepted: { label: 'Driver on the way', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  ongoing: { label: 'In transit', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  completed: { label: 'Delivered', className: 'bg-green-50 text-green-700 border-green-200' },
  cancelled: { label: 'Cancelled', className: 'bg-gray-100 text-gray-500 border-gray-200' },
}
