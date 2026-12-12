import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthPanel } from '../auth/AuthContext.jsx'
import { useAuth } from '../auth/useAuth.js'
import { HeaderIcon, SiteHeader } from '../components/SiteHeader.jsx'

const USER_GENDERS = ['Women', 'Men', 'Prefer not to say']
const ORDER_TRACK_STEPS = ['Confirmed', 'Processing', 'Shipped', 'Delivered']

const EMPTY_ADDRESS_FORM = {
  label: 'Home',
  fullName: '',
  phone: '',
  street: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'India',
  isDefault: false,
}

const MODULE_CARDS = [
  {
    key: 'wardrobe',
    number: '01 / CLOSET',
    title: 'Digital Wardrobe',
    description: 'Upload and manage your personal clothing collection.',
    cta: 'Open Wardrobe',
    path: '/wardrobe',
    image: '/dashboard/card-wardrobe.jpg',
    alt: 'Curated neutral garments arranged neatly on wooden hangers',
  },
  {
    key: 'stylist',
    number: '02 / VISUAL AI',
    title: 'Outfit Planner',
    description: 'Discover your perfect outfit with AI.',
    cta: 'Launch AI Stylist',
    path: '/outfit-planner',
    image: '/dashboard/card-stylist.jpg',
    alt: 'Coordinated tailored fashion look photographed on city streets',
  },
  {
    key: 'shopping',
    number: '03 / BOUTIQUE',
    title: 'Fashion Shopping',
    description: 'Explore your favourite fashion collections.',
    cta: 'Browse Shop',
    path: '/shop',
    image: '/dashboard/card-shopping.jpg',
    alt: 'Fashion boutique collection curated for seasonal shopping',
  },
]

const DASHBOARD_CATEGORIES = [
  { name: 'Dresses', subtitle: 'Midi, slip & occasion edits', image: '/dashboard/cat-dresses.jpg' },
  { name: 'Tops', subtitle: 'Knitwear, long & crop tops', image: '/dashboard/cat-tops.jpg' },
  { name: 'Shirts', subtitle: 'Crisp poplin & tailored fits', image: '/dashboard/cat-shirts.jpg' },
  { name: 'Jeans', subtitle: 'High-rise & everyday denim', image: '/dashboard/cat-jeans.jpg' },
  { name: 'Shoes', subtitle: 'Heels, flats & sneakers', image: '/dashboard/cat-shoes.jpg' },
  { name: 'Accessories', subtitle: 'Necklaces, bracelets & bags', image: '/dashboard/cat-accessories.jpg' },
]

