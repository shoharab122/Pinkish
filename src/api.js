import { createClient } from '@supabase/supabase-js'
// Read the email-link state before supabase-js strips it from the URL
const hashq = typeof location !== 'undefined' ? location.hash + location.search : ''
export const RECOVERY_LINK = /type=recovery/.test(hashq)
export const LINK_EXPIRED = /error_code=otp_expired|error_description=[^&]*expired/i.test(hashq)
// Coming back from Google / an email link: the store opens straight on the right screen, not the welcome page
export const AUTH_RETURN = /access_token=|[?&]code=|error_description=|type=(recovery|signup|magiclink)/.test(hashq)
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
// Only the public anon key is used here. NEVER put the service_role key or any payment secret in frontend code.
// Every request gets a time limit, so a weak mobile signal shows an error instead of spinning forever.
// Only reads (GET/HEAD) are retried once after a network drop: a write (order, payment, coupon) is never sent twice.
const T_READ = 20000, T_WRITE = 60000, T_UPLOAD = 180000
const pkFetch = async (input, init = {}) => {
  const u = typeof input === 'string' ? input : input?.url || ''
  const method = String(init.method || input?.method || 'GET').toUpperCase(), read = method === 'GET' || method === 'HEAD'
  const ms = /\/storage\/v1\//.test(u) && !read ? T_UPLOAD : read ? T_READ : T_WRITE
  const once = () => {
    // the caller's own abort signal (riderApi uses one) always wins
    if (init.signal || typeof AbortController === 'undefined') return fetch(input, init)
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms)
    return fetch(input, { ...init, signal: c.signal }).finally(() => clearTimeout(t))
  }
  try { return await once() } catch (e) {
    if (!read || init.signal?.aborted || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw e
    await new Promise(r => setTimeout(r, 600))
    return once()
  }
}
export const supabase = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: pkFetch },
  realtime: { params: { eventsPerSecond: 5 } },
}) : null
// Offline/demo mode (no Supabase, localStorage only) is allowed ONLY in local development.
// In a production build a missing config fails loudly instead of letting anyone "log in".
const DEV = !!import.meta.env.DEV
const NEEDS_SETUP = 'The store is not configured. Please try again later.'

const ls = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const sv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

// ---------------- Small safe helpers ----------------
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max)
const mail = v => str(v, 254).toLowerCase()
const coord = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
// lat/lng let the server price delivery by distance. Missing/invalid values become null (never 0,0).
const cleanAddr = a => ({ name: str(a?.name, 80), phone: str(a?.phone, 20), address: str(a?.address, 300), note: str(a?.note, 300), lat: coord(a?.lat), lng: coord(a?.lng) })
const isUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

