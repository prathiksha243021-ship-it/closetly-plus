import { useEffect, useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import { HeaderIcon, SiteHeader } from '../components/SiteHeader.jsx'

const SHOP_CATEGORIES = [
  'All',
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
  'Bags',
  'Earrings',
  'Watches',
  'Belts',
  'Jackets',
  'Outerwear',
  'Accessories',
]
const SHOP_GENDERS = ['All', 'Women', 'Men', 'Unisex']
const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'popularity', label: 'Popularity' },
]

function formatInr(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function formatDate(iso) {
  if (!iso) return ''
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

export default function ShopPage({ onNavigate }) {
  const {
    user,
    wishlist,
    openAuthModal,
    addToCart,
    addToWishlist,
    removeFromWishlist,
    isWishlisted,
    placeOrder,
  } = useAuth()

  const searchParams = new URLSearchParams(window.location.search)
  const initialProductId = searchParams.get('product') || ''
  const rawCategoryParam = searchParams.get('category') || ''
  const initialCategory = SHOP_CATEGORIES.find((cat) => cat.toLowerCase() === rawCategoryParam.toLowerCase()) || 'All'
  const initialTab = searchParams.get('tab') === 'orders'
    ? 'orders'
    : searchParams.get('tab') === 'wishlist'
      ? 'wishlist'
      : 'catalogue'

  const [activeTab, setActiveTab] = useState(initialTab)
  const [selectedProductId, setSelectedProductId] = useState(initialProductId)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [loadingSelected, setLoadingSelected] = useState(Boolean(initialProductId))
  const [selectedError, setSelectedError] = useState('')

  const [products, setProducts] = useState([])
  const [loadingProducts, setLoadingProducts] = useState(true)
  const [productsError, setProductsError] = useState('')
  const [selectedGender, setSelectedGender] = useState('All')
  const [selectedCategory, setSelectedCategory] = useState(initialCategory)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortOrder, setSortOrder] = useState('newest')
  const [selectedSizes, setSelectedSizes] = useState({})
  const [addingId, setAddingId] = useState('')
  const [shopNotice, setShopNotice] = useState('')
  const [shopError, setShopError] = useState('')
  const [detailQuantity, setDetailQuantity] = useState(1)

  const [buyNowOpen, setBuyNowOpen] = useState(false)
  const [shippingName, setShippingName] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [placingBuyNow, setPlacingBuyNow] = useState(false)

  const [orders, setOrders] = useState([])
  const [loadingOrders, setLoadingOrders] = useState(false)
  const [ordersError, setOrdersError] = useState('')

  useEffect(() => {
    if (!selectedProductId) return undefined
    let active = true
    fetch(`/api/products/${encodeURIComponent(selectedProductId)}`)
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Product not found.')
        return data.product
      })
      .then((product) => {
        if (!active) return
        setSelectedProduct(product)
        setSelectedError('')
        setDetailQuantity(1)
      })
      .catch((error) => {
        if (active) setSelectedError(error.message)
      })
      .finally(() => {
        if (active) setLoadingSelected(false)
      })
    return () => { active = false }
  }, [selectedProductId])

  const visibleGenders = user?.gender === 'Women'
    ? ['All', 'Women', 'Unisex']
    : user?.gender === 'Men'
      ? ['All', 'Men', 'Unisex']
      : SHOP_GENDERS
  const activeGenderFilter = visibleGenders.includes(selectedGender) ? selectedGender : 'All'

  useEffect(() => {
    let active = true
    const params = new URLSearchParams()
    if (activeGenderFilter !== 'All') params.set('gender', activeGenderFilter)
    if (selectedCategory !== 'All') params.set('category', selectedCategory)
    if (searchQuery.trim()) params.set('search', searchQuery.trim())
    if (sortOrder && sortOrder !== 'newest') params.set('sort', sortOrder)

    fetch(`/api/products${params.toString() ? `?${params.toString()}` : ''}`, { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Could not load products.')
        return data.products || []
      })
      .then((list) => {
        if (!active) return
        setProducts(list)
        setProductsError('')
      })
      .catch((error) => {
        if (active) setProductsError(error.message)
      })
      .finally(() => {
        if (active) setLoadingProducts(false)
      })

    return () => { active = false }
  }, [activeGenderFilter, selectedCategory, searchQuery, sortOrder, user?.gender])

  useEffect(() => {
    if (activeTab !== 'orders' || !user) return undefined
    let active = true
    fetch('/api/orders', { credentials: 'include' })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Could not load your orders.')
        return data.orders || []
      })
      .then((list) => {
        if (!active) return
        setOrders(list)
        setOrdersError('')
      })
      .catch((error) => {
        if (active) setOrdersError(error.message)
      })
      .finally(() => {
        if (active) setLoadingOrders(false)
      })

    return () => { active = false }
  }, [activeTab, user])

  const openProduct = (product) => {
    setSelectedProductId(product.id)
    setSelectedProduct(product)
    setDetailQuantity(1)
    setBuyNowOpen(false)
    setShopError('')
    setShopNotice('')
    const url = `/shop?product=${encodeURIComponent(product.id)}`
    window.history.pushState({}, '', url)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeSelectedProduct = () => {
    setSelectedProductId('')
    setSelectedProduct(null)
    setBuyNowOpen(false)
    window.history.pushState({}, '', '/shop')
  }

  const chosenSizeFor = (product) => selectedSizes[product.id] || product.sizes?.[0] || ''

  const handleSelectSize = (productId, size) => {
    setSelectedSizes((current) => ({ ...current, [productId]: size }))
    setShopError('')
  }

  const handleAddToCart = async (product, quantity = 1) => {
    const size = chosenSizeFor(product)
    if (!size) {
      setShopError(`Choose a size for ${product.name}.`)
      return
    }
    setShopError('')
    setShopNotice('')

    const performAdd = async () => {
      setAddingId(product.id)
      try {
        await addToCart({ productId: product.id, size, quantity })
        setShopNotice(`${product.name} (Size ${size}) added to your shopping cart.`)
      } catch (error) {
        setShopError(error.message)
      } finally {
        setAddingId('')
      }
    }

    if (!user) {
      openAuthModal('login', 'Sign in or create an account to add pieces to your cart.', performAdd)
      return
    }
    await performAdd()
  }

  const handleToggleWishlist = async (product) => {
    setShopError('')
    setShopNotice('')

    const performToggle = async () => {
      try {
        if (isWishlisted(product.id)) {
          await removeFromWishlist(product.id)
          setShopNotice(`${product.name} removed from your wishlist.`)
        } else {
          await addToWishlist(product.id)
          setShopNotice(`${product.name} saved to your wishlist.`)
        }
      } catch (error) {
        setShopError(error.message)
      }
    }

    if (!user) {
      openAuthModal('login', 'Sign in or create an account to save items to your wishlist.', performToggle)
      return
    }
    await performToggle()
  }

  const handleStartBuyNow = (product) => {
    const size = chosenSizeFor(product)
    if (!size) {
      setShopError(`Select a size for ${product.name} first.`)
      return
    }
    const openBuyNow = (activeUser) => {
      setShippingName(activeUser?.name || user?.name || '')
      setBuyNowOpen(true)
    }
    if (!user) {
      openAuthModal('login', 'Sign in or create an account to buy this item.', openBuyNow)
      return
    }
    openBuyNow(user)
  }

  const handleBuyNowSubmit = async (event) => {
    event.preventDefault()
    if (!selectedProduct) return
    const size = chosenSizeFor(selectedProduct)
    setShopError('')
    setShopNotice('')
    setPlacingBuyNow(true)
    try {
      await addToCart({ productId: selectedProduct.id, size, quantity: detailQuantity })
      const order = await placeOrder({ shippingName, shippingAddress })
      setBuyNowOpen(false)
      setShippingAddress('')
      setSelectedProduct((current) => (
        current ? { ...current, stock: Math.max(0, current.stock - detailQuantity) } : current
      ))
      setShopNotice(`Order #${order.id.slice(0, 8).toUpperCase()} placed! Total ${formatInr(order.totalAmount)}.`)
    } catch (error) {
      setShopError(error.message)
    } finally {
      setPlacingBuyNow(false)
    }
  }

  return (
    <div className="shop-page-shell">
      <SiteHeader
        currentPath="/shop"
        onNavigate={onNavigate}
        onOpenOrders={() => {
          closeSelectedProduct()
          setLoadingOrders(true)
          setActiveTab('orders')
        }}
      />

      <main className="shop-main">
        <section className="shop-hero-bar">
          <div>
            <p className="eyebrow"><span className="eyebrow-line" /> Fashion Shopping Platform</p>
            <h1>Curated pieces, <em>thoughtfully made.</em></h1>
            <p className="shop-lead">Search by category and gender (for example &ldquo;T-shirts for men&rdquo; or &ldquo;Dresses for women&rdquo;), save favourites to your wishlist, and order with ease.</p>
          </div>
          <div className="shop-tab-switcher" role="tablist" aria-label="Shopping sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'catalogue'}
              className={activeTab === 'catalogue' ? 'is-active' : ''}
              onClick={() => setActiveTab('catalogue')}
            >
              Browse Catalogue
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'wishlist'}
              className={activeTab === 'wishlist' ? 'is-active' : ''}
              onClick={() => {
                if (!user) {
                  openAuthModal('login', 'Sign in to view your wishlist.', () => setActiveTab('wishlist'))
                  return
                }
                closeSelectedProduct()
                setActiveTab('wishlist')
              }}
            >
              Wishlist ({wishlist.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              className={activeTab === 'orders' ? 'is-active' : ''}
              onClick={() => {
                if (!user) {
                  openAuthModal('login', 'Sign in to view your previous orders.', () => {
                    closeSelectedProduct()
                    setLoadingOrders(true)
                    setActiveTab('orders')
                  })
                  return
                }
                closeSelectedProduct()
                setLoadingOrders(true)
                setActiveTab('orders')
              }}
            >
              My Orders
            </button>
          </div>
        </section>

        {shopNotice && (
          <p className="shop-notice" role="status">
            {shopNotice}
            <button type="button" aria-label="Dismiss notice" onClick={() => setShopNotice('')}>×</button>
          </p>
        )}
        {shopError && <p className="shop-alert" role="alert">{shopError}</p>}

        {selectedProductId && activeTab === 'catalogue' && (
          <section className="selected-product-spotlight" aria-label="Selected product details">
            <button type="button" className="text-link selected-back-link" onClick={closeSelectedProduct}>
              ← Back to all products
            </button>
            {loadingSelected ? (
              <p className="shop-status">Loading selected product…</p>
            ) : selectedError ? (
              <p className="shop-alert" role="alert">{selectedError}</p>
            ) : selectedProduct && (
              <div className="selected-product-card">
                <div className="selected-product-media">
                  <img src={selectedProduct.imageUrl} alt={selectedProduct.name} />
                </div>
                <div className="selected-product-info">
                  <p className="eyebrow">{selectedProduct.gender} · {selectedProduct.category}</p>
                  <h2>{selectedProduct.name}</h2>
                  <p className="selected-product-price">{formatInr(selectedProduct.price)}</p>
                  <p className="selected-product-desc">{selectedProduct.description}</p>
                  <p className="selected-product-availability">
                    Availability: <strong>{selectedProduct.isAvailable && selectedProduct.stock > 0 ? `In Stock (${selectedProduct.stock} available)` : 'Out of Stock'}</strong>
                  </p>

                  <div className="selected-size-block">
                    <span className="selected-size-label">Available Sizes:</span>
                    <div className="shop-size-row" role="group" aria-label="Choose size">
                      {selectedProduct.sizes.map((size) => (
                        <button
                          key={size}
                          type="button"
                          className={`shop-size-chip${chosenSizeFor(selectedProduct) === size ? ' is-selected' : ''}`}
                          onClick={() => handleSelectSize(selectedProduct.id, size)}
                          disabled={selectedProduct.stock <= 0}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedProduct.stock > 0 && (
                    <label className="detail-qty-field">
                      <span>Quantity</span>
                      <input
                        type="number"
                        min={1}
                        max={selectedProduct.stock}
                        value={detailQuantity}
                        onChange={(event) => setDetailQuantity(Math.max(1, Math.min(selectedProduct.stock, Number(event.target.value) || 1)))}
                      />
                    </label>
                  )}

                  <div className="selected-product-cta-row">
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => void handleToggleWishlist(selectedProduct)}
                    >
                      {isWishlisted(selectedProduct.id) ? '♥ Saved in Wishlist' : '♡ Add to Wishlist'}
                    </button>
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={selectedProduct.stock <= 0 || addingId === selectedProduct.id}
                      onClick={() => void handleAddToCart(selectedProduct, detailQuantity)}
                    >
                      {selectedProduct.stock <= 0 ? 'Out of Stock' : addingId === selectedProduct.id ? 'Adding…' : 'Add to Cart'}
                    </button>
                    <button
                      type="button"
                      className="button button-dark"
                      disabled={selectedProduct.stock <= 0}
                      onClick={() => handleStartBuyNow(selectedProduct)}
                    >
                      Buy Now
                    </button>
                  </div>

                  {buyNowOpen && (
                    <form className="buy-now-checkout-box" onSubmit={handleBuyNowSubmit}>
                      <h3>Express Checkout — {selectedProduct.name} (Size {chosenSizeFor(selectedProduct)} × {detailQuantity})</h3>
                      <p>Total: <strong>{formatInr(Number(selectedProduct.price) * detailQuantity)}</strong></p>
                      <label htmlFor="buy-now-name">Recipient Name</label>
                      <input
                        id="buy-now-name"
                        type="text"
                        value={shippingName}
                        onChange={(event) => setShippingName(event.target.value)}
                        required
                        minLength={2}
                        placeholder="Full name"
                      />
                      <label htmlFor="buy-now-address">Delivery Address</label>
                      <input
                        id="buy-now-address"
                        type="text"
                        value={shippingAddress}
                        onChange={(event) => setShippingAddress(event.target.value)}
                        required
                        minLength={5}
                        placeholder="Street, city, postal code"
                      />
                      <div className="bag-checkout-actions">
                        <button type="button" className="button button-outline" onClick={() => setBuyNowOpen(false)} disabled={placingBuyNow}>Cancel</button>
                        <button type="submit" className="button button-dark" disabled={placingBuyNow}>
                          {placingBuyNow ? 'Placing Order…' : 'Confirm Purchase'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab === 'catalogue' && (
          <>
            {(user?.gender === 'Women' || user?.gender === 'Men') && (
              <p className="shop-personalization-note">
                Personalized for <strong>{user.gender}</strong> · Displaying {user.gender} and Unisex pieces (update anytime in <button type="button" className="text-link" onClick={() => onNavigate?.('/profile')}>Dashboard</button>).
              </p>
            )}
            <section className="shop-controls shop-controls-toolbar" aria-label="Filter and search products">
              <label className="shop-search-box shop-search-wide">
                <span className="shop-search-icon" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                </span>
                <span className="sr-only">Search products</span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => {
                    setLoadingProducts(true)
                    setSearchQuery(event.target.value)
                  }}
                  placeholder="Search products, brands, categories..."
                />
              </label>

              <div className="shop-dropdowns-row">
                <label className="shop-filter-dropdown">
                  <span>Categories &#x2304;</span>
                  <select
                    aria-label="Categories"
                    value={selectedCategory}
                    onChange={(event) => {
                      setLoadingProducts(true)
                      setSelectedCategory(event.target.value)
                    }}
                  >
                    {SHOP_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category === 'All' ? 'All Categories' : category}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="shop-filter-dropdown">
                  <span>Gender &#x2304;</span>
                  <select
                    aria-label="Gender"
                    value={activeGenderFilter}
                    onChange={(event) => {
                      setLoadingProducts(true)
                      setSelectedGender(event.target.value)
                    }}
                  >
                    {visibleGenders.map((gender) => (
                      <option key={gender} value={gender}>
                        {gender === 'All' ? 'All Genders' : gender}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="shop-filter-dropdown">
                  <span>Sort By &#x2304;</span>
                  <select
                    aria-label="Sort By"
                    value={sortOrder}
                    onChange={(event) => {
                      setLoadingProducts(true)
                      setSortOrder(event.target.value)
                    }}
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            {!loadingProducts && !productsError && products.length > 0 && (
              <p className="shop-result-count">
                Showing <strong>{products.length}</strong> product{products.length === 1 ? '' : 's'}
              </p>
            )}

            {loadingProducts ? (
              <p className="shop-status">Loading curated collection…</p>
            ) : productsError ? (
              <p className="shop-alert" role="alert">{productsError}</p>
            ) : products.length === 0 ? (
              <div className="shop-empty-panel">
                <h2>No matching products found. Try another search.</h2>
                <p>No products matched your current search or filter selection.</p>
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => {
                    setLoadingProducts(true)
                    setSelectedGender('All')
                    setSelectedCategory('All')
                    setSearchQuery('')
                    setSortOrder('newest')
                  }}
                >
                  Reset Search &amp; Filters
                </button>
              </div>
            ) : (
              <section className="shop-catalogue-grid" aria-label="Products">
                {products.map((product) => {
                  const activeSize = chosenSizeFor(product)
                  const outOfStock = product.stock <= 0
                  const saved = isWishlisted(product.id)
                  return (
                    <article className="shop-product-card" key={product.id}>
                      <div className="shop-card-media-box">
                        <button
                          type="button"
                          className="shop-product-image-btn"
                          onClick={() => openProduct(product)}
                        >
                          <img src={product.imageUrl} alt={product.name} loading="lazy" />
                          <span className="shop-product-category">{product.gender} · {product.category}</span>
                          {outOfStock && <span className="shop-stock-overlay">Out of stock</span>}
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

                      <div className="shop-product-body">
                        <div className="shop-product-top">
                          <h2>{product.name}</h2>
                          <strong className="shop-product-price">{formatInr(product.price)}</strong>
                        </div>
                        <p className="shop-product-stock">
                          {outOfStock ? 'Out of stock' : `${product.stock} in stock`}
                        </p>

                        <div className="shop-size-row" role="group" aria-label={`Select size for ${product.name}`}>
                          {product.sizes.map((size) => (
                            <button
                              key={size}
                              type="button"
                              className={`shop-size-chip${activeSize === size ? ' is-selected' : ''}`}
                              onClick={() => handleSelectSize(product.id, size)}
                              disabled={outOfStock}
                            >
                              {size}
                            </button>
                          ))}
                        </div>

                        <div className="shop-product-actions">
                          <button
                            type="button"
                            className="button button-dark"
                            disabled={outOfStock || addingId === product.id}
                            onClick={() => void handleAddToCart(product, 1)}
                          >
                            {outOfStock ? 'Out of Stock' : addingId === product.id ? 'Adding…' : 'Add to Cart'}
                          </button>
                          <button
                            type="button"
                            className="button button-outline"
                            onClick={() => openProduct(product)}
                          >
                            View
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </section>
            )}
          </>
        )}

        {activeTab === 'wishlist' && (
          <section className="wishlist-section" aria-label="Your wishlist">
            {!user ? (
              <div className="shop-empty-panel">
                <h2>Sign in to view your wishlist.</h2>
                <button type="button" className="button button-dark" onClick={() => openAuthModal('login')}>Sign In</button>
              </div>
            ) : wishlist.length === 0 ? (
              <div className="shop-empty-panel">
                <h2>Your wishlist is empty.</h2>
                <p>Tap the heart icon on any product to save it here.</p>
                <button type="button" className="button button-dark" onClick={() => setActiveTab('catalogue')}>Browse Products</button>
              </div>
            ) : (
              <div className="shop-catalogue-grid">
                {wishlist.map((product) => (
                  <article className="shop-product-card" key={product.id}>
                    <button type="button" className="shop-product-image-btn" onClick={() => { setActiveTab('catalogue'); openProduct(product) }}>
                      <img src={product.imageUrl} alt={product.name} />
                      <span className="shop-product-category">{product.gender} · {product.category}</span>
                    </button>
                    <div className="shop-product-body">
                      <div className="shop-product-top">
                        <h2>{product.name}</h2>
                        <strong className="shop-product-price">{formatInr(product.price)}</strong>
                      </div>
                      <div className="shop-product-actions">
                        <button type="button" className="button button-dark" disabled={product.stock <= 0} onClick={() => void handleAddToCart(product, 1)}>
                          {product.stock <= 0 ? 'Out of Stock' : 'Add to Cart'}
                        </button>
                        <button type="button" className="button button-outline" onClick={() => void removeFromWishlist(product.id)}>
                          Remove
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'orders' && (
          <section className="orders-section" aria-label="Order history">
            {!user ? (
              <div className="shop-empty-panel">
                <h2>Sign in to view your orders.</h2>
                <p>Your previous purchases and order confirmations are tied to your Closetly Plus account.</p>
                <button type="button" className="button button-dark" onClick={() => openAuthModal('login')}>
                  Sign In
                </button>
              </div>
            ) : loadingOrders ? (
              <p className="shop-status">Loading your previous orders…</p>
            ) : ordersError ? (
              <p className="shop-alert" role="alert">{ordersError}</p>
            ) : orders.length === 0 ? (
              <div className="shop-empty-panel">
                <h2>No orders placed yet.</h2>
                <p>Once you check out from your shopping cart, your orders will appear here.</p>
                <button type="button" className="button button-dark" onClick={() => setActiveTab('catalogue')}>
                  Browse Products <HeaderIcon name="arrow" size={17} />
                </button>
              </div>
            ) : (
              <div className="orders-list">
                {orders.map((order) => (
                  <article className="order-card" key={order.id}>
                    <div className="order-card-header">
                      <div>
                        <span className="order-id">Order #{order.id.slice(0, 8).toUpperCase()}</span>
                        <h2>{order.status}</h2>
                        <p>{formatDate(order.createdAt)} · Ship to {order.shippingName}, {order.shippingAddress}</p>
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
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}
