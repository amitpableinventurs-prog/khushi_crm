import React, { useContext, useState } from 'react'
import vendorApi, { errorMessage } from '../api'
import { VendorDataContext } from '../../pages/VendorProtectWrapper'
import { formatDate } from '../../admin/format'
import { Button, Card, ErrorBanner, Input, PageHeader, SuccessBanner } from '../../admin/ui'
import { FleetCode } from '../shared'

const fromVendor = (v) => ({
  firstname: v.fullname?.firstname || '',
  lastname: v.fullname?.lastname || '',
  businessName: v.businessName || '',
  email: v.email || '',
  phone: v.phone || '',
  address: v.address || '',
  city: v.city || '',
  gstin: v.gstin || '',
})

const Account = () => {
  const { vendor, setVendor } = useContext(VendorDataContext)
  const [ form, setForm ] = useState(() => fromVendor(vendor))
  const [ error, setError ] = useState('')
  const [ notice, setNotice ] = useState('')
  const [ isSaving, setIsSaving ] = useState(false)
  const [ passwords, setPasswords ] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [ passwordError, setPasswordError ] = useState('')
  const [ passwordNotice, setPasswordNotice ] = useState('')
  const set = (key) => (e) => setForm({ ...form, [ key ]: e.target.value })
  const isDirty = JSON.stringify(form) !== JSON.stringify(fromVendor(vendor))

  const save = async (e) => {
    e.preventDefault()
    setIsSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await vendorApi.patch('/profile', {
        fullname: { firstname: form.firstname.trim(), lastname: form.lastname.trim() },
        businessName: form.businessName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        gstin: form.gstin.trim().toUpperCase(),
      })
      setVendor(response.data.vendor)
      setForm(fromVendor(response.data.vendor))
      setNotice('Business details saved.')
    } catch (err) {
      setError(errorMessage(err, 'Could not save your details.'))
    } finally {
      setIsSaving(false)
    }
  }

  const changePassword = async (e) => {
    e.preventDefault()
    setPasswordError('')
    setPasswordNotice('')
    if (passwords.newPassword !== passwords.confirm) {
      setPasswordError('The new passwords do not match.')
      return
    }
    try {
      await vendorApi.patch('/password', { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword })
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' })
      setPasswordNotice('Password changed.')
    } catch (err) {
      setPasswordError(errorMessage(err, 'Could not change the password.'))
    }
  }

  return (
    <div>
      <PageHeader title='Business account' subtitle={`Fleet owner since ${formatDate(vendor.createdAt)}`} />

      <div className='grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 items-start'>
        <Card title='Business details' subtitle='Shown to admins and to the drivers in your fleet'>
          <SuccessBanner>{notice}</SuccessBanner>
          <ErrorBanner>{error}</ErrorBanner>
          <form onSubmit={save} className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
            <Input label='Business / fleet name' required minLength={2} maxLength={120} value={form.businessName} onChange={set('businessName')} className='sm:col-span-2' />
            <Input label='Owner first name' required minLength={3} value={form.firstname} onChange={set('firstname')} />
            <Input label='Owner last name' minLength={3} value={form.lastname} onChange={set('lastname')} />
            <Input label='Phone' type='tel' required minLength={10} maxLength={16} value={form.phone} onChange={set('phone')} />
            <Input label='Email (sign-in)' type='email' required value={form.email} onChange={set('email')} />
            <Input label='Address' maxLength={300} placeholder='Office or parking yard address' value={form.address} onChange={set('address')} className='sm:col-span-2' />
            <Input label='City' maxLength={80} value={form.city} onChange={set('city')} />
            <Input label='GSTIN (optional)' maxLength={15} placeholder='07AABCU9603R1ZX' value={form.gstin} onChange={set('gstin')} className='uppercase' />
            <div className='sm:col-span-2 flex justify-end gap-2 pt-1'>
              {isDirty && <Button variant='ghost' onClick={() => setForm(fromVendor(vendor))}>Discard</Button>}
              <Button variant='primary' type='submit' icon='ri-save-line' disabled={!isDirty || isSaving}>{isSaving ? 'Saving…' : 'Save details'}</Button>
            </div>
          </form>
        </Card>

        <div className='space-y-4'>
          <Card title='Fleet code' subtitle='A driver who already has a driver account enters this in the driver app (Profile → Fleet) to join you.'>
            <FleetCode code={vendor.fleetCode} large />
          </Card>

          <Card title='Change password'>
            <SuccessBanner>{passwordNotice}</SuccessBanner>
            <ErrorBanner>{passwordError}</ErrorBanner>
            <form onSubmit={changePassword} className='space-y-3'>
              <Input label='Current password' type='password' required autoComplete='current-password' value={passwords.currentPassword} onChange={e => setPasswords({ ...passwords, currentPassword: e.target.value })} />
              <Input label='New password' type='password' required minLength={8} autoComplete='new-password' value={passwords.newPassword} onChange={e => setPasswords({ ...passwords, newPassword: e.target.value })} />
              <Input label='Repeat new password' type='password' required minLength={8} autoComplete='new-password' value={passwords.confirm} onChange={e => setPasswords({ ...passwords, confirm: e.target.value })} />
              <div className='flex justify-end'><Button type='submit' icon='ri-lock-password-line'>Change password</Button></div>
            </form>
          </Card>
        </div>
      </div>
    </div>
  )
}

export default Account