function formatInr(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function formatDate(iso) {
  if (!iso) return ''
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

function formatDob(dob) {
  if (!dob) return 'Not added yet'
  const parsed = new Date(`${dob}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return dob
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed)
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'C+'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function isOrderCancellable(status) {
  return status === 'Confirmed' || status === 'Processing'
}

export default function ProfilePage({ onNavigate }) {
  const {
    user,
    admin,
    authLoading,
    cart,
    wishlist,
    updateProfile,
    uploadAvatar,
    removeAvatar,
    logout,
    addToWishlist,
    removeFromWishlist,
    isWishlisted,
    addToCart,
    refreshCart,
  } = useAuth()

  // Section 1: Personal Information state
  const [editingProfile, setEditingProfile] = useState(false)
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editGender, setEditGender] = useState('Prefer not to say')
  const [editDob, setEditDob] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const avatarInputRef = useRef(null)

  // Section 2: My Address state
  const [addresses, setAddresses] = useState([])
  const [loadingAddresses, setLoadingAddresses] = useState(false)
  const [addressFormOpen, setAddressFormOpen] = useState(false)
  const [editingAddressId, setEditingAddressId] = useState('')
  const [addressForm, setAddressForm] = useState(EMPTY_ADDRESS_FORM)
  const [savingAddress, setSavingAddress] = useState(false)
  const [busyAddressId, setBusyAddressId] = useState('')

  // Featured, Wishlist, Orders state
  const [featuredProducts, setFeaturedProducts] = useState([])
  const [loadingFeatured, setLoadingFeatured] = useState(false)
  const [orders, setOrders] = useState([])
  const [loadingOrders, setLoadingOrders] = useState(false)
  const [expandedTrackingIds, setExpandedTrackingIds] = useState({})
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState('')
  const [cancellingOrderId, setCancellingOrderId] = useState('')
  const [reorderingOrderId, setReorderingOrderId] = useState('')

  const [profileNotice, setProfileNotice] = useState('')
  const [profileError, setProfileError] = useState('')

  const syncProfileInputs = useCallback((account) => {
    setEditName(account?.name || '')
    setEditPhone(account?.phone || '')
    setEditGender(account?.gender || 'Prefer not to say')
    setEditDob(account?.dateOfBirth || '')
  }, [])

  useEffect(() => {
    if (!user) return undefined
    let active = true
    Promise.resolve().then(() => {
      if (!active) return
      syncProfileInputs(user)
      setLoadingOrders(true)
      setLoadingFeatured(true)
      setLoadingAddresses(true)
    })

    fetch('/api/products', { credentials: 'include' })
      .then(async (res) => (res.ok ? res.json() : { products: [] }))
      .then((data) => {
        if (!active) return
        const list = Array.isArray(data.products) ? data.products : []
        const chosen = []
        const seenCats = new Set()
        for (const p of list) {
          if (chosen.length >= 8) break
          if (!seenCats.has(p.category)) {
            seenCats.add(p.category)
            chosen.push(p)
          }
        }
        for (const p of list) {
          if (chosen.length >= 8) break
          if (!chosen.some((c) => c.id === p.id)) chosen.push(p)
        }
        setFeaturedProducts(chosen)
      })
      .catch(() => {
        if (active) setFeaturedProducts([])
      })
      .finally(() => {
        if (active) setLoadingFeatured(false)
      })

    fetch('/api/addresses', { credentials: 'include' })
      .then(async (res) => (res.ok ? res.json() : { addresses: [] }))
      .then((data) => {
        if (active) setAddresses(Array.isArray(data.addresses) ? data.addresses : [])
      })
      .catch(() => {
        if (active) setAddresses([])
      })
      .finally(() => {
        if (active) setLoadingAddresses(false)
      })

    fetch('/api/orders', { credentials: 'include' })
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Could not load orders.')
        return data.orders || []
      })
      .then((list) => {
        if (active) setOrders(list)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingOrders(false)
      })

    return () => { active = false }
  }, [user, user?.gender, syncProfileInputs])

  const handleSavePersonalInfo = async (event) => {
    event.preventDefault()
    setProfileError('')
    setProfileNotice('')
    setSavingProfile(true)
    try {
      const updated = await updateProfile({
        name: editName,
        gender: editGender,
        phone: editPhone,
        dateOfBirth: editDob,
      })
      syncProfileInputs(updated)
      setEditingProfile(false)
      setProfileNotice('Personal information saved to your profile.')
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setSavingProfile(false)
    }
  }

  const handleAvatarUpload = async (event) => {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    setProfileError('')
    setProfileNotice('')
    setUploadingAvatar(true)
    try {
      await uploadAvatar(file)
      setProfileNotice('Profile photo updated.')
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setUploadingAvatar(false)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
    }
  }

  const handleAvatarRemove = async () => {
    setProfileError('')
    setProfileNotice('')
    setUploadingAvatar(true)
    try {
      await removeAvatar()
      setProfileNotice('Profile photo removed.')
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setUploadingAvatar(false)
    }
  }

  const openAddAddressForm = () => {
    setProfileError('')
    setProfileNotice('')
    setEditingAddressId('')
    setAddressForm({
      ...EMPTY_ADDRESS_FORM,
      fullName: user?.name || '',
      phone: user?.phone || '',
      isDefault: addresses.length === 0,
    })
    setAddressFormOpen(true)
  }

  const openEditAddressForm = (address) => {
    setProfileError('')
    setProfileNotice('')
    setEditingAddressId(address.id)
    setAddressForm({
      label: address.label || 'Home',
      fullName: address.fullName || '',
      phone: address.phone || '',
      street: address.street || '',
      city: address.city || '',
      state: address.state || '',
      postalCode: address.postalCode || '',
      country: address.country || 'India',
      isDefault: Boolean(address.isDefault),
    })
    setAddressFormOpen(true)
  }

  const handleSaveAddress = async (event) => {
    event.preventDefault()
    setProfileError('')
    setProfileNotice('')
    setSavingAddress(true)
    try {
      const endpoint = editingAddressId
        ? `/api/addresses/${encodeURIComponent(editingAddressId)}`
        : '/api/addresses'
      const response = await fetch(endpoint, {
        method: editingAddressId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(addressForm),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not save delivery address.')
      setAddresses(Array.isArray(data.addresses) ? data.addresses : [])
      setAddressFormOpen(false)
      setEditingAddressId('')
      setAddressForm(EMPTY_ADDRESS_FORM)
      setProfileNotice(editingAddressId ? 'Delivery address updated.' : 'New delivery address added.')
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setSavingAddress(false)
    }
  }

  const handleSetDefaultAddress = async (addressId) => {
    setProfileError('')
    setProfileNotice('')
    setBusyAddressId(addressId)
    try {
      const response = await fetch(`/api/addresses/${encodeURIComponent(addressId)}/default`, {
        method: 'PATCH',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not update default address.')
      setAddresses(Array.isArray(data.addresses) ? data.addresses : [])
      setProfileNotice('Default delivery address updated.')
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setBusyAddressId('')
    }
  }

  const handleDeleteAddress = async (addressId) => {
    setProfileError('')
    setProfileNotice('')
    setBusyAddressId(addressId)
    try {
      const response = await fetch(`/api/addresses/${encodeURIComponent(addressId)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not delete delivery address.')
      setAddresses(Array.isArray(data.addresses) ? data.addresses : [])
      if (editingAddressId === addressId) {
        setAddressFormOpen(false)
        setEditingAddressId('')
      }
      setProfileNotice('Delivery address deleted.')
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setBusyAddressId('')
    }
  }

  const handleToggleTracking = (orderId) => {
    setExpandedTrackingIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }))
  }

  const handleCancelOrder = async (orderId) => {
    setProfileError('')
    setProfileNotice('')
    setCancellingOrderId(orderId)
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not cancel this order.')
      setOrders((current) => current.map((o) => (o.id === orderId ? data.order : o)))
      setConfirmCancelOrderId('')
      setProfileNotice(`Order #${orderId.slice(0, 8).toUpperCase()} has been cancelled.`)
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setCancellingOrderId('')
    }
  }

  const handleReorder = async (orderId) => {
    setProfileError('')
    setProfileNotice('')
    setReorderingOrderId(orderId)
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/reorder`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not reorder items from this order.')
      await refreshCart()
      const skippedText = data.skippedItems?.length
        ? ` (${data.skippedItems.join(', ')} unavailable right now)`
        : ''
      setProfileNotice(`${data.addedCount} item${data.addedCount === 1 ? '' : 's'} added to your shopping bag from Order #${orderId.slice(0, 8).toUpperCase()}${skippedText}.`)
    } catch (error) {
      setProfileError(error.message)
    } finally {
      setReorderingOrderId('')
    }
  }

  const handleToggleWishlist = async (product) => {
    setProfileError('')
    setProfileNotice('')
    try {
      if (isWishlisted(product.id)) {
        await removeFromWishlist(product.id)
        setProfileNotice(`${product.name} removed from your wishlist.`)
      } else {
        await addToWishlist(product.id)
        setProfileNotice(`${product.name} saved to your wishlist.`)
      }
    } catch (error) {
      setProfileError(error.message)
    }
  }

  const handleWishlistMoveToCart = async (product) => {
    setProfileError('')
    setProfileNotice('')
    const size = product.sizes?.[0] || 'One Size'
    try {
      await addToCart({ productId: product.id, size, quantity: 1 })
      setProfileNotice(`${product.name} (Size ${size}) added to your shopping cart.`)
    } catch (error) {
      setProfileError(error.message)
    }
  }

  return (
    <div className="shop-page-shell">
      <SiteHeader currentPath="/profile" onNavigate={onNavigate} />

      <main className="shop-main dashboard-main">
        {authLoading ? (
          <p className="shop-status">Loading your dashboard…</p>
        ) : !user ? (
          <section className="admin-auth-gate" aria-label="Sign in required">
            {admin && (
              <div className="auth-session-note" role="status">
                <span>
                  Administrator session (<strong>{admin.email}</strong>) is separate from Customer accounts.{' '}
                </span>
                <button type="button" className="auth-inline-link" onClick={() => onNavigate?.('/admin')}>
                  Open Admin Dashboard
                </button>
              </div>
            )}
            <AuthPanel
              embedded
              standalone
              initialMode="login"
              reason="Sign in with your Customer account to view your User Dashboard, Personal Information, Saved Addresses, and Orders."
              onSuccess={() => onNavigate?.('/profile')}
            />
          </section>
        ) : (
          <>
            {/* Welcome Hero Editorial Banner */}
            <section className="dashboard-hero-banner" aria-label="Welcome dashboard banner">
              <div className="dashboard-hero-content">
                <p className="eyebrow"><span className="eyebrow-line" /> Closetly Plus · Personal Atelier</p>
                <h1>Welcome back, <em>{user.name}.</em></h1>
                <p className="dashboard-hero-lead">
                  Your private digital closet, Visual AI outfit pairings, saved delivery addresses, and personalized luxury edit are ready ({user.gender || 'Prefer not to say'}).
                </p>
                <div className="dashboard-hero-meta">
                  <span>{user.email}</span>
                  <span>·</span>
                  <span>Shopping Bag: <strong>{cart.totalCount}</strong></span>
                  <span>·</span>
                  <span>Wishlist: <strong>{wishlist.length}</strong></span>
                  <span>·</span>
                  <span>Orders: <strong>{orders.length}</strong></span>
                </div>
                <div className="dashboard-hero-actions">
                  <button
                    type="button"
                    className="button button-dark"
                    onClick={() => onNavigate?.('/shop')}
                  >
                    Explore Collection <HeaderIcon name="arrow" size={17} />
                  </button>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => onNavigate?.('/outfit-planner')}
                  >
                    Plan Today&apos;s Outfit
                  </button>
                  <button
                    type="button"
                    className="text-link dashboard-signout-link"
                    onClick={async () => {
                      await logout('user')
                      onNavigate?.('/login')
                    }}
                  >
                    Sign Out
                  </button>
                </div>
                <nav className="profile-quick-jumps" aria-label="Profile sections">
                  <a href="#personal-information">Personal Info</a>
                  <a href="#my-addresses">My Address ({addresses.length})</a>
                  <a href="#my-orders">My Orders ({orders.length})</a>
                  <a href="#my-wishlist">Wishlist ({wishlist.length})</a>
                </nav>
              </div>
              <div className="dashboard-hero-media">
                <img
                  src="/dashboard/hero-editorial.jpg"
                  alt="Editorial fashion coat and monochrome accessories look"
                />
                <span className="dashboard-hero-caption">SEASONAL EDIT · CURATED FOR YOU</span>
              </div>
            </section>

            {profileNotice && <p className="shop-notice" role="status">{profileNotice}</p>}
            {profileError && <p className="shop-alert" role="alert">{profileError}</p>}

            {/* Visual Module Cards */}
            <section className="dashboard-section-block" aria-labelledby="dashboard-modules-heading">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Your Closetly Suite</p>
                  <h2 id="dashboard-modules-heading">Everything your wardrobe needs, <em>curated.</em></h2>
                </div>
              </div>

              <div className="dashboard-module-grid">
                {MODULE_CARDS.map((card) => (
                  <button
                    key={card.key}
                    type="button"
                    className="dashboard-module-card"
                    onClick={() => onNavigate?.(card.path)}
                  >
                    <div className="dashboard-module-image">
                      <img src={card.image} alt={card.alt} loading="lazy" />
                      <span className="dashboard-module-badge">{card.number}</span>
                    </div>
                    <div className="dashboard-module-body">
                      <h3>{card.title}</h3>
                      <p>{card.description}</p>
                      <span className="dashboard-module-cta">
                        {card.cta} <HeaderIcon name="arrow" size={15} />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* 1. PERSONAL INFORMATION SECTION */}
            <section
              id="personal-information"
              className="profile-preferences-card dashboard-profile-panel profile-section-card"
              aria-labelledby="personal-info-heading"
            >
              <div className="profile-section-header">
                <div>
                  <p className="eyebrow">Account Identity</p>
                  <h2 id="personal-info-heading">Personal <em>Information.</em></h2>
                  <p>Manage your profile photo, contact number, gender preference, and date of birth.</p>
                </div>
                {!editingProfile && (
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => {
                      syncProfileInputs(user)
                      setEditingProfile(true)
                      setProfileError('')
                      setProfileNotice('')
                    }}
                  >
                    Edit Personal Info
                  </button>
                )}
              </div>

              <div className="profile-identity-layout">
                <div className="profile-avatar-column">
                  <div className="profile-avatar-frame">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt={`${user.name} profile`} />
                    ) : (
                      <span className="profile-avatar-initials" aria-label="Profile initials">
                        {getInitials(user.name)}
                      </span>
                    )}
                  </div>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    aria-label="Upload profile photo"
                    onChange={handleAvatarUpload}
                  />
                  <div className="profile-avatar-actions">
                    <button
                      type="button"
                      className="button button-dark"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                    >
                      {uploadingAvatar ? 'Uploading…' : user.avatarUrl ? 'Change Photo' : 'Upload Photo'}
                    </button>
                    {user.avatarUrl && (
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={uploadingAvatar}
                        onClick={() => void handleAvatarRemove()}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <small className="profile-avatar-hint">JPG, PNG, or WEBP · up to 5 MB</small>
                </div>

                {!editingProfile ? (
                  <dl className="profile-details-grid">
                    <div>
                      <dt>Full Name</dt>
                      <dd>{user.name}</dd>
                    </div>
                    <div>
                      <dt>Email Address</dt>
                      <dd>{user.email}</dd>
                    </div>
                    <div>
                      <dt>Phone Number</dt>
                      <dd>{user.phone || 'Not added yet'}</dd>
                    </div>
                    <div>
                      <dt>Gender</dt>
                      <dd>{user.gender || 'Prefer not to say'}</dd>
                    </div>
                    <div>
                      <dt>Date of Birth</dt>
                      <dd>{formatDob(user.dateOfBirth)}</dd>
                    </div>
                  </dl>
                ) : (
                  <form className="profile-edit-grid" onSubmit={handleSavePersonalInfo}>
                    <label htmlFor="pref-name">
                      Full Name
                      <input
                        id="pref-name"
                        type="text"
                        value={editName}
                        onChange={(event) => setEditName(event.target.value)}
                        minLength={2}
                        maxLength={80}
                        required
                      />
                    </label>
                    <label htmlFor="pref-email">
                      Email Address
                      <input
                        id="pref-email"
                        type="email"
                        value={user.email}
                        readOnly
                        className="dashboard-readonly-input"
                      />
                    </label>
                    <label htmlFor="pref-phone">
                      Phone Number
                      <input
                        id="pref-phone"
                        type="tel"
                        value={editPhone}
                        onChange={(event) => setEditPhone(event.target.value)}
                        placeholder="+91 98765 43210"
                        maxLength={25}
                      />
                    </label>
                    <label htmlFor="pref-gender">
                      Gender
                      <select
                        id="pref-gender"
                        value={editGender}
                        onChange={(event) => setEditGender(event.target.value)}
                      >
                        {USER_GENDERS.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                    </label>
                    <label htmlFor="pref-dob">
                      Date of Birth
                      <input
                        id="pref-dob"
                        type="date"
                        max={new Date().toISOString().split('T')[0]}
                        value={editDob}
                        onChange={(event) => setEditDob(event.target.value)}
                      />
                    </label>
                    <div className="profile-form-actions">
                      <button type="submit" className="button button-dark" disabled={savingProfile}>
                        {savingProfile ? 'Saving…' : 'Save Changes'}
                      </button>
                      <button
                        type="button"
                        className="button button-outline"
                        disabled={savingProfile}
                        onClick={() => {
                          syncProfileInputs(user)
                          setEditingProfile(false)
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </section>

            {/* 2. MY ADDRESS SECTION */}
            <section
              id="my-addresses"
              className="profile-section-card dashboard-section-block"
              aria-labelledby="my-address-heading"
            >
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Saved Delivery Locations</p>
                  <h2 id="my-address-heading">My <em>Address</em> ({addresses.length})</h2>
                </div>
                {!addressFormOpen && (
                  <button type="button" className="button button-dark" onClick={openAddAddressForm}>
                    + Add New Address
                  </button>
                )}
              </div>

              {addressFormOpen && (
                <form className="profile-address-form" onSubmit={handleSaveAddress}>
                  <h3>{editingAddressId ? 'Edit Delivery Address' : 'Add Delivery Address'}</h3>
                  <div className="profile-address-fields">
                    <label htmlFor="addr-label">
                      Address Label
                      <select
                        id="addr-label"
                        value={addressForm.label}
                        onChange={(event) => setAddressForm((c) => ({ ...c, label: event.target.value }))}
                      >
                        <option value="Home">Home</option>
                        <option value="Work">Work</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                    <label htmlFor="addr-fullname">
                      Recipient Full Name
                      <input
                        id="addr-fullname"
                        type="text"
                        value={addressForm.fullName}
                        onChange={(event) => setAddressForm((c) => ({ ...c, fullName: event.target.value }))}
                        minLength={2}
                        maxLength={100}
                        required
                      />
                    </label>
                    <label htmlFor="addr-phone">
                      Phone Number
                      <input
                        id="addr-phone"
                        type="tel"
                        value={addressForm.phone}
                        onChange={(event) => setAddressForm((c) => ({ ...c, phone: event.target.value }))}
                        placeholder="+91 98765 43210"
                        minLength={6}
                        maxLength={25}
                        required
                      />
                    </label>
                    <label htmlFor="addr-street" className="profile-address-wide">
                      Street / House / Apartment
                      <input
                        id="addr-street"
                        type="text"
                        value={addressForm.street}
                        onChange={(event) => setAddressForm((c) => ({ ...c, street: event.target.value }))}
                        placeholder="House no., street name, area"
                        minLength={4}
                        maxLength={200}
                        required
                      />
                    </label>
                    <label htmlFor="addr-city">
                      City
                      <input
                        id="addr-city"
                        type="text"
                        value={addressForm.city}
                        onChange={(event) => setAddressForm((c) => ({ ...c, city: event.target.value }))}
                        minLength={2}
                        maxLength={80}
                        required
                      />
                    </label>
                    <label htmlFor="addr-state">
                      State / Province
                      <input
                        id="addr-state"
                        type="text"
                        value={addressForm.state}
                        onChange={(event) => setAddressForm((c) => ({ ...c, state: event.target.value }))}
                        minLength={2}
                        maxLength={80}
                        required
                      />
                    </label>
                    <label htmlFor="addr-postal">
                      Postal / PIN Code
                      <input
                        id="addr-postal"
                        type="text"
                        value={addressForm.postalCode}
                        onChange={(event) => setAddressForm((c) => ({ ...c, postalCode: event.target.value }))}
                        minLength={3}
                        maxLength={20}
                        required
                      />
                    </label>
                    <label htmlFor="addr-country">
                      Country
                      <input
                        id="addr-country"
                        type="text"
                        value={addressForm.country}
                        onChange={(event) => setAddressForm((c) => ({ ...c, country: event.target.value }))}
                        minLength={2}
                        maxLength={80}
                        required
                      />
                    </label>
                  </div>
                  <label className="admin-checkbox-row profile-address-default-toggle">
                    <input
                      type="checkbox"
                      checked={addressForm.isDefault}
                      onChange={(event) => setAddressForm((c) => ({ ...c, isDefault: event.target.checked }))}
                    />
                    <span>Set as my default delivery address</span>
                  </label>
                  <div className="profile-form-actions">
                    <button type="submit" className="button button-dark" disabled={savingAddress}>
                      {savingAddress ? 'Saving…' : editingAddressId ? 'Save Address' : 'Add Address'}
                    </button>
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={savingAddress}
                      onClick={() => {
                        setAddressFormOpen(false)
                        setEditingAddressId('')
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {loadingAddresses ? (
                <p className="shop-status">Loading your saved addresses…</p>
              ) : addresses.length === 0 ? (
                <div className="shop-empty-panel">
                  <h3>No delivery addresses saved yet.</h3>
                  <p>Add your home or work address for faster checkout on Fashion Shopping Platform.</p>
                  {!addressFormOpen && (
                    <button type="button" className="button button-outline" onClick={openAddAddressForm}>
                      Add Your First Address
                    </button>
                  )}
                </div>
              ) : (
                <div className="profile-address-grid">
                  {addresses.map((address) => (
                    <article className={`profile-address-card${address.isDefault ? ' is-default' : ''}`} key={address.id}>
                      <div className="profile-address-card-top">
                        <span className="auth-portal-badge">{address.label}</span>
                        {address.isDefault && <span className="profile-default-pill">Default Address</span>}
                      </div>
                      <h3>{address.fullName}</h3>
                      <p className="profile-address-lines">
                        {address.street}<br />
                        {address.city}, {address.state} {address.postalCode}<br />
                        {address.country}
                      </p>
                      <p className="profile-address-phone">Phone: {address.phone}</p>
                      <div className="profile-address-actions">
                        {!address.isDefault && (
                          <button
                            type="button"
                            className="button button-dark"
                            disabled={busyAddressId === address.id}
                            onClick={() => void handleSetDefaultAddress(address.id)}
                          >
                            {busyAddressId === address.id ? 'Updating…' : 'Set as Default'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="button button-outline"
                          disabled={busyAddressId === address.id}
                          onClick={() => openEditAddressForm(address)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={busyAddressId === address.id}
                          onClick={() => void handleDeleteAddress(address.id)}
                        >
                          {busyAddressId === address.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* 3. MY ORDERS SECTION */}
            <section
              id="my-orders"
              className="profile-section-card dashboard-section-block"
              aria-labelledby="profile-orders-heading"
            >
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Purchase history, tracking &amp; reorder</p>
                  <h2 id="profile-orders-heading">My <em>Orders</em> ({orders.length})</h2>
                </div>
              </div>

              {loadingOrders ? (
                <p className="shop-status">Loading your order history…</p>
              ) : orders.length === 0 ? (
                <div className="shop-empty-panel">
                  <h3>No orders placed yet.</h3>
                  <p>Your completed orders from the Fashion Shopping Platform will appear here with tracking and reorder options.</p>
                  <button type="button" className="button button-dark" onClick={() => onNavigate?.('/shop')}>
                    Explore Fashion Shop <HeaderIcon name="arrow" size={16} />
                  </button>
                </div>
              ) : (
                <div className="orders-list">
                  {orders.map((order) => {
                    const trackingOpen = Boolean(expandedTrackingIds[order.id])
                    const cancellable = isOrderCancellable(order.status)
                    const currentStepIdx = ORDER_TRACK_STEPS.indexOf(order.status)
                    const paymentLabel = order.paymentStatus === 'Paid'
                      ? 'Paid'
                      : order.paymentStatus === 'Cancelled'
                        ? 'Cancelled'
                        : 'Pending (Cash on Delivery)'

                    return (
                      <article className="order-card profile-order-card" key={order.id}>
                        <div className="order-card-header">
                          <div>
                            <div className="profile-order-badges">
                              <span className="order-id">Order #{order.id.slice(0, 8).toUpperCase()}</span>
                              <span className={`order-status-pill status-${order.status.toLowerCase()}`}>
                                {order.status}
                              </span>
                              <span className={`order-payment-pill payment-${(order.paymentStatus || 'pending').toLowerCase()}`}>
                                Payment: {paymentLabel}
                              </span>
                            </div>
                            <h3>{order.items.length} item{order.items.length === 1 ? '' : 's'} · {order.status}</h3>
                            <p>{formatDate(order.createdAt)} · Deliver to {order.shippingName}, {order.shippingAddress}</p>
                          </div>
                          <strong className="order-total">{formatInr(order.totalAmount)}</strong>
                        </div>

                        <div className="order-items-list">
                          {order.items.map((item) => (
                            <div className="order-item-row" key={item.id}>
                              <img src={item.productImageUrl} alt={item.productName} />
                              <div>
                                <strong>{item.productName}</strong>
                                <span>Size {item.size} · Qty {item.quantity} · {formatInr(item.unitPrice)} each</span>
                              </div>
                              <span>{formatInr(item.unitPrice * item.quantity)}</span>
                            </div>
                          ))}
                        </div>

                        <div className="profile-order-actions">
                          <button
                            type="button"
                            className="button button-outline"
                            onClick={() => handleToggleTracking(order.id)}
                          >
                            {trackingOpen ? 'Hide Order Tracking' : 'Track Order'}
                          </button>
                          <button
                            type="button"
                            className="button button-dark"
                            disabled={reorderingOrderId === order.id}
                            onClick={() => void handleReorder(order.id)}
                          >
                            {reorderingOrderId === order.id ? 'Adding to Bag…' : 'Reorder'}
                          </button>
                          {cancellable && confirmCancelOrderId !== order.id && (
                            <button
                              type="button"
                              className="button button-danger"
                              onClick={() => setConfirmCancelOrderId(order.id)}
                            >
                              Cancel Order
                            </button>
                          )}
                        </div>

                        {cancellable && confirmCancelOrderId === order.id && (
                          <div className="profile-cancel-confirm" role="alertdialog" aria-label="Confirm order cancellation">
                            <span>Cancel Order #{order.id.slice(0, 8).toUpperCase()} and restore items to store stock?</span>
                            <div className="profile-cancel-confirm-buttons">
                              <button
                                type="button"
                                className="button button-danger"
                                disabled={cancellingOrderId === order.id}
                                onClick={() => void handleCancelOrder(order.id)}
                              >
                                {cancellingOrderId === order.id ? 'Cancelling…' : 'Confirm Cancel'}
                              </button>
                              <button
                                type="button"
                                className="button button-outline"
                                disabled={cancellingOrderId === order.id}
                                onClick={() => setConfirmCancelOrderId('')}
                              >
                                Keep Order
                              </button>
                            </div>
                          </div>
                        )}

                        {trackingOpen && (
                          <div className="order-tracking-box" aria-label="Order tracking timeline">
                            {order.status === 'Cancelled' ? (
                              <div className="order-tracking-cancelled">
                                <strong>Order Cancelled</strong>
                                <p>Last updated: {formatDate(order.updatedAt || order.createdAt)} · Payment status: {paymentLabel}</p>
                              </div>
                            ) : (
                              <ol className="order-tracking-steps">
                                {ORDER_TRACK_STEPS.map((step, index) => {
                                  const isDone = currentStepIdx >= index
                                  const isCurrent = currentStepIdx === index
                                  return (
                                    <li key={step} className={isDone ? (isCurrent ? 'is-current' : 'is-done') : ''}>
                                      <span className="tracking-dot" aria-hidden="true">{isDone ? '✓' : index + 1}</span>
                                      <div>
                                        <strong>{step}</strong>
                                        {isCurrent && <small>Current stage</small>}
                                      </div>
                                    </li>
                                  )
                                })}
                              </ol>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Fashion Categories */}
            <section className="dashboard-section-block" aria-labelledby="dashboard-categories-heading">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Shop by department</p>
                  <h2 id="dashboard-categories-heading">Fashion <em>Categories.</em></h2>
                </div>
                <a
                  className="text-link"
                  href="/shop"
                  onClick={(event) => { event.preventDefault(); onNavigate?.('/shop') }}
                >
                  View all categories <HeaderIcon name="arrow" size={16} />
                </a>
              </div>

              <div className="dashboard-categories-grid">
                {DASHBOARD_CATEGORIES.map((category) => (
                  <button
                    key={category.name}
                    type="button"
                    className="dashboard-category-card"
                    onClick={() => onNavigate?.(`/shop?category=${encodeURIComponent(category.name)}`)}
                  >
                    <div className="dashboard-category-image">
                      <img src={category.image} alt={`${category.name} fashion collection`} loading="lazy" />
                    </div>
                    <div className="dashboard-category-meta">
                      <strong>{category.name}</strong>
                      <span>{category.subtitle}</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* New Arrivals & Featured Products */}
            <section className="dashboard-section-block" aria-labelledby="dashboard-featured-heading">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">From our live catalogue</p>
                  <h2 id="dashboard-featured-heading">New Arrivals &amp; <em>Featured Pieces.</em></h2>
                </div>
                <a
                  className="text-link"
                  href="/shop"
                  onClick={(event) => { event.preventDefault(); onNavigate?.('/shop') }}
                >
                  Open Fashion Shop <HeaderIcon name="arrow" size={16} />
                </a>
              </div>

              {loadingFeatured ? (
                <p className="shop-status">Loading curated new arrivals…</p>
              ) : featuredProducts.length === 0 ? (
                <p className="shop-status">No products available for your current filter yet.</p>
              ) : (
                <div className="dashboard-featured-grid">
                  {featuredProducts.map((product) => {
                    const saved = isWishlisted(product.id)
                    return (
                      <article className="dashboard-featured-card" key={product.id}>
                        <div className="shop-card-media-box">
                          <button
                            type="button"
                            className="dashboard-featured-image"
                            onClick={() => onNavigate?.(`/shop?product=${encodeURIComponent(product.id)}`)}
                          >
                            <img src={product.imageUrl} alt={product.name} loading="lazy" />
                            <span className="shop-product-category">{product.gender} · {product.category}</span>
                          </button>
                          <button
                            type="button"
                            className={`shop-wishlist-heart${saved ? ' is-saved' : ''}`}
                            aria-label={saved ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
                            aria-pressed={saved}
                            onClick={() => void handleToggleWishlist(product)}
                          >
                            {saved ? '♥' : '♡'}
                          </button>
                        </div>
                        <div className="dashboard-featured-body">
                          <div className="dashboard-featured-top">
                            <h3>{product.name}</h3>
                            <strong>{formatInr(product.price)}</strong>
                          </div>
                          <button
                            type="button"
                            className="button button-outline dashboard-view-btn"
                            onClick={() => onNavigate?.(`/shop?product=${encodeURIComponent(product.id)}`)}
                          >
                            View Product
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Wishlist Section */}
            <section id="my-wishlist" className="dashboard-section-block" aria-labelledby="profile-wishlist-heading">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Saved pieces</p>
                  <h2 id="profile-wishlist-heading">My Wishlist ({wishlist.length})</h2>
                </div>
                <a
                  className="text-link"
                  href="/shop"
                  onClick={(event) => { event.preventDefault(); onNavigate?.('/shop') }}
                >
                  Browse shop <HeaderIcon name="arrow" size={16} />
                </a>
              </div>

              {wishlist.length === 0 ? (
                <div className="dashboard-wishlist-empty">
                  <div className="dashboard-wishlist-empty-media">
                    <img
                      src="/dashboard/wishlist-empty.jpg"
                      alt="Minimalist luxury leather handbag ready for curation"
                      loading="lazy"
                    />
                  </div>
                  <div className="dashboard-wishlist-empty-copy">
                    <p className="eyebrow">Curate your favourites</p>
                    <h3>Your wishlist is waiting for something beautiful.</h3>
                    <p>Tap the heart icon on any dress, top, footwear, or accessory to save pieces you love and revisit them anytime.</p>
                    <button type="button" className="button button-dark" onClick={() => onNavigate?.('/shop')}>
                      Explore Fashion Shop <HeaderIcon name="arrow" size={16} />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="dashboard-featured-grid">
                  {wishlist.map((product) => (
                    <article className="dashboard-featured-card" key={product.id}>
                      <div className="shop-card-media-box">
                        <button
                          type="button"
                          className="dashboard-featured-image"
                          onClick={() => onNavigate?.(`/shop?product=${encodeURIComponent(product.id)}`)}
                        >
                          <img src={product.imageUrl} alt={product.name} loading="lazy" />
                          <span className="shop-product-category">{product.gender} · {product.category}</span>
                        </button>
                      </div>
                      <div className="dashboard-featured-body">
                        <div className="dashboard-featured-top">
                          <h3>{product.name}</h3>
                          <strong>{formatInr(product.price)}</strong>
                        </div>
                        <div className="shop-product-actions">
                          <button
                            type="button"
                            className="button button-dark"
                            disabled={product.stock <= 0}
                            onClick={() => void handleWishlistMoveToCart(product)}
                          >
                            {product.stock <= 0 ? 'Out of Stock' : 'Add to Cart'}
                          </button>
                          <button
                            type="button"
                            className="button button-outline"
                            onClick={() => void removeFromWishlist(product.id)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  )
}
