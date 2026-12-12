import { useCallback, useEffect, useState } from 'react'
import { AuthContext, useAuth } from './useAuth.js'

const USER_GENDERS = ['Women', 'Men', 'Prefer not to say']

async function apiJson(url, options = {}) {
  let response
  try {
    response = await fetch(url, {
      credentials: 'include',
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
      },
    })
  } catch {
    throw new Error('The server could not be reached. Please make sure the app is running and try again.')
  }
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (!response.ok) {
    const error = new Error(data.error || 'Request failed. Please try again.')
    error.status = response.status
    error.code = data.code
    throw error
  }
  return data
}

export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  placeholder = 'Enter your password',
  minLength = 1,
  required = true,
  autoComplete = 'current-password',
}) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="password-field-group">
      {label && <label htmlFor={id}>{label}</label>}
      <div className="password-input-wrap">
        <input
          id={id}
          name={name || id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          minLength={minLength}
          required={required}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="password-toggle-btn"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          {visible ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.77 21.77 0 0 1-2.16 3.19" />
              <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
              <path d="m1 1 22 22" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
          <span>{visible ? 'Hide' : 'Show'}</span>
        </button>
      </div>
    </div>
  )
}

export function AuthProvider({ children, onNavigate }) {
  const [user, setUser] = useState(null)
  const [admin, setAdmin] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [cart, setCart] = useState({ items: [], subtotal: 0, totalCount: 0 })
  const [wishlist, setWishlist] = useState([])
  const [cartLoading, setCartLoading] = useState(false)
  const [authModal, setAuthModal] = useState({ open: false, mode: 'login', reason: '', onSuccess: null })

  const loadUserCollections = useCallback(async (activeUser) => {
    if (!activeUser || activeUser.role !== 'user') {
      setCart({ items: [], subtotal: 0, totalCount: 0 })
      setWishlist([])
      return
    }
    setCartLoading(true)
    try {
      const [nextCart, nextWishlist] = await Promise.all([
        apiJson('/api/cart'),
        apiJson('/api/wishlist'),
      ])
      setCart(nextCart)
      setWishlist(nextWishlist.items || [])
    } finally {
      setCartLoading(false)
    }
  }, [])

  const refreshCart = useCallback(async (activeUser) => {
    const targetUser = activeUser === undefined ? user : activeUser
    if (!targetUser || targetUser.role !== 'user') {
      setCart({ items: [], subtotal: 0, totalCount: 0 })
      return { items: [], subtotal: 0, totalCount: 0 }
    }
    setCartLoading(true)
    try {
      const nextCart = await apiJson('/api/cart')
      setCart(nextCart)
      return nextCart
    } finally {
      setCartLoading(false)
    }
  }, [user])

  const refreshWishlist = useCallback(async (activeUser) => {
    const targetUser = activeUser === undefined ? user : activeUser
    if (!targetUser || targetUser.role !== 'user') {
      setWishlist([])
      return []
    }
    const data = await apiJson('/api/wishlist')
    setWishlist(data.items || [])
    return data.items || []
  }, [user])

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiJson('/api/auth/me')
      setUser(data.user || null)
      setAdmin(data.admin || null)
      await loadUserCollections(data.user || null)
      return { user: data.user || null, admin: data.admin || null }
    } catch {
      setUser(null)
      setAdmin(null)
      setCart({ items: [], subtotal: 0, totalCount: 0 })
      setWishlist([])
      return { user: null, admin: null }
    } finally {
      setAuthLoading(false)
    }
  }, [loadUserCollections])

  useEffect(() => {
    let active = true
    async function loadSession() {
      try {
        const data = await apiJson('/api/auth/me')
        if (!active) return
        setUser(data.user || null)
        setAdmin(data.admin || null)
        if (data.user) {
          const [nextCart, nextWishlist] = await Promise.all([
            apiJson('/api/cart'),
            apiJson('/api/wishlist'),
          ])
          if (active) {
            setCart(nextCart)
            setWishlist(nextWishlist.items || [])
          }
        }
      } catch {
        if (active) {
          setUser(null)
          setAdmin(null)
        }
      } finally {
        if (active) setAuthLoading(false)
      }
    }
    void loadSession()
    return () => { active = false }
  }, [])

  const openAuthModal = useCallback((mode = 'login', reason = '', onSuccess = null) => {
    setAuthModal({ open: true, mode, reason, onSuccess })
  }, [])

  const closeAuthModal = useCallback(() => {
    setAuthModal((current) => ({ ...current, open: false, reason: '', onSuccess: null }))
  }, [])

  const login = useCallback(async (email, password) => {
    const data = await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    setUser(data.user)
    await loadUserCollections(data.user)
    return data.user
  }, [loadUserCollections])

  const register = useCallback(async (name, email, password, gender = 'Prefer not to say') => {
    const data = await apiJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, gender }),
    })
    return data
  }, [])

  const adminLogin = useCallback(async (email, password) => {
    const data = await apiJson('/api/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    setAdmin(data.user)
    return data.user
  }, [])

  const adminRegister = useCallback(async (name, email, password) => {
    const data = await apiJson('/api/auth/admin/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    })
    return data
  }, [])

  const requestPasswordReset = useCallback(async ({ email, portalRole = 'user' }) => {
    return apiJson('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email, portalRole }),
    })
  }, [])

  const resetPassword = useCallback(async ({ email, code, newPassword, portalRole = 'user' }) => {
    return apiJson('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, code, newPassword, portalRole }),
    })
  }, [])

  const updateProfile = useCallback(async ({ name, gender, phone, dateOfBirth }) => {
    const data = await apiJson('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name, gender, phone, dateOfBirth }),
    })
    setUser(data.user)
    return data.user
  }, [])

  const uploadAvatar = useCallback(async (file) => {
    const body = new FormData()
    body.append('avatar', file)
    const data = await apiJson('/api/profile/avatar', {
      method: 'POST',
      body,
    })
    setUser(data.user)
    return data.user
  }, [])

  const removeAvatar = useCallback(async () => {
    const data = await apiJson('/api/profile/avatar', {
      method: 'DELETE',
    })
    setUser(data.user)
    return data.user
  }, [])

  const logout = useCallback(async (scope = 'user') => {
    try {
      await apiJson('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ scope }),
      })
    } finally {
      if (scope === 'user' || scope === 'all') {
        setUser(null)
        setCart({ items: [], subtotal: 0, totalCount: 0 })
        setWishlist([])
      }
      if (scope === 'admin' || scope === 'all') {
        setAdmin(null)
      }
    }
  }, [])

  const adminLogout = useCallback(async () => {
    try {
      await apiJson('/api/auth/admin/logout', { method: 'POST' })
    } finally {
      setAdmin(null)
    }
  }, [])

  const addToCart = useCallback(async ({ productId, size, quantity = 1 }) => {
    const nextCart = await apiJson('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ productId, size, quantity }),
    })
    setCart(nextCart)
    return nextCart
  }, [])

  const updateCartItem = useCallback(async (itemId, quantity) => {
    const nextCart = await apiJson(`/api/cart/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    })
    setCart(nextCart)
    return nextCart
  }, [])

  const removeCartItem = useCallback(async (itemId) => {
    const nextCart = await apiJson(`/api/cart/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    })
    setCart(nextCart)
    return nextCart
  }, [])

  const addToWishlist = useCallback(async (productId) => {
    const data = await apiJson('/api/wishlist', {
      method: 'POST',
      body: JSON.stringify({ productId }),
    })
    setWishlist(data.items || [])
    return data.items || []
  }, [])

  const removeFromWishlist = useCallback(async (productId) => {
    const data = await apiJson(`/api/wishlist/${encodeURIComponent(productId)}`, {
      method: 'DELETE',
    })
    setWishlist(data.items || [])
    return data.items || []
  }, [])

  const isWishlisted = useCallback(
    (productId) => wishlist.some((item) => item.id === productId),
    [wishlist],
  )

  const placeOrder = useCallback(async ({ shippingName, shippingAddress }) => {
    const data = await apiJson('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ shippingName, shippingAddress }),
    })
    setCart({ items: [], subtotal: 0, totalCount: 0 })
    return data.order
  }, [])

  const value = {
    user,
    admin,
    authLoading,
    cart,
    cartLoading,
    wishlist,
    authModal,
    openAuthModal,
    closeAuthModal,
    login,
    adminLogin,
    register,
    adminRegister,
    requestPasswordReset,
    resetPassword,
    updateProfile,
    uploadAvatar,
    removeAvatar,
    logout,
    adminLogout,
    refreshUser,
    refreshCart,
    refreshWishlist,
    addToCart,
    updateCartItem,
    removeCartItem,
    addToWishlist,
    removeFromWishlist,
    isWishlisted,
    placeOrder,
    onNavigate,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
      {authModal.open && <AuthModal key={`${authModal.mode}-${authModal.open}`} />}
    </AuthContext.Provider>
  )
}