export async function getCategories() {
  if (supabase) {
    try { const { data, error } = await supabase.from('categories').select('*').order('created_at'); if (!error && data) return data } catch {}
    return null // keep whatever the screen already shows when the store is unreachable
  }
  return DEV ? ls('ms_cats', []) : null
}
export async function addCategory(name, icon) {
  name = str(name, 80); icon = str(icon, 16)
  if (!name) throw new Error('Category name is required.')
  if (supabase) { const { data, error } = await supabase.from('categories').insert({ name, icon }).select().single(); if (error) throw error; return data }
  if (!DEV) throw new Error(NEEDS_SETUP)
  const c = { id: 'c' + Date.now(), name, icon }; sv('ms_cats', [...ls('ms_cats', []), c]); return c
}
export async function deleteCategory(id) {
  if (supabase) { const { error } = await supabase.from('categories').delete().eq('id', id); if (error) throw error; return }
  if (!DEV) throw new Error(NEEDS_SETUP)
  sv('ms_cats', ls('ms_cats', []).filter(c => c.id !== id))
}
export async function getProducts() {
  if (supabase) {
    try { const { data, error } = await supabase.from('products').select('*').or('is_active.is.null,is_active.eq.true').order('created_at', { ascending: false }); if (!error && data) return data.filter(p => p.is_active !== false) } catch {}
    return null
  }
  return DEV ? ls('ms_prods', []) : null
}
export async function addProduct(p) {
  const row = { variants: [{ label: 'Standard', mult: 1 }], features: ['100% original product', 'Packed with care'], rating: null, reviews: 0, is_active: true, ...p }
  if (supabase) { const { data, error } = await supabase.from('products').insert(row).select().single(); if (error) throw error; return data }
  if (!DEV) throw new Error(NEEDS_SETUP)
  const n = { id: 'u' + Date.now(), emoji: '🛍️', ...row }; sv('ms_prods', [...ls('ms_prods', []), n]); return n
}
// ---------------- Auth ----------------
const friendly = e => {
  const m = String(e?.message || '').toLowerCase()
  if (m.includes('invalid login')) return 'Wrong email or password.'
  if (m.includes('not confirmed')) return 'Please confirm your email first. Check your inbox.'
  if (m.includes('rate limit') || e?.status === 429) return 'Too many attempts. Please wait a few minutes and try again.'
  if (m.includes('already registered')) return 'This email is already registered. Please log in.'
  if (m.includes('different from the old') || m.includes('same password')) return 'Choose a password different from your old one.'
  if (m.includes('weak') || m.includes('at least')) return 'Password is too weak. Use at least 8 characters with letters and numbers.'
  return e?.message || 'Something went wrong. Please try again.'
}
const toUser = (u, admin = false) => {
  const mobile = u.user_metadata?.phone || ''
  return { id: u.id, name: u.user_metadata?.full_name || u.user_metadata?.name || u.email?.split('@')[0] || 'Guest', phone: mobile || u.email, mobile, email: u.email, is_admin: admin }
}
// NOTE: is_admin here (and in the cached ms_user) is for showing/hiding UI only.
// Real protection is the database: RLS policies use is_admin() on the server, so a tampered flag grants nothing.
async function buildUser(au) {
  // The two lookups are independent, so they run at the same time (one round-trip instead of two).
  // Needs the "profiles" table (created by supabasesecurity.sql). If it is missing this is ignored.
  const [admin, prof] = await Promise.all([
    (async () => { try { const { data } = await supabase.from('admins').select('user_id').eq('user_id', au.id).maybeSingle(); return !!data } catch { return false } })(),
    (async () => { try { const { data } = await supabase.from('profiles').select('name,phone').eq('user_id', au.id).maybeSingle(); return data } catch { return null } })(),
  ])
  const u = toUser(au, admin)
  if (prof?.phone) { u.mobile = prof.phone; u.phone = prof.phone }
  sv('ms_user', u); return u
}
const localUser = (name, phone) => {
  if (!DEV) throw new Error(NEEDS_SETUP) // never a passwordless login in production
  const u = { id: 'local', name: name || 'Guest', phone }; sv('ms_user', u); return u
}

export async function signUp({ name, phone, email, password, redirectTo }) {
  name = str(name, 100); phone = str(phone, 20); email = mail(email)
  if (!supabase) return localUser(name, phone)
  const { data, error } = await supabase.auth.signUp({
    email, password, options: { data: { full_name: name, phone }, emailRedirectTo: redirectTo || window.location.origin },
  })
  if (error) {
    const e = new Error(friendly(error))
    // Supabase's email sending limit: lets callers try a plain log-in instead (the account may already exist)
    if (/already registered|user_already_exists/i.test(String(error.message) + String(error.code))) e.code = 'exists'
    else if (error.code === 'over_email_send_rate_limit' || /email rate limit|rate limit/i.test(String(error.message)) || error.status === 429) e.code = 'email_limit'
    throw e
  }
  // Supabase returns a user with no identities when the email already exists
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) { const e = new Error('This email is already registered. Please log in.'); e.code = 'exists'; throw e }
  if (!data.session) return { needsConfirm: true } // "Confirm email" is on: they must click the link we emailed
  return buildUser(data.user)
}
export async function signIn(email, password) {
  email = mail(email)
  if (!supabase) return localUser(email.split('@')[0], email)
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(friendly(error))
  return buildUser(data.user)
}
export async function resetPassword(email) {
  email = mail(email)
  if (!supabase) throw new Error('Password reset is unavailable right now.')
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
  if (error) throw new Error(friendly(error))
}
export async function updatePassword(password) {
  if (!supabase) throw new Error('Password reset is unavailable right now.')
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw new Error(friendly(error))
}
export async function signInWithGoogle(redirectTo) {
  if (!supabase) throw new Error('Google login is unavailable right now.')
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo || window.location.origin } })
  if (error) throw new Error(friendly(error))
}
export async function restoreUser() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data?.session?.user ? buildUser(data.session.user) : null
}
export const isAdmin = u => !!u?.is_admin
export const getUser = () => ls('ms_user', null)
export const signOut = async () => { try { await supabase?.auth.signOut() } catch {} try { localStorage.removeItem('ms_user') } catch {} }

