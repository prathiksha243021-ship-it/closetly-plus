import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthPanel } from '../auth/AuthContext.jsx'
import { useAuth } from '../auth/useAuth.js'
import { SiteHeader } from '../components/SiteHeader.jsx'

const ADMIN_CATEGORIES = [
  'Dresses',
  'Shirts',
  'Long Tops',
  'Crop Tops',
  'Jeans',
  'Short Skirts',
  'Long Skirts',
  'Shoes',
  'Sandals',
  'Necklaces',
  'Bracelets',
  'Tops',
  'Bottoms',
  'T-shirts',
  'Pants',
  'Outerwear',
  'Jackets',
  'Bags',
  'Earrings',
  'Watches',
  'Belts',
  'Accessories',
]
const ADMIN_GENDERS = ['Women', 'Men', 'Unisex']
const ORDER_STATUSES = ['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']

function formatInr(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

const EMPTY_FORM = {
  name: '',
  description: '',
  price: '',
  gender: 'Women',
  category: 'Dresses',
  sizes: 'XS, S, M, L',
  stock: '10',
  isAvailable: true,
  imageUrl: '',
}

export default function AdminPage({ onNavigate }) {
  const { user, admin, authLoading } = useAuth()

  const [products, setProducts] = useState([])
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [adminTab, setAdminTab] = useState('products')
  const [orders, setOrders] = useState([])
  const [loadingOrders, setLoadingOrders] = useState(false)
  const [updatingOrderId, setUpdatingOrderId] = useState('')
  const [accounts, setAccounts] = useState([])
  const [loadingAccounts, setLoadingAccounts] = useState(false)
  const [updatingAccountId, setUpdatingAccountId] = useState('')
  const [contactForm, setContactForm] = useState({ email: '', phone: '', address: '' })
  const [savingContact, setSavingContact] = useState(false)
  const [editingId, setEditingId] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [imageFile, setImageFile] = useState(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [adminError, setAdminError] = useState('')
  const [adminNotice, setAdminNotice] = useState('')
  const fileInputRef = useRef(null)

  const isAdmin = admin?.role === 'admin'

  const loadProducts = useCallback(async () => {
    if (!isAdmin) return
    setLoadingProducts(true)
    setAdminError('')
    try {
      const response = await fetch('/api/products?includeUnavailable=1', { credentials: 'include' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load catalogue.')
      setProducts(data.products || [])
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setLoadingProducts(false)
    }
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) return undefined
    let active = true
    Promise.all([
      fetch('/api/products?includeUnavailable=1', { credentials: 'include' }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch('/api/admin/orders', { credentials: 'include' }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch('/api/contact', { credentials: 'include' }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
      fetch('/api/admin/users', { credentials: 'include' }).then((r) => r.json().then((d) => ({ ok: r.ok, d }))),
    ])
      .then(([prodRes, orderRes, contactRes, usersRes]) => {
        if (!active) return
        if (!prodRes.ok) throw new Error(prodRes.d.error || 'Could not load catalogue.')
        setProducts(prodRes.d.products || [])
        if (orderRes.ok) setOrders(orderRes.d.orders || [])
        if (usersRes.ok) setAccounts(usersRes.d.users || [])
        if (contactRes.ok && contactRes.d.contactInfo) {
          setContactForm({
            email: contactRes.d.contactInfo.email || '',
            phone: contactRes.d.contactInfo.phone || '',
            address: contactRes.d.contactInfo.address || '',
          })
        }
        setAdminError('')
      })
      .catch((error) => {
        if (active) setAdminError(error.message)
      })
      .finally(() => {
        if (active) {
          setLoadingProducts(false)
          setLoadingOrders(false)
        }
      })
    return () => { active = false }
  }, [isAdmin])

  const loadOrders = useCallback(async () => {
    if (!isAdmin) return
    setLoadingOrders(true)
    try {
      const response = await fetch('/api/admin/orders', { credentials: 'include' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load orders.')
      setOrders(data.orders || [])
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setLoadingOrders(false)
    }
  }, [isAdmin])

  const loadAccounts = useCallback(async ({ silent = false } = {}) => {
    if (!isAdmin) return
    if (!silent) setLoadingAccounts(true)
    try {
      const response = await fetch('/api/admin/users', { credentials: 'include' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load user accounts.')
      setAccounts(data.users || [])
    } catch (error) {
      if (!silent) setAdminError(error.message)
    } finally {
      if (!silent) setLoadingAccounts(false)
    }
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin || adminTab !== 'accounts') return undefined
    const refreshSilently = () => {
      void loadAccounts({ silent: true })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshSilently()
    }
    window.addEventListener('focus', refreshSilently)
    document.addEventListener('visibilitychange', onVisibility)
    const timer = window.setInterval(refreshSilently, 10000)
    return () => {
      window.removeEventListener('focus', refreshSilently)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(timer)
    }
  }, [isAdmin, adminTab, loadAccounts])

  const handleAccountRoleChange = async (account, nextRole) => {
    setAdminError('')
    setAdminNotice('')
    setUpdatingAccountId(account.id)
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ role: nextRole }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not update account role.')
      setAccounts((current) => current.map((item) => (item.id === account.id ? data.user : item)))
      setAdminNotice(
        nextRole === 'admin'
          ? `${account.email} has been promoted to Administrator. They can now sign in on Admin Sign In.`
          : `${account.email} role changed to Standard User.`,
      )
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setUpdatingAccountId('')
    }
  }

  const handleOrderStatusChange = async (orderId, nextStatus) => {
    setAdminError('')
    setAdminNotice('')
    setUpdatingOrderId(orderId)
    try {
      const response = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not update order status.')
      setOrders((current) => current.map((o) => (o.id === orderId ? { ...o, status: data.order.status } : o)))
      setAdminNotice(`Order #${orderId.slice(0, 8).toUpperCase()} marked as ${data.order.status}.`)
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setUpdatingOrderId('')
    }
  }

  const handleContactSave = async (event) => {
    event.preventDefault()
    setAdminError('')
    setAdminNotice('')
    setSavingContact(true)
    try {
      const response = await fetch('/api/admin/contact', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(contactForm),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not save contact details.')
      setContactForm({
        email: data.contactInfo.email || '',
        phone: data.contactInfo.phone || '',
        address: data.contactInfo.address || '',
      })
      setAdminNotice('Public Contact Information settings saved.')
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setSavingContact(false)
    }
  }

  useEffect(() => () => {
    if (imagePreviewUrl.startsWith('blob:')) URL.revokeObjectURL(imagePreviewUrl)
  }, [imagePreviewUrl])

  const resetForm = () => {
    if (imagePreviewUrl.startsWith('blob:')) URL.revokeObjectURL(imagePreviewUrl)
    setEditingId('')
    setForm(EMPTY_FORM)
    setImageFile(null)
    setImagePreviewUrl('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const startEdit = (product) => {
    if (imagePreviewUrl.startsWith('blob:')) URL.revokeObjectURL(imagePreviewUrl)
    setEditingId(product.id)
    setForm({
      name: product.name,
      description: product.description,
      price: String(product.price),
      gender: product.gender || 'Women',
      category: product.category,
      sizes: product.sizes.join(', '),
      stock: String(product.stock),
      isAvailable: Boolean(product.isAvailable),
      imageUrl: product.imageUrl,
    })
    setImageFile(null)
    setImagePreviewUrl(product.imageUrl)
    setAdminError('')
    setAdminNotice('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleImagePick = (event) => {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    if (imagePreviewUrl.startsWith('blob:')) URL.revokeObjectURL(imagePreviewUrl)
    setImageFile(file)
    setImagePreviewUrl(URL.createObjectURL(file))
    setAdminError('')
  }

  const handleProductSubmit = async (event) => {
    event.preventDefault()
    setAdminError('')
    setAdminNotice('')

    if (!editingId && !imageFile && !form.imageUrl.trim()) {
      setAdminError('Upload a product image (JPG, PNG, or WEBP) before adding this product.')
      return
    }

    const body = new FormData()
    body.append('name', form.name.trim())
    body.append('description', form.description.trim())
    body.append('price', form.price)
    body.append('gender', form.gender)
    body.append('category', form.category)
    body.append('sizes', form.sizes)
    body.append('stock', form.stock)
    body.append('isAvailable', String(form.isAvailable))
    if (imageFile) {
      body.append('image', imageFile)
    } else if (form.imageUrl.trim()) {
      body.append('imageUrl', form.imageUrl.trim())
    }

    setSaving(true)
    try {
      const endpoint = editingId ? `/api/admin/products/${encodeURIComponent(editingId)}` : '/api/admin/products'
      const method = editingId ? 'PUT' : 'POST'
      const response = await fetch(endpoint, {
        method,
        credentials: 'include',
        body,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not save product.')
      setAdminNotice(editingId ? `Updated "${data.product.name}".` : `Added "${data.product.name}" to the Fashion Shop.`)
      resetForm()
      await loadProducts()
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteProduct = async (product) => {
    setAdminError('')
    setAdminNotice('')
    setDeletingId(product.id)
    try {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not delete product.')
      if (editingId === product.id) resetForm()
      setAdminNotice(`Deleted "${product.name}" from the catalogue.`)
      await loadProducts()
    } catch (error) {
      setAdminError(error.message)
    } finally {
      setDeletingId('')
    }
  }

  if (authLoading) {
    return (
      <div className="shop-page-shell">
        <SiteHeader currentPath="/admin" onNavigate={onNavigate} />
        <main className="admin-main"><p className="shop-status">Checking administrator session…</p></main>
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="shop-page-shell">
        <SiteHeader currentPath="/admin" onNavigate={onNavigate} />
        <main className="admin-main auth-page-main">
          <nav className="auth-route-strip" aria-label="Authentication pages">
            <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate?.('/login') }}>
              User Sign In
            </a>
            <a href="/signup" onClick={(e) => { e.preventDefault(); onNavigate?.('/signup') }}>
              User Sign Up
            </a>
            <a href="/admin/login" className="is-active" onClick={(e) => { e.preventDefault(); onNavigate?.('/admin/login') }}>
              Admin Sign In
            </a>
            <a href="/admin/signup" onClick={(e) => { e.preventDefault(); onNavigate?.('/admin/signup') }}>
              Admin Sign Up
            </a>
          </nav>
          <section className="admin-auth-gate" aria-label="Administrator sign in required">
            {user && (
              <div className="auth-session-note" role="status">
                <span>
                  Customer session (<strong>{user.email}</strong>) is separate and does not grant Administrator privileges.{' '}
                </span>
                <button type="button" className="auth-inline-link" onClick={() => onNavigate?.('/profile')}>
                  Return to User Dashboard
                </button>
              </div>
            )}
            <AuthPanel
              embedded
              standalone
              initialMode="admin"
              reason="Sign in with your administrator email and password to access Admin Dashboard, Catalogue Management, and Customer Orders."
              onSuccess={() => onNavigate?.('/admin')}
            />
          </section>
        </main>
      </div>
    )
  }

  const availableCount = products.filter((product) => product.isAvailable && product.stock > 0).length

  return (
    <div className="shop-page-shell">
      <SiteHeader currentPath="/admin" onNavigate={onNavigate} />
      <main className="admin-main">
        <section className="admin-header-bar">
          <div>
            <p className="eyebrow"><span className="eyebrow-line" /> Admin Product Management</p>
            <h1>Fashion Catalogue <em>Studio.</em></h1>
            <p>Products added or updated here appear immediately on the Fashion Shopping Platform.</p>
          </div>
          <div className="admin-stats">
            <div><span>Total Products</span><strong>{products.length}</strong></div>
            <div><span>In Stock &amp; Live</span><strong>{availableCount}</strong></div>
            <div><span>Total Orders</span><strong>{orders.length}</strong></div>
          </div>
        </section>

        <div className="shop-tab-switcher admin-tab-switcher" role="tablist" aria-label="Admin sections">
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'products'}
            className={adminTab === 'products' ? 'is-active' : ''}
            onClick={() => setAdminTab('products')}
          >
            Manage Products ({products.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'orders'}
            className={adminTab === 'orders' ? 'is-active' : ''}
            onClick={() => {
              setAdminTab('orders')
              void loadOrders()
            }}
          >
            Manage Orders ({orders.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'contact'}
            className={adminTab === 'contact' ? 'is-active' : ''}
            onClick={() => setAdminTab('contact')}
          >
            Contact Info Settings
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={adminTab === 'accounts'}
            className={adminTab === 'accounts' ? 'is-active' : ''}
            onClick={() => {
              setAdminTab('accounts')
              void loadAccounts()
            }}
          >
            Accounts &amp; Roles ({accounts.length})
          </button>
        </div>

        {adminNotice && <p className="shop-notice" role="status">{adminNotice}</p>}
        {adminError && <p className="shop-alert" role="alert">{adminError}</p>}

        {adminTab === 'products' && (
          <div className="admin-workspace">
          <section className="admin-form-panel" aria-labelledby="admin-form-heading">
            <h2 id="admin-form-heading">{editingId ? 'Edit Clothing Product' : 'Add New Clothing Product'}</h2>
            <form className="admin-product-form" onSubmit={handleProductSubmit}>
              <label>
                Product Name
                <input
                  type="text"
                  value={form.name}
                  onChange={(event) => setForm((c) => ({ ...c, name: event.target.value }))}
                  required
                  minLength={2}
                  maxLength={100}
                  placeholder="e.g. Linen Wrap Midi Dress"
                />
              </label>

              <div className="admin-form-row">
                <label>
                  Gender
                  <select
                    value={form.gender}
                    onChange={(event) => setForm((c) => ({ ...c, gender: event.target.value }))}
                  >
                    {ADMIN_GENDERS.map((gender) => (
                      <option key={gender} value={gender}>{gender}</option>
                    ))}
                  </select>
                </label>

                <label>
                  Category
                  <select
                    value={form.category}
                    onChange={(event) => setForm((c) => ({ ...c, category: event.target.value }))}
                  >
                    {ADMIN_CATEGORIES.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                Price (₹)
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={form.price}
                  onChange={(event) => setForm((c) => ({ ...c, price: event.target.value }))}
                  required
                  placeholder="1499"
                />
              </label>

              <div className="admin-form-row">
                <label>
                  Available Sizes (comma-separated)
                  <input
                    type="text"
                    value={form.sizes}
                    onChange={(event) => setForm((c) => ({ ...c, sizes: event.target.value }))}
                    required
                    placeholder="XS, S, M, L, XL"
                  />
                </label>

                <label>
                  Stock Quantity
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.stock}
                    onChange={(event) => setForm((c) => ({ ...c, stock: event.target.value }))}
                    required
                  />
                </label>
              </div>

              <label className="admin-checkbox-row">
                <input
                  type="checkbox"
                  checked={form.isAvailable}
                  onChange={(event) => setForm((c) => ({ ...c, isAvailable: event.target.checked }))}
                />
                <span>Available &amp; visible on Fashion Shopping page</span>
              </label>

              <label>
                Product Image (JPG, PNG, or WEBP)
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  onChange={handleImagePick}
                />
              </label>

              {imagePreviewUrl && (
                <div className="admin-image-preview">
                  <img src={imagePreviewUrl} alt="Product preview" />
                </div>
              )}

              <label>
                Description
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(event) => setForm((c) => ({ ...c, description: event.target.value }))}
                  required
                  minLength={5}
                  maxLength={1000}
                  placeholder="Describe fabric, fit, and styling details"
                />
              </label>

              <div className="admin-form-actions">
                <button type="submit" className="button button-dark" disabled={saving}>
                  {saving ? 'Saving…' : editingId ? 'Save Product Changes' : 'Add Product'}
                </button>
                {editingId && (
                  <button type="button" className="button button-outline" onClick={resetForm} disabled={saving}>
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="admin-catalogue-panel" aria-labelledby="admin-catalogue-heading">
            <h2 id="admin-catalogue-heading">Product Catalogue ({products.length})</h2>
            {loadingProducts ? (
              <p className="shop-status">Loading catalogue…</p>
            ) : products.length === 0 ? (
              <p className="shop-status">No products in the catalogue yet. Add your first product using the form.</p>
            ) : (
              <div className="admin-product-list">
                {products.map((product) => (
                  <article className="admin-product-row" key={product.id}>
                    <img src={product.imageUrl} alt={product.name} />
                    <div className="admin-product-info">
                      <div className="admin-product-title-line">
                        <h3>{product.name}</h3>
                        <strong>{formatInr(product.price)}</strong>
                      </div>
                      <p className="admin-product-meta">
                        {product.gender} · {product.category} · Sizes: {product.sizes.join(', ')} · Stock: {product.stock} · {product.isAvailable ? 'Visible' : 'Hidden'}
                      </p>
                      <p className="admin-product-desc">{product.description}</p>
                      <div className="admin-row-actions">
                        <button type="button" className="button button-outline" onClick={() => startEdit(product)}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={deletingId === product.id}
                          onClick={() => void handleDeleteProduct(product)}
                        >
                          {deletingId === product.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
        )}

        {adminTab === 'orders' && (
          <section className="admin-catalogue-panel" aria-labelledby="admin-orders-heading">
            <h2 id="admin-orders-heading">Customer Orders ({orders.length})</h2>
            {loadingOrders ? (
              <p className="shop-status">Loading customer orders…</p>
            ) : orders.length === 0 ? (
              <p className="shop-status">No customer orders have been placed yet.</p>
            ) : (
              <div className="admin-orders-list">
                {orders.map((order) => (
                  <article key={order.id} className="admin-order-card">
                    <div className="admin-order-top">
                      <div>
                        <p className="eyebrow">Order #{order.id.slice(0, 8).toUpperCase()}</p>
                        <h3>{order.customerName} ({order.customerEmail})</h3>
                        <p className="admin-product-meta">
                          Deliver to: {order.shippingName} · {order.shippingAddress}
                        </p>
                      </div>
                      <div className="admin-order-controls">
                        <strong className="admin-order-total">{formatInr(order.totalAmount)}</strong>
                        <label className="admin-status-select">
                          <span>Status</span>
                          <select
                            value={order.status}
                            disabled={updatingOrderId === order.id}
                            onChange={(event) => void handleOrderStatusChange(order.id, event.target.value)}
                          >
                            {ORDER_STATUSES.map((status) => (
                              <option key={status} value={status}>{status}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                    <ul className="shop-order-items">
                      {order.items.map((item, idx) => (
                        <li key={`${order.id}-${item.productId}-${idx}`}>
                          <span>{item.productName} (Size {item.size}) × {item.quantity}</span>
                          <strong>{formatInr(item.unitPrice * item.quantity)}</strong>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {adminTab === 'contact' && (
          <section className="admin-form-panel admin-contact-panel" aria-labelledby="admin-contact-heading">
            <h2 id="admin-contact-heading">Public Contact Information</h2>
            <p className="admin-contact-hint">Configure the contact details displayed on the public Contact Information page.</p>
            <form className="admin-product-form" onSubmit={handleContactSave}>
              <label>
                Contact Email
                <input
                  type="email"
                  value={contactForm.email}
                  onChange={(event) => setContactForm((c) => ({ ...c, email: event.target.value }))}
                  required
                  placeholder="hello@closetlyplus.com"
                />
              </label>
              <label>
                Phone Number (optional)
                <input
                  type="text"
                  value={contactForm.phone}
                  onChange={(event) => setContactForm((c) => ({ ...c, phone: event.target.value }))}
                  maxLength={60}
                  placeholder="+1 (555) 010-2000"
                />
              </label>
              <label>
                Studio Address (optional)
                <textarea
                  rows={3}
                  value={contactForm.address}
                  onChange={(event) => setContactForm((c) => ({ ...c, address: event.target.value }))}
                  maxLength={240}
                  placeholder="Enter studio or showroom address"
                />
              </label>
              <div className="admin-form-actions">
                <button type="submit" className="button button-dark" disabled={savingContact}>
                  {savingContact ? 'Saving…' : 'Save Contact Details'}
                </button>
              </div>
            </form>
          </section>
        )}

        {adminTab === 'accounts' && (
          <section className="admin-orders-panel" aria-labelledby="admin-accounts-heading">
            <div className="admin-list-header admin-accounts-header-row">
              <div>
                <h2 id="admin-accounts-heading">Registered Accounts &amp; Roles ({accounts.length})</h2>
                <p>Genuine user accounts registered on Closetly Plus. Promote an existing user to Administrator while preserving their password and order history.</p>
              </div>
              <button
                type="button"
                className="button button-outline"
                disabled={loadingAccounts}
                onClick={() => void loadAccounts()}
              >
                {loadingAccounts ? 'Refreshing…' : 'Refresh List'}
              </button>
            </div>
            {loadingAccounts ? (
              <p className="shop-status">Loading accounts…</p>
            ) : accounts.length === 0 ? (
              <p className="shop-status">No registered customer or promoted user accounts found yet.</p>
            ) : (
              <div className="admin-accounts-list">
                {accounts.map((account) => {
                  const isSelf = account.id === admin?.id
                  const isAccountAdmin = account.role === 'admin'
                  return (
                    <article className="admin-account-card" key={account.id}>
                      <div className="admin-account-meta">
                        <strong>{account.name}</strong>
                        <span>{account.email}</span>
                        <small>Registered: {account.createdAt ? new Date(account.createdAt).toLocaleString() : '—'}</small>
                      </div>
                      <div className="admin-account-actions">
                        <span className={`auth-portal-badge${isAccountAdmin ? ' is-admin' : ''}`}>
                          {isAccountAdmin ? 'Admin' : 'User'}
                        </span>
                        {isSelf ? (
                          <span className="admin-self-note">Current Admin Session</span>
                        ) : isAccountAdmin ? (
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={updatingAccountId === account.id}
                            onClick={() => void handleAccountRoleChange(account, 'user')}
                          >
                            {updatingAccountId === account.id ? 'Updating…' : 'Set as User'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="button button-dark"
                            disabled={updatingAccountId === account.id}
                            onClick={() => void handleAccountRoleChange(account, 'admin')}
                          >
                            {updatingAccountId === account.id ? 'Promoting…' : 'Promote to Admin'}
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}
