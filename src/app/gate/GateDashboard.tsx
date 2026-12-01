import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { CarFront, LogOut, Search, UserPlus } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'

type DashboardView = 'dashboard' | 'vehicle-search' | 'visitor-requests' | 'access-history'
type Vehicle = {
  id: string
  registration_number: string
  make: string | null
  model: string | null
  colour: string | null
  status: string
  house_id: string
}
type House = { id: string; house_number: string; status: string }
type VisitorRequest = {
  id: string
  house_id: string
  visitor_name: string | null
  visitor_phone: string | null
  vehicle_registration: string
  vehicle_make: string | null
  vehicle_colour: string | null
  contact_phone_snapshot: string | null
  status: string
  created_at: string
  expires_at: string | null
}
type VisitorPass = Pick<VisitorRequest, 'id' | 'house_id' | 'visitor_name' | 'vehicle_registration' | 'vehicle_make' | 'vehicle_colour' | 'status' | 'expires_at'>
type AccessSession = {
  id: string
  vehicle_id: string | null
  visitor_request_id: string | null
  registration_snapshot: string
  entry_at: string | null
  exit_at: string | null
  status: string
}
type VehicleSearchResult = {
  match: boolean
  reason?: string
  accessDecision?: 'resident_vehicle' | 'visitor_approved' | 'ineligible'
  accessMessage?: string
  visitorRequestId?: string
  vehicle?: {
    id: string
    registrationNumber: string
    make: string | null
    model: string | null
    colour: string | null
    status: string
  }
  household?: {
    houseId: string
    houseNumber: string
    primaryContact: string | null
    primaryContactPhone: string | null
  }
}
type GateDashboardProps = {
  supabase: SupabaseClient
  estateId: string
  role: string | null
  userName: string
  view: DashboardView
}

function localDateTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timezone: string) {
  const desired = Date.UTC(year, month - 1, day, hour, minute)
  let timestamp = desired
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]))
    const observed = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    )
    const difference = desired - observed
    if (difference === 0) break
    timestamp += difference
  }

  return new Date(timestamp).toISOString()
}

function getLocalDayBounds(date: Date, timezone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date).map((part) => [part.type, part.value]),
  )
  const year = Number(parts.year)
  const month = Number(parts.month)
  const day = Number(parts.day)
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1))

  return {
    start: localDateTimeToUtc(year, month, day, 0, 0, timezone),
    end: localDateTimeToUtc(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate(), 0, 0, timezone),
  }
}

function formatTime(value: string | null, timezone: string) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'An unexpected error occurred.'
}

