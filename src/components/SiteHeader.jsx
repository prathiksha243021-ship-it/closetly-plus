import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'

export function HeaderIcon({ name, size = 20, className = '' }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className,
    'aria-hidden': true,
  }
  if (name === 'bag') return <svg {...common}><path d="M5 8h14l1 13H4L5 8Z" /><path d="M9 9V6a3 3 0 0 1 6 0v3" /></svg>
  if (name === 'user') return <svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 20a8 8 0 0 1 16 0" /></svg>
  if (name === 'camera') return <svg {...common}><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" /><circle cx="12" cy="13" r="3.5" /></svg>
  if (name === 'menu') return <svg {...common}><path d="M3 7h18M3 12h18M3 17h18" /></svg>
  if (name === 'close') return <svg {...common}><path d="m18 6-12 12M6 6l12 12" /></svg>
  if (name === 'arrow') return <svg {...common}><path d="M4 12h15M13 5l7 7-7 7" /></svg>
  return <svg {...common}><path d="m9 18 6-6-6-6" /></svg>
}

export function Brand({ inverse = false, onNavigate }) {
  const handleClick = (event) => {
    if (!onNavigate) return
    event.preventDefault()
    onNavigate('/')
  }
  return (
    <a className={`brand${inverse ? ' brand-inverse' : ''}`} href="/" onClick={handleClick} aria-label="Closetly Plus home">
      <span className="brand-mark" aria-hidden="true">C<span>+</span></span>
      <span className="brand-name">CLOSETLY <em>PLUS</em></span>
    </a>
  )
}