// Saves name/phone to the "profiles" table (e.g. ask Google users for a phone at checkout).
// The id always comes from the signed-in session, and RLS enforces user_id = auth.uid() on the server.
export async function saveProfile(userId, { name, phone } = {}) {
  if (!supabase || !isUuid(userId)) return
  const { data: s } = await supabase.auth.getSession()
  if (s?.session?.user?.id !== userId) throw new Error('Please sign in again.')
  const { error } = await supabase.from('profiles').upsert({ user_id: userId, name: str(name, 100), phone: str(phone, 20), updated_at: new Date().toISOString() })
  if (error) throw error
  const u = getUser()
  if (u && u.id === userId) { if (phone) { u.mobile = str(phone, 20); u.phone = u.mobile } if (name) u.name = str(name, 100); sv('ms_user', u) }
}

// Fires after Google / email-confirmation redirects, password-recovery links and sign-out.
export function onAuthChange(cb) {
  if (!supabase) return () => {}
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') return cb(null, event)
    if (event === 'SIGNED_OUT') { try { localStorage.removeItem('ms_user') } catch {} return cb(null, event) }
    // never await another supabase call inside this callback (it can deadlock), so defer it
    if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && session?.user) setTimeout(() => buildUser(session.user).then(u => cb(u, event)).catch(() => {}), 0)
  })
  return () => data.subscription.unsubscribe()
}

// Cash-on-Delivery order. Only {id, variant, qty}, the promo code and the address are sent.
// The database function place_order() prices the cart, applies the promo, checks and reduces stock,
// and creates the order number. Any total/price sent from the browser is ignored.
// The returned order holds the REAL total: show that one to the customer.
export async function placeOrder(o) {
  const items = (Array.isArray(o?.items) ? o.items : []).map(i => ({ id: i.id, variant: i.variant || null, qty: i.qty }))
  const promo = str(o?.promo ?? o?.promo_code ?? '', 40)
  const address = cleanAddr(o?.address)
  if (supabase && o?.user_id && o.user_id !== 'local') {
    if (!items.length) throw new Error('Your cart is empty.')
    const { data, error } = await supabase.rpc('place_order', { p_items: items, p_promo: promo, p_address: address, p_payment: 'Cash on Delivery' })
    if (error) throw new Error(friendlyOrder(error)) // never pretend an order succeeded
    return data
  }
  if (!DEV) throw new Error('Please sign in to place an order.')
  // local demo mode (development only)
  const order = { id: 'o' + Date.now(), order_no: 'MSD' + (10000 + Math.floor(Math.random() * 89999)), status: 0, created_at: new Date().toISOString(), ...o }
  sv('ms_orders', [order, ...ls('ms_orders', [])]); return order
}
const friendlyOrder = e => {
  const m = String(e?.message || '')
  // messages raised on purpose by place_order() are safe and useful to show
  if (/cart|stock|available|option|quantity|delivery details|deliver inside|Too many|sign in|total|choose|coupon|Bangladesh|pin your/i.test(m)) return m
  return 'Could not place your order. Please try again.'
}
export async function getOrders(uid) {
  // .eq('user_id') is defense in depth on top of the RLS policy
  if (supabase && uid && uid !== 'local') try { const { data, error } = await supabase.from('orders').select('*').eq('user_id', uid).order('created_at', { ascending: false }); if (!error) return data } catch {}
  return DEV ? ls('ms_orders', []) : []
}

