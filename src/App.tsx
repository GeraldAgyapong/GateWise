import { useEffect, useState } from 'react'
import { Show, SignInButton, SignUpButton, UserButton, useUser } from '@clerk/react'
import {
  Bell,
  CarFront,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  Wifi,
  ClipboardList,
  Building2,
} from 'lucide-react'
import { AdminManagement } from './app/admin/AdminManagement'
import { useSupabase } from './lib/supabase'

const navItems = [
  { label: 'Gate Dashboard', icon: LayoutDashboard },
  { label: 'Vehicle Search', icon: Search },
  { label: 'Visitor Requests', icon: UserPlus },
  { label: 'Access History', icon: ClipboardList },
]

type AdminSection = 'residents' | 'guards' | 'houses' | 'vehicles'
type PageSection = 'dashboard' | AdminSection

const recentEntries = [
  { plate: 'GR 2487-24', vehicle: 'Toyota Corolla', house: 'House 245', time: '08:42', type: 'Resident', status: 'Approved' },
  { plate: 'GT 7312-23', vehicle: 'Hyundai Tucson', house: 'Visitor', time: '08:31', type: 'Visitor', status: 'Approved' },
  { plate: 'GB 1054-20', vehicle: 'Honda Civic', house: 'House 118', time: '08:18', type: 'Resident', status: 'Approved' },
]