export function AuthPanel({
  initialMode = 'login',
  initialEmail = '',
  initialNotice = '',
  reason = '',
  onSuccess = null,
  embedded = false,
  standalone = false,
}) {
  const {
    authModal,
    closeAuthModal,
    login,
    adminLogin,
    register,
    adminRegister,
    requestPasswordReset,
    resetPassword,
    openAuthModal,
    onNavigate,
  } = useAuth()

  const [localMode, setLocalMode] = useState(initialMode)
  const mode = embedded ? localMode : authModal.mode

  const [name, setName] = useState('')
  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [gender, setGender] = useState('Women')
  const [resetCode, setResetCode] = useState('')
  const [devPreviewCode, setDevPreviewCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [resetRequested, setResetRequested] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(initialNotice)

  const isUserLogin = mode === 'login'
  const isUserRegister = mode === 'register'
  const isAdminLogin = mode === 'admin'
  const isAdminRegister = mode === 'admin-register'
  const isForgotMode = mode === 'forgot' || mode === 'admin-forgot'
  const isAdminPortal = isAdminLogin || isAdminRegister || mode === 'admin-forgot'

  const switchMode = (nextMode, nextNotice = '', prefillEmail) => {
    setError('')
    setNotice(nextNotice)
    setPassword('')
    setResetCode('')
    setDevPreviewCode('')
    setNewPassword('')
    setConfirmNewPassword('')
    setResetRequested(false)
    if (prefillEmail !== undefined) setEmail(prefillEmail)

    if (standalone && onNavigate) {
      const routeMap = {
        login: '/login',
        register: '/signup',
        admin: '/admin/login',
        'admin-register': '/admin/signup',
        forgot: '/forgot-password',
        'admin-forgot': '/admin/forgot-password',
      }
      const baseRoute = routeMap[nextMode] || '/login'
      const params = new URLSearchParams()
      if (nextNotice) params.set('notice', nextNotice)
      if (prefillEmail) params.set('email', prefillEmail)
      const qs = params.toString()
      onNavigate(qs ? `${baseRoute}?${qs}` : baseRoute)
      return
    }

    if (embedded) {
      setLocalMode(nextMode)
    } else {
      openAuthModal(nextMode, authModal.reason, authModal.onSuccess)
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    setSubmitting(true)
    try {
      if (isUserRegister) {
        const result = await register(name, email, password, gender)
        const successMsg = result?.message || 'Account created successfully. Please sign in.'
        if (standalone && onNavigate) {
          onNavigate(`/login?registered=1&email=${encodeURIComponent(email.trim())}`)
        } else {
          switchMode('login', successMsg, email.trim())
        }
        return
      }

      if (isAdminRegister) {
        const result = await adminRegister(name, email, password)
        const successMsg = result?.message || 'Admin account created successfully. Please sign in.'
        if (standalone && onNavigate) {
          onNavigate(`/admin/login?registered=1&email=${encodeURIComponent(email.trim())}`)
        } else {
          switchMode('admin', successMsg, email.trim())
        }
        return
      }

      if (isForgotMode) {
        const portalRole = mode === 'admin-forgot' ? 'admin' : 'user'
        if (!resetRequested) {
          const result = await requestPasswordReset({ email, portalRole })
          setResetRequested(true)
          if (result.resetCode) setDevPreviewCode(result.resetCode)
          setNotice(result.message || 'Verification reset code generated.')
          return
        }
        if (newPassword !== confirmNewPassword) {
          setError('New password and confirmation password do not match.')
          return
        }
        const result = await resetPassword({
          email,
          code: resetCode,
          newPassword,
          portalRole,
        })
        const resetSuccessMsg = result?.message || 'Password updated successfully. Please sign in.'
        const nextLoginMode = portalRole === 'admin' ? 'admin' : 'login'
        if (standalone && onNavigate) {
          const loginRoute = portalRole === 'admin' ? '/admin/login' : '/login'
          onNavigate(`${loginRoute}?reset=1&email=${encodeURIComponent(email.trim())}`)
        } else {
          switchMode(nextLoginMode, resetSuccessMsg, email.trim())
        }
        return
      }

      const callback = embedded ? onSuccess : authModal.onSuccess
      if (isAdminLogin) {
        const authenticatedAdmin = await adminLogin(email, password)
        if (!embedded) closeAuthModal()
        if (typeof callback === 'function') {
          await callback(authenticatedAdmin)
        } else {
          onNavigate?.('/admin')
        }
        return
      }

      const authenticatedUser = await login(email, password)
      if (!embedded) closeAuthModal()
      if (typeof callback === 'function') {
        await callback(authenticatedUser)
      } else {
        onNavigate?.('/profile')
      }
    } catch (submitError) {
      setError(submitError.message || 'Authentication failed. Please check your details.')
    } finally {
      setSubmitting(false)
    }
  }

  const activeReason = embedded ? reason : authModal.reason

  const heading = isAdminLogin ? (
    <>Admin<br /><em>Sign In.</em></>
  ) : isAdminRegister ? (
    <>Admin<br /><em>Sign Up.</em></>
  ) : mode === 'admin-forgot' ? (
    <>Reset Admin<br /><em>Password.</em></>
  ) : mode === 'forgot' ? (
    <>Reset Your<br /><em>Password.</em></>
  ) : isUserRegister ? (
    <>Create User<br /><em>Account.</em></>
  ) : (
    <>User<br /><em>Sign In.</em></>
  )

  const subtitle = activeReason || (
    isAdminLogin
      ? 'Sign in with your administrator email and password to manage the Admin Dashboard.'
      : isAdminRegister
        ? 'Create an administrator account with your full name, email address, and password.'
        : mode === 'admin-forgot'
          ? 'Enter your administrator email address to receive a password reset code.'
          : mode === 'forgot'
            ? 'Enter your registered email address to receive a single-use password reset code.'
            : isUserRegister
              ? 'Register with your full name, email, password, and gender preference.'
              : 'Sign in with your customer email and password to access your Dashboard, Digital Wardrobe, Outfit Planner, and Shop.'
  )

  return (
    <div className={embedded ? 'auth-embedded-card' : 'sign-in-modal auth-modal-card'}>
      {!embedded && (
        <button
          type="button"
          className="modal-close icon-button"
          aria-label="Close authentication modal"
          onClick={closeAuthModal}
          disabled={submitting}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m18 6-12 12M6 6l12 12" />
          </svg>
        </button>
      )}

      {!standalone && (
        <div className="auth-modal-tabs" role="tablist" aria-label="Account portal selection">
          <button
            type="button"
            role="tab"
            aria-selected={isUserLogin}
            className={isUserLogin ? 'is-active' : ''}
            onClick={() => switchMode('login')}
          >
            User Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isUserRegister}
            className={isUserRegister ? 'is-active' : ''}
            onClick={() => switchMode('register')}
          >
            User Sign Up
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isAdminLogin}
            className={isAdminLogin ? 'is-active' : ''}
            onClick={() => switchMode('admin')}
          >
            Admin Sign In
          </button>
        </div>
      )}

      <div className="auth-portal-badge-row">
        <span className={`auth-portal-badge${isAdminPortal ? ' is-admin' : ''}`}>
          {isAdminPortal ? 'Administrator Portal' : 'Customer Account'}
        </span>
      </div>

      <h2 id="auth-modal-heading">{heading}</h2>
      <p className="auth-panel-subtitle">{subtitle}</p>

      {notice && (
        <p className="auth-success-message" role="status">
          {notice}
        </p>
      )}

      <form onSubmit={handleSubmit} noValidate={false}>
        {(isUserRegister || isAdminRegister) && (
          <>
            <label htmlFor="auth-name">Full Name</label>
            <input
              id="auth-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your full name"
              minLength={2}
              autoComplete="name"
              required
            />
          </>
        )}

        <label htmlFor={isAdminPortal ? 'admin-auth-email' : 'user-auth-email'}>
          {isAdminPortal ? 'Administrator Gmail / Email' : 'Gmail / Email Address'}
        </label>
        <input
          id={isAdminPortal ? 'admin-auth-email' : 'user-auth-email'}
          name={isAdminPortal ? 'adminEmail' : 'userEmail'}
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder={isAdminPortal ? 'admin@closetlyplus.com' : 'you@gmail.com'}
          autoComplete={isAdminPortal ? 'off' : 'email'}
          readOnly={isForgotMode && resetRequested}
          required
        />

        {isUserRegister && (
          <>
            <label htmlFor="auth-gender">Gender</label>
            <select
              id="auth-gender"
              value={gender}
              onChange={(event) => setGender(event.target.value)}
              required
            >
              {USER_GENDERS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </>
        )}

        {!isForgotMode && (
          <PasswordField
            id={isAdminPortal ? 'admin-auth-password' : 'user-auth-password'}
            name={isAdminPortal ? 'adminPassword' : 'userPassword'}
            label="Password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={isUserRegister || isAdminRegister ? 'At least 6 characters' : 'Enter your password'}
            minLength={isUserRegister || isAdminRegister ? 6 : 1}
            autoComplete={isAdminPortal ? 'new-password' : (isUserRegister ? 'new-password' : 'current-password')}
          />
        )}

        {isForgotMode && resetRequested && (
          <>
            {devPreviewCode && (
              <div className="auth-dev-code-box" role="note">
                <span>Local Reset Verification Code:</span>
                <strong>{devPreviewCode}</strong>
              </div>
            )}
            <label htmlFor="auth-reset-code">6-Digit Reset Code</label>
            <input
              id="auth-reset-code"
              type="text"
              inputMode="numeric"
              value={resetCode}
              onChange={(event) => setResetCode(event.target.value)}
              placeholder="Enter 6-digit reset code"
              minLength={4}
              required
            />
            <PasswordField
              id="auth-new-password"
              label="New Password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="At least 6 characters"
              minLength={6}
              autoComplete="new-password"
            />
            <PasswordField
              id="auth-confirm-password"
              label="Confirm New Password"
              value={confirmNewPassword}
              onChange={(event) => setConfirmNewPassword(event.target.value)}
              placeholder="Re-enter new password"
              minLength={6}
              autoComplete="new-password"
            />
          </>
        )}

        {(isUserLogin || isAdminLogin) && (
          <div className="auth-utility-row">
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => switchMode(isAdminLogin ? 'admin-forgot' : 'forgot', '', email.trim())}
            >
              Forgot Password?
            </button>
          </div>
        )}

        {error && <p className="auth-error-message" role="alert">{error}</p>}

        <button type="submit" className="button button-dark auth-submit-btn" disabled={submitting}>
          {submitting
            ? (isUserRegister || isAdminRegister
              ? 'Creating account…'
              : isForgotMode
                ? (resetRequested ? 'Updating password…' : 'Generating reset code…')
                : 'Signing in…')
            : isUserRegister
              ? 'Create User Account'
              : isAdminRegister
                ? 'Create Admin Account'
                : isAdminLogin
                  ? 'Admin Sign In'
                  : isForgotMode
                    ? (resetRequested ? 'Reset Password' : 'Send Reset Code')
                    : 'User Sign In'}
        </button>
      </form>

      <div className="auth-switch-links">
        {isUserLogin && (
          <>
            <p>
              Don&apos;t have an account?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('register')}>
                User Sign Up
              </button>
            </p>
            <p>
              Administrator access?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('admin')}>
                Go to Admin Sign In
              </button>
            </p>
          </>
        )}
        {isUserRegister && (
          <>
            <p>
              Already have a customer account?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('login')}>
                User Sign In
              </button>
            </p>
            <p>
              Registering as an administrator?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('admin-register')}>
                Admin Sign Up
              </button>
            </p>
          </>
        )}
        {isAdminLogin && (
          <>
            <p>
              Need an administrator account?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('admin-register')}>
                Admin Sign Up
              </button>
            </p>
            <p>
              Shopping customer?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('login')}>
                Go to User Sign In
              </button>
            </p>
          </>
        )}
        {isAdminRegister && (
          <>
            <p>
              Already have an admin account?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('admin')}>
                Admin Sign In
              </button>
            </p>
            <p>
              Customer registration?{' '}
              <button type="button" className="auth-inline-link" onClick={() => switchMode('register')}>
                Go to User Sign Up
              </button>
            </p>
          </>
        )}
        {isForgotMode && (
          <p>
            Remembered your password?{' '}
            <button
              type="button"
              className="auth-inline-link"
              onClick={() => switchMode(mode === 'admin-forgot' ? 'admin' : 'login', '', email.trim())}
            >
              Back to {mode === 'admin-forgot' ? 'Admin Sign In' : 'User Sign In'}
            </button>
          </p>
        )}
      </div>
    </div>
  )
}

function AuthModal() {
  const { closeAuthModal } = useAuth()
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeAuthModal()
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="auth-modal-heading">
        <AuthPanel />
      </section>
    </div>
  )
}
