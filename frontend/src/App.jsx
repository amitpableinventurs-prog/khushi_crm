import React, { Suspense, lazy } from 'react'
import { Route, Routes, Navigate } from 'react-router-dom'
import Start from './pages/Start'
import UserProtectWrapper from './pages/UserProtectWrapper'
import CaptainProtectWrapper from './pages/CaptainProtectWrapper'
import VendorProtectWrapper from './pages/VendorProtectWrapper'
import AdminProtectWrapper from './admin/AdminProtectWrapper'
import PageLoader from './components/PageLoader'

// Every page except the landing page is loaded on demand, so a customer never
// downloads the admin panel or the driver app and the first screen opens fast.
const UserLogin = lazy(() => import('./pages/UserLogin'))
const UserSignup = lazy(() => import('./pages/UserSignup'))
const Captainlogin = lazy(() => import('./pages/Captainlogin'))
const CaptainSignup = lazy(() => import('./pages/CaptainSignup'))
const Home = lazy(() => import('./pages/Home'))
const UserLogout = lazy(() => import('./pages/UserLogout'))
const CaptainHome = lazy(() => import('./pages/CaptainHome'))
const CaptainLogout = lazy(() => import('./pages/CaptainLogout'))
const Riding = lazy(() => import('./pages/Riding'))
const CaptainRiding = lazy(() => import('./pages/CaptainRiding'))
const VendorSignup = lazy(() => import('./pages/VendorSignup'))
const VendorLogin = lazy(() => import('./pages/VendorLogin'))
const VendorLayout = lazy(() => import('./vendor/VendorLayout'))
const VendorDashboard = lazy(() => import('./vendor/pages/Dashboard'))
const VendorDrivers = lazy(() => import('./vendor/pages/Drivers'))
const VendorDriverDetail = lazy(() => import('./vendor/pages/DriverDetail'))
const VendorVehicles = lazy(() => import('./vendor/pages/Vehicles'))
const VendorOrders = lazy(() => import('./vendor/pages/Orders'))
const VendorAccount = lazy(() => import('./vendor/pages/Account'))
const Profile = lazy(() => import('./pages/Profile'))
const Orders = lazy(() => import('./pages/Orders'))
const CaptainOrders = lazy(() => import('./pages/CaptainOrders'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const AdminLogin = lazy(() => import('./admin/AdminLogin'))
const AdminLayout = lazy(() => import('./admin/AdminLayout'))
const AdminDashboard = lazy(() => import('./admin/pages/Dashboard'))
const AdminLive = lazy(() => import('./admin/pages/Live'))
const AdminRides = lazy(() => import('./admin/pages/Rides'))
const AdminRideDetail = lazy(() => import('./admin/pages/RideDetail'))
const AdminCaptains = lazy(() => import('./admin/pages/Captains'))
const AdminCaptainDetail = lazy(() => import('./admin/pages/CaptainDetail'))
const AdminRiders = lazy(() => import('./admin/pages/Riders'))
const AdminRiderDetail = lazy(() => import('./admin/pages/RiderDetail'))
const AdminVendors = lazy(() => import('./admin/pages/Vendors'))
const AdminVendorDetail = lazy(() => import('./admin/pages/VendorDetail'))
const AdminReports = lazy(() => import('./admin/pages/Reports'))
const AdminFareSettings = lazy(() => import('./admin/pages/FareSettings'))
const AdminCommission = lazy(() => import('./admin/pages/Commission'))
const AdminPromos = lazy(() => import('./admin/pages/Promos'))
const AdminAdmins = lazy(() => import('./admin/pages/Admins'))
const AdminAccount = lazy(() => import('./admin/pages/Account'))
const AdminIntegrations = lazy(() => import('./admin/pages/Integrations'))
const AdminNotifications = lazy(() => import('./admin/pages/Notifications'))
import 'remixicon/fonts/remixicon.css'

// Redirects already-logged-in users away from auth pages
const AuthGuard = ({ children }) => {
  const token = localStorage.getItem('token')
  const role = localStorage.getItem('role')
  if (token) {
    return <Navigate to={role === 'captain' ? '/captain-home' : role === 'vendor' ? '/vendor' : '/home'} replace />
  }
  return children
}

const CaptainAuthGuard = ({ children }) => {
  const token = localStorage.getItem('token')
  const role = localStorage.getItem('role')
  if (token) {
    return <Navigate to={role === 'captain' ? '/captain-home' : role === 'vendor' ? '/vendor' : '/home'} replace />
  }
  return children
}

const App = () => {
  return (
    <div className='route-fade'>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path='/' element={<Start />} />

          {/* Auth routes with reverse guard */}
          <Route path='/login' element={<AuthGuard><UserLogin /></AuthGuard>} />
          <Route path='/signup' element={<AuthGuard><UserSignup /></AuthGuard>} />
          <Route path='/captain-login' element={<CaptainAuthGuard><Captainlogin /></CaptainAuthGuard>} />
          <Route path='/captain-signup' element={<CaptainAuthGuard><CaptainSignup /></CaptainAuthGuard>} />
          <Route path='/vendor-login' element={<AuthGuard><VendorLogin /></AuthGuard>} />
          <Route path='/vendor-register' element={<AuthGuard><VendorSignup /></AuthGuard>} />
          {/* Fleet owner panel */}
          <Route path='/vendor-home' element={<Navigate to='/vendor' replace />} />
          <Route path='/vendor' element={
            <VendorProtectWrapper>
              <VendorLayout />
            </VendorProtectWrapper>
          }>
            <Route index element={<VendorDashboard />} />
            <Route path='drivers' element={<VendorDrivers />} />
            <Route path='drivers/:id' element={<VendorDriverDetail />} />
            <Route path='vehicles' element={<VendorVehicles />} />
            <Route path='orders' element={<VendorOrders />} />
            <Route path='account' element={<VendorAccount />} />
            <Route path='*' element={<Navigate to='/vendor' replace />} />
          </Route>
          <Route path='/forgot-password' element={<ForgotPassword />} />

          {/* Riding pages — protected with user & captain auth wrappers */}
          <Route path='/riding' element={
            <UserProtectWrapper>
              <Riding />
            </UserProtectWrapper>
          } />
          <Route path='/captain-riding' element={
            <CaptainProtectWrapper>
              <CaptainRiding />
            </CaptainProtectWrapper>
          } />

          <Route path='/profile' element={
            <UserProtectWrapper>
              <Profile />
            </UserProtectWrapper>
          } />
          <Route path='/orders' element={
            <UserProtectWrapper>
              <Orders />
            </UserProtectWrapper>
          } />
          <Route path='/captain-orders' element={
            <CaptainProtectWrapper>
              <CaptainOrders />
            </CaptainProtectWrapper>
          } />
          <Route path='/captain-profile' element={
            <CaptainProtectWrapper>
              <Profile />
            </CaptainProtectWrapper>
          } />

          {/* Protected user routes */}
          <Route path='/home' element={
            <UserProtectWrapper>
              <Home />
            </UserProtectWrapper>
          } />
          <Route path='/user/logout' element={
            <UserProtectWrapper>
              <UserLogout />
            </UserProtectWrapper>
          } />

          {/* Protected captain routes */}
          <Route path='/captain-home' element={
            <CaptainProtectWrapper>
              <CaptainHome />
            </CaptainProtectWrapper>
          } />
          <Route path='/captain/logout' element={
            <CaptainProtectWrapper>
              <CaptainLogout />
            </CaptainProtectWrapper>
          } />

          {/* Admin panel — uses its own token (adminToken), separate from rider/captain sessions */}
          <Route path='/admin/login' element={<AdminLogin />} />
          <Route path='/admin' element={
            <AdminProtectWrapper>
              <AdminLayout />
            </AdminProtectWrapper>
          }>
            <Route index element={<AdminDashboard />} />
            <Route path='live' element={<AdminLive />} />
            <Route path='rides' element={<AdminRides />} />
            <Route path='rides/:id' element={<AdminRideDetail />} />
            <Route path='captains' element={<AdminCaptains />} />
            <Route path='captains/:id' element={<AdminCaptainDetail />} />
            <Route path='riders' element={<AdminRiders />} />
            <Route path='riders/:id' element={<AdminRiderDetail />} />
            <Route path='fleet-owners' element={<AdminVendors />} />
            <Route path='fleet-owners/:id' element={<AdminVendorDetail />} />
            <Route path='reports' element={<AdminReports />} />
            <Route path='fares' element={<AdminFareSettings />} />
            <Route path='commission' element={<AdminCommission />} />
            <Route path='offers' element={<AdminPromos key='offer' kind='offer' />} />
            <Route path='coupons' element={<AdminPromos key='coupon' kind='coupon' />} />
            <Route path='integrations' element={<AdminIntegrations />} />
            <Route path='notifications' element={<AdminNotifications />} />
            <Route path='admins' element={<AdminAdmins />} />
            <Route path='account' element={<AdminAccount />} />
            <Route path='*' element={<Navigate to='/admin' replace />} />
          </Route>
        </Routes>
      </Suspense>
    </div>
  )
}

export default App