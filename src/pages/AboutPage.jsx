import { useAuth } from '../auth/useAuth.js'
import { HeaderIcon, SiteHeader } from '../components/SiteHeader.jsx'

export default function AboutPage({ onNavigate }) {
  const { user } = useAuth()

  const goProtected = (path, label) => (event) => {
    event.preventDefault()
    if (!user) {
      const loginUrl = `/login?redirect=${encodeURIComponent(path)}&feature=${encodeURIComponent(label)}`
      onNavigate?.(loginUrl)
      return
    }
    onNavigate?.(path)
  }

  return (
    <div className="shop-page-shell">
      <SiteHeader currentPath="/about" onNavigate={onNavigate} />

      <main className="public-info-main">
        <section className="about-hero-banner">
          <div className="about-hero-copy">
            <p className="eyebrow"><span className="eyebrow-line" /> About Closetly Plus</p>
            <h1>A smarter, calmer way to <em>get dressed.</em></h1>
            <p className="about-hero-lead">
              Closetly Plus brings together your personal wardrobe, genuine Visual AI styling, and a curated fashion shopping experience in one cohesive space—built around your own taste and preferences.
            </p>
          </div>
          <div className="about-hero-media">
            <img
              src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1400&q=85"
              alt="Thoughtfully curated Closetly Plus wardrobe inspiration"
            />
          </div>
        </section>

        <section className="about-pillars-section" aria-label="Our three main modules">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Three Integrated Modules</p>
              <h2>Everything your wardrobe needs, <em>connected.</em></h2>
            </div>
          </div>

          <div className="about-pillars-grid">
            <article className="about-pillar-card">
              <span className="about-pillar-num">01</span>
              <h3>Digital Wardrobe</h3>
              <p>
                Upload and organize photographs of your own tops, bottoms, dresses, shoes, and accessories in a private personal collection linked to your account. Filter by colour, category, season, or occasion anytime.
              </p>
              <a className="text-link" href="/wardrobe" onClick={goProtected('/wardrobe', 'Digital Wardrobe')}>
                Open Digital Wardrobe <HeaderIcon name="arrow" size={16} />
              </a>
            </article>

            <article className="about-pillar-card">
              <span className="about-pillar-num">02</span>
              <h3>AI Outfit Stylist</h3>
              <p>
                Upload multiple top and pant photos and let genuine Gemini Visual AI examine colours, patterns, silhouettes, and styles. It compares every top-and-pant pairing, picks your single best outfit, and recommends complementary shop pieces.
              </p>
              <a className="text-link" href="/outfit-planner" onClick={goProtected('/outfit-planner', 'Outfit Planner')}>
                Open Outfit Planner <HeaderIcon name="arrow" size={16} />
              </a>
            </article>

            <article className="about-pillar-card">
              <span className="about-pillar-num">03</span>
              <h3>Fashion Shopping Platform</h3>
              <p>
                Browse curated clothing and accessories tailored to your gender preference, pick your size, save pieces to your wishlist, manage your shopping cart, and place orders—all backed by an admin-managed catalogue.
              </p>
              <a className="text-link" href="/shop" onClick={goProtected('/shop', 'Fashion Shopping Platform')}>
                Open Fashion Shop <HeaderIcon name="arrow" size={16} />
              </a>
            </article>
          </div>
        </section>
      </main>
    </div>
  )
}