export async function getHero() {
  if (!supabase) return null
  try {
    const { data } = await supabase.from('site_settings').select('value').eq('key', 'hero').maybeSingle()
    const s = (data?.value?.slides || []).filter(x => x.on !== false && (x.lines || '').trim())
    return s.length ? s.map(x => ({ lines: x.lines.split('\n').filter(Boolean).join('|'), chip: x.chip, emoji: x.emoji, image: x.image })) : null
  } catch { return null }
}

// Full hero config (slides + autoplay settings) controlled from the admin panel.
export async function getHeroFull() {
  if (!supabase) return null
  try {
    const { data } = await supabase.from('site_settings').select('value').eq('key', 'hero').maybeSingle()
    const v = data?.value || {}
    const slides = (v.slides || []).filter(x => x.on !== false && ((x.lines || '').trim() || (x.layout === 'full' && x.image))).map(x => ({ ...x, lines: String(x.lines || '').split('\n').map(l => l.trim()).filter(Boolean).join('|') }))
    return slides.length ? { slides, auto: v.auto !== false, speed: Math.min(10, Math.max(2, Number(v.speed) || 4)) } : null
  } catch { return null }
}

// Online payments (bKash / Nagad). The server prices the cart from the database and talks to the gateway;
// the browser only receives a payment-page URL to redirect to.
export async function startOnlinePayment({ provider, items, promo, address }) {
  if (!supabase) throw new Error('Online payment is unavailable right now.')
  const { data, error } = await supabase.functions.invoke('pay-create', {
    body: { provider, promo, address: cleanAddr(address), items: items.map(i => ({ id: i.id, variant: i.variant, qty: i.qty })) },
  })
  if (error) {
    let msg = ''
    try { msg = (await error.context.json()).error } catch { /* not JSON */ }
    throw new Error(msg || 'Could not start payment. Please try again.')
  }
  if (!data?.url) throw new Error('Could not start payment. Please try again.')
  // Only follow https payment URLs returned by the server
  if (!/^https:\/\//i.test(String(data.url))) throw new Error('Could not start payment. Please try again.')
  return data.url
}
export async function getOrderByNo(no) {
  if (!supabase) return null
  try {
    await supabase.auth.getSession()
    const { data } = await supabase.from('orders').select('*').eq('order_no', str(no, 40)).maybeSingle()
    return data || null
  } catch { return null }
}
// ---------------- Manual bKash payment ----------------
// Customer sends money to this number in the bKash app, then submits the Transaction ID. An admin verifies it.
export const BKASH = {
  number: '01805723581',
  mode: 'Send Money', // change to 'Payment' if this is a bKash Merchant number
  play: 'https://play.google.com/store/apps/details?id=com.bKash.customerapp',
}
// Android only: opens the bKash app, or its Play Store page if it is not installed.
export const bkashAppLink = () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)
  ? 'intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.bKash.customerapp;S.browser_fallback_url=' + encodeURIComponent(BKASH.play) + ';end'
  : null
