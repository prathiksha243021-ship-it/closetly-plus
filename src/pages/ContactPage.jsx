import { useEffect, useState } from 'react'
import { SiteHeader } from '../components/SiteHeader.jsx'

export default function ContactPage({ onNavigate }) {
  const [contactInfo, setContactInfo] = useState({ email: 'hello@closetlyplus.com', phone: '', address: '' })
  const [loadingInfo, setLoadingInfo] = useState(true)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [formSuccess, setFormSuccess] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/contact')
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => {
        if (active && data.contactInfo) {
          setContactInfo(data.contactInfo)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingInfo(false)
      })
    return () => { active = false }
  }, [])

  const handleSubmit = async (event) => {
    event.preventDefault()
    setFormError('')
    setFormSuccess('')
    setSubmitting(true)
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, subject, message }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not send your message.')
      setFormSuccess('Thank you for reaching out. Your message has been received by the Closetly Plus team.')
      setName('')
      setEmail('')
      setSubject('')
      setMessage('')
    } catch (error) {
      setFormError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="shop-page-shell">
      <SiteHeader currentPath="/contact" onNavigate={onNavigate} />

      <main className="public-info-main">
        <section className="shop-hero-bar">
          <div>
            <p className="eyebrow"><span className="eyebrow-line" /> Contact Information</p>
            <h1>We&apos;d love to <em>hear from you.</em></h1>
            <p className="shop-lead">Questions about your wardrobe, AI styling, or an order? Send us a note or use the contact details below.</p>
          </div>
        </section>

        <div className="contact-layout">
          <section className="contact-details-panel" aria-label="Direct contact details">
            <h2>Direct Details</h2>
            {loadingInfo ? (
              <p className="shop-status">Loading contact details…</p>
            ) : (
              <dl className="contact-detail-list">
                <div>
                  <dt>Email</dt>
                  <dd>
                    {contactInfo.email
                      ? <a href={`mailto:${contactInfo.email}`}>{contactInfo.email}</a>
                      : 'Not configured yet'}
                  </dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{contactInfo.phone || 'Not configured yet'}</dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>{contactInfo.address || 'Not configured yet'}</dd>
                </div>
              </dl>
            )}
          </section>

          <section className="contact-form-panel" aria-labelledby="contact-form-heading">
            <h2 id="contact-form-heading">Send a Message</h2>
            <form className="admin-product-form" onSubmit={handleSubmit}>
              <label htmlFor="contact-name">
                Name
                <input
                  id="contact-name"
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Your full name"
                />
              </label>

              <label htmlFor="contact-email">
                Email Address
                <input
                  id="contact-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  maxLength={120}
                  placeholder="you@example.com"
                />
              </label>

              <label htmlFor="contact-subject">
                Subject
                <input
                  id="contact-subject"
                  type="text"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder="How can we help?"
                />
              </label>

              <label htmlFor="contact-message">
                Message
                <textarea
                  id="contact-message"
                  rows={5}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  required
                  minLength={10}
                  maxLength={2000}
                  placeholder="Write your message here (at least 10 characters)…"
                />
              </label>

              {formSuccess && <p className="shop-notice" role="status">{formSuccess}</p>}
              {formError && <p className="shop-alert" role="alert">{formError}</p>}

              <button type="submit" className="button button-dark" disabled={submitting}>
                {submitting ? 'Sending Message…' : 'Send Message'}
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  )
}