export function GateDashboard({ supabase, estateId, role, userName, view }: GateDashboardProps) {
  const [timezone, setTimezone] = useState('Africa/Accra')
  const [gateId, setGateId] = useState<string | null>(null)
  const [gateName, setGateName] = useState('Main Gate')
  const [insideCount, setInsideCount] = useState(0)
  const [todayCount, setTodayCount] = useState(0)
  const [pendingCount, setPendingCount] = useState(0)
  const [houses, setHouses] = useState<House[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [visitorRequests, setVisitorRequests] = useState<VisitorRequest[]>([])
  const [sessions, setSessions] = useState<AccessSession[]>([])
  const [insideSessions, setInsideSessions] = useState<AccessSession[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [registration, setRegistration] = useState('')
  const [searchResult, setSearchResult] = useState<VehicleSearchResult | null>(null)
  const [searchMessage, setSearchMessage] = useState('')
  const [showVisitorForm, setShowVisitorForm] = useState(false)
  const [visitorHouseId, setVisitorHouseId] = useState('')
  const [visitorName, setVisitorName] = useState('')
  const [visitorPhone, setVisitorPhone] = useState('')
  const [visitorRegistration, setVisitorRegistration] = useState('')
  const [visitorMake, setVisitorMake] = useState('')
  const [visitorColour, setVisitorColour] = useState('')
  const [showAllEntries, setShowAllEntries] = useState(view === 'access-history')
  const isGuard = role === 'security_guard'
  const canOperateGate = isGuard && Boolean(gateId)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    if (!estateId) {
      setLoading(false)
      return
    }
    const estateResult = await supabase.from('estates').select('timezone').eq('id', estateId).maybeSingle()
    if (estateResult.error) {
      setError(estateResult.error.message)
      setLoading(false)
      return
    }
    const resolvedTimezone = estateResult.data?.timezone || 'Africa/Accra'
    setTimezone(resolvedTimezone)
    const dayBounds = getLocalDayBounds(new Date(), resolvedTimezone)
    const [
      gateResult,
      insideCountResult,
      todayCountResult,
      pendingCountResult,
      insideResult,
      recentResult,
      pendingResult,
      houseResult,
    ] = await Promise.all([
      supabase.from('gates').select('id, name').eq('estate_id', estateId).eq('status', 'active').order('name').limit(1).maybeSingle(),
      supabase.from('access_sessions').select('id', { count: 'exact', head: true }).eq('estate_id', estateId).eq('status', 'inside'),
      supabase.from('access_sessions').select('id', { count: 'exact', head: true }).eq('estate_id', estateId).gte('entry_at', dayBounds.start).lt('entry_at', dayBounds.end),
      supabase.from('visitor_requests').select('id', { count: 'exact', head: true }).eq('estate_id', estateId).eq('status', 'pending'),
      supabase.from('access_sessions').select('id, vehicle_id, visitor_request_id, registration_snapshot, entry_at, exit_at, status').eq('estate_id', estateId).eq('status', 'inside').order('entry_at', { ascending: false }).limit(50),
      supabase.from('access_sessions').select('id, vehicle_id, visitor_request_id, registration_snapshot, entry_at, exit_at, status').eq('estate_id', estateId).order('entry_at', { ascending: false }).limit(50),
      supabase.from('visitor_requests').select('id, house_id, visitor_name, visitor_phone, vehicle_registration, vehicle_make, vehicle_colour, contact_phone_snapshot, status, created_at, expires_at').eq('estate_id', estateId).in('status', ['pending', 'approved']).order('created_at', { ascending: false }).limit(50),
      supabase.from('houses').select('id, house_number, status').eq('estate_id', estateId).eq('status', 'active').order('house_number'),
    ])

    const failedResult = [
      gateResult, insideCountResult, todayCountResult, pendingCountResult,
      insideResult, recentResult, pendingResult, houseResult,
    ].find((result) => result.error)
    if (failedResult?.error) {
      setError(failedResult.error.message)
      setLoading(false)
      return
    }

    setGateId(gateResult.data?.id ?? null)
    setGateName(gateResult.data?.name ?? 'Main Gate')
    setInsideCount(insideCountResult.count ?? 0)
    setTodayCount(todayCountResult.count ?? 0)
    setPendingCount(pendingCountResult.count ?? 0)
    setHouses((houseResult.data ?? []) as House[])
    const nextInside = (insideResult.data ?? []) as AccessSession[]
    const nextRecent = (recentResult.data ?? []) as AccessSession[]
    const nextPending = (pendingResult.data ?? []) as VisitorRequest[]
    const vehicleIds = [...new Set([...nextInside, ...nextRecent].flatMap((session) => session.vehicle_id ? [session.vehicle_id] : []))]
    const requestIds = [...new Set([
      ...[...nextInside, ...nextRecent].flatMap((session) => session.visitor_request_id ? [session.visitor_request_id] : []),
      ...nextPending.map((request) => request.id),
    ])]
    const [vehicleResult, requestDetailsResult] = await Promise.all([
      vehicleIds.length
        ? supabase.from('vehicles').select('id, registration_number, make, model, colour, status, house_id').eq('estate_id', estateId).in('id', vehicleIds)
        : Promise.resolve({ data: [], error: null }),
      requestIds.length
        ? supabase.from('visitor_requests').select('id, house_id, visitor_name, visitor_phone, vehicle_registration, vehicle_make, vehicle_colour, contact_phone_snapshot, status, created_at, expires_at').eq('estate_id', estateId).in('id', requestIds)
        : Promise.resolve({ data: [], error: null }),
    ])

    const detailsFailure = [vehicleResult, requestDetailsResult].find((result) => result.error)
    if (detailsFailure?.error) {
      setError(detailsFailure.error.message)
      setLoading(false)
      return
    }
    setInsideSessions(nextInside)
    setSessions(nextRecent)
    setVehicles((vehicleResult.data ?? []) as Vehicle[])
    setVisitorRequests((requestDetailsResult.data ?? []) as VisitorRequest[])
    setLoading(false)
  }, [estateId, supabase])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    setShowAllEntries(view === 'access-history')
    if (view === 'vehicle-search') document.getElementById('vehicle-search')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (view === 'visitor-requests') document.getElementById('visitor-requests')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (view === 'access-history') document.getElementById('recent-entries')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [view])

  const houseById = useMemo(() => new Map(houses.map((house) => [house.id, house])), [houses])
  const vehicleById = useMemo(() => new Map(vehicles.map((vehicle) => [vehicle.id, vehicle])), [vehicles])
  const requestById = useMemo(() => new Map(visitorRequests.map((request) => [request.id, request])), [visitorRequests])
  const insideByVehicleId = useMemo(() => new Map(
    insideSessions.filter((session) => session.vehicle_id).map((session) => [session.vehicle_id as string, session]),
  ), [insideSessions])
  const insideByRequestId = useMemo(() => new Map(
    insideSessions.filter((session) => session.visitor_request_id).map((session) => [session.visitor_request_id as string, session]),
  ), [insideSessions])

  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date())

  async function searchVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSearchMessage('')
    setSearchResult(null)
    const cleanRegistration = registration.trim()
    if (!cleanRegistration) {
      setSearchMessage('Enter a vehicle registration number.')
      return
    }
    setSaving(true)

    let residentResult: VehicleSearchResult | null = null
    if (isGuard) {
      const { data, error: searchError } = await supabase.rpc('search_resident_vehicle', { p_registration: cleanRegistration })
      if (searchError) {
        setError(searchError.message)
        setSaving(false)
        return
      }
      const result = data as VehicleSearchResult
      if (result.match) residentResult = result
    } else {
      const normalized = cleanRegistration.toUpperCase().replace(/[^A-Z0-9]/g, '')
      const { data, error: lookupError } = await supabase
        .from('vehicles')
        .select('id, registration_number, make, model, colour, status, house_id')
        .eq('estate_id', estateId)
        .eq('normalized_registration_number', normalized)
        .maybeSingle()
      if (lookupError) {
        setError(lookupError.message)
        setSaving(false)
        return
      } else if (data) {
        const vehicle = data as Vehicle
        const house = houseById.get(vehicle.house_id)
        residentResult = {
          match: true,
          accessDecision: vehicle.status === 'active' ? 'resident_vehicle' : 'ineligible',
          vehicle: {
            id: vehicle.id,
            registrationNumber: vehicle.registration_number,
            make: vehicle.make,
            model: vehicle.model,
            colour: vehicle.colour,
            status: vehicle.status,
          },
          household: {
            houseId: vehicle.house_id,
            houseNumber: house?.house_number ?? 'Unknown house',
            primaryContact: null,
            primaryContactPhone: null,
          },
        }
      }
    }

    if (residentResult?.vehicle?.status === 'active') {
      setSearchResult(residentResult)
      setSaving(false)
      return
    }

    const normalized = cleanRegistration.toUpperCase().replace(/[^A-Z0-9]/g, '')
    const { data: passData, error: passError } = await supabase
      .from('visitor_requests')
      .select('id, house_id, visitor_name, vehicle_registration, vehicle_make, vehicle_colour, status, expires_at')
      .eq('estate_id', estateId)
      .eq('normalized_vehicle_registration', normalized)
      .in('status', ['pending', 'approved'])
      .order('created_at', { ascending: false })
      .limit(50)

    if (passError) {
      setError(passError.message)
      setSaving(false)
      return
    }

    const visitorRequestsForVehicle = (passData ?? []) as VisitorPass[]
    const now = Date.now()
    const approvedPass = visitorRequestsForVehicle.find((request) =>
      request.status === 'approved' && (!request.expires_at || new Date(request.expires_at).getTime() > now),
    )
    if (approvedPass) {
      const house = houseById.get(approvedPass.house_id)
      setSearchResult({
        match: true,
        accessDecision: 'visitor_approved',
        accessMessage: 'Approved visitor · allowed to enter',
        visitorRequestId: approvedPass.id,
        vehicle: {
          id: '',
          registrationNumber: approvedPass.vehicle_registration,
          make: approvedPass.vehicle_make,
          model: null,
          colour: approvedPass.vehicle_colour,
          status: 'approved',
        },
        household: {
          houseId: approvedPass.house_id,
          houseNumber: house?.house_number ?? 'Unknown house',
          primaryContact: null,
          primaryContactPhone: null,
        },
      })
    } else {
      const pendingPass = visitorRequestsForVehicle.find((request) => request.status === 'pending')
      const status = residentResult?.vehicle?.status
      setSearchResult({
        match: false,
        accessDecision: 'ineligible',
        accessMessage: pendingPass
          ? 'Visitor request pending · not allowed until approved'
          : status && status !== 'active'
            ? `Resident vehicle ${status} · not allowed`
            : 'Not allowed · no active resident vehicle or approved visitor pass found',
        vehicle: residentResult?.vehicle ?? {
          id: '',
          registrationNumber: cleanRegistration,
          make: null,
          model: null,
          colour: null,
          status: 'not_allowed',
        },
        household: residentResult?.household,
      })
    }

    setSaving(false)
  }

  async function recordEntry(vehicleId?: string, visitorRequestId?: string) {
    if (!canOperateGate || !gateId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: entryError } = await supabase.rpc(
      visitorRequestId ? 'record_visitor_entry' : 'record_resident_entry',
      visitorRequestId
        ? { p_visitor_request_id: visitorRequestId, p_gate_id: gateId }
        : { p_vehicle_id: vehicleId, p_gate_id: gateId },
    )
    if (entryError) {
      setError(entryError.message)
    } else {
      setNotice('Vehicle entry recorded.')
      await loadData()
    }
    setSaving(false)
  }

  async function recordExit(sessionId: string) {
    if (!canOperateGate || !gateId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: exitError } = await supabase.rpc('record_vehicle_exit', { p_session_id: sessionId, p_gate_id: gateId })
    if (exitError) {
      setError(exitError.message)
    } else {
      setNotice('Vehicle exit recorded.')
      await loadData()
    }
    setSaving(false)
  }

  async function createVisitorRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canOperateGate || !gateId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: createError } = await supabase.rpc('create_visitor_request', {
      p_house_id: visitorHouseId,
      p_gate_id: gateId,
      p_visitor_name: visitorName.trim() || null,
      p_visitor_phone: visitorPhone.trim() || null,
      p_vehicle_registration: visitorRegistration.trim().toUpperCase(),
      p_vehicle_make: visitorMake.trim() || null,
      p_vehicle_colour: visitorColour.trim() || null,
    })
    if (createError) {
      setError(createError.message)
    } else {
      setNotice('Visitor request recorded. Call the household contact for authorization.')
      setVisitorHouseId('')
      setVisitorName('')
      setVisitorPhone('')
      setVisitorRegistration('')
      setVisitorMake('')
      setVisitorColour('')
      setShowVisitorForm(false)
      await loadData()
    }
    setSaving(false)
  }

  async function decideVisitor(requestId: string, decision: 'approved' | 'rejected' | 'no_answer') {
    if (!canOperateGate || !gateId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: decisionError } = await supabase.rpc('record_visitor_decision', {
      p_visitor_request_id: requestId,
      p_gate_id: gateId,
      p_decision: decision,
    })
    if (decisionError) {
      setError(decisionError.message)
    } else {
      setNotice(`Visitor request marked ${decision.replace('_', ' ')}.`)
      await loadData()
    }
    setSaving(false)
  }

  function getSessionDescription(session: AccessSession) {
    const vehicle = session.vehicle_id ? vehicleById.get(session.vehicle_id) : null
    const request = session.visitor_request_id ? requestById.get(session.visitor_request_id) : null
    const houseNumber = request ? houseById.get(request.house_id)?.house_number : vehicle ? houseById.get(vehicle.house_id)?.house_number : null
    return {
      vehicle: vehicle ? [vehicle.colour, vehicle.make, vehicle.model].filter(Boolean).join(' ') : request ? [request.vehicle_colour, request.vehicle_make].filter(Boolean).join(' ') : '',
      destination: houseNumber ?? (request ? 'Visitor' : 'Estate'),
      type: request ? 'Visitor' : 'Resident',
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{view === 'dashboard' ? `Good morning, ${userName}` : view === 'vehicle-search' ? 'Vehicle search' : view === 'visitor-requests' ? 'Visitor requests' : 'Access history'}</h1>
          <p>{gateName} · {dateLabel}</p>
        </div>
        <button className="btn btn-secondary" type="button" onClick={() => void loadData()} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {!canOperateGate && role && (
        <div className="notice notice-warning" role="status">
          Search and gate record actions require an active security guard profile and an active gate. Estate metrics and vehicle lookup remain available.
        </div>
      )}

      <section className="search-panel" aria-label="Vehicle search" id="vehicle-search">
        <div className="search-panel-label">Find a vehicle</div>
        <form className="search-row" onSubmit={(event) => void searchVehicle(event)}>
          <div className="search-input-wrap">
            <Search size={18} />
            <input
              className="search-input"
              value={registration}
              onChange={(event) => setRegistration(event.target.value)}
              placeholder="Enter registration number"
              aria-label="Vehicle registration number"
            />
          </div>
          <button className="btn btn-primary btn-search" type="submit" disabled={saving || loading}><Search size={16} /> {saving ? 'Searching…' : 'Search'}</button>
          <button className="btn btn-secondary" type="button" onClick={() => { setShowVisitorForm((visible) => !visible); setSearchMessage('') }} disabled={!canOperateGate}>
            <UserPlus size={16} /> Register visitor
          </button>
        </form>
        {searchMessage && <p className="form-help" role="status">{searchMessage}</p>}
        {searchResult?.vehicle && (
          <div className={`search-result ${searchResult.accessDecision === 'ineligible' ? 'search-result-denied' : 'search-result-allowed'}`} role="status">
            <strong>{searchResult.vehicle.registrationNumber}</strong>
            <span>{[searchResult.vehicle.colour, searchResult.vehicle.make, searchResult.vehicle.model].filter(Boolean).join(' ') || 'Vehicle details unavailable'}</span>
            <span>{searchResult.household?.houseNumber ?? 'Unknown house'}{searchResult.household?.primaryContact ? ` · ${searchResult.household.primaryContact}` : ''}</span>
            <span className={`badge ${searchResult.accessDecision === 'ineligible' ? 'badge-danger' : 'badge-success'}`}>
              {searchResult.accessMessage ?? (searchResult.accessDecision === 'resident_vehicle' ? 'Resident vehicle · allowed to enter' : `Vehicle ${searchResult.vehicle.status}`)}
            </span>
            {canOperateGate && searchResult.accessDecision === 'resident_vehicle' && (
              insideByVehicleId.has(searchResult.vehicle.id)
                ? <button className="exit-button" type="button" disabled={saving} onClick={() => {
                    const session = insideByVehicleId.get(searchResult.vehicle!.id)
                    if (session) void recordExit(session.id)
                  }}>Record exit</button>
                : <button className="exit-button" type="button" disabled={saving} onClick={() => {
                    const vehicleId = searchResult.vehicle?.id
                    if (vehicleId) void recordEntry(vehicleId)
                  }}>Record entry</button>
            )}
            {canOperateGate && searchResult.accessDecision === 'visitor_approved' && searchResult.visitorRequestId && (
              insideByRequestId.has(searchResult.visitorRequestId)
                ? <button className="exit-button" type="button" disabled={saving} onClick={() => {
                    const session = insideByRequestId.get(searchResult.visitorRequestId!)
                    if (session) void recordExit(session.id)
                  }}>Record exit</button>
                : <button className="exit-button" type="button" disabled={saving} onClick={() => void recordEntry(undefined, searchResult.visitorRequestId)}>Record entry</button>
            )}
          </div>
        )}
      </section>

      {showVisitorForm && (
        <section className="card admin-form-card visitor-form-card">
          <div className="card-header"><div className="card-title">Register visitor</div></div>
          <form className="admin-form" onSubmit={(event) => void createVisitorRequest(event)}>
            <label>Destination house<select required value={visitorHouseId} onChange={(event) => setVisitorHouseId(event.target.value)}><option value="">Select a house</option>{houses.map((house) => <option key={house.id} value={house.id}>{house.house_number}</option>)}</select></label>
            <label>Visitor name<input value={visitorName} onChange={(event) => setVisitorName(event.target.value)} /></label>
            <label>Visitor phone<input type="tel" value={visitorPhone} onChange={(event) => setVisitorPhone(event.target.value)} /></label>
            <label>Vehicle registration<input required value={visitorRegistration} onChange={(event) => setVisitorRegistration(event.target.value)} /></label>
            <div className="form-grid">
              <label>Vehicle make<input value={visitorMake} onChange={(event) => setVisitorMake(event.target.value)} /></label>
              <label>Vehicle colour<input value={visitorColour} onChange={(event) => setVisitorColour(event.target.value)} /></label>
            </div>
            <p className="form-help">The app records the request; call the primary household contact to approve or decline entry.</p>
            <button className="btn btn-primary" type="submit" disabled={saving || houses.length === 0}>{saving ? 'Saving…' : 'Create visitor request'}</button>
            {houses.length === 0 && <p className="form-help">No active houses are available.</p>}
          </form>
        </section>
      )}

      <section className="stats-grid" aria-label="Gate summary">
        <button className="stat-card stat-card-button" type="button" onClick={() => document.getElementById('vehicles-inside')?.scrollIntoView({ behavior: 'smooth' })}>
          <div className="stat-icon"><CarFront size={20} /></div>
          <div className="stat-copy"><div className="stat-label">Vehicles inside</div><div className="stat-value">{loading ? '…' : insideCount}</div></div>
        </button>
        <button className="stat-card stat-card-button" type="button" onClick={() => document.getElementById('visitor-requests')?.scrollIntoView({ behavior: 'smooth' })}>
          <div className="stat-icon"><UserPlus size={20} /></div>
          <div className="stat-copy"><div className="stat-label">Pending visitors</div><div className="stat-value">{loading ? '…' : pendingCount}</div></div>
        </button>
        <button className="stat-card stat-card-button" type="button" onClick={() => { setShowAllEntries(true); document.getElementById('recent-entries')?.scrollIntoView({ behavior: 'smooth' }) }}>
          <div className="stat-icon"><LogOut size={20} /></div>
          <div className="stat-copy"><div className="stat-label">Entries today</div><div className="stat-value">{loading ? '…' : todayCount}</div></div>
        </button>
      </section>

      <section className="dashboard-grid">
        <div className="card" id="recent-entries">
          <div className="card-header">
            <div className="card-title">{view === 'access-history' ? 'Access history' : 'Recent entries'}</div>
            <button className="card-action" type="button" onClick={() => setShowAllEntries((show) => !show)}>{showAllEntries ? 'Show recent' : 'View all'}</button>
          </div>
          {loading ? <div className="empty-state">Loading access history…</div> : sessions.length === 0 ? <div className="empty-state">No vehicle entries recorded yet.</div> : (
            <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Vehicle</th><th>Destination</th><th>Type</th><th>Status</th><th>Time</th></tr></thead>
                <tbody>
                  {(showAllEntries ? sessions : sessions.slice(0, 5)).map((session) => {
                    const details = getSessionDescription(session)
                    return (
                      <tr key={session.id}>
                        <td><div className="plate">{session.registration_snapshot}</div><div className="house">{details.vehicle}</div></td>
                        <td>{details.destination}</td>
                        <td>{details.type}</td>
                        <td><span className={`badge ${session.status === 'inside' ? 'badge-success' : 'badge-warning'}`}>{session.status === 'inside' ? 'Inside' : 'Exited'}</span></td>
                        <td>{formatTime(session.entry_at, timezone)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card" id="vehicles-inside">
          <div className="card-header"><div className="card-title">Vehicles inside</div><span className="card-action">{loading ? '…' : insideCount}</span></div>
          <div className="inside-list">
            {loading ? <div className="empty-state">Loading vehicles…</div> : insideSessions.length === 0 ? <div className="empty-state">No vehicles are currently recorded inside.</div> : (
              insideSessions.map((session) => {
                const details = getSessionDescription(session)
                return (
                  <div className="inside-item" key={session.id}>
                    <div><div className="plate">{session.registration_snapshot}</div><div className="inside-time">{details.destination} · entered {formatTime(session.entry_at, timezone)}</div></div>
                    {canOperateGate && <button className="exit-button" type="button" disabled={saving} onClick={() => void recordExit(session.id)}>Record exit</button>}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </section>

      <section className="card visitor-requests-card" id="visitor-requests">
        <div className="card-header"><div className="card-title">Pending visitor requests</div><span className="card-action">{loading ? '…' : pendingCount}</span></div>
        {loading ? <div className="empty-state">Loading visitor requests…</div> : visitorRequests.length === 0 ? <div className="empty-state">No visitor requests awaiting approval.</div> : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Visitor / vehicle</th><th>Destination</th><th>Call household contact</th><th>Decision</th></tr></thead>
              <tbody>
                {visitorRequests.map((request) => (
                  <tr key={request.id}>
                    <td><strong>{request.visitor_name || 'Visitor'}</strong><div className="table-subtext">{request.vehicle_registration} · {[request.vehicle_colour, request.vehicle_make].filter(Boolean).join(' ')}</div></td>
                    <td>{houseById.get(request.house_id)?.house_number ?? 'Unknown house'}</td>
                    <td>{request.contact_phone_snapshot ? <a href={`tel:${request.contact_phone_snapshot}`}>{request.contact_phone_snapshot}</a> : 'No contact number'}</td>
                    <td>
                      {request.status === 'approved' ? <div className="visitor-decision-actions">
                        <span className="badge badge-success">Approved</span>
                        {canOperateGate && (insideByRequestId.has(request.id)
                          ? <button className="exit-button" type="button" disabled={saving} onClick={() => {
                              const session = insideByRequestId.get(request.id)
                              if (session) void recordExit(session.id)
                            }}>Record exit</button>
                          : <button className="exit-button" type="button" disabled={saving} onClick={() => void recordEntry(undefined, request.id)}>Record entry</button>)}
                      </div> : canOperateGate ? <div className="visitor-decision-actions">
                        <button className="table-action" type="button" disabled={saving} onClick={() => void decideVisitor(request.id, 'approved')}>Approved</button>
                        <button className="table-action" type="button" disabled={saving} onClick={() => void decideVisitor(request.id, 'rejected')}>Declined</button>
                        <button className="table-action" type="button" disabled={saving} onClick={() => void decideVisitor(request.id, 'no_answer')}>No answer</button>
                      </div> : <span className="badge badge-warning">Awaiting call</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
