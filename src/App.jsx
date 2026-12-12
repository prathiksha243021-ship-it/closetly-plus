import { useCallback, useEffect, useState } from 'react'
import { AuthPanel, AuthProvider } from './auth/AuthContext.jsx'
import { useAuth } from './auth/useAuth.js'
import { Brand, SiteHeader } from './components/SiteHeader.jsx'
import AboutPage from './pages/AboutPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import ContactPage from './pages/ContactPage.jsx'
import ProfilePage from './profile/ProfilePage.jsx'
import AdminPage from './shop/AdminPage.jsx'
import ShopPage from './shop/ShopPage.jsx'
import WardrobePage from './wardrobe/WardrobePage.jsx'
import './App.css'

const HOME_CATEGORIES = [
  {
    name: 'Dresses',
    subtitle: 'Fluid silhouettes & evening edits',
    image: 'https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&w=1000&q=85',
  },
  {
    name: 'Tops',
    subtitle: 'Soft knits & everyday layers',
    image: 'https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?auto=format&fit=crop&w=1000&q=85',
  },
  {
    name: 'Jeans',
    subtitle: 'Tailored denim & relaxed cuts',
    image: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=1000&q=85',
  },
  {
    name: 'Shirts',
    subtitle: 'Crisp poplin & Oxford tailoring',
    image: 'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=1000&q=85',
  },
]

const mainEntryPoints = [
  {
    name: 'Digital Wardrobe',
    description: 'Organize your closet. Rediscover your style.',
    action: 'Explore Wardrobe',
    href: '/wardrobe',
    image: 'photo-1490481651871-ab68de25d43d',
    imageAlt: 'A thoughtfully arranged edit of timeless wardrobe pieces',
    number: '01',
  },
  {
    name: 'Outfit Planner',
    description: 'Plan your looks. Make every outfit count.',
    action: 'Plan Your Outfits',
    href: '/outfit-planner',
    image: 'photo-1529139574466-a303027c1d8b',
    imageAlt: 'A model wearing a carefully styled city look',
    number: '02',
  },
  {
    name: 'Fashion Shopping Platform',
    description: 'Discover timeless pieces. Shop your style.',
    action: 'Start Shopping',
    href: '/shop',
    image: 'photo-1539109136881-3be0616acf4b',
    imageAlt: 'A fashion editorial look for considered shopping',
    number: '03',
  },
]