// Creates the order AND records the TrxID in one database transaction (place_bkash_order), so nothing is saved unless it all succeeds.
// The server prices the cart; "amount" is only what the customer was shown, and is rejected if it differs.
export async function placeBkashOrder(o) {
  if (!supabase) throw new Error('Please sign in to pay with bKash.')
  const items = (Array.isArray(o?.items) ? o.items : []).map(i => ({ id: i.id, variant: i.variant || null, qty: i.qty }))
  if (!items.length) throw new Error('Your cart is empty.')
  const address = cleanAddr(o?.address)
  const { data, error } = await supabase.rpc('place_bkash_order', { p_items: items, p_promo: str(o?.promo, 40), p_address: address, p_amount: Number(o?.amount) || 0, p_trx: str(o?.trx, 30), p_sender: str(o?.sender, 20) })
  if (error) { const m = String(error.message || ''); throw new Error(/Transaction ID|bKash number|amount|sign in|deliver inside/i.test(m) ? m : friendlyOrder(error)) }
  return data
}
// Public shop info for the storefront (name, logo, cover, city only; never phone, NID or documents).
// Sellers cannot be contacted directly: every order goes through Everymarkt and our riders.
//
// → { [shopId]: shop } with a hidden `complete` flag, or null when nothing reliable came back.
//   complete = true : the full list from public_shops() (supabase-public-shops-v2.sql). Same answer for
//                     guests, customers, sellers and admins, so the screen can replace its list with it.
//   complete = false: an older setup read the tables directly. Row-level security hides shops the visitor
//                     does not own, so the answer may be partial: the screen must ADD it to what it has.
//   null            : network error / timeout. The screen keeps the names it already shows.
// An empty or partial answer must never wipe names the screen already has; that is what used to turn
// sellers into "Marketplace seller" for some visitors and some page loads.
const NOT_INSTALLED = /does not exist|schema cache|could not find the function/i
const shopMap = (rows, complete) => {
  const m = {}
  for (const x of Array.isArray(rows) ? rows : []) if (x && x.id && x.name) m[x.id] = { id: x.id, name: x.name, logo_url: x.logo_url || null, cover_url: x.cover_url || null, slug: x.slug || null, city: x.city || null }
  Object.defineProperty(m, 'complete', { value: complete, enumerable: false })
  return m
}
export async function getShops() {
  if (!supabase) return null
  // 1. public_shops(): tried twice, because a weak mobile signal is the usual reason it fails
  for (let a = 0; a < 2; a++) {
    try {
      const { data, error } = await supabase.rpc('public_shops')
      if (!error && Array.isArray(data)) return shopMap(data, true)
      if (error && NOT_INSTALLED.test(String(error.message))) break // older setup: use the tables below
    } catch { /* network: retry once */ }
    if (a === 0) await new Promise(r => setTimeout(r, 800))
    else return null // installed but unreachable right now: keep what the screen shows
  }
  // 2. older setups only (run supabase-public-shops-v2.sql to stop needing this): merge every source
  const all = {}
  for (const t of ['shops_public', 'shops'])
    for (const cols of ['id,name,logo_url,cover_url,slug,city', 'id,name,logo_url,slug,city']) {
      try {
        let q = supabase.from(t).select(cols)
        if (t === 'shops') q = q.eq('status', 'approved')
        const { data, error } = await q
        if (!error && Array.isArray(data)) { Object.assign(all, shopMap(data, false)); break }
      } catch { /* try the next source */ }
    }
  return Object.keys(all).length ? shopMap(Object.values(all), false) : null
}
// ---------------- Marketplace features (deals, best sellers, notifications, follow, Q&A) ----------------
// A deal is "live" only while deal_ends_at is in the future. The server (pg_cron) puts the price back afterwards.
export const dealLive = p => !!(p && p.old_price && p.deal_ends_at && Number(p.old_price) > Number(p.price) && new Date(p.deal_ends_at).getTime() > Date.now())
export const dealPct = p => dealLive(p) ? Math.max(1, Math.round((1 - Number(p.price) / Number(p.old_price)) * 100)) : 0

