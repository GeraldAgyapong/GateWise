import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, Search } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'

type AdminSection = 'residents' | 'guards' | 'houses' | 'vehicles'
type EntityStatus = 'active' | 'inactive' | 'suspended' | 'revoked'
type ProfileRole = 'estate_admin' | 'security_guard' | 'resident'

type House = {
  id: string
  house_number: string
  status: EntityStatus
}

type Profile = {
  id: string
  clerk_user_id: string | null
  full_name: string
  email: string | null
  phone: string | null
  role: ProfileRole
  status: EntityStatus
}

type Membership = {
  id: string
  profile_id: string
  house_id: string
  relationship: string
  is_primary_contact: boolean
  status: EntityStatus
}

type Guard = {
  id: string
  profile_id: string
  employee_reference: string | null
  status: EntityStatus
}

type Vehicle = {
  id: string
  house_id: string
  registration_number: string
  make: string | null
  model: string | null
  colour: string | null
  status: EntityStatus
}

type AdminManagementProps = {
  supabase: SupabaseClient
  estateId: string
  initialSection: AdminSection
}

const sectionTitles: Record<AdminSection, string> = {
  residents: 'Residents',
  guards: 'Guards',
  houses: 'Houses',
  vehicles: 'Vehicles',
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

export function AdminManagement({ supabase, estateId, initialSection }: AdminManagementProps) {
  const [section, setSection] = useState(initialSection)
  const [houses, setHouses] = useState<House[]>([])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [guards, setGuards] = useState<Guard[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [houseNumber, setHouseNumber] = useState('')
  const [personName, setPersonName] = useState('')
  const [personEmail, setPersonEmail] = useState('')
  const [personPhone, setPersonPhone] = useState('')
  const [personHouseId, setPersonHouseId] = useState('')
  const [relationship, setRelationship] = useState('Resident')
  const [isPrimaryContact, setIsPrimaryContact] = useState(false)
  const [employeeReference, setEmployeeReference] = useState('')
  const [vehicleHouseId, setVehicleHouseId] = useState('')
  const [registrationNumber, setRegistrationNumber] = useState('')
  const [vehicleMake, setVehicleMake] = useState('')
  const [vehicleModel, setVehicleModel] = useState('')
  const [vehicleColour, setVehicleColour] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    const [houseResult, profileResult, membershipResult, guardResult, vehicleResult] = await Promise.all([
      supabase.from('houses').select('id, house_number, status').eq('estate_id', estateId).order('house_number'),
      supabase.from('profiles').select('id, clerk_user_id, full_name, email, phone, role, status').eq('estate_id', estateId).in('role', ['resident', 'security_guard']).order('full_name'),
      supabase.from('household_memberships').select('id, profile_id, house_id, relationship, is_primary_contact, status'),
      supabase.from('guards').select('id, profile_id, employee_reference, status').eq('estate_id', estateId),
      supabase.from('vehicles').select('id, house_id, registration_number, make, model, colour, status').eq('estate_id', estateId).order('registration_number'),
    ])
    const failedResult = [houseResult, profileResult, membershipResult, guardResult, vehicleResult].find((result) => result.error)
    if (failedResult?.error) {
      setError(failedResult.error.message)
      setLoading(false)
      return
    }

    setHouses((houseResult.data ?? []) as House[])
    setProfiles((profileResult.data ?? []) as Profile[])
    setMemberships((membershipResult.data ?? []) as Membership[])
    setGuards((guardResult.data ?? []) as Guard[])
    setVehicles((vehicleResult.data ?? []) as Vehicle[])
    setLoading(false)
  }, [estateId, supabase])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  const profileById = useMemo(() => new Map(profiles.map((profile) => [profile.id, profile])), [profiles])
  const houseById = useMemo(() => new Map(houses.map((house) => [house.id, house])), [houses])
  const currentPrimaryContact = memberships.find((membership) =>
    membership.house_id === personHouseId && membership.status === 'active' && membership.is_primary_contact,
  )

  const visibleProfiles = profiles.filter((profile) => {
    const belongsToSection = section === 'residents'
      ? profile.role === 'resident'
      : section === 'guards' && profile.role === 'security_guard'
    const query = search.trim().toLowerCase()
    return belongsToSection && (!query || [profile.full_name, profile.email ?? '', profile.phone ?? ''].some((value) => value.toLowerCase().includes(query)))
  })

  const visibleHouses = houses.filter((house) => !search.trim() || house.house_number.toLowerCase().includes(search.trim().toLowerCase()))
  const visibleVehicles = vehicles.filter((vehicle) => {
    const query = search.trim().toLowerCase()
    const houseNumberForVehicle = houseById.get(vehicle.house_id)?.house_number ?? ''
    return !query || [vehicle.registration_number, vehicle.make ?? '', vehicle.model ?? '', houseNumberForVehicle].some((value) => value.toLowerCase().includes(query))
  })

  async function submitHouse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const { error: insertError } = await supabase.from('houses').insert({
      estate_id: estateId,
      house_number: houseNumber.trim(),
    })
    if (insertError) {
      setError(insertError.message)
    } else {
      setHouseNumber('')
      setNotice('House added.')
      await loadData()
    }
    setSaving(false)
  }

  async function submitPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (section === 'residents' && !personHouseId) {
      setError('Select a house for this resident.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')

    const role: ProfileRole = section === 'guards' ? 'security_guard' : 'resident'
    const { data: profile, error: profileError } = await supabase.from('profiles').insert({
      estate_id: estateId,
      role,
      full_name: personName.trim(),
      email: personEmail.trim() || null,
      phone: personPhone.trim() || null,
      status: 'active',
    }).select('id').single()

    if (profileError) {
      setError(profileError.message)
      setSaving(false)
      return
    }

    const followUpResult = role === 'resident'
      ? await (async () => {
          if (isPrimaryContact && currentPrimaryContact) {
            const { error: primaryError } = await supabase
              .from('household_memberships')
              .update({ is_primary_contact: false })
              .eq('id', currentPrimaryContact.id)
            if (primaryError) return { error: primaryError }
          }
          return await supabase.from('household_memberships').insert({
            profile_id: profile.id,
            house_id: personHouseId,
            relationship: relationship.trim(),
            is_primary_contact: isPrimaryContact,
            status: 'active',
          })
        })()
      : await supabase.from('guards').insert({
          profile_id: profile.id,
          estate_id: estateId,
          employee_reference: employeeReference.trim() || null,
          status: 'active',
        })

    if (followUpResult.error) {
      const { error: cleanupError } = await supabase.from('profiles').delete().eq('id', profile.id)
      setError(cleanupError
        ? `The profile was created, but its ${role === 'resident' ? 'household membership' : 'guard record'} failed: ${followUpResult.error.message}. Cleanup also failed: ${cleanupError.message}.`
        : `Could not finish creating this ${role === 'resident' ? 'resident' : 'guard'}: ${followUpResult.error.message}`)
      setSaving(false)
      await loadData()
      return
    }

    setPersonName('')
    setPersonEmail('')
    setPersonPhone('')
    setPersonHouseId('')
    setRelationship('Resident')
    setIsPrimaryContact(false)
    setEmployeeReference('')
    setNotice(`${role === 'resident' ? 'Resident' : 'Guard'} added. Their GateWise sign-in account must be linked before they can use the app.`)
    await loadData()
    setSaving(false)
  }

  async function submitVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const { error: insertError } = await supabase.from('vehicles').insert({
      estate_id: estateId,
      house_id: vehicleHouseId,
      registration_number: registrationNumber.trim().toUpperCase(),
      make: vehicleMake.trim() || null,
      model: vehicleModel.trim() || null,
      colour: vehicleColour.trim() || null,
      status: 'active',
    })
    if (insertError) {
      setError(insertError.message)
    } else {
      setVehicleHouseId('')
      setRegistrationNumber('')
      setVehicleMake('')
      setVehicleModel('')
      setVehicleColour('')
      setNotice('Vehicle added.')
      await loadData()
    }
    setSaving(false)
  }

  async function updateStatus(table: 'houses' | 'profiles' | 'guards' | 'vehicles', id: string, status: EntityStatus) {
    setError('')
    setNotice('')
    const { error: updateError } = await supabase.from(table).update({ status }).eq('id', id)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setNotice('Status updated.')
    await loadData()
  }

  function renderPersonRows() {
    if (visibleProfiles.length === 0) {
      return <tr><td colSpan={5} className="table-empty">No {section} found.</td></tr>
    }
    return visibleProfiles.map((profile) => {
      const membership = memberships.find((item) => item.profile_id === profile.id && item.status === 'active')
      const guard = guards.find((item) => item.profile_id === profile.id)
      const relatedRecord = section === 'residents'
        ? `${houseById.get(membership?.house_id ?? '')?.house_number ?? 'No house'}${membership?.is_primary_contact ? ' · Primary contact' : ''}`
        : guard?.employee_reference || 'No employee reference'
      return (
        <tr key={profile.id}>
          <td><strong>{profile.full_name}</strong><div className="table-subtext">{profile.email ?? 'No email'}{profile.phone ? ` · ${profile.phone}` : ''}</div></td>
          <td>{relatedRecord}</td>
          <td><span className={`badge ${profile.status === 'active' ? 'badge-success' : 'badge-warning'}`}>{profile.status}</span></td>
          <td>{profile.clerk_user_id ? 'Linked' : 'Not linked'}</td>
          <td><button className="table-action" type="button" onClick={() => void updateStatus('profiles', profile.id, profile.status === 'active' ? 'inactive' : 'active')}>{profile.status === 'active' ? 'Deactivate' : 'Reactivate'}</button></td>
        </tr>
      )
    })
  }

  return (
    <section className="admin-management">
      <div className="page-heading admin-page-heading">
        <div>
          <h1>{sectionTitles[section]}</h1>
          <p>Manage estate records. Changes are protected by Supabase row-level security.</p>
        </div>
        <button className="btn btn-secondary" type="button" onClick={() => void loadData()} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Estate management">
        {(['residents', 'guards', 'houses', 'vehicles'] as AdminSection[]).map((item) => (
          <button key={item} type="button" role="tab" aria-selected={section === item} className={`admin-tab ${section === item ? 'selected' : ''}`} onClick={() => { setSection(item); setSearch(''); setError(''); setNotice('') }}>
            {sectionTitles[item]}
          </button>
        ))}
      </div>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}

      <div className="admin-layout">
        <section className="card admin-list-card">
          <div className="card-header">
            <div className="card-title">{sectionTitles[section]} directory</div>
            <label className="admin-search">
              <Search size={15} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${section}`} aria-label={`Search ${section}`} />
            </label>
          </div>
          {loading ? <div className="empty-state">Loading estate records…</div> : (
            <div className="table-scroll">
              <table className="table admin-table">
                {section === 'residents' || section === 'guards' ? (
                  <>
                    <thead><tr><th>Name / contact</th><th>{section === 'residents' ? 'Household' : 'Employee reference'}</th><th>Status</th><th>Account</th><th>Action</th></tr></thead>
                    <tbody>{renderPersonRows()}</tbody>
                  </>
                ) : section === 'houses' ? (
                  <>
                    <thead><tr><th>House</th><th>Residents</th><th>Vehicles</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>
                      {visibleHouses.length ? visibleHouses.map((house) => (
                        <tr key={house.id}>
                          <td><strong>{house.house_number}</strong></td>
                          <td>{memberships.filter((membership) => membership.house_id === house.id && membership.status === 'active').length}</td>
                          <td>{vehicles.filter((vehicle) => vehicle.house_id === house.id).length}</td>
                          <td><span className={`badge ${house.status === 'active' ? 'badge-success' : 'badge-warning'}`}>{house.status}</span></td>
                          <td><button className="table-action" type="button" onClick={() => void updateStatus('houses', house.id, house.status === 'active' ? 'inactive' : 'active')}>{house.status === 'active' ? 'Deactivate' : 'Reactivate'}</button></td>
                        </tr>
                      )) : <tr><td colSpan={5} className="table-empty">No houses found.</td></tr>}
                    </tbody>
                  </>
                ) : (
                  <>
                    <thead><tr><th>Registration</th><th>Vehicle</th><th>House</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>
                      {visibleVehicles.length ? visibleVehicles.map((vehicle) => (
                        <tr key={vehicle.id}>
                          <td><strong>{vehicle.registration_number}</strong></td>
                          <td>{[vehicle.colour, vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Details not provided'}</td>
                          <td>{houseById.get(vehicle.house_id)?.house_number ?? 'Unknown house'}</td>
                          <td><span className={`badge ${vehicle.status === 'active' ? 'badge-success' : vehicle.status === 'suspended' || vehicle.status === 'revoked' ? 'badge-danger' : 'badge-warning'}`}>{vehicle.status}</span></td>
                          <td><select className="status-select" aria-label={`Change status for ${vehicle.registration_number}`} value={vehicle.status} onChange={(event) => void updateStatus('vehicles', vehicle.id, event.target.value as EntityStatus)}><option value="active">Active</option><option value="suspended">Suspended</option><option value="revoked">Revoked</option></select></td>
                        </tr>
                      )) : <tr><td colSpan={5} className="table-empty">No vehicles found.</td></tr>}
                    </tbody>
                  </>
                )}
              </table>
            </div>
          )}
        </section>

        <section className="card admin-form-card">
          <div className="card-header"><div className="card-title"><Plus size={16} /> Add {section === 'residents' ? 'resident' : section === 'guards' ? 'guard' : section === 'houses' ? 'house' : 'vehicle'}</div></div>
          {section === 'houses' ? (
            <form className="admin-form" onSubmit={(event) => void submitHouse(event)}>
              <label>House number<input required value={houseNumber} onChange={(event) => setHouseNumber(event.target.value)} placeholder="e.g. House 245" /></label>
              <button className="btn btn-primary" type="submit" disabled={saving || loading}>{saving ? 'Saving…' : 'Add house'}</button>
            </form>
          ) : section === 'vehicles' ? (
            <form className="admin-form" onSubmit={(event) => void submitVehicle(event)}>
              <label>Destination house<select required value={vehicleHouseId} onChange={(event) => setVehicleHouseId(event.target.value)}><option value="">Select a house</option>{houses.filter((house) => house.status === 'active').map((house) => <option key={house.id} value={house.id}>{house.house_number}</option>)}</select></label>
              <label>Registration number<input required value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} placeholder="e.g. GR 2487-24" /></label>
              <div className="form-grid">
                <label>Make<input value={vehicleMake} onChange={(event) => setVehicleMake(event.target.value)} /></label>
                <label>Model<input value={vehicleModel} onChange={(event) => setVehicleModel(event.target.value)} /></label>
              </div>
              <label>Colour<input value={vehicleColour} onChange={(event) => setVehicleColour(event.target.value)} /></label>
              <button className="btn btn-primary" type="submit" disabled={saving || loading || houses.length === 0}>{saving ? 'Saving…' : 'Add vehicle'}</button>
              {houses.length === 0 && <p className="form-help">Add a house before registering a vehicle.</p>}
            </form>
          ) : (
            <form className="admin-form" onSubmit={(event) => void submitPerson(event)}>
              <label>Full name<input required value={personName} onChange={(event) => setPersonName(event.target.value)} /></label>
              <label>Email<input type="email" value={personEmail} onChange={(event) => setPersonEmail(event.target.value)} /></label>
              <label>Phone<input type="tel" value={personPhone} onChange={(event) => setPersonPhone(event.target.value)} /></label>
              {section === 'residents' ? (
                <>
                  <label>House<select required value={personHouseId} onChange={(event) => setPersonHouseId(event.target.value)}><option value="">Select a house</option>{houses.filter((house) => house.status === 'active').map((house) => <option key={house.id} value={house.id}>{house.house_number}</option>)}</select></label>
                  <label>Relationship<input required value={relationship} onChange={(event) => setRelationship(event.target.value)} /></label>
                  <label className="checkbox-field"><input type="checkbox" checked={isPrimaryContact} onChange={(event) => setIsPrimaryContact(event.target.checked)} /> Primary household contact</label>
                </>
              ) : <label>Employee reference<input value={employeeReference} onChange={(event) => setEmployeeReference(event.target.value)} /></label>}
              <button className="btn btn-primary" type="submit" disabled={saving || loading || (section === 'residents' && houses.length === 0)}>{saving ? 'Saving…' : `Add ${section === 'residents' ? 'resident' : 'guard'}`}</button>
              {section === 'residents' && houses.length === 0 && <p className="form-help">Add a house before adding a resident.</p>}
              <p className="form-help">This creates an estate record, not a Clerk login. Link their Clerk account separately before granting app access.</p>
            </form>
          )}
        </section>
      </div>
    </section>
  )
}