export function SiteHeader({ currentPath = '/', onNavigate, onOpenOrders }) {
  const {
    user,
    admin,
    cart,
    logout,
    adminLogout,
    uploadAvatar,
    removeAvatar,
    updateCartItem,
    removeCartItem,
    placeOrder,
  } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [bagOpen, setBagOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [shippingName, setShippingName] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [busyItemId, setBusyItemId] = useState('')
  const [bagError, setBagError] = useState('')
  const [orderNotice, setOrderNotice] = useState('')
  const [placingOrder, setPlacingOrder] = useState(false)
  const [savedAddresses, setSavedAddresses] = useState([])
  const profileMenuRef = useRef(null)
  const headerAvatarInputRef = useRef(null)

  useEffect(() => {
    if (!profileMenuOpen) return undefined
    const handleOutside = (event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setProfileMenuOpen(false)
      }
    }
    const handleEscape = (event) => {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [profileMenuOpen])

  const handleHeaderAvatarPick = async (event) => {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    setAvatarError('')
    setUploadingAvatar(true)
    try {
      await uploadAvatar(file)
    } catch (error) {
      setAvatarError(error.message)
    } finally {
      setUploadingAvatar(false)
      if (headerAvatarInputRef.current) headerAvatarInputRef.current.value = ''
    }
  }

  const handleHeaderAvatarRemove = async () => {
    setAvatarError('')
    setUploadingAvatar(true)
    try {
      await removeAvatar()
    } catch (error) {
      setAvatarError(error.message)
    } finally {
      setUploadingAvatar(false)
    }
  }

  const isAdminRoute = currentPath.startsWith('/admin')
  const dashboardPath = isAdminRoute
    ? (admin ? '/admin' : '/admin/login')
    : (user ? '/profile' : (admin ? '/admin' : '/'))
  const dashboardActive = currentPath === dashboardPath || (!isAdminRoute && !user && currentPath === '/')

  const go = (path) => (event) => {
    setMenuOpen(false)
    if (!onNavigate) return
    event.preventDefault()
    onNavigate(path)
  }

  const handleOpenBag = () => {
    setBagError('')
    setOrderNotice('')
    setCheckoutOpen(false)
    if (user && !shippingName) setShippingName(user.name || '')
    setBagOpen(true)
  }

  const handleStartCheckout = async () => {
    setBagError('')
    setCheckoutOpen(true)
    if (user && !shippingName) setShippingName(user.name || '')
    try {
      const response = await fetch('/api/addresses', { credentials: 'include' })
      if (!response.ok) return
      const data = await response.json()
      const list = Array.isArray(data.addresses) ? data.addresses : []
      setSavedAddresses(list)
      const def = list.find((a) => a.isDefault) || list[0]
      if (def) {
        if (!shippingName) setShippingName(def.fullName || user?.name || '')
        if (!shippingAddress) {
          setShippingAddress(`${def.street}, ${def.city}, ${def.state} ${def.postalCode}, ${def.country} (Tel: ${def.phone})`)
        }
      }
    } catch {
      // ignore address prefill errors
    }
  }

  const handleQtyChange = async (item, delta) => {
    setBagError('')
    setBusyItemId(item.id)
    try {
      await updateCartItem(item.id, item.quantity + delta)
    } catch (error) {
      setBagError(error.message)
    } finally {
      setBusyItemId('')
    }
  }

  const handleRemove = async (itemId) => {
    setBagError('')
    setBusyItemId(itemId)
    try {
      await removeCartItem(itemId)
    } catch (error) {
      setBagError(error.message)
    } finally {
      setBusyItemId('')
    }
  }

  const handleCheckoutSubmit = async (event) => {
    event.preventDefault()
    setBagError('')
    setPlacingOrder(true)
    try {
      const order = await placeOrder({ shippingName, shippingAddress })
      setCheckoutOpen(false)
      setShippingAddress('')
      setOrderNotice(`Order #${order.id.slice(0, 8).toUpperCase()} placed. Total ₹${Number(order.totalAmount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}.`)
    } catch (error) {
      setBagError(error.message)
    } finally {
      setPlacingOrder(false)
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <div className="header-left-cluster">
            <button
              type="button"
              className="mobile-menu-toggle icon-button"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <HeaderIcon name={menuOpen ? 'close' : 'menu'} size={22} />
            </button>
            <Brand onNavigate={onNavigate} />
          </div>

          <nav className={`main-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
            <a href={dashboardPath} className={dashboardActive ? 'is-active' : ''} onClick={go(dashboardPath)}>
              Dashboard
            </a>
            <a href="/about" className={currentPath === '/about' ? 'is-active' : ''} onClick={go('/about')}>
              About
            </a>
            <a href="/contact" className={currentPath === '/contact' ? 'is-active' : ''} onClick={go('/contact')}>
              Contact Information
            </a>
          </nav>

          <div className="header-actions">
            {isAdminRoute ? (
              admin ? (
                <div className="header-user-controls">
                  <a href="/admin" className="header-user-name" onClick={go('/admin')}>
                    {admin.name}
                    <em className="role-pill">Admin</em>
                  </a>
                  <button
                    type="button"
                    className="sign-in-link"
                    onClick={async () => {
                      await adminLogout()
                      onNavigate?.('/admin/login')
                    }}
                  >
                    Admin Sign Out
                  </button>
                </div>
              ) : (
                <div className="header-user-controls">
                  <a href="/admin/login" className="sign-in-link" onClick={go('/admin/login')}>Admin Sign In</a>
                  <a href="/admin/signup" className="sign-in-link sign-up-pill" onClick={go('/admin/signup')}>Admin Sign Up</a>
                </div>
              )
            ) : user ? (
              <div className="header-user-controls">
                {admin && (
                  <a href="/admin" className="role-pill header-admin-pill" onClick={go('/admin')}>
                    Admin
                  </a>
                )}
                <button
                  type="button"
                  className="bag-button icon-button"
                  aria-label={`Open shopping bag, ${cart.totalCount} items`}
                  onClick={handleOpenBag}
                >
                  <HeaderIcon name="bag" size={23} />
                  <span className="bag-count">{cart.totalCount}</span>
                </button>
                <div className="header-profile-wrapper" ref={profileMenuRef}>
                  <button
                    type="button"
                    className={`header-profile-icon-btn${user.avatarUrl ? ' has-photo' : ''}`}
                    aria-label={`Open profile menu for ${user.name}`}
                    aria-expanded={profileMenuOpen}
                    aria-haspopup="menu"
                    title={`${user.name} — Profile & Photo`}
                    onClick={() => {
                      setAvatarError('')
                      setProfileMenuOpen((open) => !open)
                    }}
                  >
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt={user.name} />
                    ) : (
                      <HeaderIcon name="user" size={21} />
                    )}
                    <span className="header-profile-camera-badge" aria-hidden="true">
                      <HeaderIcon name="camera" size={11} />
                    </span>
                  </button>

                  {profileMenuOpen && (
                    <div className="header-profile-popover" role="menu" aria-label="User profile menu">
                      <div className="header-profile-summary">
                        <div className="header-profile-popover-avatar">
                          {user.avatarUrl ? (
                            <img src={user.avatarUrl} alt={user.name} />
                          ) : (
                            <HeaderIcon name="user" size={26} />
                          )}
                        </div>
                        <div className="header-profile-summary-text">
                          <strong>{user.name}</strong>
                          <span>{user.email}</span>
                        </div>
                      </div>

                      <input
                        ref={headerAvatarInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        aria-label="Choose profile photo"
                        onChange={handleHeaderAvatarPick}
                      />

                      {avatarError && <p className="auth-error-message" role="alert">{avatarError}</p>}

                      <div className="header-profile-popover-actions">
                        <button
                          type="button"
                          className="button button-dark"
                          disabled={uploadingAvatar}
                          onClick={() => headerAvatarInputRef.current?.click()}
                        >
                          <HeaderIcon name="camera" size={16} />
                          {uploadingAvatar ? 'Uploading…' : user.avatarUrl ? 'Change Profile Photo' : 'Add Profile Photo'}
                        </button>
                        {user.avatarUrl && (
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={uploadingAvatar}
                            onClick={() => void handleHeaderAvatarRemove()}
                          >
                            Remove Photo
                          </button>
                        )}
                        <a
                          href="/profile"
                          className="button button-outline"
                          onClick={(event) => {
                            setProfileMenuOpen(false)
                            go('/profile')(event)
                          }}
                        >
                          Open My Profile
                        </a>
                        <button
                          type="button"
                          className="header-profile-signout"
                          onClick={async () => {
                            setProfileMenuOpen(false)
                            await logout('user')
                            onNavigate?.('/')
                          }}
                        >
                          Sign out
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="header-user-controls">
                {admin && (
                  <a href="/admin" className="role-pill header-admin-pill" onClick={go('/admin')}>
                    Admin Studio
                  </a>
                )}
                <a href="/login" className="sign-in-link" onClick={go('/login')}>Sign In</a>
                <a href="/signup" className="sign-in-link sign-up-pill" onClick={go('/signup')}>Sign Up</a>
              </div>
            )}
          </div>
        </div>
      </header>

      {bagOpen && user && (
        <div
          className="drawer-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setBagOpen(false)
          }}
        >
          <aside className="bag-drawer" role="dialog" aria-modal="true" aria-labelledby="bag-heading">
            <div className="drawer-heading">
              <h2 id="bag-heading">Your bag <span>({cart.totalCount})</span></h2>
              <button type="button" className="icon-button" aria-label="Close shopping bag" onClick={() => setBagOpen(false)}>
                <HeaderIcon name="close" size={22} />
              </button>
            </div>

            {orderNotice && (
              <div className="bag-order-success" role="status">
                <p>{orderNotice}</p>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => {
                    setBagOpen(false)
                    if (onOpenOrders) onOpenOrders()
                    else if (onNavigate) onNavigate('/profile')
                  }}
                >
                  View My Orders <HeaderIcon name="arrow" size={16} />
                </button>
              </div>
            )}

            {bagError && <p className="auth-error-message" role="alert">{bagError}</p>}

            {cart.items.length === 0 ? (
              <div className="empty-bag">
                <HeaderIcon name="bag" size={34} />
                <h3>A little room for something lovely.</h3>
                <p>Your bag is waiting for its first find from our curated shop.</p>
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => {
                    setBagOpen(false)
                    if (onNavigate) onNavigate('/shop')
                  }}
                >
                  Browse Shop <HeaderIcon name="arrow" size={17} />
                </button>
              </div>
            ) : (
              <>
                <div className="bag-items">
                  {cart.items.map((item) => (
                    <article className="bag-item" key={item.id}>
                      <img src={item.product.imageUrl} alt={item.product.name} />
                      <div className="bag-item-info">
                        <h3>{item.product.name}</h3>
                        <p>Size: {item.size} · ₹{Number(item.product.price || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} each</p>
                        <div className="bag-qty-controls">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${item.product.name}`}
                            disabled={busyItemId === item.id}
                            onClick={() => void handleQtyChange(item, -1)}
                          >
                            −
                          </button>
                          <span>{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${item.product.name}`}
                            disabled={busyItemId === item.id || item.quantity >= item.product.stock}
                            onClick={() => void handleQtyChange(item, 1)}
                          >
                            +
                          </button>
                        </div>
                        <span className="bag-item-subtotal">₹{Number(item.lineTotal || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                      </div>
                      <button
                        type="button"
                        className="remove-item"
                        aria-label={`Remove ${item.product.name}`}
                        disabled={busyItemId === item.id}
                        onClick={() => void handleRemove(item.id)}
                      >
                        Remove
                      </button>
                    </article>
                  ))}
                </div>

                <div className="bag-total">
                  <span>Subtotal</span>
                  <strong>₹{Number(cart.subtotal || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
                </div>

                {!checkoutOpen ? (
                  <button
                    type="button"
                    className="button button-dark bag-checkout-btn"
                    onClick={() => void handleStartCheckout()}
                  >
                    Proceed to Checkout <HeaderIcon name="arrow" size={17} />
                  </button>
                ) : (
                  <form className="bag-checkout-form" onSubmit={handleCheckoutSubmit}>
                    {savedAddresses.length > 0 && (
                      <div className="bag-saved-addresses">
                        <span>Saved delivery addresses:</span>
                        <div className="bag-address-chips">
                          {savedAddresses.map((addr) => (
                            <button
                              key={addr.id}
                              type="button"
                              className="bag-address-chip"
                              onClick={() => {
                                setShippingName(addr.fullName)
                                setShippingAddress(`${addr.street}, ${addr.city}, ${addr.state} ${addr.postalCode}, ${addr.country} (Tel: ${addr.phone})`)
                              }}
                            >
                              {addr.label}{addr.isDefault ? ' ★' : ''}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <label htmlFor="checkout-name">Full Name</label>
                    <input
                      id="checkout-name"
                      type="text"
                      value={shippingName}
                      onChange={(event) => setShippingName(event.target.value)}
                      required
                      minLength={2}
                      placeholder="Recipient name"
                    />
                    <label htmlFor="checkout-address">Delivery Address</label>
                    <input
                      id="checkout-address"
                      type="text"
                      value={shippingAddress}
                      onChange={(event) => setShippingAddress(event.target.value)}
                      required
                      minLength={5}
                      placeholder="Street, city, postal code"
                    />
                    <div className="bag-checkout-actions">
                      <button type="button" className="button button-outline" onClick={() => setCheckoutOpen(false)} disabled={placingOrder}>
                        Back
                      </button>
                      <button type="submit" className="button button-dark" disabled={placingOrder}>
                        {placingOrder ? 'Placing Order…' : 'Place Order'}
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </aside>
        </div>
      )}
    </>
  )
}