export async function getBestSellers(limit = 12) {
  if (!supabase) return []
  try { const { data, error } = await supabase.rpc('best_sellers', { p_limit: limit }); return error ? [] : (data || []).map(r => String(r.product_id)) } catch { return [] }
}
export async function getAlsoBought(id, limit = 8) {
  if (!supabase || !id) return []
  try { const { data, error } = await supabase.rpc('also_bought', { p_id: String(id), p_limit: limit }); return error ? [] : (data || []).map(r => String(r.product_id)) } catch { return [] }
}
export async function getNotifications(uid) {
  if (!supabase || !isUuid(uid)) return []
  const { data, error } = await supabase.from('notifications').select('id,title,body,link,is_read,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(50)
  if (error) throw error
  return data || []
}
export async function markNotificationsRead(uid, ids) {
  if (!supabase || !isUuid(uid)) return
  let q = supabase.from('notifications').update({ is_read: true }).eq('user_id', uid).eq('is_read', false)
  if (ids?.length) q = q.in('id', ids)
  const { error } = await q; if (error) throw error
}
// Live: a new notification appears without reloading. Returns an unsubscribe function.
export function onNotification(uid, cb) {
  if (!supabase || !isUuid(uid)) return () => {}
  const ch = supabase.channel('notif-' + uid).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + uid }, e => e?.new && cb(e.new)).subscribe()
  return () => { try { supabase.removeChannel(ch) } catch { /* already closed */ } }
}
export async function getFollowing(uid) {
  if (!supabase || !isUuid(uid)) return []
  const { data, error } = await supabase.from('shop_follows').select('shop_id').eq('user_id', uid)
  if (error) throw error
  return (data || []).map(r => r.shop_id)
}
export async function setFollow(uid, shopId, on) {
  if (!supabase || !isUuid(uid) || !isUuid(shopId)) throw new Error('Please sign in.')
  if (on) { const { error } = await supabase.from('shop_follows').insert({ user_id: uid, shop_id: shopId }); if (error && error.code !== '23505') throw error }
  else { const { error } = await supabase.from('shop_follows').delete().eq('user_id', uid).eq('shop_id', shopId); if (error) throw error }
}
export async function getFollowerCount(shopId) {
  if (!supabase || !isUuid(shopId)) return null
  try { const { data, error } = await supabase.rpc('shop_follower_count', { p_shop: shopId }); return error ? null : Number(data) } catch { return null }
}
export async function getQuestions(productId) {
  if (!supabase || !isUuid(productId)) return []
  try { const { data, error } = await supabase.from('product_questions').select('id,question,answer,user_name,created_at,answered_at').eq('product_id', productId).order('created_at', { ascending: false }).limit(30); return error ? [] : (data || []) } catch { return [] }
}
export async function askQuestion(uid, productId, text) {
  if (!supabase || !isUuid(uid) || !isUuid(productId)) throw new Error('Please sign in to ask a question.')
  const question = str(text, 300)
  if (question.length < 5) throw new Error('Write your question (at least 5 characters).')
  const { data, error } = await supabase.from('product_questions').insert({ product_id: productId, user_id: uid, question }).select('id,question,answer,user_name,created_at,answered_at').single()
  if (error) throw new Error(/up to 10/i.test(error.message) ? error.message : 'Could not send your question. Please try again.')
  return data
}
// Shareable product link (the storefront opens ?p=<id> straight on the product page)
export const productUrl = p => { try { const u = new URL(location.origin + '/'); u.searchParams.set('p', String(p.id)); return u.toString() } catch { return '' } }

