import { useEffect, useState } from 'react'
import { Show, SignInButton, SignUpButton, UserButton, useUser } from '@clerk/react'
import {
  Bell,
  CarFront,
  LayoutDashboard,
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
import { GateDashboard } from './app/gate/GateDashboard'
import { useSupabase } from './lib/supabase'

const navItems = [
  { label: 'Gate Dashboard', icon: LayoutDashboard, page: 'dashboard' },
  { label: 'Vehicle Search', icon: Search, page: 'vehicle-search' },
  { label: 'Visitor Requests', icon: UserPlus, page: 'visitor-requests' },
  { label: 'Access History', icon: ClipboardList, page: 'access-history' },
]

type AdminSection = 'residents' | 'guards' | 'houses' | 'vehicles'
type PageSection = 'dashboard' | AdminSection | 'vehicle-search' | 'visitor-requests' | 'access-history'

export function App() {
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
            <button className={`nav-link ${page === item.page ? 'active' : ''}`} key={item.label} onClick={() => { setPage(item.page as PageSection); setMobileMenuOpen(false) }}>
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
          <div className="topbar-title">{page === 'dashboard' ? 'Gate dashboard' : `${page[0].toUpperCase()}${page.slice(1).replace('-', ' ')}`}</div>
          <div className="topbar-actions">
            <div className="connection-status"><span className="status-dot" /> <Wifi size={14} /> Connected</div>
            <button className="icon-button" aria-label="Notifications"><Bell size={17} /></button>
          <UserButton />
          </div>
        </header>

        <div className="content">
          {(['residents', 'guards', 'houses', 'vehicles'] as AdminSection[]).includes(page as AdminSection) && appRole === 'estate_admin' && estateId ? (
            <AdminManagement supabase={supabase} estateId={estateId} initialSection={page as AdminSection} />
          ) : (['residents', 'guards', 'houses', 'vehicles'] as AdminSection[]).includes(page as AdminSection) ? (
            <div className="access-message" role="status">Your profile does not have permission to manage estate records.</div>
          ) : (
            <>
          {profileError && <div className="notice notice-error" role="alert">Could not load your estate profile: {profileError}</div>}
          {!profileLoading && !profileError && !appRole && <div className="notice notice-warning" role="status">Your Clerk sign-in is not linked to an active estate profile yet. Ask an estate administrator to link your account.</div>}
          <GateDashboard
            supabase={supabase}
            estateId={estateId ?? ''}
            role={appRole}
            userName={user?.firstName ?? 'there'}
            view={page === 'vehicle-search' || page === 'visitor-requests' || page === 'access-history' ? page : 'dashboard'}
          />
            </>
          )}
        </div>
      </main>
        </div>
      </Show>
    </>
  )
}
