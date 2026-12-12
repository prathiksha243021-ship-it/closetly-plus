import { AuthPanel } from '../auth/AuthContext.jsx'
import { useAuth } from '../auth/useAuth.js'
import { SiteHeader } from '../components/SiteHeader.jsx'

function sanitizeRedirectPath(rawRedirect) {
  if (!rawRedirect || typeof rawRedirect !== 'string') return '/'
  if (!rawRedirect.startsWith('/') || rawRedirect.startsWith('//')) return '/'
  return rawRedirect
}

const VALID_MODES = new Set(['login', 'register', 'admin', 'admin-register', 'forgot', 'admin-forgot'])

export default function AuthPage({ initialMode = 'login', routeUrl = '/login', onNavigate }) {
  const { user, admin, logout, adminLogout } = useAuth()
  const queryString = routeUrl.includes('?') ? routeUrl.slice(routeUrl.indexOf('?')) : ''
  const params = new URLSearchParams(queryString)
  const rawMode = params.get('mode')
  const mode = rawMode && VALID_MODES.has(rawMode) ? rawMode : initialMode
  const isAdminPortal = mode === 'admin' || mode === 'admin-register' || mode === 'admin-forgot'

  const redirectTarget = sanitizeRedirectPath(params.get('redirect'))
  const featureLabel = params.get('feature') || ''
  const registeredFlag = params.get('registered') === '1'
  const resetFlag = params.get('reset') === '1'
  const prefillEmail = params.get('email') || ''
  const queryNotice = params.get('notice') || ''

  const initialNotice = queryNotice
    || (registeredFlag
      ? (isAdminPortal
        ? 'Admin account created successfully. Please sign in.'
        : 'Account created successfully. Please sign in.')
      : resetFlag
        ? 'Password updated successfully. Please sign in with your new password.'
        : '')

  const reason = featureLabel
    ? `Sign in or create an account to access ${featureLabel}.`
    : ''

  const activeSession = isAdminPortal ? admin : user

  const goRoute = (target) => (event) => {
    if (!onNavigate) return
    event.preventDefault()
    onNavigate(target)
  }

  return (
    <div className="shop-page-shell">
      <SiteHeader currentPath={routeUrl.split('?')[0] || '/login'} onNavigate={onNavigate} />

      <main className="shop-main auth-page-main">
        <nav className="auth-route-strip" aria-label="Authentication pages">
          <a
            href="/login"
            className={mode === 'login' || mode === 'forgot' ? 'is-active' : ''}
            onClick={goRoute('/login')}
          >
            User Sign In
          </a>
          <a
            href="/signup"
            className={mode === 'register' ? 'is-active' : ''}
            onClick={goRoute('/signup')}
          >
            User Sign Up
          </a>
          <a
            href="/admin/login"
            className={mode === 'admin' || mode === 'admin-forgot' ? 'is-active' : ''}
            onClick={goRoute('/admin/login')}
          >
            Admin Sign In
          </a>
          <a
            href="/admin/signup"
            className={mode === 'admin-register' ? 'is-active' : ''}
            onClick={goRoute('/admin/signup')}
          >
            Admin Sign Up
          </a>
        </nav>

        {activeSession ? (
          <section className="admin-auth-gate" aria-label="Already signed in">
            <div className="auth-embedded-card">
              <div className="auth-portal-badge-row">
                <span className={`auth-portal-badge${isAdminPortal ? ' is-admin' : ''}`}>
                  {isAdminPortal ? 'Administrator Session Active' : 'Customer Session Active'}
                </span>
              </div>
              <h2>Signed in as <em>{activeSession.name}.</em></h2>
              <p>You are currently signed in with {activeSession.email} ({activeSession.role}).</p>
              <div className="admin-form-actions">
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => onNavigate?.(isAdminPortal ? '/admin' : (redirectTarget !== '/' ? redirectTarget : '/profile'))}
                >
                  {isAdminPortal ? 'Go to Admin Dashboard' : redirectTarget !== '/' ? 'Continue to Selected Feature' : 'Go to User Dashboard'}
                </button>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => onNavigate?.('/')}
                >
                  Back to Home
                </button>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => void (isAdminPortal ? adminLogout() : logout('user'))}
                >
                  {isAdminPortal ? 'Admin Sign Out' : 'User Sign Out'}
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section className="admin-auth-gate" aria-label="Account authentication">
            <AuthPanel
              key={`${mode}-${redirectTarget}-${prefillEmail}-${initialNotice}`}
              embedded
              standalone
              initialMode={mode}
              initialEmail={prefillEmail}
              initialNotice={initialNotice}
              reason={reason}
              onSuccess={() => {
                if (isAdminPortal) {
                  onNavigate?.('/admin')
                } else {
                  onNavigate?.(redirectTarget !== '/' ? redirectTarget : '/profile')
                }
              }}
            />
          </section>
        )}
      </main>
    </div>
  )
}