// ---------------- Returns & refunds ----------------
export const RETURN_DAYS = 14
export const RETURN_REASONS = ['Damaged or broken', 'Wrong item sent', 'Not as described', 'Missing parts or items', 'Expired or poor quality', 'Changed my mind', 'Other']
export const RETURN_STEPS = ['Requested', 'Approved', 'Received', 'Completed']
export const returnStep = r => r?.status === 'rejected' ? -1 : Math.max(0, ['requested', 'approved', 'received', 'completed'].indexOf(r?.status))
export const returnLabel = r => !r ? '' : r.status === 'rejected' ? 'Not approved' : r.status === 'completed' ? (r.kind === 'replace' ? 'Replaced' : 'Refunded') : RETURN_STEPS[returnStep(r)]
// open for delivered (status 3) server orders, within RETURN_DAYS of the order date (same rule as request_return())
export const canReturn = o => !!o && (o.status || 0) === 3 && isUuid(String(o.id)) && Date.now() - new Date(o.created_at).getTime() < RETURN_DAYS * 864e5
export const returnDaysLeft = o => Math.max(0, Math.ceil((new Date(o.created_at).getTime() + RETURN_DAYS * 864e5 - Date.now()) / 864e5))
const RCOLS = 'id,order_id,order_no,items,kind,reason,details,refund_to,amount,status,seller_response,admin_note,refund_amount,created_at,updated_at'
export async function getMyReturns(uid) {
  if (!supabase || !isUuid(uid)) return []
  const { data, error } = await supabase.from('return_requests').select(RCOLS).eq('user_id', uid).order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return data || []
}
// The server re-reads the order: prices, quantities and the seller come from the database, not from here.
export async function requestReturn({ order, items, kind, reason, details, refundTo }) {
  if (!supabase) throw new Error('Returns are unavailable right now.')
  const list = (Array.isArray(items) ? items : []).map(i => ({ id: String(i.id), variant: i.variant || null, qty: Math.max(1, parseInt(i.qty, 10) || 1) }))
  if (!list.length) throw new Error('Choose at least one item to return.')
  const { data, error } = await supabase.rpc('request_return', { p_order: String(order?.id || ''), p_items: list, p_kind: kind === 'replace' ? 'replace' : 'refund', p_reason: str(reason, 80), p_details: str(details, 600) || null, p_refund_to: str(refundTo, 20) || null })
  if (error) {
    const m = String(error.message || '')
    if (/function .* does not exist|schema cache/i.test(m)) throw new Error('Returns are not set up yet. Please contact support.')
    throw new Error(/return|order|item|reason|refund|sign in|delivered|window|support/i.test(m) ? m : 'Could not send your request. Please try again.')
  }
  return Array.isArray(data) ? data[0] : data
}
// ---------------- Live delivery map ----------------
// The rider's live position for the customer's own order, only while the parcel is out for delivery.
// Returns null when there is nothing to show (not on the way yet, courier order, or the update is not installed).
export async function myRiderLocation(orderId) {
  if (!supabase || !isUuid(String(orderId))) return null
  try { const { data, error } = await supabase.rpc('my_rider_location', { p_order: String(orderId) }); return error ? null : data || null } catch { return null }
}
// ---------------- Delivery pricing + coupons (supabase-marketplace-v5.sql) ----------------
// Delivery prices (Admin → Promotions) and whether riders still ask for the customer's code.
// Cached on the device so the cart shows the right prices instantly, then refreshed.
export async function getDeliveryCfg() {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.from('site_settings').select('key,value').in('key', ['delivery', 'rider_ops'])
    if (error || !data) return null
    const m = Object.fromEntries(data.map(r => [r.key, r.value || {}]))
    const v = { ...(m.delivery || {}), require_code: m.rider_ops ? m.rider_ops.require_code !== false : false }
    sv('pk_dcfg', v); return v
  } catch { return null }
}
export const cachedDeliveryCfg = () => ls('pk_dcfg', null)

const couponErr = e => {
  const m = String(e?.message || '')
  if (/does not exist|schema cache|could not find the function/i.test(m)) return 'Coupons are not set up yet.'
  if (/failed to fetch|network|load failed/i.test(m)) return 'No internet connection. Try again.'
  return m && m.length < 160 && !/violates|row-level|syntax|pgrst|relation|column/i.test(m) ? m : 'Could not apply the coupon. Try again.'
}
// Checks the code against the cart on the server and remembers it for the next Cash on Delivery order.
// → { code, discount, free_delivery, shop_id, title }
export async function applyCoupon(code, items) {
  if (!supabase) throw new Error('Coupons are unavailable right now.')
  const c = str(code, 20).toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (c.length < 3) throw new Error('Enter a coupon code.')
  const list = (Array.isArray(items) ? items : []).map(i => ({ id: String(i.id), variant: i.variant || null, qty: i.qty }))
  const { data, error } = await supabase.rpc('apply_coupon', { p_code: c, p_items: list })
  if (error) throw new Error(couponErr(error))
  // hardening v6 returns a refused code as { error } (so the server can count wrong guesses)
  if (!data || data.error) throw new Error(couponErr({ message: data?.error || '' }))
  return data
}
export async function clearCoupon() {
  if (!supabase) return
  try { await supabase.rpc('clear_cart_coupon') } catch { /* nothing to clear */ }
}
// Public coupons: store-wide ones plus those of the given shops
export async function getPublicCoupons(shopIds = []) {
  if (!supabase) return []
  const ids = [...new Set(shopIds.filter(isUuid))]
  try { const { data, error } = await supabase.rpc('public_coupons', { p_shops: ids.length ? ids : null }); return error ? [] : (data || []) } catch { return [] }
}