export function App() {
  const [plate, setPlate] = useState('')
  const [page, setPage] = useState<PageSection>('dashboard')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [profileLoading, setProfileLoading] = useState(true)
  const [profileError, setProfileError] = useState('')
  const [estateId, setEstateId] = useState<string | null>(null)
  const [appRole, setAppRole] = useState<string | null>(null)
  const { user } = useUser()
  const supabase = useSupabase()
  const userName = user?.fullName ?? user?.primaryEmailAddress?.emailAddress ?? 'there'
  const userInitials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase() || 'U'

  useEffect(() => {
    let active = true
    setProfileLoading(true)
    setProfileError('')
    setEstateId(null)
    setAppRole(null)

    if (!user?.id) {
      setProfileLoading(false)
      return () => { active = false }
    }

    void supabase
      .from('profiles')
      .select('estate_id, role')
      .eq('clerk_user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setProfileError(error.message)
        } else if (data) {
          setEstateId(data.estate_id)
          setAppRole(data.role)
        }
        setProfileLoading(false)
      })

    return () => { active = false }
  }, [supabase, user?.id])

  return (
    <>
      <Show when="signed-out">
        <main className="auth-page">
          <section className="auth-card" aria-labelledby="auth-title">
            <div className="brand-mark auth-brand-mark"><ShieldCheck size={20} /></div>
            <h1 id="auth-title">Welcome to GateWise</h1>
            <p>Sign in to access your estate’s gate operations dashboard.</p>
            <div className="auth-actions">
              <SignInButton mode="modal">
                <button className="btn btn-primary" type="button">Sign in</button>
              </SignInButton>
              <SignUpButton mode="modal">
                <button className="btn btn-secondary" type="button">Create account</button>
              </SignUpButton>
            </div>
          </section>
        </main>
      </Show>

      <Show when="signed-in">
        <div className="app-shell">
      <aside className={`sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><ShieldCheck size={20} /></div>
          <div className="brand-copy">
            <div className="brand-name">GateWise</div>
            <div className="brand-tagline">Smarter access</div>
          </div>
        </div>

        <div className="nav-section-label">Gate operations</div>
        <nav className="nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <button className={`nav-link ${page === 'dashboard' && item.label === 'Gate Dashboard' ? 'active' : ''}`} key={item.label} onClick={() => { setPage('dashboard'); setMobileMenuOpen(false) }}>
              <item.icon size={18} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {appRole === 'estate_admin' && (
          <>
            <div className="nav-section-label" style={{ marginTop: 14 }}>Estate management</div>
            <nav className="nav" aria-label="Estate management navigation">
              {([
                ['residents', Users],
                ['guards', ShieldCheck],
                ['houses', Building2],
                ['vehicles', CarFront],
              ] as const).map(([section, Icon]) => (
                <button className={`nav-link ${page === section ? 'active' : ''}`} key={section} onClick={() => { setPage(section); setMobileMenuOpen(false) }}>
                  <Icon size={18} />
                  <span>{section[0].toUpperCase() + section.slice(1)}</span>
                </button>
              ))}
            </nav>
          </>
        )}

        <div className="sidebar-footer">
          <div className="guard-profile">
            <div className="avatar">{userInitials}</div>
            <div className="guard-meta">
              <div className="guard-name">{userName}</div>
              <div className="guard-shift">Main Gate · Day shift</div>
            </div>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)}><Menu size={18} /></button>
          <div className="topbar-title">{page === 'dashboard' ? 'Gate dashboard' : `${page[0].toUpperCase()}${page.slice(1)}`}</div>
          <div className="topbar-actions">
            <div className="connection-status"><span className="status-dot" /> <Wifi size={14} /> Connected</div>
            <button className="icon-button" aria-label="Notifications"><Bell size={17} /></button>
          <UserButton />
          </div>
        </header>

        <div className="content">
          {page !== 'dashboard' && appRole === 'estate_admin' && estateId ? (
            <AdminManagement supabase={supabase} estateId={estateId} initialSection={page} />
          ) : page !== 'dashboard' ? (
            <div className="access-message" role="status">Your profile does not have permission to manage estate records.</div>
          ) : (
            <>
          {profileError && <div className="notice notice-error" role="alert">Could not load your estate profile: {profileError}</div>}
          {!profileLoading && !profileError && !appRole && <div className="notice notice-warning" role="status">Your Clerk sign-in is not linked to an active estate profile yet. Ask an estate administrator to link your account.</div>}
          <div className="page-heading">
            <div>
              <h1>Good morning, {user?.firstName ?? 'there'}</h1>
              <p>Main Gate · Sunday, 30 November</p>
            </div>
          </div>

          <section className="search-panel" aria-label="Vehicle search">
            <div className="search-panel-label">Find a vehicle</div>
            <div className="search-row">
              <div className="search-input-wrap">
                <Search size={18} />
                <input
                  className="search-input"
                  value={plate}
                  onChange={(event) => setPlate(event.target.value)}
                  placeholder="Enter registration number"
                  aria-label="Vehicle registration number"
                />
              </div>
              <button className="btn btn-primary btn-search"><Search size={16} /> Search</button>
              <button className="btn btn-secondary"><UserPlus size={16} /> Register visitor</button>
            </div>
          </section>

          <section className="stats-grid" aria-label="Gate summary">
            <div className="stat-card">
              <div className="stat-icon"><CarFront size={20} /></div>
              <div className="stat-copy"><div className="stat-label">Vehicles inside</div><div className="stat-value">18</div></div>
            </div>
            <div className="stat-card">
              <div className="stat-icon"><UserPlus size={20} /></div>
              <div className="stat-copy"><div className="stat-label">Pending visitors</div><div className="stat-value">3</div></div>
            </div>
            <div className="stat-card">
              <div className="stat-icon"><LogOut size={20} /></div>
              <div className="stat-copy"><div className="stat-label">Entries today</div><div className="stat-value">47</div></div>
            </div>
          </section>

          <section className="dashboard-grid">
            <div className="card">
              <div className="card-header">
                <div className="card-title">Recent entries</div>
                <button className="card-action">View all</button>
              </div>
              <table className="table">
                <thead><tr><th>Vehicle</th><th>Destination</th><th>Type</th><th>Status</th><th>Time</th></tr></thead>
                <tbody>
                  {recentEntries.map((entry) => (
                    <tr key={`${entry.plate}-${entry.time}`}>
                      <td><div className="plate">{entry.plate}</div><div className="house">{entry.vehicle}</div></td>
                      <td>{entry.house}</td>
                      <td>{entry.type}</td>
                      <td><span className="badge badge-success">{entry.status}</span></td>
                      <td>{entry.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <div className="card-header">
                <div className="card-title">Vehicles inside</div>
                <button className="card-action">View 18</button>
              </div>
              <div className="inside-list">
                {[
                  ['GR 2487-24', 'House 245 · 08:42'],
                  ['GT 7312-23', 'Visitor · 08:31'],
                  ['GB 1054-20', 'House 118 · 08:18'],
                ].map(([plate, details]) => (
                  <div className="inside-item" key={plate}>
                    <div><div className="plate">{plate}</div><div className="inside-time">{details}</div></div>
                    <button className="exit-button">Record exit</button>
                  </div>
                ))}
              </div>
            </div>
          </section>
            </>
          )}
        </div>
      </main>
        </div>
      </Show>
    </>
  )
}
