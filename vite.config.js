import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Security headers for every page and file that `vite preview` serves (your live site).
// Step 1: keep CSP as "Report-Only" and test. Step 2: rename it to "Content-Security-Policy".
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.supabase.co https://*.tile.openstreetmap.org",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "frame-src https://maps.google.com https://www.google.com",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ')

const SECURITY_HEADERS = {
  'Content-Security-Policy-Report-Only': CSP,
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=(), payment=()',
}

// Domains the live site answers on. A leading dot means "this domain and all its subdomains"
// (".everymarkt.com" covers everymarkt.com and www.everymarkt.com).
// Change ".everymarkt.com" if your new domain is different (e.g. ".everymarkt.shop").
// Never use `true` here: it accepts any domain, which allows DNS-rebinding tricks.
const ALLOWED_HOSTS = [
  '.everymarkt.com', // new name
  '.evermarkt.com',  // previous name: harmless to keep
  '.pinkish.shop',   // old domain: keep it until it redirects to the new one
  '.onrender.com',   // your Render address (render.yaml), also used for testing
]

export default defineConfig({
  plugins: [react()],
  preview: {
    headers: SECURITY_HEADERS,
    allowedHosts: ALLOWED_HOSTS,
  },
  build: { sourcemap: false }, // do not publish your original source code
})