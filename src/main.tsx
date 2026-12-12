import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Initialize PostHog
const posthogKey = import.meta.env.VITE_POSTHOG_KEY
if (posthogKey) {
  void import('posthog-js').then(({ default: posthog }) => posthog.init(posthogKey, {
    api_host: 'https://us.i.posthog.com',
    person_profiles: 'identified_only',
    capture_pageview: true,
    capture_pageleave: true,
  })).catch(() => { /* Analytics is optional. */ })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