function imageUrl(id, width = 900) {
  return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=85`
}

function Icon({ name, size = 20, className = '' }) {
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

  if (name === 'arrow') {
    return <svg {...common}><path d="M4 12h15M13 5l7 7-7 7" /></svg>
  }
  if (name === 'instagram') {
    return <svg {...common}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" /></svg>
  }
  return <svg {...common}><path d="m9 18 6-6-6-6" /></svg>
}

function HomePage({ onNavigate }) {
  const { user } = useAuth()
  const [categoryImages, setCategoryImages] = useState({})
  const [newsletterEmail, setNewsletterEmail] = useState('')
  const [newsletterMessage, setNewsletterMessage] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/products', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : { products: [] }))
      .then((data) => {
        if (!active || !Array.isArray(data.products)) return
        const nextMap = {}
        for (const cat of HOME_CATEGORIES) {
          const match = data.products.find((product) => product.category === cat.name)
          if (match?.imageUrl) nextMap[cat.name] = match.imageUrl
        }
        setCategoryImages(nextMap)
      })
      .catch(() => {})
    return () => { active = false }
  }, [user?.gender])

  const openProtectedRoute = (targetUrl, featureTitle) => (event) => {
    event.preventDefault()
    if (!user) {
      const loginUrl = `/login?redirect=${encodeURIComponent(targetUrl)}&feature=${encodeURIComponent(featureTitle)}`
      onNavigate?.(loginUrl)
      return
    }
    onNavigate?.(targetUrl)
  }

  const navigatePublic = (targetUrl) => (event) => {
    if (!onNavigate) return
    event.preventDefault()
    onNavigate(targetUrl)
  }

  const handleNewsletter = (event) => {
    event.preventDefault()
    setNewsletterMessage('You’re on the list. Look out for a little note from us.')
    setNewsletterEmail('')
  }

  return (
    <div className="site-shell">
      <div className="announcement">
        A more considered wardrobe starts here <span aria-hidden="true">✳</span> Your style, thoughtfully yours
      </div>

      <SiteHeader currentPath="/" onNavigate={onNavigate} />

      <main>
        <section className="hero-section" id="home">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-line" /> A wardrobe that knows you</p>
            <h1>Your Style.<br />Your Wardrobe.<br /><em>Your Story.</em></h1>
            <p className="hero-description">
              Discover a smarter way to organize your wardrobe, create stunning outfits with Visual AI, and shop curated fashion tailored to you.
            </p>
            <div className="hero-actions">
              <a className="button button-dark" href="/wardrobe" onClick={openProtectedRoute('/wardrobe', 'Digital Wardrobe')}>
                Explore your wardrobe <Icon name="arrow" size={17} />
              </a>
              <a className="text-link" href="/shop" onClick={openProtectedRoute('/shop', 'Fashion Shopping Platform')}>
                Shop the collection <span aria-hidden="true">↗</span>
              </a>
            </div>
            <div className="hero-note">
              <span className="hero-note-line" />
              <span>Less getting dressed.<br />More being yourself.</span>
            </div>
          </div>
          <div className="hero-visual">
            <img src={imageUrl('photo-1539109136881-3be0616acf4b', 1600)} alt="Model wearing a refined neutral-toned fashion look" />
            <div className="hero-image-caption"><span>THE ART OF GETTING DRESSED</span><span>VOL. 01 — 2025</span></div>
            <div className="hero-stamp"><span>STYLE</span><span>IN YOUR</span><strong>own</strong><span>WORDS</span></div>
          </div>
          <div className="hero-index"><span>01</span><span className="index-rule" /><span>04</span></div>
        </section>

        <section className="entry-section" aria-label="Explore Closetly Plus">
          <div className="section-wrap">
            <div className="entry-heading">
              <p className="eyebrow">A more considered way to get dressed</p>
              <h2>Three ways to make it <em>your own.</em></h2>
            </div>
            <div className="entry-grid">
              {mainEntryPoints.map((entry) => (
                <a
                  className="entry-card"
                  href={entry.href}
                  onClick={openProtectedRoute(entry.href, entry.name)}
                  key={entry.name}
                >
                  <img src={imageUrl(entry.image, 1100)} alt={entry.imageAlt} />
                  <span className="entry-shade" />
                  <span className="entry-number">{entry.number} / YOUR CLOSETLY</span>
                  <span className="entry-card-copy">
                    <span className="entry-title">{entry.name}</span>
                    <span className="entry-description">{entry.description}</span>
                    <span className="entry-button">{entry.action}<Icon name="arrow" size={16} /></span>
                  </span>
                </a>
              ))}
            </div>
          </div>
        </section>

        <section className="category-section section-wrap" id="wardrobe">
          <div className="section-heading">
            <div>
              <p className="eyebrow">A place for every piece</p>
              <h2>Make room for <em>yourself.</em></h2>
            </div>
            <a className="text-link" href="/shop" onClick={openProtectedRoute('/shop', 'Fashion Shopping Platform')}>
              Explore the shop <Icon name="arrow" size={16} />
            </a>
          </div>

          <div className="home-four-category-grid">
            {HOME_CATEGORIES.map((category, index) => (
              <a
                className="home-four-category-card"
                key={category.name}
                href={`/shop?category=${encodeURIComponent(category.name)}`}
                onClick={openProtectedRoute(`/shop?category=${encodeURIComponent(category.name)}`, `${category.name} in Fashion Shop`)}
              >
                <div className="home-four-category-image">
                  <img src={categoryImages[category.name] || category.image} alt={`${category.name} fashion`} loading="lazy" />
                  <span className="category-arrow" aria-hidden="true">↗</span>
                </div>
                <div className="home-four-category-meta">
                  <div>
                    <h3>{category.name}</h3>
                    <p>{category.subtitle}</p>
                  </div>
                  <span>0{index + 1}</span>
                </div>
              </a>
            ))}
          </div>
        </section>

        <section className="about-section" id="about">
          <div className="about-image">
            <img src={imageUrl('photo-1483985988355-763728e1935b', 1200)} alt="Friends finding inspiration in a thoughtfully curated wardrobe" loading="lazy" />
            <span>MADE FOR YOUR EVERYDAY</span>
          </div>
          <div className="about-copy">
            <p className="eyebrow">Meet your new favourite ritual</p>
            <h2>A little more intention.<br /><em>A lot more you.</em></h2>
            <p className="about-lead">Closetly Plus is your digital home for getting dressed — a smarter, more considered way to organize what you own, find new ways to wear it and make your personal style feel effortless.</p>
            <p>Because a great wardrobe isn&apos;t about having more. It&apos;s about making more of what already feels like you.</p>
            <a className="button button-outline" href="/about" onClick={navigatePublic('/about')}>Learn about Closetly Plus <Icon name="arrow" size={17} /></a>
            <span className="about-signoff">With love, <em>Closetly</em></span>
          </div>
        </section>

        <section className="newsletter-section">
          <div className="newsletter-content">
            <p className="eyebrow">A note from us to you</p>
            <h2>Good style. <em>Good things.</em></h2>
            <p>Thoughtful wardrobe ideas, fresh edits and little reasons to love getting dressed.</p>
            <form className="newsletter-form" onSubmit={handleNewsletter}>
              <label className="sr-only" htmlFor="newsletter-email">Your email address</label>
              <input id="newsletter-email" type="email" placeholder="Your email address" value={newsletterEmail} onChange={(event) => setNewsletterEmail(event.target.value)} required />
              <button type="submit" aria-label="Subscribe to the newsletter"><Icon name="arrow" size={19} /></button>
            </form>
            <p className="form-message" aria-live="polite">{newsletterMessage}</p>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-main">
          <div className="footer-brand-block">
            <Brand inverse onNavigate={onNavigate} />
            <p>Your style, thoughtfully yours.<br />A little more you, every day.</p>
            <div className="social-links">
              <a href="https://www.instagram.com/" aria-label="Instagram"><Icon name="instagram" size={18} /></a>
              <a href="https://www.pinterest.com/" aria-label="Pinterest"><span className="pinterest-icon">P</span></a>
            </div>
          </div>
          <div className="footer-column">
            <h3>Explore</h3>
            <a href="/wardrobe" onClick={openProtectedRoute('/wardrobe', 'Digital Wardrobe')}>Digital Wardrobe</a>
            <a href="/outfit-planner" onClick={openProtectedRoute('/outfit-planner', 'Outfit Planner')}>Outfit Planner</a>
            <a href="/shop" onClick={openProtectedRoute('/shop', 'Fashion Shopping Platform')}>Fashion Shopping</a>
            <a href="/profile" onClick={openProtectedRoute('/profile', 'Your Dashboard')}>Dashboard</a>
          </div>
          <div className="footer-column">
            <h3>Platform</h3>
            <a href="/about" onClick={navigatePublic('/about')}>About</a>
            <a href="/contact" onClick={navigatePublic('/contact')}>Contact Information</a>
            <a href="/admin" onClick={navigatePublic('/admin')}>Admin Portal</a>
          </div>
          <div className="footer-column">
            <h3>Support</h3>
            <a href="/contact" onClick={navigatePublic('/contact')}>Contact us</a>
            <a href="/about" onClick={navigatePublic('/about')}>How it works</a>
          </div>
        </div>
        <div className="footer-bottom"><span>© 2025 Closetly Plus. Made with intention.</span><span>Thoughtfully yours, wherever you are.</span><a href="#home">Back to top ↑</a></div>
      </footer>
    </div>
  )
}

function RequireUserAuth({ featureName, targetUrl, onNavigate, children }) {
  const { user, admin, authLoading } = useAuth()
  if (authLoading) {
    return (
      <div className="shop-page-shell">
        <SiteHeader onNavigate={onNavigate} />
        <main className="shop-main"><p className="shop-status">Checking your account session…</p></main>
      </div>
    )
  }
  if (!user) {
    return (
      <div className="shop-page-shell">
        <SiteHeader onNavigate={onNavigate} />
        <main className="shop-main">
          <section className="admin-auth-gate" aria-label="Login required">
            {admin && (
              <p className="auth-session-note" role="status">
                You are signed in as Administrator (<strong>{admin.email}</strong>). User shopping, wardrobe, and styling features use a separate Customer session—sign in below with a user account.
              </p>
            )}
            <AuthPanel
              embedded
              initialMode="login"
              reason={`Sign in or create a customer account to access ${featureName}.`}
              onSuccess={() => onNavigate?.(targetUrl)}
            />
          </section>
        </main>
      </div>
    )
  }
  return children
}

function AppRouter({ routeUrl, navigate }) {
  const path = (routeUrl.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase()
  if (path === '/' || path === '/home') return <HomePage onNavigate={navigate} />
  if (path === '/about') return <AboutPage onNavigate={navigate} />
  if (path === '/contact') return <ContactPage onNavigate={navigate} />
  if (path === '/login' || path === '/auth' || path === '/user/login') {
    return <AuthPage key={routeUrl} initialMode="login" routeUrl={routeUrl} onNavigate={navigate} />
  }
  if (path === '/signup' || path === '/register' || path === '/user/signup') {
    return <AuthPage key={routeUrl} initialMode="register" routeUrl={routeUrl} onNavigate={navigate} />
  }
  if (path === '/admin/login') {
    return <AuthPage key={routeUrl} initialMode="admin" routeUrl={routeUrl} onNavigate={navigate} />
  }
  if (path === '/admin/signup' || path === '/admin/register') {
    return <AuthPage key={routeUrl} initialMode="admin-register" routeUrl={routeUrl} onNavigate={navigate} />
  }
  if (path === '/forgot-password') {
    return <AuthPage key={routeUrl} initialMode="forgot" routeUrl={routeUrl} onNavigate={navigate} />
  }
  if (path === '/admin/forgot-password') {
    return <AuthPage key={routeUrl} initialMode="admin-forgot" routeUrl={routeUrl} onNavigate={navigate} />
  }
  if (path === '/admin') return <AdminPage onNavigate={navigate} />
  if (path === '/wardrobe') {
    return (
      <RequireUserAuth featureName="Digital Wardrobe" targetUrl={routeUrl} onNavigate={navigate}>
        <WardrobePage key="wardrobe" initialSection="wardrobe" onNavigate={navigate} />
      </RequireUserAuth>
    )
  }
  if (path === '/outfit-planner') {
    return (
      <RequireUserAuth featureName="Outfit Planner" targetUrl={routeUrl} onNavigate={navigate}>
        <WardrobePage key="stylist" initialSection="stylist" onNavigate={navigate} />
      </RequireUserAuth>
    )
  }
  if (path === '/shop') {
    return (
      <RequireUserAuth featureName="Fashion Shopping Platform" targetUrl={routeUrl} onNavigate={navigate}>
        <ShopPage key={routeUrl} onNavigate={navigate} />
      </RequireUserAuth>
    )
  }
  if (path === '/profile') {
    return <ProfilePage onNavigate={navigate} />
  }
  return <HomePage onNavigate={navigate} />
}

function App() {
  const [routeUrl, setRouteUrl] = useState(() => window.location.pathname + window.location.search)

  useEffect(() => {
    const onPopState = () => setRouteUrl(window.location.pathname + window.location.search)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((nextUrl) => {
    if (nextUrl === routeUrl) return
    window.history.pushState({}, '', nextUrl)
    setRouteUrl(nextUrl)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [routeUrl])

  return (
    <AuthProvider onNavigate={navigate}>
      <AppRouter routeUrl={routeUrl} navigate={navigate} />
    </AuthProvider>
  )
}

export default App
