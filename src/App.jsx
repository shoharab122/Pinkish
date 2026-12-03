import { memo, startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from './api'
// styles.css holds the base theme and, at the end, the store's extra layers (they must come last)
import './styles.css'
import { HUB, RIDER_KM, deliveryFor, kmTxt, okLL, havKm, modeOf, orderZone, ZONE, setDeliveryCfg, safeUrl, etaMin, seenAgo, fresh } from './lib/zone.js'
import { makeIndex, searchIn as fuzzySearch, norm as fnorm, words as fwords, dist as fdist } from './lib/search.js'
import { LiveMap, loadLeaflet, usePoll } from './lib/LiveMap.jsx'

const taka = n => '৳' + Math.round(n).toLocaleString()
const NONE = [] // shared empty list: keeps memoised children from redrawing
// Shared product links look like /?p=<id>: remember the id, then tidy the address bar.
const DEEP = (() => { try { const u = new URL(location.href), p = u.searchParams.get('p'); if (p) { u.searchParams.delete('p'); history.replaceState(history.state, '', u.pathname + u.search + u.hash) } return p } catch { return null } })()

// ===== Delivery zone (Bahaddarhat hub, Chattogram): shared with admin, rider and seller apps =====
// ≤ 4 km: an Everymarkt rider delivers · 4–30 km: Pathao or a partner courier delivers (see src/lib/zone.js)
const OUT_MSG = 'Sorry, we deliver inside Bangladesh only. Pin your delivery location on the map.'
const PIN_MSG = 'Pin your delivery location on the map so we can price your delivery.'
const feeTxt = d => d.fee == null ? 'Not available' : d.free ? 'Free' : '৳' + d.fee
const NAV = [['home', 'home', 'Home'], ['categories', 'grid', 'Categories'], ['cart', 'bag', 'Cart'], ['orders', 'receipt', 'Orders'], ['profile', 'user', 'Profile']]
const TABS = NAV.map(n => n[0])
const STEPS = ['Order Placed', 'Processing', 'Out for Delivery', 'Delivered']
const PAYS = [['Cash on Delivery', 'Pay when you receive', '💵'], ['bKash', 'Send money, then enter your TrxID', '🌸'], ['Nagad', 'Pay with Nagad', '🟠'], ['Debit/Credit Card', 'Visa, Mastercard', '💳']]
const OFFERS = [['A marketplace for everyone', 'Fashion. Gadgets.|Home. Groceries.', '🛡️'], ['Delivery from ৳40', 'Fast delivery|across Bangladesh', '🚚'], ['Use code SHIELD10', 'Get 10% off|your first order', '🎁']]
const SORTS = { pop: ['Popular', (a, b) => (b.reviews || 0) - (a.reviews || 0)], new: ['Newest', (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)], lo: ['Price: Low → High', (a, b) => a.price - b.price], hi: ['Price: High → Low', (a, b) => b.price - a.price], rate: ['Top rated', (a, b) => (+b.rating || 0) - (+a.rating || 0) || (+b.reviews || 0) - (+a.reviews || 0)] }
const RIPPLE = '.nav button,.oc,.nt-i,.store.link,.wl-skip,.wl-bars button,.bshop,.cc,.btn,.fab,.add,.cat,.card,.pay,.menu,.ib,.tabs button,.chips button,.var button,.heart,.qty button,.promo button,.social'
const NOMOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// graceful API wrapper: never throws, returns fallback
const safe = async (fn, fb = null) => { try { return await fn() } catch { return fb } }
const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage full / blocked */ } }
// big writes (the whole catalogue) wait until the phone is idle, so they never stall a scroll or a tap
const idle = fn => { try { if (typeof requestIdleCallback === 'function') return void requestIdleCallback(fn, { timeout: 2000 }) } catch { /* fall back */ } setTimeout(fn, 0) }
const PayLogo = ({ k }) => {
  const box = { width: 64, height: 44, borderRadius: 12, flex: 'none', display: 'block', boxShadow: '0 4px 10px #c2410c22' }
  const t = { fontFamily: 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif' }
  if (k === 1) return <svg style={box} viewBox="0 0 64 44" role="img" aria-label="bKash"><rect width="64" height="44" rx="12" fill="#ea580c" /><path d="M9 9l9 3-4 8z" fill="#fff" opacity=".9" /><path d="M9 9l5 11-8 2z" fill="#ffe2d1" /><text x="34" y="29" textAnchor="middle" fill="#fff" fontSize="15" fontWeight="800" fontStyle="italic" style={t}>bKash</text></svg>
  if (k === 2) return <svg style={box} viewBox="0 0 64 44" role="img" aria-label="Nagad"><defs><linearGradient id="ng" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F7941D" /><stop offset="1" stopColor="#ED1C24" /></linearGradient></defs><rect width="64" height="44" rx="12" fill="url(#ng)" /><circle cx="14" cy="22" r="6" fill="none" stroke="#fff" strokeWidth="3" /><text x="40" y="27" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="800" style={t}>Nagad</text></svg>
  if (k === 3) return <svg style={box} viewBox="0 0 64 44" role="img" aria-label="Card"><rect width="64" height="44" rx="12" fill="#1a1f71" /><circle cx="25" cy="22" r="10" fill="#EB001B" /><circle cx="39" cy="22" r="10" fill="#F79E1B" /><path d="M32 13.7a10 10 0 0 1 0 16.6 10 10 0 0 1 0-16.6z" fill="#FF5F00" /></svg>
  return <svg style={box} viewBox="0 0 64 44" role="img" aria-label="Cash on delivery"><rect width="64" height="44" rx="12" fill="#1f8a54" /><rect x="12" y="12" width="40" height="20" rx="4" fill="#fff" opacity=".95" /><circle cx="32" cy="22" r="6" fill="#1f8a54" /><text x="32" y="26" textAnchor="middle" fill="#fff" fontSize="9" fontWeight="800" style={t}>৳</text><circle cx="17" cy="22" r="1.8" fill="#1f8a54" /><circle cx="47" cy="22" r="1.8" fill="#1f8a54" /></svg>
}
const devId = () => { let d = readLS('ms_dev', null); if (!d) { d = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'd' + Date.now() + Math.random().toString(36).slice(2); writeLS('ms_dev', d) } return d }
const realUid = u => (u?.id && u.id !== 'local' ? u.id : null)

/* ---------- Liquid button skin: injected once, layered on top of styles.css ---------- */
const POP = '.add,.fab,.qty button,.ib'
const LP = { x: 0, y: 0, t: 0 } // last tap / click position, shared by the liquid effects
const lite = () => NOMOTION || document.documentElement.classList.contains('lite')
// "Added to cart": the product picture flies in an arc to the cart button, which then bounces (Web Animations API, compositor only)
function flyToCart(src) {
  try {
    if (lite() || Date.now() - LP.t > 1500 || !Element.prototype.animate) return
    const tgt = [...document.querySelectorAll('.nav button[data-k="cart"],.ib[aria-label="Open cart"]')].find(el => el.offsetParent !== null && el.getBoundingClientRect().width > 0)
    if (!tgt) return
    const r = tgt.getBoundingClientRect(), dx = r.left + r.width / 2 - LP.x, dy = r.top + r.height / 2 - LP.y
    const f = document.createElement('i'); f.className = 'fly'; f.style.cssText = `left:${LP.x - 24}px;top:${LP.y - 24}px`
    if (src) { const im = new Image(); im.src = src; im.alt = ''; im.decoding = 'async'; f.appendChild(im) }
    document.body.appendChild(f)
    const a = f.animate([{ transform: 'translate3d(0,0,0) scale(.6)', opacity: 0 }, { transform: 'translate3d(0,0,0) scale(1.05)', opacity: 1, offset: .12 }, { transform: `translate3d(${dx * .45}px,${dy * .45 - 90}px,0) scale(.85)`, offset: .5 }, { transform: `translate3d(${dx}px,${dy}px,0) scale(.2)`, opacity: .4 }], { duration: 720, easing: 'cubic-bezier(.45,0,.55,1)' })
    a.onfinish = a.oncancel = () => { f.remove(); tgt.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.28,.82)' }, { transform: 'scale(.9,1.12)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' }) }
  } catch { /* decoration only */ }
}

/* Delegated listeners power the liquid feel everywhere: ripple, pointer-tracking light and squish-pop (no per-component handlers) */
// Keeps the UI smooth on weak phones / heavy load:
//  - pauses every animation while the tab is hidden
//  - weak devices (<=4 cores / <=4 GB / data saver) start in "lite" mode (no blur, no ambient animation)
//  - a frame-rate watchdog switches to lite mode if the first seconds run below ~30 fps
function usePerf() {
  useEffect(() => {
    const root = document.documentElement
    const pref = readLS('pk_lite', null) // set by the Data saver switch in Profile
    const weak = pref === true || (pref == null && ((navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || !!navigator.connection?.saveData))
    if (weak) root.classList.add('lite')
    if (pref === false) return () => {}
    const vis = () => root.classList.toggle('paused', document.hidden)
    document.addEventListener('visibilitychange', vis)
    let raf = 0, boot = 0, last = 0, n = 0, bad = 0
    if (!weak && !NOMOTION) {
      const tick = t => {
        if (last) { const d = t - last; if (d < 500) { n++; if (d > 45) bad++ } }
        last = t
        if (n >= 120) { if (bad / n > 0.3) root.classList.add('lite'); return }
        raf = requestAnimationFrame(tick)
      }
      boot = setTimeout(() => { raf = requestAnimationFrame(tick) }, 2500) // skip start-up jank
    }
    return () => { document.removeEventListener('visibilitychange', vis); clearTimeout(boot); cancelAnimationFrame(raf) }
  }, [])
}
// Splash logo sizes are inline: they apply on the very first paint, so the logo card never
// jumps or overflows while the app's extra styles are still being added after a refresh.
const SPLASH = {
  card: { width: 'auto', maxWidth: '86vw', minWidth: 0, padding: 'clamp(14px,4vw,20px) clamp(20px,6vw,30px)', margin: '0 auto 12px', boxSizing: 'border-box' },
  lk: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 },
  img: { display: 'block', width: 'clamp(60px,17vw,76px)', height: 'auto', aspectRatio: '1 / 1', objectFit: 'contain', borderRadius: '22%' },
  wm: { display: 'block', fontSize: 'clamp(22px,6.6vw,30px)', fontWeight: 800, lineHeight: 1, letterSpacing: '-.5px', whiteSpace: 'nowrap' },
}
function useLiquid() {
  useEffect(() => {
    // the extra styles now live at the end of styles.css (loaded with this file, before the first paint)
    if (NOMOTION) return
    const light = (el, e) => {
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', e.clientX - r.left + 'px'); el.style.setProperty('--my', e.clientY - r.top + 'px')
    }
    const down = e => {
      LP.x = e.clientX; LP.y = e.clientY; LP.t = Date.now()
      const el = e.target.closest?.(RIPPLE)
      if (!el || el.disabled) return
      const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, s = document.createElement('span')
      s.className = 'rp'
      s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`
      el.appendChild(s)
      s.addEventListener('animationend', () => s.remove(), { once: true })
      light(el, e)
      if (el.matches(POP)) {
        el.classList.remove('lq-pop'); void el.offsetWidth; el.classList.add('lq-pop')
        el.addEventListener('animationend', ev => { if (ev.animationName === 'lqPop') el.classList.remove('lq-pop') }, { once: true })
      }
    }
    let raf = 0
    const move = e => {
      if (e.pointerType !== 'mouse' || raf) return
      raf = requestAnimationFrame(() => { raf = 0; const el = e.target.closest?.(RIPPLE); if (el && !el.disabled) light(el, e) })
    }
    document.addEventListener('pointerdown', down, { passive: true })
    document.addEventListener('pointermove', move, { passive: true })
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('pointermove', move); cancelAnimationFrame(raf) }
  }, [])
}

// Picture warm-up: start downloading pictures before they are needed, so they are already in the browser cache when shown.
const warmed = new Set()
const saveData = () => { try { return !!navigator.connection?.saveData } catch { return false } }
const warm = urls => { if (saveData()) return; for (const u of urls) { if (!u || warmed.has(u)) continue; warmed.add(u); try { const im = new Image(); im.decoding = 'async'; im.src = u } catch { /* ignore */ } } }
// eager = the first products on screen: load at once with high priority (no lazy wait); the rest stay lazy.
const Pic = memo(({ p, big, eager }) => <div className={big ? 'big' : 'pic'}>{p.image_url ? <img src={p.image_url} alt={p.name} loading={eager ? 'eager' : 'lazy'} fetchpriority={eager ? 'high' : undefined} decoding="async" /> : p.emoji || '🛍️'}</div>)
const imgsOf = p => { const a = Array.isArray(p.images) ? p.images.filter(Boolean) : []; return a.length ? a : p.image_url ? [p.image_url] : [] }
const SV = (d, extra) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}{extra}</svg>
const clampT = (s, x, y, w, h) => { const mx = (s - 1) * w / 2, my = (s - 1) * h / 2; return { s, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) } }
// Full-screen photo viewer: pinch / double-tap / wheel to zoom, drag to pan, swipe for next photo, swipe down or Esc to close
const Lightbox = ({ list, start, name, onClose }) => {
  const [i, setI] = useState(start), [t, setT] = useState({ s: 1, x: 0, y: 0, a: true })
  const box = useRef(null), pts = useRef(new Map()), g = useRef({}), tt = useRef(t), ir = useRef(i)
  tt.current = t; ir.current = i
  const close = () => onClose(ir.current)
  const dims = () => { const r = box.current?.getBoundingClientRect(); return r ? { w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 } : { w: 1, h: 1, cx: 0, cy: 0 } }
  const zoomTo = (s, px, py, a = true) => {
    const d = dims(), c = tt.current; s = Math.max(1, Math.min(5, s)); const k = s / c.s, qx = px - d.cx, qy = py - d.cy
    setT({ ...clampT(s, qx - (qx - c.x) * k, qy - (qy - c.y) * k, d.w, d.h), a })
  }
  const go = n => { setI(k => (k + n + list.length) % list.length); setT({ s: 1, x: 0, y: 0, a: true }) }
  const pick = n => { setI(n); setT({ s: 1, x: 0, y: 0, a: true }) }
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1) }
    const ov = document.body.style.overflow; document.body.style.overflow = 'hidden'; addEventListener('keydown', k)
    return () => { document.body.style.overflow = ov; removeEventListener('keydown', k) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- keys are bound once while the viewer is open
  const down = e => {
    e.currentTarget.setPointerCapture?.(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const c = tt.current
    if (pts.current.size === 2) { const [p, q] = [...pts.current.values()]; g.current.pinch = { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, s: c.s }; g.current.one = null }
    else if (pts.current.size === 1) g.current.one = { x: e.clientX, y: e.clientY, tx: c.x, ty: c.y, moved: false }
  }
  const move = e => {
    if (!pts.current.has(e.pointerId)) return
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const d = dims(), c = tt.current
    if (pts.current.size === 2 && g.current.pinch) {
      const [p, q] = [...pts.current.values()], s = Math.max(1, Math.min(5, g.current.pinch.s * Math.hypot(p.x - q.x, p.y - q.y) / g.current.pinch.d))
      const k = s / c.s, qx = (p.x + q.x) / 2 - d.cx, qy = (p.y + q.y) / 2 - d.cy
      return setT({ ...clampT(s, qx - (qx - c.x) * k, qy - (qy - c.y) * k, d.w, d.h), a: false })
    }
    const o = g.current.one; if (!o) return
    const dx = e.clientX - o.x, dy = e.clientY - o.y
    if (Math.abs(dx) + Math.abs(dy) > 8) o.moved = true
    if (c.s > 1) setT({ ...clampT(c.s, o.tx + dx, o.ty + dy, d.w, d.h), a: false })
  }
  const up = e => {
    if (!pts.current.delete(e.pointerId)) return
    if (pts.current.size === 1) { const [p] = [...pts.current.values()], c = tt.current; g.current.pinch = null; g.current.one = { x: p.x, y: p.y, tx: c.x, ty: c.y, moved: true }; return }
    if (pts.current.size) return
    g.current.pinch = null; const o = g.current.one; g.current.one = null; if (!o) return
    const dx = e.clientX - o.x, dy = e.clientY - o.y, c = tt.current
    if (!o.moved) { const now = Date.now(); if (now - (g.current.tap || 0) < 300) { g.current.tap = 0; zoomTo(c.s > 1.02 ? 1 : 2.5, e.clientX, e.clientY) } else g.current.tap = now; return }
    if (c.s <= 1.02) {
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4 && list.length > 1) go(dx < 0 ? 1 : -1)
      else if (dy > 90 && dy > Math.abs(dx) * 1.4) close()
    }
  }
  const step = f => { const d = dims(); zoomTo(tt.current.s * f, d.cx, d.cy) }
  return createPortal(<div className="lb" role="dialog" aria-modal="true" aria-label={(name || 'Product') + ' photos'}>
    <div className="lb-top"><b>{i + 1} / {list.length}</b><div className="lb-acts">
      <button className="lb-btn" aria-label="Zoom out" onClick={() => step(1 / 1.6)}>{SV(<path d="M5 12h14" />)}</button>
      <button className="lb-btn" aria-label="Zoom in" onClick={() => step(1.6)}>{SV(<path d="M5 12h14M12 5v14" />)}</button>
      <button className="lb-btn" aria-label="Close" autoFocus onClick={close}>{SV(<path d="M6 6l12 12M18 6 6 18" />)}</button></div></div>
    <div className="lb-mid">
      <div className="lb-stage" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={e => zoomTo(tt.current.s * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY, false)}>
        <img className={'lb-img' + (t.a ? ' a' : '')} src={list[i]} alt={name || ''} draggable="false" style={{ transform: `translate(${t.x}px,${t.y}px) scale(${t.s})` }} /></div>
      {list.length > 1 && <><button className="lb-btn lb-nav l" aria-label="Previous photo" onClick={() => go(-1)}>{SV(<path d="M15 5l-7 7 7 7" />)}</button><button className="lb-btn lb-nav r" aria-label="Next photo" onClick={() => go(1)}>{SV(<path d="M9 5l7 7-7 7" />)}</button></>}</div>
    {list.length > 1 && <div className="lb-bot">{list.map((u, n) => <button key={n} className={n === i ? 'on' : ''} aria-label={'Photo ' + (n + 1)} onClick={() => pick(n)}><img src={u} alt="" draggable="false" /></button>)}</div>}
  </div>, document.body)
}
// Product page photos: large image (tap to open full screen + zoom) and a thumbnail strip
const Gallery = ({ p }) => {
  const list = useMemo(() => imgsOf(p), [p]), [k, setK] = useState(0), [open, setOpen] = useState(false)
  useEffect(() => { setK(0); setOpen(false) }, [p.id])
  useEffect(() => { warm(list) }, [list])
  if (!list.length) return <Pic p={p} big />
  const show = () => setOpen(true)
  return <div className="gal"><div className="big zm" role="button" tabIndex={0} aria-label="View full photo and zoom" onClick={show} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show() } }}>
    <img key={k} src={list[k] || list[0]} alt={p.name} loading="eager" fetchpriority="high" decoding="async" draggable="false" />
    <span className="gzoom">{SV(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2M11 8.5v5M8.5 11h5" /></>)}</span></div>
    {list.length > 1 && <div className="gth" role="group" aria-label="Product photos">{list.map((u, i) => <button key={i} className={i === k ? 'on' : ''} aria-label={'Photo ' + (i + 1)} aria-current={i === k} onClick={() => setK(i)}><img src={u} alt="" loading="eager" decoding="async" draggable="false" /></button>)}</div>}
    {open && <Lightbox list={list} start={k} name={p.name} onClose={n => { setK(n); setOpen(false) }} />}</div>
}
// Brand-aware icon: the 🛡️ emoji (or an image URL) renders as the real Everymarkt logo mark
// Small illustrations for empty states and order-status banner (inline SVG, brand colors)
const CartArt = () => (
  <svg viewBox="0 0 120 120" width="1em" height="1em" role="img" aria-label="Empty cart" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="caa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <linearGradient id="cab" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffede3" /><stop offset="1" stopColor="#fdba8c" /></linearGradient>
      <linearGradient id="cac" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6fd39a" /><stop offset="1" stopColor="#2fa86a" /></linearGradient>
    </defs>
    <path d="M14 30 h16 l10 46 h46 l10 -34 H36" fill="none" stroke="url(#caa)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M36 42 h60 l-9 34 H44 z" fill="url(#cab)" opacity=".9" />
    <circle cx="50" cy="94" r="8" fill="url(#caa)" /><circle cx="82" cy="94" r="8" fill="url(#caa)" />
    <circle cx="50" cy="94" r="3" fill="#fff" /><circle cx="82" cy="94" r="3" fill="#fff" />
    <path d="M66 14 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" fill="#f26a35" opacity=".8" />
    <path d="M100 20 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#e05d20" opacity=".6" />
  </svg>
)
const OrdersArt = () => (
  <svg viewBox="0 0 120 120" width="1em" height="1em" role="img" aria-label="No orders yet" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="oaa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <linearGradient id="oab" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffede3" /><stop offset="1" stopColor="#fdba8c" /></linearGradient>
      <linearGradient id="oac" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6fd39a" /><stop offset="1" stopColor="#2fa86a" /></linearGradient>
    </defs>
    <g strokeLinejoin="round">
      <path d="M60 34 L96 50 V82 L60 98 L24 82 V50 Z" fill="#e0621f" />
      <path d="M60 34 L96 50 V82 L60 98 Z" fill="url(#oaa)" />
      <path d="M60 34 L96 50 L60 66 L24 50 Z" fill="url(#oab)" />
      <path d="M60 34 L78 42 L42 58 L24 50 Z" fill="#fff" opacity=".55" />
    </g>
    <path d="M60 66 V98" stroke="#fff" strokeOpacity=".35" strokeWidth="2" />
    <path d="M94 16 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" fill="#f26a35" opacity=".8" />
    <path d="M16 28 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#e05d20" opacity=".6" />
  </svg>
)
const NotifArt = () => (
  <svg viewBox="0 0 120 120" width="1em" height="1em" role="img" aria-label="No notifications yet" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="nfa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <linearGradient id="nfb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffede3" /><stop offset="1" stopColor="#fdba8c" /></linearGradient>
      <linearGradient id="nfc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff7a9c" /><stop offset="1" stopColor="#ff3358" /></linearGradient>
    </defs>
    <ellipse cx="60" cy="104" rx="26" ry="5" fill="#e0621f" opacity=".12" />
    <path d="M60 18c-17 0-28 13-28 30v20c0 6-4 10-8 14h72c-4-4-8-8-8-14V48c0-17-11-30-28-30z" fill="url(#nfa)" />
    <path d="M60 18c-17 0-28 13-28 30v20c0 6-4 10-8 14h36z" fill="url(#nfb)" opacity=".9" />
    <path d="M44 30c4-4 9-6 14-6" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".7" />
    <path d="M50 86a10 10 0 0 0 20 0z" fill="#d9480f" />
    <circle cx="60" cy="13" r="5" fill="#d9480f" />
    <circle cx="88" cy="30" r="11" fill="url(#nfc)" stroke="#fff" strokeWidth="3" />
    <path d="M10 52l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#f26a35" opacity=".7" />
    <path d="M100 74l2 4 4 2-4 2-2 4-2-4-4-2 4-2z" fill="#e05d20" opacity=".6" />
  </svg>
)
// Custom illustration for the first onboarding slide: glass shield, heart + lock, floating gift box and sparkles
const PrivacyArt = () => (
  <svg viewBox="0 0 200 200" width="1.15em" height="1.15em" role="img" aria-label="Private and safe delivery" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="pa-sh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <linearGradient id="pa-gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      <linearGradient id="pa-bx" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffe2d1" /><stop offset="1" stopColor="#fdba8c" /></linearGradient>
      <filter id="pa-bl" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="8" stdDeviation="8" floodColor="#d24e19" floodOpacity=".35" /></filter>
    </defs>
    <circle cx="100" cy="104" r="78" fill="#fff" opacity=".35" />
    <g filter="url(#pa-bl)">
      <path d="M100 26 L154 46 V98 C154 136 130 160 100 174 C70 160 46 136 46 98 V46 Z" fill="url(#pa-sh)" />
      <path d="M100 26 L154 46 V98 C154 136 130 160 100 174 C70 160 46 136 46 98 V46 Z" fill="url(#pa-gl)" />
      <path d="M100 38 L143 54 V98 C143 129 124 149 100 161 C76 149 57 129 57 98 V54 Z" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="2" />
    </g>
    <path d="M100 126 C82 114 76 104 76 94 a13 13 0 0 1 24 -6 a13 13 0 0 1 24 6 c0 10 -6 20 -24 32 z" fill="#fff" />
    <rect x="92" y="88" width="16" height="13" rx="3.5" fill="#e4571f" />
    <path d="M95 88 v-4 a5 5 0 0 1 10 0 v4" fill="none" stroke="#e4571f" strokeWidth="3" strokeLinecap="round" />
    <g transform="translate(138 126) rotate(8)">
      <rect width="42" height="36" rx="8" fill="url(#pa-bx)" /><rect y="12" width="42" height="6" fill="#fff" opacity=".7" /><rect x="18" width="6" height="36" fill="#fff" opacity=".7" />
      <path d="M21 0 c-8 -12 -18 -2 -8 0 z M21 0 c8 -12 18 -2 8 0 z" fill="#fff" />
    </g>
    <path d="M40 60 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" fill="#fff" />
    <path d="M168 54 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#fff" opacity=".9" />
    <circle cx="32" cy="130" r="4" fill="#fff" opacity=".8" /><circle cx="172" cy="100" r="3" fill="#fff" opacity=".7" />
  </svg>
)
// Custom illustration for the third onboarding slide: plain unbranded parcel, location pin, speed lines, "delivered" badge
const DeliveryArt = () => (
  <svg viewBox="0 0 200 200" width="1.15em" height="1.15em" role="img" aria-label="Fast delivery to your door" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="da-top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffede3" /><stop offset="1" stopColor="#f9cdb4" /></linearGradient>
      <linearGradient id="da-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e87543" /><stop offset="1" stopColor="#e0621f" /></linearGradient>
      <linearGradient id="da-r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f26a35" /><stop offset="1" stopColor="#df5215" /></linearGradient>
      <linearGradient id="da-pin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <filter id="da-sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#d24e19" floodOpacity=".35" /></filter>
    </defs>
    <ellipse cx="100" cy="166" rx="52" ry="9" fill="#df5215" opacity=".18" />
    <g stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".85">
      <path d="M18 104 H48" /><path d="M10 120 H40" opacity=".7" /><path d="M24 136 H50" opacity=".5" />
    </g>
    <g filter="url(#da-sh)" strokeLinejoin="round">
      <path d="M100 82 L152 104 V146 L100 168 L48 146 V104 Z" fill="url(#da-l)" />
      <path d="M100 82 L152 104 V146 L100 168 Z" fill="url(#da-r)" />
      <path d="M100 82 L152 104 L100 126 L48 104 Z" fill="url(#da-top)" />
      <path d="M100 82 L126 93 L74 115 L48 104 Z" fill="#fff" opacity=".55" />
      <path d="M100 126 L100 168" stroke="#fff" strokeOpacity=".35" strokeWidth="2" />
    </g>
    <path d="M100 82 L152 104 L100 126 L48 104 Z" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth="1.5" strokeLinejoin="round" />
    <g filter="url(#da-sh)">
      <path d="M100 20 c-17 0 -28 12 -28 27 c0 20 28 42 28 42 s28 -22 28 -42 c0 -15 -11 -27 -28 -27 z" fill="url(#da-pin)" />
      <circle cx="100" cy="47" r="11" fill="#fff" />
      <path d="M94.5 47.5 l4 4 7.5 -8" fill="none" stroke="#e4571f" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
    <path d="M160 62 l2.5 6.5 6.5 2.5 -6.5 2.5 -2.5 6.5 -2.5 -6.5 -6.5 -2.5 6.5 -2.5 z" fill="#fff" />
    <path d="M40 64 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#fff" opacity=".9" />
    <circle cx="170" cy="130" r="4" fill="#fff" opacity=".8" /><circle cx="30" cy="160" r="3" fill="#fff" opacity=".7" />
  </svg>
)
// Welcome slide 1: shopping bags, a phone and a heart tag
const ShopArt = () => (
  <svg viewBox="0 0 200 200" width="1.15em" height="1.15em" role="img" aria-label="Shop fashion, gadgets and everyday essentials" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="sh-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <linearGradient id="sh-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffede3" /><stop offset="1" stopColor="#fdba8c" /></linearGradient>
      <linearGradient id="sh-c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff7a9c" /><stop offset="1" stopColor="#d9541b" /></linearGradient>
      <filter id="sh-s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#d24e19" floodOpacity=".35" /></filter>
    </defs>
    <ellipse cx="100" cy="170" rx="58" ry="8" fill="#df5215" opacity=".18" />
    <g filter="url(#sh-s)">
      <path d="M40 74 h62 l-5 92 H45 z" fill="url(#sh-b)" />
      <path d="M57 74 v-10 a14 14 0 0 1 28 0 v10" fill="none" stroke="#e4571f" strokeWidth="5" strokeLinecap="round" />
      <path d="M86 60 h72 l-6 108 H92 z" fill="url(#sh-a)" />
      <path d="M106 60 v-12 a16 16 0 0 1 32 0 v12" fill="none" stroke="#8c3611" strokeWidth="6" strokeLinecap="round" />
      <path d="M122 100 c-8 -7 -18 -1 -14 8 c3 6 14 13 14 13 s11 -7 14 -13 c4 -9 -6 -15 -14 -8 z" fill="#fff" />
    </g>
    <g transform="translate(150 118) rotate(18)" filter="url(#sh-s)">
      <rect x="0" y="0" width="22" height="40" rx="4" fill="#c2410c" /><rect x="2.5" y="4" width="17" height="29" rx="2" fill="url(#sh-c)" />
      <circle cx="11" cy="36.5" r="1.6" fill="#fff" />
    </g>
    <path d="M34 42 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" fill="#fff" />
    <path d="M168 40 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="#fff" opacity=".9" />
    <circle cx="26" cy="120" r="4" fill="#fff" opacity=".8" />
  </svg>
)
// Welcome slide 2: a little storefront with a striped awning and a heart sign
const StoreArt = () => (
  <svg viewBox="0 0 200 200" width="1.15em" height="1.15em" role="img" aria-label="Verified shops in one marketplace" style={{ display: 'block' }}>
    <defs>
      <linearGradient id="st-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e05d20" /><stop offset="1" stopColor="#f26a35" /></linearGradient>
      <linearGradient id="st-w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#fdefe7" /></linearGradient>
      <filter id="st-s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#d24e19" floodOpacity=".35" /></filter>
    </defs>
    <ellipse cx="100" cy="168" rx="62" ry="8" fill="#df5215" opacity=".18" />
    <g filter="url(#st-s)">
      <rect x="46" y="78" width="108" height="86" rx="8" fill="url(#st-w)" />
      <path d="M38 58 h124 l-6 26 H44 z" fill="url(#st-a)" />
      <g fill="#fff" opacity=".85"><path d="M58 58 h16 l-3 26 h-15 z" /><path d="M92 58 h16 v26 h-16 z" /><path d="M126 58 h16 l2 26 h-15 z" /></g>
      <path d="M44 84 q9 10 18 0 q9 10 18 0 q9 10 18 0 q9 10 18 0 q9 10 18 0 q9 10 18 0" fill="none" stroke="#e4571f" strokeWidth="4" strokeLinecap="round" />
      <rect x="60" y="104" width="34" height="60" rx="5" fill="url(#st-a)" /><circle cx="86" cy="136" r="3" fill="#fff" />
      <rect x="104" y="104" width="38" height="30" rx="5" fill="#fbf0e9" stroke="#e0c4b6" strokeWidth="2" />
      <path d="M123 116 c-5 -4 -11 0 -8 5 c2 4 8 7 8 7 s6 -3 8 -7 c3 -5 -3 -9 -8 -5 z" fill="#f26a35" />
    </g>
    <g filter="url(#st-s)"><circle cx="152" cy="46" r="16" fill="#2fa86a" /><path d="M144 46 l6 6 10 -11" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>
    <path d="M30 50 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" fill="#fff" />
    <circle cx="176" cy="104" r="3" fill="#fff" opacity=".8" /><circle cx="24" cy="126" r="4" fill="#fff" opacity=".7" />
  </svg>
)
const Glyph = ({ v }) => v === 'art:shop' ? <ShopArt /> : v === 'art:store' ? <StoreArt /> : v === 'art:privacy' ? <PrivacyArt /> : v === 'art:delivery' ? <DeliveryArt /> : (v === '🛡️' || v === '🛡' || /^(https?:|\/)/.test(v || '')) ? <img src={/^(https?:|\/)/.test(v) ? v : '/logo-mark.webp?v=4'} alt="" decoding="async" draggable="false" /> : <>{v}</>
// Category logos: modern line icons picked from the category name (custom image icons set by admin still win)
const CAT_SVG = {
  clothes: <path d="M8 3 3 6l2 4 3-1.5V21h8V8.5L19 10l2-4-5-3a4 4 0 0 1-8 0z" />,
  electronics: <><rect x="4" y="5" width="16" height="11" rx="2" /><path d="M2 19.5h20" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></>,
  shoes: <><path d="M3 17V8l4 2c1 1.5 3 2 5 2l1.5 1.5c1 .8 4 1 6.5 2.3V17z" /><path d="M3 17h18v2H3zM9 12.5l1.2-1.6M12 14l1.2-1.6" /></>,
  watch: <><rect x="7" y="6.5" width="10" height="11" rx="3" /><path d="M9 6.5 9.7 3h4.6l.7 3.5M9 17.5l.7 3.5h4.6l.7-3.5M12 10v2.2l1.6 1" /></>,
  beauty: <><rect x="9" y="12" width="6" height="9" rx="1.2" /><path d="M10 12V9h4v3M10.5 9l1-5.5 3 2.5-.5 3" /></>,
  bag: <><path d="M5 8h14l1 13H4z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></>,
  jewelry: <><path d="M6 3h12l4 6-10 12L2 9z" /><path d="M2 9h20M9 3 7 9l5 12 5-12-2-6" /></>,
  glasses: <><circle cx="6.5" cy="14" r="3.5" /><circle cx="17.5" cy="14" r="3.5" /><path d="M10 14h4M3 14l1.5-6M21 14l-1.5-6" /></>,
  home: <><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10M10 20v-6h4v6" /></>,
  kitchen: <><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 1.5-3 4-3 7h3" /></>,
  grocery: <><path d="M3 10h18l-2 10H5z" /><path d="M8 10l3-6M16 10l-3-6" /></>,
  toys: <><rect x="3" y="12" width="8" height="8" rx="1.5" /><rect x="13" y="12" width="8" height="8" rx="1.5" /><rect x="8" y="3" width="8" height="8" rx="1.5" /></>,
  gaming: <><path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 4a2.2 2.2 0 0 1-3.8 1.2L15 16H9l-1.6 1.7a2.2 2.2 0 0 1-3.8-1.2l-.6-4A4 4 0 0 1 7 8z" /><path d="M8 11v3M6.5 12.5h3M15.5 11.5h.01M17.5 13.5h.01" /></>,
  sports: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18M3 12h18M5.6 5.6c3 2.4 3 10.4 0 12.8M18.4 5.6c-3 2.4-3 10.4 0 12.8" /></>,
  books: <path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z" />,
  health: <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M12 8v8M8 12h8" /></>,
  auto: <><path d="M4 15l1.5-5a2 2 0 0 1 2-1.5h9a2 2 0 0 1 2 1.5L20 15v4h-3v-2H7v2H4z" /><path d="M4 15h16M7.5 12.5h.01M16.5 12.5h.01" /></>,
  pets: <><circle cx="6" cy="10" r="2" /><circle cx="10" cy="6" r="2" /><circle cx="14" cy="6" r="2" /><circle cx="18" cy="10" r="2" /><path d="M12 12c3 0 5 3 5 5.5 0 1.8-1.5 2.5-3 2-.8-.3-1.3-.5-2-.5s-1.2.2-2 .5c-1.5.5-3-.2-3-2C7 15 9 12 12 12z" /></>,
  grid: <><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></>,
}
const CAT_RULES = [
  [/phone|mobile|tablet/i, 'phone'], [/shoe|sneaker|footwear|sandal|boot|slipper/i, 'shoes'], [/watch|clock/i, 'watch'],
  [/cloth|fashion|apparel|wear|shirt|dress|garment|saree|panjabi|punjabi|t-?shirt/i, 'clothes'],
  [/electronic|gadget|appliance|laptop|computer|camera|headphone|audio|speaker|\btvs?\b/i, 'electronics'],
  [/toy|baby|\bkids?\b|child/i, 'toys'], [/beauty|cosmetic|makeup|make-up|skin|perfume|fragrance|grooming/i, 'beauty'],
  [/\bbags?\b|handbag|luggage|wallet|backpack/i, 'bag'], [/jewel|ornament|\bgold\b|\brings?\b|necklace/i, 'jewelry'],
  [/glass|eyewear|sunglass|accessor/i, 'glasses'], [/home|furniture|decor|living|bedding/i, 'home'],
  [/kitchen|cook|dining|restaurant|food/i, 'kitchen'], [/grocer|fruit|vegetable|supermarket|snack|beverage|drink/i, 'grocery'],
  [/game|gaming|console/i, 'gaming'], [/sport|fitness|gym|outdoor|cricket|football/i, 'sports'],
  [/book|stationer|office|education|school/i, 'books'], [/health|medic|pharma|wellness|vitamin/i, 'health'],
  [/\bcars?\b|auto|vehicle|\bbikes?\b|motor/i, 'auto'], [/\bpets?\b/i, 'pets'],
]
// each category name is matched against the rules once, then remembered (the home row redraws often)
const KIND = new Map()
const catKind = n => { const s = String(n || ''); if (KIND.has(s)) return KIND.get(s); let r0 = null; for (const [r, k] of CAT_RULES) if (r.test(s)) { r0 = k; break } KIND.set(s, r0); return r0 }
const CatIcon = memo(({ c }) => {
  const ic = c?.icon, k = catKind(c?.name)
  if (/^(https?:|\/)/.test(ic || '')) return <Glyph v={ic} />
  if (!k && ic && ic !== '🛍️') return <Glyph v={ic} />
  return <svg className="cico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{CAT_SVG[k || 'grid']}</svg>
})
const ICONS = {
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>,
  store: <><path d="M4 9l1.5-5h13L20 9" /><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" /><path d="M5 12v8h14v-8" /><path d="M10 20v-5h4v5" /></>,
  bike: <><circle cx="5.5" cy="17" r="3" /><circle cx="18.5" cy="17" r="3" /><path d="M5.5 17l4-7h5l4 7M9.5 10L8 7H5.5M14.5 10l1.5-3h2.5" /></>,
  bolt: <path d="M13 2.5L4.8 13.2h6.1L10 21.5l8.2-10.7h-6.1L13 2.5z" />,
  wallet: <><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1 1 0 0 1 1 1v2" /><path d="M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5z" /><circle cx="16.5" cy="13.5" r="1.2" /></>,
  spark: <path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2L12 2.5z" />,
  shield: <><path d="M12 3l7 3v5c0 4.6-3 8.2-7 10-4-1.8-7-5.4-7-10V6l7-3z" /><path d="M9 12l2.2 2.2L15.5 10" /></>,
  truck: <><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H13v11H3V6.5z" /><path d="M13 9h4l3 3.2V16h-7V9z" /><circle cx="7.5" cy="17.5" r="1.8" /><circle cx="16.5" cy="17.5" r="1.8" /></>,
  box: <><path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2L12 3z" /><path d="M4 7.2l8 4.3 8-4.3M12 11.5V21" /></>,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  pin: <><path d="M12 21s-6-5.2-6-10a6 6 0 0 1 12 0c0 4.8-6 10-6 10z" /><circle cx="12" cy="11" r="2.2" /></>,
  card: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10.5h18M7 15h3" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  logout: <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="M15 8l4 4-4 4M19 12H9" /></>,
  chev: <path d="M9 6l6 6-6 6" />,
  home: <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1v-8z" />,
  grid: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" /><path d="M9 8h6M9 12h6" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 7l8 6 8-6" /></>,
  phone: <><rect x="7" y="2.8" width="10" height="18.4" rx="2.6" /><path d="M10.5 18h3" /></>,
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeoff: <><path d="M3 3l18 18" /><path d="M6.5 7.6A16 16 0 0 0 2 12s3.6 7 10 7c1.7 0 3.2-.4 4.5-1M10.6 5.1C11 5 11.5 5 12 5c6.4 0 10 7 10 7a16 16 0 0 1-2.4 3.2" /><path d="M9.9 10a3 3 0 0 0 4.1 4.1" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />, back: <path d="M15 5l-7 7 7 7" />, search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  share: <><circle cx="18" cy="5.5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="18.5" r="2.5" /><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1" /></>,
  call: <path d="M5 4h3.5l1.7 4.3-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2L20 15.5V19a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  ret: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  bag: <><path d="M6 8h12l-1 11H7L6 8z" /><path d="M9 8a3 3 0 0 1 6 0" /></>, sliders: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
}
const Icon = ({ n }) => <svg className="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[n]}</svg>
const GoogleG = () => <svg className="ico" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" /><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" /><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" /><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z" /></svg>
const Steps = ({ n }) => <div className="stp">{['Cart', 'Details', 'Payment'].map((l, i) => <div key={l} className={i <= n ? 'on' : ''}><i>{i < n ? '✓' : i + 1}</i><span>{l}</span></div>)}</div>
// tel: links only ever get digits and one leading + (same rule as the rider and seller apps)
const telHref = p => { const n = String(p || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '').slice(0, 16); return n.length >= 6 ? 'tel:' + n : '' }
const copyText = async (t, say, msg) => {
  try { await navigator.clipboard.writeText(t) }
  catch { try { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove() } catch { return say('Could not copy. Please copy it by hand.') } }
  say(msg)
}
const BkashPay = ({ total, cart, promo, addr, back, say, onDone }) => {
  const [trx, setTrx] = useState(''), [from, setFrom] = useState(addr.phone || ''), [busy, setBusy] = useState(false)
  const amt = Number(total), amtTxt = Number.isInteger(amt) ? String(amt) : amt.toFixed(2), app = api.bkashAppLink()
  const submit = async () => {
    const t = trx.replace(/\s/g, '').toUpperCase()
    if (!/^[A-Z0-9]{8,12}$/.test(t)) return say('Enter the Transaction ID from your bKash SMS (8 to 12 letters/numbers)', 3200)
    if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(from.replace(/[\s-]/g, ''))) return say('Enter the bKash number you paid from (01XXXXXXXXX)', 3200)
    setBusy(true)
    try { onDone(await api.placeBkashOrder({ items: cart, promo, address: addr, amount: amt, trx: t, sender: from })) }
    catch (e) { say(e?.message || 'Could not submit. Please try again.', 3500); setBusy(false) }
  }
  return <><Hdr title="Pay with bKash" back={back} /><div className="scr narrow bk">
    <div className="bk-hero"><small>Amount to send</small><b>৳{amtTxt}</b><span>Your order is placed after you submit the TrxID</span>
      <button className="bk-mini" onClick={() => copyText(amtTxt, say, 'Amount copied')}>Copy amount</button></div>
    <div className="bk-card"><PayLogo k={1} /><div className="bk-num"><small>bKash number · {api.BKASH.mode}</small><b>{api.BKASH.number}</b></div>
      <button className="bk-copy" onClick={() => copyText(api.BKASH.number, say, 'Number copied')}>Copy</button></div>
    {app && <a className="bk-app" href={app}>Open bKash app</a>}
    <ol className="bk-steps"><li>Open the bKash app and choose <b>{api.BKASH.mode}</b>.</li><li>Send exactly <b>৳{amtTxt}</b> to <b>{api.BKASH.number}</b>.</li><li>Copy the <b>Transaction ID (TrxID)</b> from the confirmation SMS and enter it below.</li></ol>
    <label className="lbl">Transaction ID (TrxID)<input className="inp bk-trx" placeholder="e.g. 9G7A5B3C2D" value={trx} onChange={e => setTrx(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" spellCheck="false" maxLength={14} /></label>
    <label className="lbl">bKash number you paid from<input className="inp" type="tel" inputMode="tel" placeholder="01XXXXXXXXX" value={from} onChange={e => setFrom(e.target.value)} autoComplete="tel" /></label>
    <div className="note">🔒 We confirm your payment before your order is prepared. This usually takes a few minutes.</div>
    <button className="btn" disabled={busy} onClick={submit}>{busy ? <i className="spin" /> : 'Submit payment'}</button>
  </div></>
}
// Toast: owns its own state, so showing a message redraws only this bubble, not the whole store.
function Toast({ api: r }) {
  const [m, setM] = useState(''), t = useRef(0)
  useEffect(() => {
    const o = r.current
    o.fn = (msg, ms) => { clearTimeout(t.current); setM(msg); t.current = setTimeout(() => setM(''), ms) }
    if (o.pend) { const [a, b] = o.pend; o.pend = null; o.fn(a, b) } // a message sent while the splash screen was up
    return () => { clearTimeout(t.current); o.fn = null }
  }, [r])
  return m ? <div className="toast" role="status">{m}</div> : null
}
const Hdr = ({ title, back, right }) => <div className="hdr"><button className="ib" aria-label="Back" onClick={back}><Icon n="back" /></button><span className="ht">{title}</span>{right || <span className="ib ghost" />}</div>
const Heart = ({ on, toggle, inl }) => <button className={'heart' + (on ? ' on' : '') + (inl ? ' inl' : '')} aria-label="Wishlist" aria-pressed={on} onClick={e => { e.stopPropagation(); toggle() }}>{on ? '♥' : '♡'}</button>

function Money({ v }) {
  const [n, setN] = useState(v), from = useRef(v)
  useEffect(() => {
    if (NOMOTION) { setN(v); from.current = v; return }
    const a = from.current, t0 = performance.now(); let r
    const f = t => { const k = Math.min(1, (t - t0) / 450); setN(a + (v - a) * (1 - Math.pow(1 - k, 3))); if (k < 1) r = requestAnimationFrame(f); else from.current = v }
    r = requestAnimationFrame(f); return () => cancelAnimationFrame(r)
  }, [v])
  return taka(n)
}

const HERO_BG = { purple: ['#7c2d12', '#d9480f', '#d4501c'], pink: ['#9a3412', '#f05722', '#ffa66e'], ocean: ['#0b2a5b', '#1f6fd1', '#38c6e0'], sunset: ['#7a1f2b', '#e8542f', '#ffb347'], forest: ['#0d3b2e', '#1f8a5b', '#7bd88f'], night: ['#0f0c0a', '#1f1b18', '#c2410c'] }
const heroBg = x => {
  if (x.bg === 'custom' && /^#[0-9a-f]{6}$/i.test(x.c1 || '') && /^#[0-9a-f]{6}$/i.test(x.c2 || '')) return `linear-gradient(120deg,${x.c1},${x.c2})`
  const c = HERO_BG[x.bg] || HERO_BG.purple
  return `linear-gradient(120deg,${c[0]},${c[1]} 70%,${c[2]})`
}
// Home hero: every slide (text, button, link, colours, picture) and the autoplay speed are set in the admin panel.
// Mobile: swipe left/right, tap anywhere to open the slide's link, pauses while touched, no autoplay with reduced motion.
// The banner settings are fetched once per visit and kept on the device, so the real banner shows instantly
// (no default banner flashing first) and going back to Home never downloads them again.
const HERO0 = { slides: OFFERS.map(o => ({ chip: o[0], lines: o[1], emoji: o[2] })), auto: true, speed: 4 }
let heroMem = null, heroAt = 0
const ARS = {} // picture shape cache: width / height, shared across visits to Home
// a saved banner from an older version (or a broken save) must never crash Home: no slides → default banner
const okHero = h => (h && Array.isArray(h.slides) && h.slides.length && h.slides.every(x => x && typeof x === 'object') ? { ...h, slides: h.slides.map(x => ({ ...x, lines: String(x.lines ?? '') })), speed: Math.min(10, Math.max(2, +h.speed || 4)) } : null)
function BannerImpl({ shop, go, open, cats, prods }) {
  const [cfg, setCfg] = useState(() => okHero(heroMem) || okHero(readLS('pk_hero', null)) || HERO0)
  const [i, setI] = useState(0), [hold, setHold] = useState(false), [inView, setInView] = useState(true), sw = useRef(null), box = useRef(null)
  const cfgR = useRef(cfg); cfgR.current = cfg
  useEffect(() => {
    if (heroMem && Date.now() - heroAt < 120000) return
    let on = true
    api.getHeroFull().then(h => {
      heroAt = Date.now(); const v = okHero(h) || HERO0; heroMem = v
      if (h) writeLS('pk_hero', h); else try { localStorage.removeItem('pk_hero') } catch { /* storage unavailable */ }
      if (on && JSON.stringify(cfgR.current) !== JSON.stringify(v)) { setCfg(v); setI(0) }
    }).catch(() => {})
    return () => { on = false }
  }, [])
  const list = cfg.slides, n = list.length, cur = i % n
  // Only the slides that have been on screen (and the next one) load their pictures: hidden slides cost no mobile data.
  const [seen, setSeen] = useState(() => new Set([0, 1]))
  useEffect(() => { const nx = (cur + 1) % n; setSeen(s => (s.has(cur) && s.has(nx) ? s : new Set([...s, cur, nx]))) }, [cur, n])
  useEffect(() => { setSeen(new Set([0, 1])) }, [list])
  // Picture shapes: a wide (landscape) picture next to text never fits on a phone, so it is shown as a whole-picture slide instead.
  const [ars, setArs] = useState(() => ({ ...ARS }))
  useEffect(() => {
    let on = true
    list.forEach((x, k) => {
      if (!seen.has(k) || !x.image || x.layout === 'cover' || ARS[x.image] !== undefined) return
      const im = new Image(), done = v => { ARS[x.image] = v; if (on) setArs(a => (a[x.image] === v ? a : { ...a, [x.image]: v })) }
      im.decoding = 'async'
      im.onload = () => done((im.naturalWidth || 1) / (im.naturalHeight || 1))
      im.onerror = () => done(1)
      im.src = x.image
    })
    return () => { on = false }
  }, [list, seen])
  // autoplay stops while the banner is scrolled off screen or the tab is hidden (no work nobody can see)
  useEffect(() => {
    const el = box.current; if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.25 })
    io.observe(el); return () => io.disconnect()
  }, [])
  const reduce = NOMOTION
  useEffect(() => {
    if (!cfg.auto || n < 2 || hold || reduce || !inView) return
    const t = setTimeout(() => { if (!document.hidden) setI(x => (x + 1) % n) }, cfg.speed * 1000)
    return () => clearTimeout(t)
  }, [i, n, cfg.auto, cfg.speed, hold, reduce, inView])
  const live = x => x.cta !== '' || !!x.link
  const act = x => {
    const l = String(x.link || '')
    if (l.startsWith('cat:')) { const c = (cats || []).find(c => String(c.id) === l.slice(4)); if (c) return go('category', { c }) }
    else if (l.startsWith('prod:')) { const p = (prods || []).find(p => String(p.id) === l.slice(5)); if (p) return open(p) }
    else if (l.startsWith('url:')) { if (/^https?:\/\//i.test(l.slice(4))) return void window.open(l.slice(4), '_blank', 'noopener,noreferrer') }
    shop('categories')
  }
  const down = e => { sw.current = { x: e.clientX, y: e.clientY, m: false }; setHold(true) }
  const move = e => { const s = sw.current; if (s && (Math.abs(e.clientX - s.x) > 8 || Math.abs(e.clientY - s.y) > 8)) s.m = true }
  const up = e => {
    setHold(false); const s = sw.current; if (!s) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (s.m && n > 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) setI(k => (k % n + (dx < 0 ? 1 : -1) + n) % n)
  }
  const x0 = list[cur]
  // On phones the banner takes the shape of a whole-picture slide, so the full picture shows with no empty bars.
  const ar0 = x0.image && x0.layout !== 'cover' ? ars[x0.image] : 0
  const fit = !!ar0 && (x0.layout === 'full' || ar0 >= 1.25)
  return <div className="bw" ref={box} role="region" aria-roledescription="carousel" aria-label="Offers">
    <div className={'banner hb' + (live(x0) ? ' lk' : '') + (fit ? ' fit' : '')} style={fit ? { '--ar': Math.min(3, Math.max(1.15, ar0)) } : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={e => { if (sw.current) sw.current.m = true; setHold(false) }} onClick={() => { if (!sw.current?.m && live(x0)) act(x0) }}>
      {list.map((x, k) => {
        const cov = x.layout === 'cover' && !!x.image, art = x.image || x.emoji || '🛡️', btn = x.cta === undefined ? 'Shop Now' : x.cta
        // "Picture only": the whole picture is always visible (never cropped); a blurred copy fills any spare space
        const wide = !!x.image && x.layout !== 'cover' && (x.layout === 'full' || ars[x.image] >= 1.25)
        const ld = seen.has(k), pr = k === 0 ? 'high' : undefined
        if (wide) return <div key={k} className={'bs full' + (k === cur ? ' on' : '')} style={{ background: heroBg(x) }} aria-hidden={k !== cur} aria-label={`Slide ${k + 1} of ${n}`}>
          {ld && <><img className="bfull-bg" src={x.image} alt="" aria-hidden="true" decoding="async" draggable="false" />
          <img className="bfull" src={x.image} alt="Special offer" decoding="async" draggable="false" fetchpriority={pr} /></>}
        </div>
        return <div key={k} className={'bs' + (k === cur ? ' on' : '') + (cov ? ' cov' : '') + (!cov && x.image ? ' pic' : '') + (x.tone === 'dark' ? ' dk' : '')} style={{ background: heroBg(x) }} aria-hidden={k !== cur} aria-label={`Slide ${k + 1} of ${n}`}>
          {cov && ld && <img className="bcov" src={x.image} alt="" decoding="async" draggable="false" fetchpriority={pr} />}
          <div className="bt">{x.chip && <span className="bchip">{x.chip}</span>}<h3>{x.lines.split('|').map((l, j) => <span key={j}>{l}</span>)}</h3>{x.sub && <p className="bsub">{x.sub}</p>}
            {btn && <button type="button" className="bshop" tabIndex={k === cur ? 0 : -1} onClick={e => { e.stopPropagation(); act(x) }}>{btn}<i>↗</i></button>}</div>
          {!cov && (x.image ? (ars[x.image] === undefined || !ld ? null : <img className="bart" src={x.image} alt="" decoding="async" draggable="false" fetchpriority={pr} />) : <div className="be"><Glyph v={art} /></div>)}
        </div>
      })}
    </div>
    {n > 1 && <div className="bd">{list.map((_, k) => <button key={k} type="button" aria-label={`Show slide ${k + 1}`} aria-current={k === cur} className={k === cur ? 'on' : ''} onClick={() => setI(k)} />)}</div>}
  </div>
}

const Banner = memo(BannerImpl)

// Liquid tab bar: one highlight "drop" glides between tabs.
// Smoothness: the drop and the buttons move with transform only (GPU compositor), so they keep gliding even while
// the next page is being built. The tap updates the bar at once; the page switch renders as a low-priority
// React transition right after, so the finger never waits for the page. All layout reads happen in one batch.
const Nav = memo(({ s: sp, count, tab, onSearch }) => {
  const ref = useRef(null), blob = useRef(null), last = useRef({ i: -1, pos: null })
  // the tab shown in the bar: changes instantly on tap, and follows the app when it moves on its own
  const [s, setS] = useState(sp), [seen, setSeen] = useState(sp)
  if (sp !== seen) { setSeen(sp); setS(sp) }
  const i = TABS.indexOf(s)
  const go = useCallback(k => {
    if (k === s) { document.querySelector('.main .scr')?.scrollTo({ top: 0, behavior: lite() ? 'auto' : 'smooth' }); return }
    setS(k)
    startTransition(() => tab(k))
  }, [s, tab])
  useLayoutEffect(() => {
    const nav = ref.current, b = blob.current; if (!nav || !b) return
    const btns = [...nav.querySelectorAll('button[data-k]')]
    // one layout read for everything
    const now = btns.map(x => [x.offsetLeft, x.offsetTop, x.offsetWidth, x.offsetHeight])
    const place = (instant, box) => {
      const on = box[TABS.indexOf(s)]
      if (!on || !on[2]) { b.classList.remove('on'); return }
      if (instant) b.classList.add('nt')
      b.style.cssText = `--x:${on[0]}px;--y:${on[1]}px;--w:${on[2]}px;--h:${on[3]}px`
      b.classList.add('on')
      if (instant) requestAnimationFrame(() => b.classList.remove('nt'))
    }
    const prev = last.current
    // FLIP: buttons that moved because the active tab grew slide to their new place instead of jumping
    if (prev.pos && !lite()) {
      const moved = []
      btns.forEach((x, k) => {
        const o = prev.pos[k]; if (!o) return
        const dx = o[0] - now[k][0], dy = o[1] - now[k][1]
        if (!dx && !dy) return
        x.style.transition = 'none'; x.style.transform = `translate3d(${dx}px,${dy}px,0)`; moved.push(x)
      })
      if (moved.length) { void nav.offsetWidth; moved.forEach(x => { x.style.transition = ''; x.style.transform = '' }) }
    }
    place(prev.i < 0 || i < 0, now)
    last.current = { i, pos: now }
    if (typeof ResizeObserver === 'undefined') return
    let first = true, raf = 0
    const ro = new ResizeObserver(() => {
      if (first) { first = false; return }
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => { const p = btns.map(x => [x.offsetLeft, x.offsetTop, x.offsetWidth, x.offsetHeight]); place(true, p); last.current.pos = p })
    })
    ro.observe(nav)
    return () => { ro.disconnect(); cancelAnimationFrame(raf) }
  }, [s, i])
  return <nav ref={ref} className={'nav lq' + (TABS.includes(s) ? '' : ' hide-m')}><div className="nv-brand"><div className="lk" aria-label="Everymarkt"><img className="bmk" src="/logo-mark.webp?v=4" width="34" height="34" alt="" decoding="async" /><span className="wm" style={{ filter: 'none', opacity: 1, fontSize: 26 }}><span className="bp" style={{ color: '#f05722', filter: 'none', opacity: 1, fontSize: 'inherit' }}>Every</span><span className="bi" style={{ color: '#000', filter: 'none', opacity: 1, fontSize: 'inherit' }}>markt</span></span></div></div><div className="nv-pill"><i ref={blob} className="nv-blob" aria-hidden="true" />{NAV.map(([k, ic, l]) => <button key={k} data-k={k} className={s === k ? 'on' : ''} aria-current={s === k ? 'page' : undefined} aria-label={l} onClick={() => go(k)}><span><Icon n={ic} /></span><b className="nl" data-short={k === 'categories' ? 'Explore' : undefined}>{l}</b>{k === 'cart' && count > 0 && <em key={count}>{count}</em>}</button>)}</div><button type="button" className="nv-fab" aria-label="Search products" onClick={onSearch}><Icon n="search" /></button></nav>
})


// ---------- Marketplace: deals, countdown, notifications, Q&A ----------
const Countdown = ({ end }) => {
  const [n, setN] = useState(() => Date.now())
  const far = new Date(end).getTime() - n >= 48 * 36e5
  useEffect(() => {
    const i = setInterval(() => { if (!document.hidden) setN(Date.now()) }, far ? 60000 : 1000)
    const vis = () => { if (!document.hidden) setN(Date.now()) }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', vis) }
  }, [far])
  const ms = new Date(end).getTime() - n
  if (!(ms > 0)) return <span className="cd">Ended</span>
  const h = Math.floor(ms / 36e5), m = Math.floor(ms % 36e5 / 6e4), sec = Math.floor(ms % 6e4 / 1e3)
  return <span className="cd">{h >= 48 ? Math.floor(h / 24) + 'd ' + (h % 24) + 'h' : [h, m, sec].map(x => String(x).padStart(2, '0')).join(':')}</span>
}
const ago = d => { const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 6e4)); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : Math.floor(m / 1440) + 'd' }
const FlameIc = () => <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M12.5 2c.5 3.3-1.1 4.9-2.6 6.6C8.4 10.3 7 12 7 14.5a5 5 0 0 0 10 0c0-1.7-.7-3-1.6-4-.2 1.3-.9 2-1.8 2.300.8-3.600-.2-7.400-1.100-10.800z" /><path d="M12 21a2.5 2.5 0 0 1-2.5-2.5c0-1.200.8-2 1.6-2.9.3 1 .9 1.500 1.7 1.8.3-.5.4-1 .4-1.500.9.800 1.3 1.7 1.3 2.600A2.5 2.5 0 0 1 12 21z" fill="#fff" opacity=".55" /></svg>
const BoltIc = () => <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M13.5 2 5 13.500h6L10 22l9-12h-6.2z" /></svg>
const RailT = ({ k, children }) => <span className="rt"><i className={'rt-i ' + k}>{k === 'hot' ? <FlameIc /> : <BoltIc />}</i>{children}</span>
const BellSvg = () => SV(<><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>)

// Corner bell: memoised so it only re-renders when the unread count changes.
const NotifBell = memo(({ n, authed, onOpen }) => <button className={'ib bellb' + (n ? ' ring' : '')} aria-label={n ? n + ' unread notifications' : 'Notifications'} onClick={onOpen}><BellSvg />{authed && n > 0 && <em className="bdg" key={n}>{n > 9 ? '9+' : n}</em>}</button>)

function Notifications({ list, back, onOpen, onReadAll }) {
  const fresh = list.filter(n => !n.is_read), seen = list.filter(n => n.is_read), unread = fresh.length > 0
  const row = n => <button key={n.id} type="button" className={'nt-i' + (n.is_read ? '' : ' un')} onClick={() => onOpen(n)}>
    <span className="nt-ic" aria-hidden="true"><BellSvg /></span>
    <span className="nt-t"><span className="nt-h"><b>{n.title}</b><em>{!n.is_read && <i className="nt-d" aria-label="Unread" />}{ago(n.created_at)}</em></span>{n.body && <small>{n.body}</small>}{n.link && <span className="nt-go">View ›</span>}</span>
  </button>
  return <><Hdr title="Notifications" back={back} right={unread ? <button className="ib nt-all" aria-label="Mark all as read" onClick={onReadAll}>✓</button> : null} />
    <div className="scr narrow">{!list.length ? <div className="emp"><div className="emp-i"><NotifArt /></div><h3>No notifications yet</h3><p>Follow shops to hear about new products and deals. Answers to your questions show up here too.</p></div>
      : <div className="nt">{unread && <h4 className="nt-s">New</h4>}{fresh.map(row)}{seen.length > 0 && <h4 className="nt-s">{unread ? 'Earlier' : 'All notifications'}</h4>}{seen.map(row)}</div>}</div></>
}

function QA({ p, user, say, login }) {
  const [list, setList] = useState(null), [q, setQ] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; api.getQuestions(p.id).then(r => on && setList(r)); return () => { on = false } }, [p.id])
  const ask = async e => {
    e.preventDefault()
    if (!user?.id || user.id === 'local') return login ? login('ask') : say('Please log in to ask a question')
    setBusy(true)
    try { const r = await api.askQuestion(user.id, p.id, q); setList(l => [r, ...(l || [])]); setQ(''); say('Question sent. The seller will answer soon.', 2600) } catch (x) { say(x.message, 3000) }
    setBusy(false)
  }
  return <section className="qa"><h5>Questions &amp; answers</h5>
    <form onSubmit={ask}><input value={q} maxLength={300} placeholder="Ask about this product…" onChange={e => setQ(e.target.value)} /><button className="btn" disabled={busy || q.trim().length < 5}>{busy ? '…' : 'Ask'}</button></form>
    {list === null ? <small className="qa-m">Loading…</small> : !list.length ? <small className="qa-m">No questions yet. Be the first to ask.</small>
      : list.map(x => <div className="qa-i" key={x.id}><p><b>Q:</b> {x.question}<small> · {x.user_name || 'Customer'}</small></p>{x.answer ? <p className="qa-a"><b>A:</b> {x.answer}</p> : <small className="qa-m">Waiting for the seller's answer</small>}</div>)}
    <small className="qa-m">Answers are public. Phone numbers and outside links are not allowed, so always order on Everymarkt.</small>
  </section>
}

const ProductCard = memo(({ p, i, add, open, liked, like, eager }) => {
  const so = stockOf(p) === 0, deal = api.dealLive(p) // worked out once per card, not three times
  return <div className={'card rise' + (so ? ' so' : '')} style={{ '--i': Math.min(i, 12) }} onPointerDown={() => warm(imgsOf(p))} onClick={() => open(p)}><Heart on={liked} toggle={() => like(p.id)} />{deal ? <span className="dl">-{api.dealPct(p)}%</span> : isNew(p) && <span className="dl nw">New</span>}<div className="pwrap"><Pic p={p} eager={eager} /><StockTag p={p} /></div>
    <div className="cinfo"><h4>{p.name}</h4><small>{p.brand || p.tag || shopLabel(p)}{+p.rating > 0 && <em className="crt">★ {(+p.rating).toFixed(1)}{+p.reviews > 0 ? ` (${p.reviews})` : ''}</em>}</small><div className="cfoot"><b>{taka(p.price)}{deal && <s>{taka(p.old_price)}</s>}</b><button className="add" aria-label={so ? 'Sold out' : 'Add to cart'} onClick={e => { e.stopPropagation(); add(p) }}>+</button></div></div></div>
})

const CHUNK = 24
const Grid = memo(({ list, loading, add, open, wish, like }) => {
  const [n, setN] = useState(CHUNK), end = useRef(null), first = list[0]?.id
  useEffect(() => { setN(CHUNK) }, [first])
  // the sentinel overlaps the last 400px of the list, so the next batch is ready before you scroll to it
  useEffect(() => {
    const el = end.current
    if (!el || n >= list.length || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting) setN(x => x + CHUNK) })
    io.observe(el)
    return () => io.disconnect()
  }, [n, list.length])
  if (loading) return <div className="grid">{[...Array(6)].map((_, i) => <div key={i} className="skel" />)}</div>
  if (!list.length) return <p className="empty">No products found.</p>
  const shown = n >= list.length ? list : list.slice(0, n)
  return <><div className="grid">{shown.map((p, i) => <ProductCard key={p.id} {...{ p, i, add, open, like }} eager={i < 6} liked={wish.has(p.id)} />)}</div>{n < list.length && <div ref={end} aria-hidden="true" style={{ height: 400, marginTop: -400, pointerEvents: 'none' }} />}</>
})

/* ---------- Location: chip + map picker ---------- */

// Leaflet is loaded once by src/lib/LiveMap.jsx (shared by all apps)
const CTG = [22.3569, 91.7832]
const nom = async (path, signal) => { const r = await fetch('https://nominatim.openstreetmap.org/' + path + '&format=jsonv2&addressdetails=1&accept-language=en', { signal }); if (!r.ok) throw new Error('geo'); return r.json() }
const parseAddr = a => {
  if (!a) return {}
  const area = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.village || ''
  const line = [a.house_number, a.road].filter(Boolean).join(', ')
  const city = a.city || a.town || a.state_district || a.county || ''
  return { area, line, city: city.replace(/ (City|District|Division)$/i, '') }
}
const PinSvg = () => <svg viewBox="0 0 44 54" width="44" height="54" aria-hidden="true"><defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d9480f" /><stop offset="1" stopColor="#f05722" /></linearGradient></defs><path d="M22 52S4 33 4 20a18 18 0 0 1 36 0c0 13-18 32-18 32z" fill="url(#pg)" stroke="#fff" strokeWidth="2.5" /><circle cx="22" cy="20" r="7" fill="#fff" /></svg>
const fullAddr = l => l ? [l.line, l.area, l.city].filter(Boolean).join(', ') : ''
const AREAS = ['GEC Circle', 'Agrabad', 'Nasirabad', 'Khulshi', 'Halishahar', 'Pahartali', 'Chawkbazar', 'Kotwali', 'Panchlaish', 'Bayezid', 'Patenga', 'Muradpur', 'Oxygen', '2 No Gate', 'Bahaddarhat']

// Delivery charge + who delivers (Everymarkt rider inside 4 km, partner courier beyond)
const DeliveryCard = ({ d }) => <div className={'dl-card' + (d.fee == null ? ' bad' : '') + (d.mode === 'courier' ? ' cour' : '') + (d.free ? ' free' : '')}>
  <span className="dl-ic">{d.fee == null ? '🚫' : d.mode === 'courier' ? '📦' : '🛵'}</span>
  <div><small>{d.pinned ? ZONE[d.zone]?.name : 'Delivery charge'}{d.zone === 'inner' && d.km != null ? ` · ${kmTxt(d.km)} from ${HUB.name}` : ''}</small>
    <b>{d.fee == null ? 'We deliver inside Bangladesh only' : !d.pinned ? 'Pin your location for the exact charge' : d.mode === 'courier' ? 'Delivered by Pathao or a partner courier' : 'Delivered by an Everymarkt rider'}</b>
    {d.fee != null && d.pinned && <span className="dl-sub">{d.eta}{d.mode === 'courier' ? ' · you get a tracking ID once it ships' : ' · track your rider live on the map'}</span>}
    {d.freeLeft > 0 && <span className="dl-sub dl-fl">Add ৳{d.freeLeft} more for free delivery</span>}</div>
  <em>{d.free && d.base > 0 && <s>৳{d.base}</s>}{feeTxt(d)}</em></div>

function AddressScreen({ loc, back, onSave }) {
  const [f, setF] = useState(loc)
  const [pt, setPt] = useState(loc.lat ? [loc.lat, loc.lng] : null)
  const [mapOk, setMapOk] = useState(null), [moving, setMoving] = useState(false), [gps, setGps] = useState(false), [err, setErr] = useState('')
  const [sq, setSq] = useState(''), [res, setRes] = useState([]), [sb, setSb] = useState(false)
  const el = useRef(null), map = useRef(null), skip = useRef(false), ab = useRef(null), tm = useRef(0)
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const clean = { city: f.city.trim() || 'Chattogram', area: f.area.trim(), line: f.line.trim(), ...(pt ? { lat: +pt[0].toFixed(6), lng: +pt[1].toFixed(6) } : {}) }
  const save = () => onSave(clean.area || clean.line ? clean : null)

  const reverse = useCallback(async (lat, lng) => {
    ab.current?.abort(); ab.current = new AbortController(); setErr('')
    try {
      const d = await nom(`reverse?lat=${lat}&lon=${lng}&zoom=18`, ab.current.signal)
      const a = parseAddr(d.address)
      setF(x => ({ ...x, city: a.city || x.city || 'Chattogram', area: a.area || x.area, line: a.line || x.line }))
    } catch (e) { if (e.name !== 'AbortError') setErr('Could not read the address here. Please fill it in below.') }
  }, [])

  useEffect(() => {
    let dead = false
    loadLeaflet().then(L => {
      if (dead || !el.current) return
      const m = L.map(el.current, { center: pt || CTG, zoom: pt ? 17 : 13, zoomControl: false, attributionControl: true })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m)
      // the 4 km Everymarkt rider zone: inside it our own rider delivers, outside a partner courier does
      L.circle([HUB.lat, HUB.lng], { radius: RIDER_KM * 1000, color: '#f05722', weight: 2, dashArray: '6 6', fillColor: '#f05722', fillOpacity: 0.06, interactive: false }).addTo(m)
      m.on('movestart', () => setMoving(true))
      m.on('moveend', () => {
        setMoving(false)
        if (skip.current) { skip.current = false; return }
        const c = m.getCenter(); setPt([c.lat, c.lng])
        clearTimeout(tm.current); tm.current = setTimeout(() => reverse(c.lat, c.lng), 450)
      })
      map.current = m; setMapOk(true)
      setTimeout(() => { if (!dead) m.invalidateSize() }, 250)
    }).catch(() => !dead && setMapOk(false))
    return () => { dead = true; clearTimeout(tm.current); ab.current?.abort(); map.current?.remove(); map.current = null }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const locate = () => {
    if (!navigator.geolocation) return setErr('Location is not supported on this device.')
    setGps(true); setErr('')
    navigator.geolocation.getCurrentPosition(
      p => { setGps(false); const { latitude: a, longitude: b } = p.coords; setPt([a, b]); map.current?.setView([a, b], 17); if (!map.current) reverse(a, b) },
      e => { setGps(false); setErr(e.code === 1 ? 'Location permission denied. Allow it in your browser settings, or move the map manually.' : 'Could not get your location. Move the map or type your address.') },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 })
  }

  useEffect(() => {
    if (sq.trim().length < 3) { setRes([]); return }
    const c = new AbortController()
    const t = setTimeout(async () => {
      setSb(true)
      try { const d = await nom(`search?q=${encodeURIComponent(sq)}&limit=6&countrycodes=bd&viewbox=91.68,22.48,91.98,22.18`, c.signal); setRes(d) } catch { /* ignore */ }
      setSb(false)
    }, 500)
    return () => { clearTimeout(t); c.abort() }
  }, [sq])

  const pick = r => {
    const lat = +r.lat, lng = +r.lon, a = parseAddr(r.address)
    setRes([]); setSq(''); setPt([lat, lng])
    setF(x => ({ ...x, city: a.city || x.city, area: a.area || x.area, line: a.line || x.line }))
    skip.current = true; map.current?.setView([lat, lng], 17)
  }

  return <><Hdr title="Delivery Location" back={back} />
    <div className="scr narrow addr mp">
      <div className="mp-sr">
        <div className="search"><Icon n="search" /><input placeholder="Search area, road, landmark or district" value={sq} onChange={e => setSq(e.target.value)} aria-label="Search location" />{sb && <i className="spin" />}</div>
        {res.length > 0 && <div className="mp-res" role="listbox">{res.map(r => <button key={r.place_id} type="button" onClick={() => pick(r)}><span>📍</span><div>{r.display_name}</div></button>)}</div>}
      </div>
      <div className={'mp-box' + (moving ? ' mv' : '')}>
        <div ref={el} className="mp-map" />
        {mapOk === null && <div className="mp-ph"><i className="spin" /></div>}
        {mapOk === false && <div className="mp-ph">Map could not load.<br />You can still type your address below.</div>}
        {mapOk && <><span className="mp-dot" /><span className="mp-pin"><PinSvg /></span><div className="mp-hint">{moving ? 'Release to set pin' : 'Drag the map · inside the dashed circle an Everymarkt rider delivers'}</div></>}
        <button type="button" className={'mp-gps' + (gps ? ' ld' : '')} aria-label="Use my current location" onClick={locate}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
        </button>
      </div>
      {err && <p className="mp-err" role="alert">{err}</p>}
      <div className="mp-card"><span><Icon n="pin" /></span><div><small>Delivering to</small><b>{fullAddr(clean) || 'Move the pin or search to set location'}</b></div></div>
      <DeliveryCard d={deliveryFor(clean)} />
      {!pt && <p className="mp-err" role="status">Move the map or tap the location button to pin your exact delivery point.</p>}
      <div className="mp-man">
        <h5>✏️ Adjust manually</h5>
        <label className="lbl">City<input className="inp" value={f.city} onChange={set('city')} autoComplete="address-level2" /></label>
        <label className="lbl">Area<input className="inp" placeholder="e.g. Agrabad, Khulshi" value={f.area} onChange={set('area')} autoComplete="address-level3" /></label>
        <div className="chips wrap" role="group" aria-label="Popular areas">{AREAS.map(a => <button key={a} type="button" className={f.area === a ? 'on' : ''} onClick={() => setF(x => ({ ...x, area: a }))}>{a}</button>)}</div>
        <label className="lbl" style={{ marginTop: 12 }}>House, road &amp; landmark<textarea className="inp" rows="3" placeholder="House 12, Road 3, near ..." value={f.line} onChange={set('line')} autoComplete="street-address" /></label>
      </div>
    </div>
    <div className="buybar one"><button className="btn" onClick={save}>Confirm location</button></div></>
}

// one pass to score, then a partial pick of the best n (no full sort of the whole catalogue)
const suggest = (prods, refs, skip, n = 8) => {
  if (n <= 0) return []
  const top = []
  for (const x of prods) {
    if (skip.has(x.id) || x.is_active === false) continue
    let b = 0; for (const r of refs) { const s = (r.category_id === x.category_id ? 4 : 0) + (r.brand && r.brand === x.brand ? 2 : 0) + (r.tag && r.tag === x.tag ? 1 : 0); if (s > b) b = s }
    const v = b + (x.rating || 0) / 10 + Math.min(x.reviews || 0, 2000) / 20000
    if (top.length < n) { top.push({ x, v }); if (top.length === n) top.sort((p, q) => q.v - p.v) }
    else if (v > top[n - 1].v) { let k = n - 1; while (k > 0 && top[k - 1].v < v) { top[k] = top[k - 1]; k-- } top[k] = { x, v } }
  }
  if (top.length < n) top.sort((p, q) => q.v - p.v)
  return top.map(o => o.x)
}

// memoised: a rail redraws only when its own products, title or wishlist change (not on every keystroke in search)
const Rail = memo(({ title, action, list, add, open, wish, like }) => list.length ? <section className="rail"><div className="sec"><span>{title}</span>{action}</div><div className="rail-s">{list.map((p, i) => <ProductCard key={p.id} {...{ p, i, add, open, like }} liked={wish.has(p.id)} />)}</div></section> : null)

const CartItem = memo(({ i, qty }) => <div className="ci2 rise">
  <div className="ci2-p"><Pic p={i} /></div>
  <div className="ci2-b">
    <div className="ci2-t"><b>{i.name}</b><button type="button" className="ci2-x" aria-label={'Remove ' + i.name} onClick={() => qty(i.key, -i.qty)}><Icon n="trash" /></button></div>
    <div className="ci2-s">{i.variant && i.variant !== 'Standard' && <span className="ci2-v">{i.variant}</span>}<small>{taka(i.price)}{i.qty > 1 ? ' each' : ''}</small></div>
    <div className="ci2-f"><div className="ci2-q"><button type="button" aria-label={'One less ' + i.name} onClick={() => qty(i.key, -1)}>−</button><span aria-live="polite">{i.qty}</span><button type="button" aria-label={'One more ' + i.name} onClick={() => qty(i.key, 1)}>+</button></div><b>{taka(i.price * i.qty)}</b></div>
  </div></div>)

const HINT = ['Waiting for confirmation', 'Being packed for you', 'On its way to you', 'Delivered. Enjoy!', 'This order was cancelled']
const stLabel = st => STEPS[st] || (st === 4 ? 'Cancelled' : STEPS[0])
const stIx = o => { const n = Number(o?.status); return Number.isFinite(n) && n >= 0 && n <= 4 ? n : 0 }
const dOf = v => { const d = new Date(v); return isNaN(d) ? null : d }
const amt = v => (Number.isFinite(+v) ? +v : 0)
const OrderCard = memo(({ o, st, open, ret }) => {
  const its = Array.isArray(o.items) ? o.items : [], n = its.reduce((a, i) => a + (+i.qty || 1), 0), f = its[0] || {}, d = dOf(o.created_at), done = st >= 3
  return <div className={'oc2 s' + st} role="button" tabIndex={0} aria-label={`Order ${o.order_no}, ${stLabel(st)}`} onClick={() => open(o)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(o))}>
    <div className="oc2-h"><div><small>Order ID</small><b>#{o.order_no}</b></div><span className={'sp2 s' + st}><i />{stLabel(st)}</span></div>
    <div className="oc2-i"><div className="oc2-p"><Pic p={f} />{its.length > 1 && <em>+{its.length - 1}</em>}</div>
      <div className="oc2-t"><small>{d ? d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : 'Order'} · {n} item{n === 1 ? '' : 's'}</small><b>{f.name || 'Your order'}</b><span>{its.length > 1 ? `and ${its.length - 1} more item${its.length > 2 ? 's' : ''}` : f.variant && f.variant !== 'Standard' ? 'Size : ' + f.variant : (o.payment || 'Cash on Delivery')}</span></div>
      <b className="oc2-m">{taka(amt(o.total))}</b></div>
    {st < 4 && <div className="oc2-r" aria-hidden="true">{STEPS.map((_, k) => <i key={k} className={k <= st ? 'on' : ''} />)}</div>}
    <div className="oc2-f">{ret ? <span className={'rtag r-' + ret.status}>↩ Return: {api.returnLabel(ret)}</span> : <span>{HINT[st]}</span>}<em className={done || st === 4 ? '' : 'dk'}>{done || st === 4 ? 'View details' : 'Track order'}<Icon n="chev" /></em></div></div>
})
/* status illustration for the order screen: received, packing, rider on a scooter, delivered, cancelled */
const OrderArt = memo(({ st }) => <div className={'os-art s' + st} aria-hidden="true"><svg viewBox="0 0 160 140" width="160" height="140">
  <circle cx="80" cy="64" r="56" className="os-bg" />
  {st === 0 && <g className="os-fl"><rect x="50" y="24" width="60" height="80" rx="12" fill="#fff" stroke="#ffd2b8" strokeWidth="3" /><rect x="64" y="17" width="32" height="14" rx="7" fill="#f05722" /><path d="M62 50h36M62 64h36M62 78h22" stroke="#ffb48a" strokeWidth="6" strokeLinecap="round" /><circle cx="108" cy="98" r="16" fill="#f05722" /><path d="M100 98l6 6 10-11" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></g>}
  {st === 1 && <g className="os-fl" strokeLinejoin="round"><path d="M80 26l40 18v40L80 104 40 84V44z" fill="#e2541c" /><path d="M80 26l40 18v40L80 104z" fill="#f47a40" /><path d="M80 26l40 18-40 18-40-18z" fill="#ffd2b8" /><path d="M60 35l40 18v14" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="6" /></g>}
  {st === 2 && <><g className="os-sp" stroke="#fbc8aa" strokeWidth="5" strokeLinecap="round"><path d="M10 80h20M18 92h14M8 104h16" /></g>
    <ellipse cx="86" cy="120" rx="44" ry="4.5" fill="#f6d3bf" />
    <g className="os-ride">
      <rect x="38" y="54" width="32" height="28" rx="6" fill="#e2481b" /><rect x="38" y="54" width="32" height="8" rx="4" fill="#ff7a45" /><circle cx="54" cy="71" r="4.5" fill="#fff" fillOpacity=".85" />
      <path d="M44 106c0-11 8-17 18-17h28l9-27h8l-7 28c11 1 19 8 19 16z" fill="#ff9a5c" /><path d="M66 98h26" stroke="#fff" strokeOpacity=".6" strokeWidth="4" strokeLinecap="round" />
      <path d="M103 63l6-18M104 45h10" stroke="#3b2a22" strokeWidth="5" strokeLinecap="round" /><circle cx="111" cy="80" r="4" fill="#ffd36b" />
      <path d="M72 86l17 2 6 13" fill="none" stroke="#2f4a7a" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /><ellipse cx="98" cy="103" rx="6" ry="3.5" fill="#3b2a22" />
      <path d="M66 88c-4-18 0-33 12-35 10-1 15 7 13 19l-5 16z" fill="#f05722" /><path d="M84 62l17-6 6-7" fill="none" stroke="#f05722" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /><circle cx="107" cy="48" r="3.6" fill="#ffcfae" />
      <circle cx="80" cy="40" r="10" fill="#ffcfae" /><path d="M68.5 37a11.5 11.5 0 0 1 23-1.5l.5 2.5H68.5z" fill="#e2481b" /><path d="M83 32.5h8.5a2.6 2.6 0 0 1 0 5.2H83z" fill="#3b2a22" fillOpacity=".85" /><circle cx="84" cy="43" r="1.3" fill="#3b2a22" />
    </g>
    <g className="os-wh"><circle cx="58" cy="108" r="11" fill="#3b2a22" /><circle cx="58" cy="108" r="4.5" fill="#fff" /><circle cx="114" cy="108" r="11" fill="#3b2a22" /><circle cx="114" cy="108" r="4.5" fill="#fff" /></g></>}
  {st === 3 && <g className="os-fl"><path d="M80 34l34 15v34L80 98 46 83V49z" fill="#f47a40" /><path d="M80 34l34 15-34 15-34-15z" fill="#ffd2b8" /><circle cx="108" cy="92" r="20" fill="#2fa86a" stroke="#fff" strokeWidth="4" /><path d="M98 92l7 7 13-14" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></g>}
  {st === 4 && <g><circle cx="80" cy="64" r="30" fill="#fff" stroke="#e5ddd8" strokeWidth="3" /><path d="M68 52l24 24M92 52L68 76" stroke="#b9aca4" strokeWidth="6" strokeLinecap="round" /></g>}
</svg></div>)

// ===================== Stock · share · seller contact · search & filters · returns =====================
const LOW = 5
const stockOf = p => (p?.stock == null || p.stock === '' ? null : Number(p.stock))
const StockTag = ({ p }) => { const s = stockOf(p); return s === 0 ? <span className="stk so">Sold out</span> : s != null && s > 0 && s <= LOW ? <span className="stk">Only {s} left</span> : null }
const shareProduct = async (p, say) => {
  const url = api.productUrl(p); if (!url) return
  const text = `${p.name} · ${taka(p.price)} on Everymarkt`
  if (typeof navigator !== 'undefined' && navigator.share) { try { await navigator.share({ title: p.name, text, url }); return } catch (e) { if (e?.name === 'AbortError') return } }
  copyText(url, say, 'Link copied. Paste it anywhere to share.')
}
// Every order goes through Everymarkt: sellers hand items to our rider, we pack and deliver. No direct seller contact.
const Fulfil = memo(({ shop }) => <div className="ffb" role="note"><span className="ffb-i"><Icon n="truck" /></span><div><b>{shop ? 'Sold by ' + (shop.name || 'a verified seller') + ' · ' : ''}Delivered by Everymarkt</b><small>Order only on Everymarkt. We collect from the seller, pack it with care and deliver to you, with returns protected.</small></div></div>)

// --- search: one normalised index, all words must match (name, brand, tag, category and shop) ---
// typo tolerant engine in src/lib/search.js: "lipstik", "parfume", "t shirt" all find the right products
const norm = fnorm
const toks = q => fwords(q)
const searchIn = (idx, q) => fuzzySearch(idx, q)
// loose match for short labels (category, brand, shop names) in the suggestion box
const nearHas = (s, ts) => { const ws = fwords(s); return ts.every(t => ws.some(w => w.startsWith(t) || (t.length > 3 && fdist(t, w.slice(0, t.length + 1), 1) <= 1))) }
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const Hi = ({ s, ts }) => { if (!ts.length) return s; const parts = String(s).split(new RegExp('(' + ts.map(esc).join('|') + ')', 'ig')); return parts.map((x, i) => i % 2 ? <mark key={i}>{x}</mark> : x) }

// --- filters: work on any product list in the browser ---
const F0 = { min: '', max: '', stock: false, deal: false, rating: 0, brands: [], shops: [] }
const fCount = f => (f.min !== '' || f.max !== '' ? 1 : 0) + (f.stock ? 1 : 0) + (f.deal ? 1 : 0) + (f.rating ? 1 : 0) + f.brands.length + f.shops.length
const applyF = (list, f) => {
  if (!fCount(f)) return list
  const num = v => (v === '' || !Number.isFinite(+v) ? null : +v), mn = num(f.min), mx = num(f.max), bs = new Set(f.brands), ss = new Set(f.shops)
  return list.filter(p => (mn == null || p.price >= mn) && (mx == null || p.price <= mx) && (!f.stock || stockOf(p) !== 0) && (!f.deal || api.dealLive(p)) && (!f.rating || ((+p.reviews || 0) > 0 && +p.rating >= f.rating)) && (!bs.size || bs.has(p.brand || '')) && (!ss.size || ss.has(p.shop_id || 'own')))
}
const NICE = [100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000, 20000, 50000]
const priceRanges = max => {
  let ts = NICE.filter(t => t < max * 0.9); if (!ts.length) return []
  if (ts.length > 3) ts = [ts[Math.floor(ts.length * 0.25)], ts[Math.floor(ts.length * 0.6)], ts[ts.length - 1]].filter((v, i, a) => a.indexOf(v) === i)
  const k = n => n >= 1000 ? n / 1000 + 'k' : n
  return [['Under ৳' + k(ts[0]), 0, ts[0]], ...ts.slice(1).map((t, i) => ['৳' + k(ts[i]) + '–' + k(t), ts[i], t]), ['৳' + k(ts[ts.length - 1]) + '+', ts[ts.length - 1], null]]
}
const shopName = (id, shops) => id ? (shops[id]?.name || 'Marketplace seller') : 'Everymarkt Store'
const useSheet = onClose => useEffect(() => {
  const k = e => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k)
  const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'
  return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev }
}, [onClose])
const Switch = ({ on, set, label, sub }) => <button type="button" role="switch" aria-checked={on} className={'fs-sw' + (on ? ' on' : '')} onClick={() => set(!on)}><span><b>{label}</b>{sub && <small>{sub}</small>}</span><i /></button>

function FilterSheet({ base, shops, f, onApply, onClose }) {
  const [d, setD] = useState(f)
  useSheet(onClose)
  const brands = useMemo(() => [...new Set(base.map(p => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 40), [base])
  const shopOpts = useMemo(() => { const m = new Map(); for (const p of base) { const k = p.shop_id || 'own'; if (!m.has(k)) m.set(k, shopName(p.shop_id, shops)) } return [...m] }, [base, shops])
  const ranges = useMemo(() => priceRanges(base.reduce((m, p) => Math.max(m, +p.price || 0), 0)), [base])
  const n = useMemo(() => applyF(base, d).length, [base, d])
  const tog = (k, v) => setD(x => ({ ...x, [k]: x[k].includes(v) ? x[k].filter(y => y !== v) : [...x[k], v] }))
  const num = k => e => setD(x => ({ ...x, [k]: e.target.value.replace(/[^\d.]/g, '').slice(0, 8) }))
  return <div className="gt-bg" onClick={onClose}><div className="gt fsh" role="dialog" aria-modal="true" aria-label="Filters" onClick={e => e.stopPropagation()}>
    <span className="gt-bar" aria-hidden="true" /><button type="button" className="gt-x" aria-label="Close" onClick={onClose}>✕</button>
    <h3>Filters</h3>
    <section><h5>Price (৳)</h5><div className="fs-pr"><input inputMode="decimal" placeholder="Min" aria-label="Minimum price" value={d.min} onChange={num('min')} /><span>to</span><input inputMode="decimal" placeholder="Max" aria-label="Maximum price" value={d.max} onChange={num('max')} /></div>
      {ranges.length > 0 && <div className="chips wrap">{ranges.map(([l, a, b]) => { const on = d.min === String(a) && d.max === (b == null ? '' : String(b)); return <button type="button" key={l} className={on ? 'on' : ''} onClick={() => setD(x => on ? { ...x, min: '', max: '' } : { ...x, min: String(a), max: b == null ? '' : String(b) })}>{l}</button> })}</div>}</section>
    <section className="fs-tg"><Switch on={d.stock} set={v => setD(x => ({ ...x, stock: v }))} label="In stock only" sub="Hide sold-out items" /><Switch on={d.deal} set={v => setD(x => ({ ...x, deal: v }))} label="On sale" sub="Flash deals right now" /></section>
    <section><h5>Customer rating</h5><div className="chips wrap">{[[4, '★ 4 & up'], [3, '★ 3 & up']].map(([r, l]) => <button type="button" key={r} className={d.rating === r ? 'on' : ''} aria-pressed={d.rating === r} onClick={() => setD(x => ({ ...x, rating: x.rating === r ? 0 : r }))}>{l}</button>)}</div></section>
    {brands.length > 1 && <section><h5>Brand</h5><div className="chips wrap">{brands.map(b => <button type="button" key={b} className={d.brands.includes(b) ? 'on' : ''} aria-pressed={d.brands.includes(b)} onClick={() => tog('brands', b)}>{b}</button>)}</div></section>}
    {shopOpts.length > 1 && <section><h5>Shop</h5><div className="chips wrap">{shopOpts.map(([k, l]) => <button type="button" key={k} className={d.shops.includes(k) ? 'on' : ''} aria-pressed={d.shops.includes(k)} onClick={() => tog('shops', k)}>{l}</button>)}</div></section>}
    <div className="fs-ft"><button type="button" className="btn o" disabled={!fCount(d)} onClick={() => setD(F0)}>Reset</button><button type="button" className="btn" onClick={() => onApply(d)}>Show {n} result{n === 1 ? '' : 's'}</button></div>
  </div></div>
}
// active filters as removable chips
const FChips = ({ f, set, shops }) => {
  if (!fCount(f)) return null
  const rm = p => set({ ...f, ...p })
  return <div className="fchips">
    {(f.min !== '' || f.max !== '') && <button type="button" onClick={() => rm({ min: '', max: '' })}>{f.min !== '' && f.max !== '' ? `৳${f.min}–${f.max}` : f.min !== '' ? `From ৳${f.min}` : `Up to ৳${f.max}`}<i>✕</i></button>}
    {f.stock && <button type="button" onClick={() => rm({ stock: false })}>In stock<i>✕</i></button>}
    {f.deal && <button type="button" onClick={() => rm({ deal: false })}>On sale<i>✕</i></button>}
    {f.rating > 0 && <button type="button" onClick={() => rm({ rating: 0 })}>★ {f.rating}+<i>✕</i></button>}
    {f.brands.map(b => <button type="button" key={'b' + b} onClick={() => rm({ brands: f.brands.filter(x => x !== b) })}>{b}<i>✕</i></button>)}
    {f.shops.map(s => <button type="button" key={'s' + s} onClick={() => rm({ shops: f.shops.filter(x => x !== s) })}>{shopName(s === 'own' ? null : s, shops)}<i>✕</i></button>)}
    <button type="button" className="clr" onClick={() => set(F0)}>Clear all</button></div>
}
const FBtn = ({ n, onClick }) => <button type="button" className={'fbtn' + (n ? ' on' : '')} onClick={onClick} aria-label={n ? `Filters, ${n} active` : 'Filters'}><Icon n="sliders" /><span>Filters</span>{n > 0 && <em>{n}</em>}</button>

// Live suggestions under a search box: products, categories, brands and shops (or recent searches when empty)
const Suggest = memo(({ q, idx, cats, shops, recent, onPick, onClearRecent }) => {
  const dq = useDeferredValue(q)
  const res = useMemo(() => {
    const qt = toks(dq); if (!qt.length) return null
    const all = searchIn(idx, dq), ts = all.hl.length ? all.hl : qt, has = s => nearHas(s, qt)
    return { ts, fixed: all.fixed, total: all.length, prods: all.slice(0, 5), cs: cats.filter(c => has(c.name)).slice(0, 3), brands: (idx?.brands || []).filter(has).slice(0, 3), sh: Object.values(shops).filter(s => s?.name && has(s.name)).slice(0, 3) }
  }, [dq, idx, cats, shops])
  const stop = e => e.preventDefault() // keep the input focused while tapping a suggestion
  if (!res) return recent.length ? <div className="sg" onMouseDown={stop} role="listbox" aria-label="Recent searches"><div className="sg-h"><span>Recent searches</span><button type="button" onClick={onClearRecent}>Clear</button></div><div className="sg-rc">{recent.map(t => <button type="button" key={t} onClick={() => onPick({ k: 'q', v: t })}><Icon n="clock" />{t}</button>)}</div></div> : null
  const empty = !res.prods.length && !res.cs.length && !res.brands.length && !res.sh.length
  return <div className="sg" onMouseDown={stop} role="listbox" aria-label="Suggestions">
    {empty && <p className="sg-no">No matches for “{q.trim()}”. Try another word.</p>}
    {res.fixed && <button type="button" className="sg-fix" onClick={() => onPick({ k: 'q', v: res.fixed })}>Did you mean <b>{res.fixed}</b>?</button>}
    {res.prods.map(p => <button type="button" key={p.id} className="sg-p" onClick={() => onPick({ k: 'p', v: p })}><Pic p={p} /><span><b><Hi s={p.name} ts={res.ts} /></b><small>{[p.brand, shopName(p.shop_id, shops)].filter(Boolean).join(' · ')}</small></span><em>{taka(p.price)}</em></button>)}
    {(res.cs.length > 0 || res.brands.length > 0 || res.sh.length > 0) && <div className="sg-t">
      {res.cs.map(c => <button type="button" key={'c' + c.id} onClick={() => onPick({ k: 'c', v: c })}><i>Category</i><Hi s={c.name} ts={res.ts} /></button>)}
      {res.brands.map(b => <button type="button" key={'b' + b} onClick={() => onPick({ k: 'b', v: b })}><i>Brand</i><Hi s={b} ts={res.ts} /></button>)}
      {res.sh.map(s => <button type="button" key={'s' + s.id} onClick={() => onPick({ k: 's', v: s })}><i>Shop</i><Hi s={s.name} ts={res.ts} /></button>)}</div>}
    {res.total > 0 && <button type="button" className="sg-all" onClick={() => onPick({ k: 'q', v: q.trim() })}>See all {res.total} result{res.total === 1 ? '' : 's'} · filter &amp; sort <Icon n="chev" /></button>}
  </div>
})

function SearchScreen({ q0 = '', f0 = F0, idx, prods, cats, shops, loading, back, gp, go, recent, addRecent, clearRecent, seen = NONE }) {
  const [q, setQ] = useState(q0), [f, setF] = useState(f0), [sort, setSort] = useState('rel'), [sheet, setSheet] = useState(false), [foc, setFoc] = useState(false), inp = useRef(null)
  const dq = useDeferredValue(q)
  useEffect(() => { if (!q0 && !fCount(f0)) inp.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => (dq.trim() ? searchIn(idx, dq) : prods), [idx, dq, prods])
  const list = useMemo(() => { const r = applyF(base, f); return sort === 'rel' ? (dq.trim() ? r : [...r].sort(SORTS.pop[1])) : [...r].sort(SORTS[sort][1]) }, [base, f, sort, dq])
  const submit = e => { e.preventDefault(); if (q.trim()) addRecent(q); inp.current?.blur() }
  const pick = ({ k, v }) => {
    if (k === 'q') { setQ(v); addRecent(v); inp.current?.blur() }
    else if (k === 'p') { addRecent(q); gp.open(v) }
    else if (k === 'c') go('category', { c: v })
    else if (k === 'b') { setQ(''); setF(x => ({ ...x, brands: [v] })); inp.current?.blur() }
    else if (k === 's') go('shop', { shop: v })
  }
  const closeSheet = useCallback(() => setSheet(false), [])
  return <><Hdr title="Search" back={back} /><div className="scr srch">
    <div className="sbox"><form className="search" onSubmit={submit} role="search"><Icon n="search" /><input ref={inp} type="search" enterKeyHint="search" placeholder="Search products, brands, shops" aria-label="Search" value={q} onChange={e => setQ(e.target.value)} onFocus={() => setFoc(true)} onBlur={() => setTimeout(() => setFoc(false), 120)} />{q && <button type="button" className="sx" aria-label="Clear search" onMouseDown={e => e.preventDefault()} onClick={() => { setQ(''); inp.current?.focus() }}>✕</button>}</form>
      {foc && <Suggest q={q} idx={idx} cats={cats} shops={shops} recent={recent} onPick={pick} onClearRecent={clearRecent} />}</div>
    <div className="tools ftools"><FBtn n={fCount(f)} onClick={() => setSheet(true)} /><select className="inp sort" aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}><option value="rel">{dq.trim() ? 'Best match' : 'Popular'}</option>{Object.entries(SORTS).filter(([k]) => k !== 'pop').map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></div>
    <FChips f={f} set={setF} shops={shops} />
    <p className="rcount">{loading ? 'Loading…' : <><b>{list.length}</b> result{list.length === 1 ? '' : 's'}{dq.trim() && <> for “{dq.trim()}”</>}</>}</p>
    {dq.trim() && base.fixed && <p className="sfix">Showing results for <b>{base.fixed}</b>. <button type="button" onClick={() => setQ(base.fixed)}>Search that instead</button></p>}
    {dq.trim() && base.loose && <p className="sfix">No product matches every word, so these match most of them.</p>}
    {!dq.trim() && !fCount(f) && seen.length > 0 && <Rail title="Recently viewed" list={seen} {...gp} />}
    {!loading && !list.length ? <div className="emp"><div className="emp-i"><Icon n="search" /></div><h3>Nothing found</h3><p>{fCount(f) ? 'Try removing a filter or two.' : 'Check the spelling or try a shorter word.'}</p>{fCount(f) > 0 && <button className="btn" onClick={() => setF(F0)}>Clear filters</button>}</div> : <Grid list={list} loading={loading} {...gp} />}
    {sheet && <FilterSheet base={base} shops={shops} f={f} onApply={v => { setF(v); setSheet(false) }} onClose={closeSheet} />}
  </div></>
}

// --- live delivery: rider on the map (Everymarkt zone) or courier tracking (outside 4 km) ---
const LiveTrack = ({ o, st }) => {
  const courier = modeOf(o) === 'courier', ad = o.address || {}, home = okLL(ad.lat, ad.lng)
  const r = usePoll(() => api.myRiderLocation(o.id), 8000, !courier && st === 2 && /^[0-9a-f-]{36}$/i.test(String(o.id)), [o.id])
  if (st >= 3 || st === 4) return null
  if (courier) {
    const url = safeUrl(o.courier_url)
    return <section className="tk-card tk-cr"><header><h5>Courier delivery</h5><span className="tk-pill">{o.courier_name || 'Partner courier'}</span></header>
      <div className="tk-row"><span className="tk-ic">📦</span><div>{o.courier_tracking
        ? <><small>Tracking ID</small><b className="tk-tid">{o.courier_tracking}</b><p>Your parcel is with {o.courier_name || 'our courier partner'}. They will call you before delivery.</p></>
        : <><small>{ZONE[orderZone(o)]?.name || 'Courier delivery'} · {ZONE[orderZone(o)]?.eta || '1–4 days'}</small><b>Pathao or a partner courier delivers this order</b><p>Everymarkt packs it and hands it to the courier. Your tracking ID appears here, and you get a notification.</p></>}</div></div>
      {url && <a className="btn tk-go" href={url} target="_blank" rel="noopener noreferrer">Track with {o.courier_name || 'courier'} →</a>}</section>
  }
  if (st !== 2) return null
  const rl = r && okLL(r.lat, r.lng) ? r : null, km = rl && home ? havKm(+rl.lat, +rl.lng, +ad.lat, +ad.lng) : null, eta = etaMin(km)
  const markers = [rl && { id: 'rider', kind: 'rider', lat: rl.lat, lng: rl.lng, label: (rl.name || 'Your rider') + ' · ' + seenAgo(rl.seen) }, home && { id: 'home', kind: 'home', lat: ad.lat, lng: ad.lng, label: 'You' }].filter(Boolean)
  return <section className="tk-card tk-live"><header><h5>Live delivery</h5>{rl && <span className="tk-pill">{km != null ? (km < 0.15 ? 'Arriving now' : `${kmTxt(km)} · about ${eta} min`) : 'On the way'}</span>}</header>
    {markers.length > 0 ? <LiveMap markers={markers} follow="rider" height={230} lazy={lowData()} chip={rl ? { text: (rl.name || 'Rider') + ' · ' + seenAgo(rl.seen), old: !fresh(rl.seen, 2) } : { text: 'Waiting for the rider\'s location…', old: true }} />
      : <p className="tk-wait">Your rider is on the way. The live map appears as soon as their location comes in.</p>}
    {!home && <p className="tk-wait">Tip: pin your location in Addresses next time, so the rider finds you faster.</p>}</section>
}
const lowData = () => { try { const c = navigator.connection; return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) } catch { return false } }

// --- delivery code from the Everymarkt Rider system (only for the signed-in customer's own order) ---
const DeliveryCode = ({ o, st }) => {
  const [d, setD] = useState(null)
  const live = st < 3 && st !== 4 && api.supabase && /^[0-9a-f-]{36}$/i.test(String(o.id))
  useEffect(() => {
    if (!live) return
    let on = true
    const pull = () => (document.hidden || navigator.onLine === false) ? null : api.supabase.rpc('my_delivery', { p_order: String(o.id) }).then(({ data, error }) => { if (on && !error) setD(data || null) }, () => {})
    pull(); const t = setInterval(pull, 20000)
    return () => { on = false; clearInterval(t) }
  }, [live, o.id])
  if (!live || !d?.code) return null
  return <section className="tk-card tk-dc"><header><h5>Delivery code</h5>{d.rider && <span className="tk-pill">Rider {d.rider}</span>}</header>
    <div className="tk-code"><div><small>Give this to the rider</small><b>{d.code}</b></div>{telHref(d.rider_phone) && <a href={telHref(d.rider_phone)}><Icon n="call" />Call rider</a>}</div>
    <p className="h">Share it only after you have your parcel in hand{o.payment_status !== 'paid' ? ' and paid the rider' : ''}. Everymarkt staff will never ask for it on the phone.</p></section>
}

// --- returns & refunds ---
const RHINT = { requested: 'We review requests within 1–2 working days.', approved: 'Keep the item(s) in their packaging. Our rider will collect them and call you first.', received: 'We received the item(s) and are checking them.' }
const ReturnCard = ({ o, st, ret, onStart }) => {
  if (ret) {
    const k = api.returnStep(ret), rej = ret.status === 'rejected', done = ret.status === 'completed', n = (ret.items || []).reduce((a, i) => a + (+i.qty || 1), 0)
    const hint = done ? (ret.kind === 'replace' ? 'Your replacement is on its way.' : `${taka(ret.refund_amount ?? ret.amount)} refunded${ret.refund_to ? ' to ' + ret.refund_to : ''}.`) : rej ? '' : RHINT[ret.status]
    return <section className={'tk-card rtn' + (rej ? ' rej' : done ? ' fin' : '')}><header><h5>Return request</h5><span className={'tk-chip ' + (rej ? 'no' : done ? 'ok' : 'wait')}>{api.returnLabel(ret)}</span></header>
      {!rej && <div className="rtn-st">{api.RETURN_STEPS.map((l, i) => <div key={l} className={i <= k ? 'on' : ''}><i>{i < k || done ? '✓' : i + 1}</i><small>{i === 3 ? (ret.kind === 'replace' ? 'Replaced' : 'Refunded') : l}</small></div>)}</div>}
      <div className="tk-row"><span className="tk-ic"><Icon n="ret" /></span><div><small>{ret.kind === 'replace' ? 'Replacement' : 'Refund'} · {n} item{n === 1 ? '' : 's'} · {new Date(ret.created_at).toLocaleDateString([], { dateStyle: 'medium' })}</small><b>{ret.reason}</b>{ret.details && <p>{ret.details}</p>}<em>{(ret.items || []).map(i => i.name + (i.qty > 1 ? ' ×' + i.qty : '')).join(', ')}</em></div></div>
      {ret.admin_note && <div className="rtn-note"><b>Everymarkt:</b> {ret.admin_note}</div>}
      {hint && <p className="rtn-hint">{hint}</p>}
      {rej && api.canReturn(o) && <button className="btn o" onClick={onStart}>Request again</button>}
    </section>
  }
  if (st !== 3) return null
  if (!api.canReturn(o)) return api.supabase && /^[0-9a-f-]{36}$/i.test(String(o.id)) ? <p className="rtn-closed">The {api.RETURN_DAYS}-day return window for this order has closed.</p> : null
  return <section className="tk-card rtn cta"><div className="rtn-cta"><span className="tk-ic"><Icon n="ret" /></span><div><b>Something not right?</b><small>Request a return or refund · {api.returnDaysLeft(o)} day{api.returnDaysLeft(o) === 1 ? '' : 's'} left</small></div></div><button className="btn o" onClick={onStart}>Request return / refund</button></section>
}
const BDPHONE = /^(?:\+?88)?01[3-9]\d{8}$/
function ReturnScreen({ o, user, back, say, onDone }) {
  const its = o.items || []
  const [sel, setSel] = useState(() => (its.length === 1 ? { 0: its[0].qty || 1 } : {}))
  const [reason, setReason] = useState(''), [kind, setKind] = useState('refund'), [details, setDetails] = useState(''), [busy, setBusy] = useState(false)
  const [to, setTo] = useState(() => o.bkash_sender || o.address?.phone || user?.mobile || '')
  const picked = Object.keys(sel), amount = picked.reduce((a, i) => a + (+its[i].price || 0) * sel[i], 0), needWhy = reason === 'Other' || reason === 'Not as described' || reason === 'Damaged or broken'
  const toggle = i => setSel(s => { const n = { ...s }; if (n[i]) delete n[i]; else n[i] = its[i].qty || 1; return n })
  const step = (i, d) => setSel(s => ({ ...s, [i]: Math.max(1, Math.min(its[i].qty || 1, s[i] + d)) }))
  const submit = async () => {
    if (!picked.length) return say('Choose the item(s) you want to return')
    if (!reason) return say('Tell us what happened')
    if (needWhy && details.trim().length < 10) return say('Add a few words about the problem (at least 10 characters)', 3000)
    if (kind === 'refund' && !BDPHONE.test(to.replace(/[\s-]/g, ''))) return say('Enter the bKash / Nagad number for your refund (01XXXXXXXXX)', 3200)
    setBusy(true)
    try { onDone(await api.requestReturn({ order: o, items: picked.map(i => ({ id: its[i].id, variant: its[i].variant, qty: sel[i] })), kind, reason, details, refundTo: kind === 'refund' ? to.replace(/[\s-]/g, '') : '' })) }
    catch (e) { say(e?.message || 'Could not send your request.', 3500); setBusy(false) }
  }
  return <><Hdr title="Return or refund" back={back} /><div className="scr narrow rtf">
    <div className="rtf-hero"><span><Icon n="ret" /></span><div><b>Order #{o.order_no}</b><small>{api.returnDaysLeft(o)} day{api.returnDaysLeft(o) === 1 ? '' : 's'} left to request · free pick-up</small></div></div>
    <h5 className="rtf-t">1. Which items?</h5>
    <div className="rtf-its">{its.map((i, k) => { const on = !!sel[k]; return <div key={i.key || k} className={'rti' + (on ? ' on' : '')}>
      <button type="button" className="rti-m" role="checkbox" aria-checked={on} onClick={() => toggle(k)}><i className="rti-c">{on ? '✓' : ''}</i><Pic p={i} /><span><b>{i.name}</b><small>{i.variant && i.variant !== 'Standard' ? i.variant + ' · ' : ''}{taka(i.price)} × {i.qty}</small></span></button>
      {on && (i.qty || 1) > 1 && <div className="qty rti-q"><button type="button" aria-label="Fewer" onClick={() => step(k, -1)}>−</button><span>{sel[k]}</span><button type="button" aria-label="More" onClick={() => step(k, 1)}>+</button></div>}</div> })}</div>
    <h5 className="rtf-t">2. What happened?</h5>
    <div className="chips wrap">{api.RETURN_REASONS.map(r => <button type="button" key={r} className={reason === r ? 'on' : ''} aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}</div>
    <label className="lbl">{needWhy ? 'Describe the problem' : 'Anything else? (optional)'}<textarea className="inp" rows="3" maxLength={600} placeholder={reason === 'Damaged or broken' ? 'What is damaged? Was the box damaged too?' : 'Tell us more so we can help faster'} value={details} onChange={e => setDetails(e.target.value)} /></label>
    <h5 className="rtf-t">3. What would you like?</h5>
    <div className="rtf-k">{[['refund', 'Refund my money', 'Sent to your bKash / Nagad', 'card'], ['replace', 'Replacement', 'Same item, sent again', 'box']].map(([k, l, d, ic]) => <button type="button" key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}><span><Icon n={ic} /></span><b>{l}</b><small>{d}</small></button>)}</div>
    {kind === 'refund' && <label className="lbl">bKash / Nagad number for the refund<input className="inp" type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" value={to} onChange={e => setTo(e.target.value)} /></label>}
    <div className="rtf-sum"><span>{kind === 'refund' ? 'Estimated refund' : 'Items to replace'}</span><b>{kind === 'refund' ? taka(amount) : picked.reduce((a, i) => a + sel[i], 0) + ' item(s)'}</b></div>
    <div className="note">📦 Keep the item(s) and packaging. If we approve, our rider collects them from your address. Delivery charges are not refunded.</div>
  </div>
  <div className="buybar one"><button className="btn" disabled={busy} onClick={submit}>{busy ? <i className="spin" /> : 'Send request'}</button></div></>
}

const PRow = ({ ic, l, sub, v, n, onClick, href, danger }) => {
  const inner = <><span className="pr-i"><Icon n={ic} /></span><span className="pr-l">{l}{sub && <small>{sub}</small>}</span>{n > 0 && <em className="pr-n">{n > 99 ? '99+' : n}</em>}{v != null && v !== '' && <span className="pr-v">{v}</span>}{(onClick || href) && !danger && <span className="pr-c"><Icon n="chev" /></span>}</>
  const cls = 'pr' + (danger ? ' bad' : '') + (onClick || href ? '' : ' ro')
  return href ? <a className={cls} href={href}>{inner}</a> : onClick ? <button type="button" className={cls} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>
}
const APP_V = '5.0'
const Profile = memo(({ user, admin, wishCount, place, tab, go, onLogout, authed, onLogin, unread, onBell, active, fee, orderN, followN, pay, setPay, recentN, onClearRecent, onShops, onSaveMe, say }) => {
  const [lite, setLite] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('lite'))
  const [ed, setEd] = useState(null), [busy, setBusy] = useState(false)
  const toggleLite = () => { const v = !lite; setLite(v); document.documentElement.classList.toggle('lite', v); try { localStorage.setItem('pk_lite', JSON.stringify(v)) } catch { /* storage unavailable */ } say(v ? 'Data saver on' : 'Data saver off') }
  const name = authed ? String(user?.name || 'Everymarkt shopper').trim() : 'Guest'
  const sub = authed ? user?.email || user?.mobile || user?.phone || '' : 'Log in or create an account'
  const promo = !authed ? ['Join Everymarkt', 'Log in to order, track your deliveries and keep your wishlist on every device.', 'Log in', onLogin, null]
    : admin ? ['Store admin', 'Manage categories and products, and keep the store up to date.', 'Manage', () => go('manage'), null]
      : ['Sell on Everymarkt', 'Open your shop, list products and reach customers across Chattogram.', 'Start', null, '/merchant']
  const PBtn = promo[4] ? 'a' : 'button'
  const save = async e => {
    e.preventDefault()
    const n = ed.name.trim(), ph = ed.phone.replace(/[\s-]/g, '')
    if (n.length < 2) return say('Enter your name')
    if (ph && !/^(\+?88)?01[3-9]\d{8}$/.test(ph)) return say('Enter a valid mobile number, like 01712345678', 2600)
    setBusy(true)
    try { await onSaveMe({ name: n, phone: ph }); setEd(null); say('Profile saved') } catch (x) { say(x?.message || 'Could not save. Try again.', 2600) }
    setBusy(false)
  }
  const share = async () => {
    const url = location.origin + '/', text = 'Shop from trusted local sellers on Everymarkt'
    try { if (navigator.share) { await navigator.share({ title: 'Everymarkt', text, url }); return } } catch (x) { if (x?.name === 'AbortError') return }
    copyText(url, say, 'Link copied. Send it to a friend.')
  }
  const update = async () => {
    say('Getting the latest version…', 1500)
    try { const r = await navigator.serviceWorker?.getRegistrations?.(); await Promise.all((r || []).map(x => x.update())) } catch { /* no service worker */ }
    setTimeout(() => location.reload(), 400)
  }
  const stats = [['Orders', orderN, () => tab('orders')], ['Wishlist', wishCount, () => go('wishlist')], ['Following', followN, onShops]]
  return <div className="scr narrow pf2">
    <div className="pf2-h"><button type="button" className="ib" aria-label="Back to home" onClick={() => tab('home')}><Icon n="back" /></button><h2>Profile</h2><button type="button" className="ib" aria-label="Search" onClick={() => go('search', { q: '' })}><Icon n="search" /></button></div>
    <div className="pf2-card">
      {authed ? <div className="pf2-me"><span className="pf2-av" aria-hidden="true">{name.charAt(0).toUpperCase()}</span><span className="pf2-id"><b>{name}{admin && <em>Admin</em>}</b>{sub && <small>{sub}</small>}</span>
        {!ed && <button type="button" className="pf2-ed" onClick={() => setEd({ name: user?.name || '', phone: user?.mobile || (/^\+?\d[\d\s-]+$/.test(user?.phone || '') ? user.phone : '') })}>Edit</button>}</div>
        : <button type="button" className="pf2-me" onClick={onLogin}><span className="pf2-av" aria-hidden="true">G</span><span className="pf2-id"><b>Guest</b><small>{sub}</small></span><span className="pr-c"><Icon n="chev" /></span></button>}
      {ed && <form className="pf2-form" onSubmit={save}>
        <label><span>Full name</span><input value={ed.name} onChange={e => setEd(x => ({ ...x, name: e.target.value }))} maxLength={80} autoComplete="name" required /></label>
        <label><span>Mobile number <small>(for delivery calls)</small></span><input type="tel" inputMode="numeric" value={ed.phone} onChange={e => setEd(x => ({ ...x, phone: e.target.value }))} placeholder="01XXXXXXXXX" maxLength={16} autoComplete="tel" /></label>
        <div className="pf2-fa"><button type="button" className="pf2-b2" onClick={() => setEd(null)}>Cancel</button><button className="pf2-b1" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>}
      {authed && !ed && <div className="pf2-stats">{stats.map(([l, v, fn]) => <button key={l} type="button" onClick={fn}><b>{v || 0}</b><small>{l}</small></button>)}</div>}
    </div>
    <div className="pf2-pro"><span className="pf2-st" aria-hidden="true"><Icon n="spark" /></span><div><b>{promo[0]}</b><p>{promo[1]}</p></div>
      <PBtn className="pf2-go" {...(promo[4] ? { href: promo[4] } : { type: 'button', onClick: promo[3] })}>{promo[2]}<Icon n="chev" /></PBtn></div>
    <p className="pf2-cap">My shopping</p>
    <div className="pf2-g">
      <PRow ic="receipt" l="My orders" sub={active ? `${active} on the way or being packed` : 'Track and reorder'} n={active} onClick={() => tab('orders')} />
      <PRow ic="heart" l="Wishlist" v={wishCount || ''} onClick={() => go('wishlist')} />
      <PRow ic="bell" l="Notifications" n={unread} onClick={onBell} />
      <PRow ic="ret" l="Returns & refunds" sub={`Within ${api.RETURN_DAYS} days of delivery`} onClick={() => tab('orders')} />
      <PRow ic="store" l="Shops I follow" v={followN || ''} onClick={onShops} />
    </div>
    <p className="pf2-cap">Delivery &amp; payment</p>
    <div className="pf2-g">
      <PRow ic="pin" l="Delivery address" sub={place || 'Pin your location for the exact charge'} v={`from ৳${fee}`} onClick={() => go('address')} />
      <div className="pr pf2-pay"><span className="pr-i"><Icon n="wallet" /></span><span className="pr-l">Preferred payment<small>Selected for you at checkout</small></span>
        <div className="pf2-seg" role="radiogroup" aria-label="Preferred payment">{PAYS.map(([k], i) => <button key={k} type="button" role="radio" aria-checked={pay === i} className={pay === i ? 'on' : ''} onClick={() => { setPay(i); say(k + ' selected') }}>{k === 'Debit/Credit Card' ? 'Card' : k === 'Cash on Delivery' ? 'Cash' : k}</button>)}</div></div>
    </div>
    <p className="pf2-cap">App settings</p>
    <div className="pf2-g">
      <div className="pr"><span className="pr-i"><Icon n="bolt" /></span><span className="pr-l">Data saver<small>Fewer animations, faster on slow internet</small></span>
        <button type="button" role="switch" aria-checked={lite} aria-label="Data saver" className={'pf2-sw' + (lite ? ' on' : '')} onClick={toggleLite}><i /></button></div>
      <PRow ic="clock" l="Clear search history" sub={recentN ? `${recentN} recent search${recentN === 1 ? '' : 'es'}` : 'Nothing saved'} onClick={recentN ? () => { onClearRecent(); say('Search history cleared') } : undefined} />
      <PRow ic="share" l="Share Everymarkt" sub="Invite friends and family" onClick={share} />
      <PRow ic="info" l="App version" sub="Tap to get the latest version" v={'Everymarkt ' + APP_V} onClick={update} />
    </div>
    <p className="pf2-cap">Work with us</p>
    <div className="pf2-g">
      {promo[4] !== '/merchant' && <PRow ic="store" l="Sell on Everymarkt" sub="Open your own shop" href="/merchant" />}
      <PRow ic="bike" l="Deliver with Everymarkt" sub="Earn as a rider in Chattogram" href="/rider" />
      {admin && promo[0] !== 'Store admin' && <PRow ic="grid" l="Manage store" onClick={() => go('manage')} />}
    </div>
    <div className="pf2-trust"><span><Icon n="shield" />Verified shops only</span><span><Icon n="card" />Cash on delivery</span><span><Icon n="ret" />{api.RETURN_DAYS}-day returns</span></div>
    {authed && <div className="pf2-g"><PRow ic="logout" l="Log out" onClick={onLogout} danger /></div>}
  </div>
})

// ---------- Welcome (shown once per device, on the very first visit) ----------
// Illustrated haat poster, a moving row of categories, three reasons to shop and clear buttons.
// No product pictures, no network: everything is SVG + CSS. Not shown for shared product links or login redirects.
const HaatArt = () => <svg className="w2-svg" viewBox="0 0 360 300" role="img" aria-label="A busy local market with stalls for clothes, gadgets and gifts, a rickshaw, shoppers and an Everymarkt rider">
  <defs>
    <linearGradient id="w2g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbe0d2" /><stop offset="1" stopColor="#f6cdb9" /></linearGradient>
  </defs>
  {/* city haze, trees */}
  <g fill="#f5d2c2" opacity=".9"><rect x="196" y="18" width="34" height="96" rx="4" /><rect x="234" y="40" width="26" height="74" rx="4" /><rect x="264" y="8" width="40" height="106" rx="5" /><rect x="40" y="46" width="30" height="66" rx="4" /></g>
  <g fill="#f3c6b3" opacity=".9"><circle cx="18" cy="96" r="22" /><circle cx="44" cy="86" r="18" /><circle cx="330" cy="88" r="24" /><circle cx="306" cy="98" r="16" /><circle cx="150" cy="84" r="16" /></g>
  <path d="M-10 150 Q80 118 180 126 T370 140 V300 H-10Z" fill="url(#w2g)" />
  {/* back stall */}
  <g className="w2-sw" opacity=".85"><path d="M122 86 L170 66 L218 86Z" fill="#f2a98c" /><rect x="122" y="86" width="96" height="8" rx="2" fill="#e8906f" /><path d="M130 94v40M210 94v40" stroke="#c9775c" strokeWidth="2.5" /><rect x="126" y="118" width="88" height="16" rx="3" fill="#eaa085" /><g fill="#fff4ea" stroke="#c9775c" strokeWidth="1.5"><rect x="136" y="100" width="20" height="14" rx="2" /><rect x="162" y="102" width="8" height="12" rx="1.5" /><rect x="176" y="100" width="12" height="14" rx="2" /><rect x="194" y="104" width="12" height="10" rx="5" /></g></g>
  {/* left stall: bangles and jewellery */}
  <g className="w2-sw">
    <path d="M2 126 L64 98 L130 126Z" fill="#d9603f" /><path d="M2 126 L64 98 L64 126Z" fill="#c9472f" opacity=".55" />
    <path d="M2 126h128v10H2z" fill="#c9472f" /><g fill="#c9472f">{[8, 24, 40, 56, 72, 88, 104, 120].map(x => <circle key={x} cx={x} cy="137" r="7" />)}</g>
    <path d="M10 140v86M122 140v86" stroke="#8a3a26" strokeWidth="3" strokeLinecap="round" />
    <circle cx="66" cy="160" r="9" fill="#7a4330" /><path d="M58 158a9 9 0 0 1 17-3c-2-6-14-8-17 3z" fill="#2b170f" /><path d="M52 186c0-12 6-18 14-18s14 6 14 18z" fill="#f3a07f" />
    <rect x="0" y="184" width="132" height="10" rx="3" fill="#e8734f" /><path d="M4 194h124v40H4z" fill="#d8553a" /><path d="M4 194h124v6H4z" fill="#c9472f" opacity=".6" />
    <g fill="none" strokeWidth="2.6">{[[18, '#ffd36b'], [28, '#2fa86a'], [38, '#7b5cd6'], [48, '#ffd36b'], [92, '#f05722'], [102, '#2fa86a'], [112, '#ffd36b']].map(([x, c]) => <ellipse key={x} cx={x} cy="183" rx="5" ry="3" stroke={c} />)}</g>
    <rect x="58" y="178" width="22" height="6" rx="2" fill="#fff4ea" />
  </g>
  {/* right stall: sarees and panjabis, Everymarkt sign */}
  <g className="w2-sw d2">
    <path d="M214 112 L284 82 L358 112Z" fill="#f08a5d" /><path d="M214 112h144v10H214z" fill="#e2683f" /><g fill="#e2683f">{[220, 236, 252, 268, 284, 300, 316, 332, 348].map(x => <circle key={x} cx={x} cy="123" r="7" />)}</g>
    <rect x="250" y="88" width="68" height="18" rx="4" fill="#fff" /><circle cx="261" cy="97" r="5" fill="#f05722" /><text x="270" y="101.5" fontSize="10" fontWeight="800" fill="#f05722" fontFamily="system-ui,sans-serif">Every</text><text x="298" y="101.5" fontSize="10" fontWeight="800" fill="#2b170f" fontFamily="system-ui,sans-serif">markt</text>
    <path d="M222 126v104M350 126v104" stroke="#8a3a26" strokeWidth="3" strokeLinecap="round" /><path d="M222 146h128" stroke="#6a331b" strokeWidth="3" strokeLinecap="round" />
    <path d="M232 146l-6 66h26l-4-66z" fill="#c9472f" /><path d="M232 146l4 66" stroke="#ffd36b" strokeWidth="3" />
    <path d="M258 146l-5 58h24l-3-58z" fill="#2f8f6f" /><path d="M254 196h22" stroke="#ffd36b" strokeWidth="3" />
    <path d="M286 146l-8 14 4 2v44h20v-44l4-2-8-14z" fill="#fff4ea" /><path d="M292 150v18" stroke="#e8b89f" strokeWidth="2" />
    <path d="M316 146l-6 62h26l-4-62z" fill="#b8336a" /><path d="M312 200h22" stroke="#ffd36b" strokeWidth="3" />
    <path d="M339 146l-3 50h12l-3-50z" fill="#f5b041" />
  </g>
  {/* rickshaw */}
  <g className="w2-rk">
    <path d="M150 168a26 26 0 0 1 50 0z" fill="#2f8f6f" /><path d="M156 166a20 20 0 0 1 38 0" fill="none" stroke="#f5b041" strokeWidth="3" /><path d="M162 166a14 14 0 0 1 26 0" fill="none" stroke="#e2483b" strokeWidth="3" />
    <path d="M152 168h46l-4 18h-38z" fill="#c9472f" /><path d="M196 178l26 4" stroke="#6a331b" strokeWidth="3" strokeLinecap="round" />
    <circle cx="160" cy="198" r="13" fill="none" stroke="#6a331b" strokeWidth="3" /><circle cx="190" cy="198" r="13" fill="none" stroke="#6a331b" strokeWidth="3" /><circle cx="226" cy="204" r="9" fill="none" stroke="#6a331b" strokeWidth="3" />
    <path d="M160 185v26M147 198h26M190 185v26M177 198h26" stroke="#6a331b" strokeWidth="1.2" opacity=".6" />
    <circle cx="219" cy="150" r="7" fill="#7a4330" /><path d="M213 160l4 20 10 12M217 170l8 10" stroke="#3a2a22" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" /><path d="M211 158h14l-2 16h-10z" fill="#fff4ea" />
  </g>
  {/* shopper in salwar kameez with dupatta */}
  <g className="w2-wk">
    <circle cx="112" cy="214" r="9" fill="#a8664a" /><path d="M104 212a9 9 0 0 1 17-2l1 8c-2-8-12-10-18-6z" fill="#2b170f" />
    <path d="M100 228c2-6 7-8 12-8s10 2 12 8l4 34h-32z" fill="#e86a4a" /><path d="M98 226c8 6 20 6 28-2l2 14c-10 6-22 6-32 0z" fill="#ffd36b" opacity=".95" />
    <path d="M104 262l-2 30M118 262l2 30" stroke="#5a3a6a" strokeWidth="6" strokeLinecap="round" />
    <rect x="124" y="242" width="16" height="18" rx="3" fill="#f05722" /><path d="M128 242a4 4 0 0 1 8 0" fill="none" stroke="#c2410c" strokeWidth="2" /><circle cx="132" cy="251" r="3" fill="#fff" />
  </g>
  {/* second shopper: man in a panjabi carrying a gadget box */}
  <g className="w2-wk d2">
    <circle cx="68" cy="234" r="8" fill="#7a4330" /><path d="M60 232a8 8 0 0 1 16-1c-2-3-12-4-16 1z" fill="#2b170f" /><path d="M63 240c2 2 8 2 10 0" stroke="#2b170f" strokeWidth="2" fill="none" />
    <path d="M57 250c2-5 6-7 11-7s9 2 11 7l2 32H55z" fill="#2f6f8f" /><path d="M68 244v14" stroke="#cfe6f0" strokeWidth="1.6" />
    <path d="M61 282l-1 14M75 282l1 14" stroke="#e9dccf" strokeWidth="5" strokeLinecap="round" />
    <rect x="38" y="252" width="18" height="14" rx="2" fill="#f5b041" /><path d="M38 257h18M47 252v14" stroke="#c98a1c" strokeWidth="1.4" />
  </g>
  {/* Everymarkt rider on a scooter */}
  <g className="w2-rd">
    <path d="M232 268c0-8 6-12 13-12h20l6-18h6l-5 19c8 1 13 6 13 11z" fill="#ff9a5c" />
    <rect x="234" y="232" width="22" height="20" rx="4" fill="#f05722" /><circle cx="245" cy="242" r="4" fill="#fff" />
    <path d="M256 250c-3-12 0-22 8-23 7-1 10 5 9 13l-3 11z" fill="#c9472f" /><path d="M268 236l11-4 4-5" fill="none" stroke="#c9472f" strokeWidth="5" strokeLinecap="round" />
    <circle cx="265" cy="220" r="7" fill="#ffcfae" /><path d="M257 221a8 8 0 0 1 16-1v2h-16z" fill="#f05722" />
    <path d="M276 240l4-12M278 228h7" stroke="#3b2a22" strokeWidth="3.5" strokeLinecap="round" />
    <circle cx="244" cy="272" r="8" fill="#3b2a22" /><circle cx="244" cy="272" r="3" fill="#fff" /><circle cx="284" cy="272" r="8" fill="#3b2a22" /><circle cx="284" cy="272" r="3" fill="#fff" />
    <path className="w2-sp" d="M206 254h16M212 264h12" stroke="#f2b496" strokeWidth="3.5" strokeLinecap="round" />
  </g>
  {/* paper planes with dashed trails */}
  <g className="w2-pl"><path d="M14 66c20-18 44-22 64-8" fill="none" stroke="#2b170f" strokeWidth="1.4" strokeDasharray="4 5" /><path d="M78 52l16 4-12 10-1-6z" fill="#fff" stroke="#2b170f" strokeWidth="1.4" strokeLinejoin="round" /></g>
  <g className="w2-pl d2"><path d="M300 170c18 6 30 22 26 40" fill="none" stroke="#2b170f" strokeWidth="1.4" strokeDasharray="4 5" /><path d="M316 160l18-2-8 14-3-6z" fill="#fff" stroke="#2b170f" strokeWidth="1.4" strokeLinejoin="round" /></g>
</svg>
const WX_CATS = [['clothes', 'Fashion'], ['phone', 'Mobiles'], ['electronics', 'Electronics'], ['home', 'Home & living'], ['grocery', 'Groceries'], ['shoes', 'Shoes'], ['toys', 'Kids & toys'], ['beauty', 'Beauty & care'], ['sports', 'Sports'], ['books', 'Books'], ['watch', 'Watches'], ['kitchen', 'Kitchen']]
const WX_FEAT = [['truck', 'Fast delivery', 'From ৳40 in Chattogram'], ['shield', 'Verified shops', 'Every seller is checked'], ['wallet', 'Pay your way', 'Cash, bKash or Nagad']]
const wxHello = () => { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
// The welcome screen shows only once per device: it is marked as seen the moment it appears, so a refresh,
// a reload or reopening the app later goes straight to the store. Saved in localStorage (stays after the browser
// closes), with sessionStorage as a backup for browsers that block localStorage.
const WEL_KEY = 'pk_welcome_seen'
const welSeen = () => { try { if (localStorage.getItem(WEL_KEY)) return true } catch { /* blocked */ } try { if (sessionStorage.getItem(WEL_KEY)) return true } catch { /* blocked */ } return false }
const markWel = () => { try { localStorage.setItem(WEL_KEY, '1') } catch { /* blocked */ } try { sessionStorage.setItem(WEL_KEY, '1') } catch { /* blocked */ } }
function Welcome({ user, bye = false, onStart, onLogin, onSignup }) {
  const [out, setOut] = useState(false)
  // phone status bar takes the welcome colour, and goes back when the screen closes
  useEffect(() => {
    let m = document.querySelector('meta[name="theme-color"]'); const had = !!m, old = m?.getAttribute('content')
    if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m) }
    m.setAttribute('content', '#fdeee4')
    return () => { if (had) m.setAttribute('content', old || ''); else m.remove() }
  }, [])
  const leave = then => { if (out) return; markWel(); if (lite()) return then(); setOut(true); setTimeout(then, 220) }
  const first = String(user?.name || '').trim().split(/\s+/)[0]
  const chip = ([k, l]) => <span className="wx-chip" key={k + l}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{CAT_SVG[k]}</svg>{l}</span>
  return <div className={'wx' + (out ? ' out' : '')}>
    <div className="wx-bg" aria-hidden="true"><i /><i /><i /></div>
    {!bye && <button type="button" className="wx-skip" onClick={() => leave(onStart)}>Skip</button>}
    <header className="wx-top">
      <span className="wx-brand" aria-label="Everymarkt"><img src="/logo-mark.webp?v=4" width="46" height="46" alt="" decoding="async" fetchpriority="high" /><b><span>Every</span>markt</b></span>
      <span className={'wx-kick' + (bye ? ' bye' : '')}>{bye ? 'Logged out safely' : user ? `${wxHello()}${first ? ', ' + first : ''}` : 'Your online haat'}</span>
      {bye ? <h1>See you again soon.<br /><b>Your cart is still here.</b></h1> : <h1>Everything you need,<br /><b>from shops you trust.</b></h1>}
      <p className="wx-bn" lang="bn">সবার জন্য সব কিছু, আপনার দরজায়</p>
    </header>
    <div className="wx-art">
      <HaatArt />
      <span className="wx-pill a">Cash on delivery</span>
      <span className="wx-pill b"><i aria-hidden="true">✓</i>Verified local shops</span>
    </div>
    <div className="wx-cats" aria-label="Fashion, mobiles, electronics, home, groceries, shoes, kids, beauty, sports, books and more">
      <div className="wx-track" aria-hidden="true">{WX_CATS.map(chip)}{WX_CATS.map(([k, l]) => chip([k, l + ' ']))}</div>
    </div>
    <ul className="wx-feat">{WX_FEAT.map(([ic, t, d]) => <li key={t}><span><Icon n={ic} /></span><b>{t}</b><small>{d}</small></li>)}</ul>
    <div className="wx-cta">
      {bye ? <>
        <button type="button" className="wx-go" onClick={() => leave(onLogin)}>Log in again<i aria-hidden="true"><Icon n="chev" /></i></button>
        <div className="wx-alt"><button type="button" onClick={() => leave(onStart)}>Keep browsing</button><button type="button" onClick={() => leave(onSignup)}>New account</button></div>
      </> : <>
        <button type="button" className="wx-go" onClick={() => leave(onStart)}>{user ? 'Continue shopping' : 'Start shopping'}<i aria-hidden="true"><Icon n="chev" /></i></button>
        {user ? <p>Signed in as <b>{user.email || user.name}</b></p>
          : <p>New here? <button type="button" onClick={() => leave(onSignup)}>Create an account</button><span aria-hidden="true"> · </span><button type="button" onClick={() => leave(onLogin)}>Log in</button></p>}
      </>}
    </div>
  </div>
}

// ---------------- Login / sign-up screen (soft wave hero + white sheet) ----------------
// soft flowing contour lines (like silk), drawn once
const PA_LINES = (shift, n) => Array.from({ length: n }, (_, i) => { const y = 20 + i * 11, a = 38 + i * 1.6; return `M-40 ${y + shift} C 110 ${y - a} 230 ${y + a + 30} 400 ${y + 6} S 640 ${y - a} 760 ${y + 18}` })
const PA_W1 = PA_LINES(0, 26), PA_W2 = PA_LINES(14, 22)
const PA_ITEMS = [
  ['phone', '8%', '58%', '52px', '-8deg', '0s', '5.5s'], ['bag', '74%', '44%', '58px', '7deg', '.12s', '6.5s', 'pk'],
  ['home', '42%', '58%', '42px', '5deg', '.24s', '5s'], ['shoes', '86%', '64%', '40px', '-6deg', '.36s', '7s'],
  ['clothes', '26%', '30%', '38px', '9deg', '.48s', '6s', 'pk'],
]
const PA_HEART = <path d="M12 20.5s-7.8-4.7-9.6-9.7C1.2 7.4 3.1 4.2 6.4 4.2c2 0 3.5 1 5.6 3 2.1-2 3.6-3 5.6-3 3.3 0 5.2 3.2 4 6.6-1.8 5-9.6 9.7-9.6 9.7z" />
const PA_TXT = {
  login: ['Welcome back', <>Good to see you again. <b>Your favourites are waiting.</b></>],
  signup: ['Create your account', <>Fashion, gadgets, home, groceries and more from <b>verified sellers</b>, delivered to you.</>],
  forgot: ['Reset your password', <>Enter your account email and we will send you a <b>reset link</b>.</>],
  reset: ['Set a new password', <>Choose a new password for your <b>Everymarkt</b> account.</>],
}
function AuthScreen({ mode, setMode, form, setForm, showPw, setShowPw, shake, busy, onSubmit, onClose, onGoogle }) {
  // phone status bar matches the soft pink hero while this screen is open
  useEffect(() => {
    let m = document.querySelector('meta[name="theme-color"]'); const had = !!m, old = m?.getAttribute('content')
    if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m) }
    m.setAttribute('content', '#ffece1')
    return () => { if (had) m.setAttribute('content', old || ''); else m.remove() }
  }, [])
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))
  const [h, sub] = PA_TXT[mode] || PA_TXT.login
  const inUp = mode === 'login' || mode === 'signup'
  let i = 0
  const st = () => ({ '--i': i++ })
  return <div className="pa">
    <div className="pa-hero">
      <svg className="pa-waves" viewBox="0 0 720 340" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g className="w1" fill="none" stroke="currentColor" strokeWidth="1.1">{PA_W1.map((d, k) => <path key={k} d={d} />)}</g>
        <g className="w2" fill="none" stroke="currentColor" strokeWidth=".9">{PA_W2.map((d, k) => <path key={k} d={d} />)}</g>
      </svg>
      <div className="pa-float" aria-hidden="true">
        {PA_ITEMS.map(([k, x, y, s, r, dl, d, pk]) => <span key={k} className={pk || ''} style={{ left: x, top: y, '--s': s, '--r': r, '--dl': dl, '--d': d }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{CAT_SVG[k] || PA_HEART}</svg></span>)}
        <span style={{ left: '56%', top: '30%', '--s': '34px', '--r': '-10deg', '--dl': '.6s', '--d': '4.5s', color: '#f05722' }}><svg viewBox="0 0 24 24" fill="currentColor" stroke="none">{PA_HEART}</svg></span>
      </div>
      <i className="pa-spark" style={{ left: '30%', top: '36%' }} /><i className="pa-spark" style={{ left: '64%', top: '62%', animationDelay: '.9s' }} /><i className="pa-spark" style={{ left: '90%', top: '30%', animationDelay: '1.6s' }} />
      <header className="pa-top">
        <button type="button" className="pa-back" onClick={onClose}><Icon n="chev" />Back</button>
        <span className="pa-brand" aria-label="Everymarkt"><img src="/logo-mark.webp?v=4" width="30" height="30" alt="" decoding="async" draggable="false" /><b><span className="bp">Every</span><span className="bi">markt</span></b></span>
      </header>
    </div>
    <div className="pa-sheet"><div className="pa-in">
      <form className={'pa-st' + (shake ? ' shake' : '')} onSubmit={onSubmit} noValidate key={mode}>
        <div className="pa-h" style={st()}><h2>{h}</h2><p>{sub}</p></div>
        {mode === 'signup' && <label className="pa-f" style={st()}><Icon n="user" /><input placeholder="Enter full name" aria-label="Full name" autoComplete="name" enterKeyHint="next" value={form.name} onChange={set('name')} /></label>}
        {mode === 'signup' && <label className="pa-f" style={st()}><Icon n="phone" /><input placeholder="Phone number (01XXXXXXXXX)" aria-label="Phone number" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" value={form.phone} onChange={set('phone')} /></label>}
        {mode !== 'reset' && <label className="pa-f" style={st()}><Icon n="mail" /><input placeholder="Enter email" aria-label="Email address" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck="false" enterKeyHint={mode === 'forgot' ? 'go' : 'next'} value={form.id} onChange={set('id')} /></label>}
        {mode !== 'forgot' && <label className="pa-f" style={st()}><Icon n="lock" /><input placeholder={mode === 'reset' ? 'New password' : 'Password'} aria-label="Password" type={showPw ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} enterKeyHint={mode === 'login' ? 'go' : 'next'} value={form.pw} onChange={set('pw')} />
          <button type="button" className="pa-eye" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(v => !v)}><Icon n={showPw ? 'eyeoff' : 'eye'} /></button></label>}
        {(mode === 'signup' || mode === 'reset') && <label className="pa-f" style={st()}><Icon n="lock" /><input placeholder="Confirm password" aria-label="Confirm password" type={showPw ? 'text' : 'password'} autoComplete="new-password" enterKeyHint="go" value={form.pw2} onChange={set('pw2')} /></label>}
        {mode === 'login' ? <div className="pa-row" style={st()}><button type="button" className="pa-link" onClick={() => setMode('forgot')}>Forgot password?</button></div> : <div style={{ height: 6 }} />}
        <div style={st()}><button className="pa-go" type="submit" disabled={busy}>{busy ? <i className="spin" /> : <>{{ login: 'Log In', signup: 'Get Started', forgot: 'Send Reset Link', reset: 'Update Password' }[mode]}<Icon n="chev" /></>}</button></div>
        {inUp && <div style={st()}>
          <div className="pa-or"><span>{mode === 'login' ? 'Sign in with' : 'Sign up with'}</span></div>
          <button type="button" className="pa-gg" onClick={onGoogle}><GoogleG />Continue with Google</button>
        </div>}
        <p className="pa-sw" style={st()}>{mode === 'forgot' ? <>Remembered it? <button type="button" className="pa-link" onClick={() => setMode('login')}>Back to login</button></>
          : mode === 'reset' ? null
          : <>{mode === 'login' ? "Don't have an account?" : 'Already have an account?'} <button type="button" className="pa-link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'Sign Up' : 'Log In'}</button></>}</p>
        <ul className="pa-trust" style={st()}><li><Icon n="shield" />Verified sellers</li><li><Icon n="truck" />Delivery from ৳40</li><li><Icon n="lock" />Private &amp; secure</li></ul>
      </form>
    </div></div>
  </div>
}

/* ---------- Home v2: greeting, quick actions, shops (modern mobile home) ---------- */
const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
const isNew = p => !!p?.created_at && Date.now() - new Date(p.created_at).getTime() < 14 * 864e5
const shopLabel = p => (p.shop_id ? '' : 'Everymarkt')
const QIc = ({ d }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const QA_IC = {
  flash: <path d="M13 2.5L4.8 13.2h6.1L10 21.5l8.2-10.7h-6.1L13 2.5z" fill="currentColor" stroke="none" />,
  grid: <><rect x="4" y="4" width="7" height="7" rx="2" fill="currentColor" stroke="none" /><rect x="13" y="4" width="7" height="7" rx="3.5" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" fill="currentColor" stroke="none" /></>,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor" stroke="none" />,
  box: <><path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2L12 3z" /><path d="M4 7.2l8 4.3 8-4.3M12 11.5V21" /></>,
  store: <><path d="M4 9l1.5-5h13L20 9" /><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" /><path d="M5 12v8h14v-8" /><path d="M10 20v-5h4v5" /></>,
}
const QuickRow = memo(({ items }) => <div className="hq">{items.map(([k, l, ic, fn, n]) => <button key={k} type="button" className={'hq-b q-' + k} onClick={fn}><span><QIc d={QA_IC[ic]} />{n > 0 && <em>{n > 99 ? '99+' : n}</em>}</span><b>{l}</b></button>)}</div>)
const ShopMark = ({ s }) => s.logo_url ? <img src={s.logo_url} alt="" loading="lazy" decoding="async" /> : <i>{String(s.name || 'S').trim().charAt(0).toUpperCase()}</i>
const ShopRow = memo(({ list, openShop }) => list.length ? <section className="hsr" id="hm-shops"><div className="sec"><span>Shops to explore</span></div><div className="hs-row">{list.map(s => <button key={s.id} type="button" className="hs" onClick={() => openShop(s)}><span><ShopMark s={s} /></span><b>{s.name}</b></button>)}</div></section> : null)

export default function App() {
  const [oflt, setOflt] = useState('all')
  useLiquid(); usePerf()
  const [stack, setStack] = useState([{ s: 'splash' }])
  const [user, setUser] = useState(() => { try { return api.getUser() } catch { return null } })
  // the saved catalogue can be large: parse it from storage once, not once per state
  const boot = useRef(null); if (!boot.current) boot.current = { p: readLS('pk_p', []), l: readLS('ms_loc', null) }
  const [cats, setCats] = useState(() => readLS('pk_c', [])), [prods, setProds] = useState(() => boot.current.p), [shops, setShops] = useState(() => readLS('pk_s', {})), [loading, setLoading] = useState(() => !boot.current.p.length)
  const [cart, setCart] = useState(() => readLS('ms_cart', []))
  const [orders, setOrders] = useState([]), [liveSt, setLiveSt] = useState({})
  const [mode, setMode] = useState(() => api.RECOVERY_LINK ? 'reset' : api.LINK_EXPIRED ? 'forgot' : 'login')
  const [form, setForm] = useState({ name: '', phone: '', id: '', pw: '', pw2: '' }), [showPw, setShowPw] = useState(false), [shake, setShake] = useState(false), [busy, setBusy] = useState(false)
  const [loc, setLoc] = useState(() => ({ city: 'Chattogram', area: '', line: '', ...(boot.current.l || {}) }))
  const [addr, setAddr] = useState(() => {
    const l = boot.current.l
    return { name: '', phone: '', address: fullAddr(l), note: '', lat: l?.lat, lng: l?.lng }
  })
  const [pay, setPay] = useState(() => { const v = readLS('pk_pay', 0); return Number.isInteger(v) && v >= 0 && v < PAYS.length ? v : 0 }), [promo, setPromo] = useState(() => readLS('pk_promo', '')), [coupon, setCoupon] = useState(null), [cbusy, setCbusy] = useState(false), [pubC, setPubC] = useState(NONE)
  const [dcfg, setDcfg] = useState(() => setDeliveryCfg(api.cachedDeliveryCfg()))
  const [q, setQ] = useState(''), [nc, setNc] = useState({ name: '', icon: '🛍️' })
  const [np, setNp] = useState({ name: '', price: '', category_id: '', image_url: '' })
  const [wish, setWish] = useState(() => readLS('ms_wish', []))
  const [dir, setDir] = useState('fade'), [sort, setSort] = useState('pop'), [chip, setChip] = useState('All'), dq = useDeferredValue(q)
  const toastR = useRef({}), wishPrev = useRef(null), wishUser = useRef(''), prodsR = useRef([]), recov = useRef(!!api.RECOVERY_LINK)

  const [gate, setGate] = useState(null) // why the "please log in" sheet is open (null = closed)
  const [rv, setRv] = useState(() => readLS('pk_rv', [])), [recent, setRecent] = useState(() => readLS('pk_rs', [])), [sgOn, setSgOn] = useState(false)
  const [cf, setCf] = useState(F0), [csheet, setCsheet] = useState(false), [rets, setRets] = useState([]), [retTick, setRetTick] = useState(0)
  const cartR = useRef(cart); cartR.current = cart
  const cur = stack[stack.length - 1]
  const s = cur.s
  const admin = useMemo(() => !!user && !!safeAdmin(user), [user])

  const depth = useRef(0), after = useRef(null), popped = useRef(false)
  // collapse every pushed history entry (used when jumping to a tab / finishing an order), then run fn
  const collapse = useCallback(fn => {
    const n = depth.current; depth.current = 0
    if (!n) return fn()
    after.current = fn
    try { history.go(-n) } catch { after.current = null; return fn() }
    setTimeout(() => { const f = after.current; if (f) { after.current = null; f() } }, 400)
  }, [])
  const go = useCallback((s, p = {}) => {
    if (s === 'category') { setQ(''); setCf(F0); setChip('All') }
    setDir('fwd'); depth.current++
    try { history.pushState({ ms: depth.current }, '') } catch { /* history blocked */ }
    setStack(a => [...a, { s, ...p }])
  }, [])
  const tab = useCallback(s => { setQ(''); setDir('fade'); setStack([{ s }]); collapse(() => {}) }, [collapse])
  const popOne = useCallback(() => { if (depth.current > 0) { depth.current--; setDir('back'); setStack(a => (a.length > 1 ? a.slice(0, -1) : a)) } }, [])
  const back = useCallback(() => {
    if (depth.current > 0) {
      popped.current = false
      try { history.back() } catch { popOne(); return }
      setTimeout(() => { if (!popped.current) popOne() }, 300) // fallback if the browser never fires popstate
    } else tab('home')
  }, [popOne, tab])
  useEffect(() => {
    const h = () => {
      popped.current = true
      const f = after.current
      if (f) { after.current = null; f(); return }
      popOne()
    }
    window.addEventListener('popstate', h)
    return () => window.removeEventListener('popstate', h)
  }, [popOne])
  const say = useCallback((m, ms = 1800) => { const o = toastR.current; if (o.fn) o.fn(m, ms); else o.pend = [m, ms] }, [])
  const open = useCallback(p => go('product', { p }), [go])
  const openTrack = useCallback(order => go('tracking', { order }), [go])
  const like = useCallback(id => setWish(w => w.includes(id) ? w.filter(x => x !== id) : [...w, id]), [])
  // Log out: forget everything personal on this device's screen (orders, notifications, coupon, name and phone
  // in the delivery form), then show the welcome screen in its "logged out" version. The cart and address stay.
  const logout = useCallback(async () => {
    await safe(() => api.signOut())
    setUser(null); setOrders([]); setRets([]); setNotifs([]); setFollowing(new Set()); setLiveSt({}); setGate(null)
    setCoupon(null); setPromo(''); writeLS('pk_promo', ''); setAddr(a => ({ ...a, name: '', phone: '' }))
    setQ(''); collapse(() => { setDir('fade'); setStack([{ s: 'ob', bye: true }]) })
  }, [collapse])
  const saveLoc = useCallback(v => {
    if (!v) return say('Add your area or full address')
    setLoc(v); writeLS('ms_loc', v); setAddr(a => ({ ...a, address: fullAddr(v), lat: v.lat, lng: v.lng })); say('Address saved'); back()
  }, [say, back])
  const bad = useCallback(m => { say(m); setShake(true); setTimeout(() => setShake(false), 480) }, [say])
  // ---- login on demand: browsing is open to everyone, an account is needed only to order / ask / follow ----
  const authed = !!realUid(user) || (!api.supabase && !!user)
  const pending = useRef(null) // what the person was doing when we asked them to log in ('checkout' resumes it)
  const needLogin = useCallback(why => setGate(why || 'login'), [])
  const goLogin = useCallback(() => { pending.current = null; setMode('login'); go('auth') }, [go])
  const openAuth = m => { pending.current = gate === 'checkout' ? 'checkout' : null; setGate(null); setMode(m); go('auth') }
  const finishAuth = () => {
    const n = pending.current; pending.current = null
    if (n === 'checkout') { setDir('fwd'); setStack(a => [...a.slice(0, -1), { s: 'checkout' }]) } // swap the login screen for checkout
    else if (depth.current > 0) back()
    else tab('home')
  }
  const googleGate = () => { try { sessionStorage.setItem('pk_after', gate === 'checkout' ? 'checkout' : '') } catch { /* storage unavailable */ } setGate(null); api.signInWithGoogle().catch(e => say(e?.message || 'Google login failed')) }
  const closeAuth = () => { pending.current = null; setMode('login'); if (depth.current > 0) back(); else tab('home') }

  const busyL = useRef(false), againL = useRef(null), sigs = useRef({ c: '', p: '', s: '' }), shopTry = useRef(0)
  // Seller names: a complete list (public_shops) replaces what we have; a partial one is only added.
  // Nothing ever wipes a name the screen already shows, so a product never falls back to "Marketplace seller"
  // because of a slow network, a timeout or row-level security on an older setup.
  const mergeShops = useCallback(sh => {
    if (!sh) return
    setShops(prev => {
      const next = sh.complete ? { ...sh } : { ...prev, ...sh }
      const sg = JSON.stringify(next)
      if (sigs.current.s === sg) return prev
      sigs.current.s = sg; idle(() => writeLS('pk_s', next))
      return next
    })
  }, [])
  // only = 'p' reloads just the products (cheap); anything else reloads everything.
  // Never runs two loads at once, and skips the re-render when the data did not change.
  const load = useCallback(async only => {
    if (busyL.current) { againL.current = againL.current === 'all' || only !== 'p' ? 'all' : 'p'; return }
    busyL.current = true
    try {
      if (only !== 'p') shopTry.current = Date.now()
      const [c, p, sh] = await Promise.all([only === 'p' ? null : safe(() => api.getCategories()), safe(() => api.getProducts()), only === 'p' ? null : safe(() => api.getShops())])
      const put = (k, v, set, sg, store) => { if (!v) return; if (sigs.current[k] !== sg) { sigs.current[k] = sg; set(v); idle(() => writeLS(store, v)) } }
      put('c', c, setCats, c && JSON.stringify(c), 'pk_c')
      put('p', p, setProds, p && p.map(x => [x.id, x.name, x.price, x.old_price, x.deal_ends_at, x.stock, x.is_active, x.image_url, x.tag, x.brand, x.rating, x.reviews, x.category_id, x.shop_id, JSON.stringify(x.variants), JSON.stringify(x.features), (x.images || []).join(',')].join('|')).join('~'), 'pk_p')
      mergeShops(sh)
      if (!c && !p && only !== 'p') say('Could not load products. Check your connection.')
    } finally { busyL.current = false; setLoading(false) }
    const next = againL.current; againL.current = null
    if (next) load(next === 'p' ? 'p' : undefined)
  }, [say, mergeShops])

  useEffect(() => { load() }, [load])
  // A product whose shop we do not know yet (new seller approved, a products-only refresh, or the shop list
  // failed on a weak signal): fetch the shop list again, at most once every 20 seconds.
  useEffect(() => {
    if (!api.supabase || !prods.some(p => p.shop_id && !shops[p.shop_id])) return
    const t = setTimeout(() => {
      if (document.hidden || navigator.onLine === false) return
      shopTry.current = Date.now()
      safe(() => api.getShops()).then(mergeShops)
    }, Math.max(0, 20000 - (Date.now() - shopTry.current)))
    return () => clearTimeout(t)
  }, [prods, shops, mergeShops])
  // delivery prices + rider rules (Admin → Promotions). Refreshed when the app comes back to the front.
  useEffect(() => {
    const run = () => { if (!document.hidden) api.getDeliveryCfg().then(v => { if (v) setDcfg(setDeliveryCfg(v)) }) }
    run(); document.addEventListener('visibilitychange', run)
    return () => document.removeEventListener('visibilitychange', run)
  }, [])
  // while the person looks at the first products, quietly fetch the next pictures so scrolling shows them instantly
  useEffect(() => {
    if (!prods.length) return
    const run = () => warm(prods.slice(0, 24).map(x => x.image_url))
    const ric = typeof requestIdleCallback === 'function'
    const id = ric ? requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 400)
    return () => { ric ? cancelIdleCallback(id) : clearTimeout(id) }
  }, [prods])
  // best sellers: separate from load() because it is heavier and changes slowly
  useEffect(() => { writeLS('pk_pay', pay) }, [pay])
  const [best, setBest] = useState([]), [notifs, setNotifs] = useState([]), [following, setFollowing] = useState(() => new Set())
  useEffect(() => {
    let on = true; const run = () => { if (!document.hidden) api.getBestSellers(12).then(r => on && setBest(r)) }
    run(); const i = setInterval(run, 300000)
    return () => { on = false; clearInterval(i) }
  }, [])
  // notifications (live) + followed shops, only for real signed-in accounts
  useEffect(() => {
    if (!user?.id || user.id === 'local') { setNotifs([]); setFollowing(new Set()); return }
    let on = true
    safe(() => api.getNotifications(user.id), []).then(n => on && setNotifs(n))
    safe(() => api.getFollowing(user.id), []).then(f => on && setFollowing(new Set(f)))
    const off = api.onNotification(user.id, n => { setNotifs(a => [n, ...a.filter(x => x.id !== n.id)].slice(0, 50)); if (String(n.link || '').startsWith('order:')) setRetTick(t => t + 1) })
    return () => { on = false; off() }
  }, [user?.id])
  const unread = useMemo(() => notifs.reduce((a, n) => a + (n.is_read ? 0 : 1), 0), [notifs])
  const readAll = useCallback(() => { setNotifs(a => a.map(n => ({ ...n, is_read: true }))); safe(() => api.markNotificationsRead(user?.id)) }, [user?.id])
  const toggleFollow = useCallback(async shopId => {
    // resolves to the new state (true / false), or null when nothing changed (guest, or the request failed)
    if (!user?.id || user.id === 'local') { needLogin('follow'); return null }
    const on = !following.has(shopId), flip = v => setFollowing(s => { const n = new Set(s); v ? n.add(shopId) : n.delete(shopId); return n })
    flip(on)
    try { await api.setFollow(user.id, shopId, on); say(on ? 'Following. You will hear about new products and deals.' : 'Unfollowed', 2200); return on } catch { flip(!on); say('Could not update. Please try again.'); return null }
  }, [user?.id, following, say, needLogin])
  const openNote = useCallback(n => {
    if (!n.is_read) { setNotifs(a => a.map(x => x.id === n.id ? { ...x, is_read: true } : x)); safe(() => api.markNotificationsRead(user?.id, [n.id])) }
    const [kind, id] = String(n.link || '').split(':')
    if (kind === 'product') { const p = byIdR.current.get(id); p ? open(p) : say('This product is no longer available') }
    else if (kind === 'shop') { const sh = shops[id]; sh && go('shop', { shop: sh }) }
    else if (kind === 'order') safe(() => api.getOrders(user?.id), null).then(list => { if (!list) return; setOrders(list); const o = list.find(x => String(x.order_no) === id); o ? go('tracking', { order: o }) : tab('orders') })
  }, [user?.id, open, go, tab, say, shops])
  // Google / email-confirm redirects, password-recovery links, sign-out
  useEffect(() => api.onAuthChange((u, ev) => {
    if (ev === 'PASSWORD_RECOVERY') { recov.current = true; setMode('reset'); setStack([{ s: 'auth' }]); return }
    if (!u) { setUser(null); return }
    setUser(p => (p?.id === u.id && p.is_admin === u.is_admin ? p : u))
    if (!recov.current) setStack(st => { const top = st[st.length - 1].s; return top === 'splash' || (top === 'auth' && depth.current === 0) ? [{ s: 'home' }] : st })
  }), [])
  // use the name / phone given at registration to pre-fill delivery details
  useEffect(() => { if (user?.id && user.id !== 'local') setAddr(a => ({ ...a, name: a.name || user.name || '', phone: a.phone || user.mobile || '' })) }, [user])
  // new / edited / hidden products and categories show up without a reload
  useEffect(() => {
    const sb = api.supabase; if (!sb) return
    // bursts of changes are merged into one refresh, at most one every 4 seconds
    let t, last = 0, full = false
    const soon = all => { if (all) full = true; clearTimeout(t); t = setTimeout(() => { last = Date.now(); const f = full; full = false; load(f ? undefined : 'p') }, Math.max(500, 4000 - (Date.now() - last))) }
    const vis = () => { if (!document.hidden) soon(true) }
    const back = () => soon(true)
    const ch = sb.channel('store-live').on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => soon(false)).on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () => soon(true)).subscribe()
    let bc; try { bc = new BroadcastChannel('pk-products'); bc.onmessage = () => { clearTimeout(t); load('p') } } catch { /* not supported */ }
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', back); window.addEventListener('online', back); const poll = setInterval(() => { if (!document.hidden && navigator.onLine !== false) soon(false) }, 120000) // safety net only: live updates arrive through the channel above
    return () => { clearTimeout(t); clearInterval(poll); try { bc && bc.close() } catch { /* closed */ } document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', back); window.removeEventListener('online', back); sb.removeChannel(ch) }
  }, [load])
  useEffect(() => { const t = setTimeout(() => writeLS('ms_cart', cart), 250); return () => clearTimeout(t) }, [cart])
  useEffect(() => { const t = setTimeout(() => writeLS('ms_wish', wish), 250); return () => clearTimeout(t) }, [wish])
  prodsR.current = prods
  // one lookup table instead of scanning the whole catalogue (cart stock checks, product screen, notifications)
  const byId = useMemo(() => new Map(prods.map(x => [String(x.id), x])), [prods]), byIdR = useRef(byId); byIdR.current = byId
  // mirror the wishlist to Supabase so the admin panel can see it (silent no-op when offline / table missing)
  useEffect(() => {
    const sb = api.supabase
    if (!sb) return
    const t = setTimeout(async () => {
      const prev = wishPrev.current, uk = user?.id || '', full = !prev || wishUser.current !== uk
      wishPrev.current = wish; wishUser.current = uk
      const add = full ? wish : wish.filter(id => !prev.includes(id)), del = full ? [] : prev.filter(id => !wish.includes(id))
      const dv = devId(), uid = realUid(user), label = user?.phone || user?.name || null
      const nm = id => byIdR.current.get(String(id))?.name || null
      try {
        if (add.length) await sb.from('wishlists').upsert(add.map(id => ({ device_id: dv, product_id: String(id), product_name: nm(id), user_id: uid, user_label: label })), { onConflict: 'device_id,product_id', ignoreDuplicates: true })
        if (del.length) await sb.from('wishlists').delete().eq('device_id', dv).in('product_id', del.map(String))
      } catch { /* wishlist stays local */ }
    }, 600)
    return () => clearTimeout(t)
  }, [wish, user])
  useEffect(() => {
    if (cur.s !== 'splash') return
    let on = true
    // restoreUser: a user, null (no session on this device any more) or undefined (could not check, e.g. offline)
    Promise.all([api.restoreUser().then(v => v, () => undefined), new Promise(r => setTimeout(r, user ? 250 : 450))]).then(([u]) => {
      if (!on) return; if (recov.current || api.LINK_EXPIRED) return tab('auth')
      let me = user
      if (u) { setUser(u); me = u }
      // the saved session has expired or was signed out elsewhere: stop showing the cached account as logged in
      else if (u === null && api.supabase && realUid(user) && navigator.onLine !== false) { setUser(null); me = null; try { localStorage.removeItem('ms_user') } catch { /* storage unavailable */ } }
      let r = ''; try { r = sessionStorage.getItem('pk_after') || ''; sessionStorage.removeItem('pk_after') } catch { /* storage unavailable */ } if (r === 'checkout' && me) { tab('cart'); say('You are logged in. Continue to checkout.', 3000) } else if (!DEEP && !api.AUTH_RETURN && !welSeen()) { markWel(); setDir('fade'); setStack([{ s: 'ob' }]) } else tab('home') })
    return () => { on = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- runs once, on the splash screen
  useEffect(() => { if (s === 'orders' || s === 'tracking' || s === 'profile') safe(() => api.getOrders(user?.id), null).then(o => { if (o) setOrders(o) }) }, [s, user])
  // return requests: only fetched where they are shown, and again when a return update arrives in the bell
  const retOn = s === 'orders' || s === 'tracking'
  useEffect(() => {
    const uid = realUid(user); if (!uid) { setRets([]); return }
    if (!retOn) return
    let on = true; safe(() => api.getMyReturns(uid), null).then(r => { if (on && r) setRets(r) })
    return () => { on = false }
  }, [retOn, user?.id, retTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const retBy = useMemo(() => { const m = new Map(); for (const r of rets) if (!m.has(String(r.order_id))) m.set(String(r.order_id), r); return m }, [rets]) // newest first
  // recently viewed (this device only)
  const pid = s === 'product' ? cur.p?.id : null
  useEffect(() => { if (pid != null) setRv(r => (r[0] === pid ? r : [pid, ...r.filter(x => x !== pid)].slice(0, 16))) }, [pid])
  useEffect(() => { const t = setTimeout(() => writeLS('pk_rv', rv), 400); return () => clearTimeout(t) }, [rv])
  const addRecent = useCallback(t => { t = String(t || '').trim().slice(0, 60); if (t.length < 2) return; setRecent(r => { const n = [t, ...r.filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 8); writeLS('pk_rs', n); return n }) }, [])
  const clearRecent = useCallback(() => { setRecent([]); writeLS('pk_rs', []) }, [])
  // a shared product link opens that product as soon as the catalogue is known
  const deep = useRef(DEEP)
  useEffect(() => {
    if (!deep.current || s === 'splash' || !prods.length) return
    const p = byId.get(String(deep.current)); deep.current = null
    p ? open(p) : say('This product is no longer available')
  }, [s, prods, byId, open, say])
  // live status for the tracking screen (works for guests too, via the track_order() database function)
  useEffect(() => {
    const o0 = s === 'tracking' ? cur.order : null
    if (!o0?.order_no || !api.supabase) return
    let on = true, warned = false
    const pull = async () => {
      if (document.hidden || navigator.onLine === false) return
      try {
        const { data, error } = await api.supabase.rpc('track_order', { p_order_no: o0.order_no, p_phone: o0.address?.phone || '' })
        if (error) { console.warn('track_order failed:', error.message); if (!warned) { warned = true; say('Live tracking is not set up yet') } }
        const n = Array.isArray(data) ? data[0] : data
        if (on && !error && n != null && !isNaN(+n)) setLiveSt(m => m[o0.order_no] === +n ? m : { ...m, [o0.order_no]: +n })
      } catch { /* keep last known status */ }
    }
    pull(); const t = setInterval(pull, 15000)
    return () => { on = false; clearInterval(t) }
  }, [s, cur, say])

  /* ---------- derived data (memoised) ---------- */
  const wishSet = useMemo(() => new Set(wish), [wish])
  const { subtotal, count } = useMemo(() => ({ subtotal: cart.reduce((a, i) => a + i.price * i.qty, 0), count: cart.reduce((a, i) => a + i.qty, 0) }), [cart])
  // Coupons and free delivery apply to Cash on Delivery orders (bKash / Nagad totals are unchanged)
  const cod = pay === 0
  const disc = coupon && cod ? Math.min(subtotal, +coupon.discount || 0) : 0
  const delivery = useMemo(() => deliveryFor(loc, { subtotal: subtotal - disc, cod, freeCoupon: !!coupon?.free_delivery }), [loc, subtotal, disc, cod, coupon, dcfg]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = Math.max(0, subtotal - disc + (delivery.fee || 0))
  const catCount = useMemo(() => { const m = new Map(); for (const p of prods) m.set(p.category_id, (m.get(p.category_id) || 0) + 1); return m }, [prods])
  const idxOn = useRef(false); if (dq || sgOn || s === 'search') idxOn.current = true
  const idx = useMemo(() => (idxOn.current ? makeIndex(prods, cats, shops) : null), [prods, cats, shops, idxOn.current]) // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => (dq.trim() ? searchIn(idx, dq) : prods), [idx, prods, dq])
  const rvList = useMemo(() => (rv.length ? rv.map(id => byId.get(String(id))).filter(Boolean).slice(0, 12) : []), [rv, byId])
  const deals = useMemo(() => prods.filter(api.dealLive).sort((a, b) => new Date(a.deal_ends_at) - new Date(b.deal_ends_at)).slice(0, 12), [prods])
  const bestList = useMemo(() => best.map(id => byId.get(String(id))).filter(Boolean).slice(0, 10), [best, byId])
  // home v2: category chips above Popular products, shops row, quick actions
  const [hc, setHc] = useState('all')
  const homeChips = useMemo(() => {
    const top = cats.filter(c => catCount.get(c.id)).sort((a, b) => (catCount.get(b.id) || 0) - (catCount.get(a.id) || 0))
    return [['all', 'All'], ...(deals.length ? [['deal', 'On sale']] : []), ...top.map(c => [String(c.id), c.name])]
  }, [cats, catCount, deals.length])
  const homePop = useMemo(() => {
    if (dq) return hits
    const base = hc === 'all' ? prods : hc === 'deal' ? prods.filter(api.dealLive) : prods.filter(p => String(p.category_id) === hc)
    return base.slice(0, 8)
  }, [dq, hits, hc, prods])
  const shopList = useMemo(() => Object.values(shops || {}).filter(x => x && x.id && x.name).sort((a, b) => (b.logo_url ? 1 : 0) - (a.logo_url ? 1 : 0)).slice(0, 12), [shops])
  const actN = useMemo(() => orders.filter(o => (liveSt[o.order_no] ?? (o.status || 0)) < 3).length, [orders, liveSt])
  const openShop = useCallback(shop => go('shop', { shop }), [go])
  const openSearch = useCallback(() => go('search', { q: '' }), [go])
  // "Shops" (home quick action, profile): go home if needed, then bring the shop row into view
  const toShops = useCallback(() => { const sc = () => document.getElementById('hm-shops')?.scrollIntoView({ behavior: lite() ? 'auto' : 'smooth', block: 'start' }); if (s === 'home') sc(); else { tab('home'); setTimeout(sc, 380) } }, [s, tab])
  // Profile → Edit: name + mobile saved to the account (and the profiles table used at checkout)
  const saveMe = useCallback(async ({ name, phone }) => {
    if (realUid(user)) {
      const r = await api.supabase?.auth.updateUser({ data: { full_name: name, ...(phone ? { phone } : {}) } })
      if (r?.error) throw new Error(/network|fetch/i.test(r.error.message) ? 'No internet connection. Try again.' : 'Could not save. Please try again.')
      try { await api.saveProfile(user.id, { name, phone }) } catch (x) { if (/sign in/i.test(String(x?.message))) throw x }
    }
    const u = { ...user, name, ...(phone ? { mobile: phone, phone } : {}) }
    setUser(u); writeLS('ms_user', u)
  }, [user])
  const quick = useMemo(() => [
    ['flash', 'Flash deals', 'flash', () => go('search', { q: '', f: { ...F0, deal: true } }), 0],
    ['cats', 'Categories', 'grid', () => tab('categories'), 0],
    ['wish', 'Wishlist', 'heart', () => go('wishlist'), wish.length],
    ['ord', 'My orders', 'box', () => tab('orders'), actN],
    ['shops', 'Shops', 'store', toShops, 0],
  ], [go, tab, wish.length, actN, toShops])
  const catList = useMemo(() => s === 'category' ? prods.filter(p => String(p.category_id) === String(cur.c.id)) : null, [s, prods, cur])
  const tags = useMemo(() => catList ? ['All', ...new Set(catList.map(p => p.tag).filter(Boolean))] : [], [catList])
  const shown = useMemo(() => {
    if (!catList) return []
    const k = dq.toLowerCase(), nk = k && norm(k) // the query is normalised once, not once per product
    return applyF(catList.filter(p => (chip === 'All' || p.tag === chip) && (!k || norm(p.name + ' ' + (p.brand || '')).includes(nk))), cf).sort(SORTS[sort][1])
  }, [catList, chip, dq, sort, cf])
  const closeCsheet = useCallback(() => setCsheet(false), [])
  const wishList = useMemo(() => (s === 'wishlist' ? prods.filter(p => wishSet.has(p.id)) : NONE), [s, prods, wishSet])
  // My Orders: status and counts in one pass instead of three filters per render
  const ordView = useMemo(() => {
    if (s !== 'orders') return null
    const stOf = o => liveSt[o.order_no] ?? stIx(o), rows = orders.map(o => [o, stOf(o)]), act = rows.filter(r => r[1] < 3).length
    return { rows, n: { all: rows.length, active: act, done: rows.filter(r => r[1] === 3).length } }
  }, [s, orders, liveSt])

  // stable titles and handlers for the home screen, so the memoised rails and the bell skip redraws while typing
  const dealEnd = deals[0]?.deal_ends_at
  const dealT = useMemo(() => <RailT k="bolt">Flash deals <Countdown end={dealEnd} /></RailT>, [dealEnd])
  const bestT = useMemo(() => <RailT k="hot">Best sellers</RailT>, [])
  const rvAct = useMemo(() => <button type="button" className="rv-x" onClick={() => setRv([])}>Clear</button>, [])
  const openBell = useCallback(() => (user?.id && user.id !== 'local' ? go('notifications') : needLogin('notifications')), [user?.id, go, needLogin])
  // never put more in the cart than is in stock (the server checks again when the order is placed)
  const room = id => { const live = byIdR.current.get(String(id)), st = stockOf(live); return st == null ? Infinity : st - cartR.current.reduce((a, i) => a + (i.id === id ? i.qty : 0), 0) }
  const addToCart = useCallback((p, v, n = 1) => {
    const left = room(p.id)
    if (left <= 0) return say(stockOf(byIdR.current.get(String(p.id))) === 0 ? 'Sorry, this item is sold out' : 'You already have all the stock in your cart', 2400)
    const k = Math.min(n, left), variant = v || p.variants?.[0], price = p.price * (variant?.mult || 1), key = p.id + (variant?.label || '')
    setCart(c => c.some(i => i.key === key) ? c.map(i => i.key === key ? { ...i, qty: i.qty + k } : i) : [...c, { key, id: p.id, name: p.name, emoji: p.emoji, image_url: p.image_url, variant: variant?.label, price, qty: k }])
    flyToCart(p.image_url); try { navigator.vibrate?.(12) } catch { /* no haptics */ }
    say(k < n ? `Only ${k} more in stock. Added ${k}.` : 'Added to cart', k < n ? 2600 : 1800)
  }, [say])
  const gp = useMemo(() => ({ add: addToCart, open, wish: wishSet, like }), [addToCart, open, wishSet, like])
  const qty = useCallback((key, d) => {
    if (d > 0) { const it = cartR.current.find(i => i.key === key); if (it && room(it.id) < d) return say('No more in stock', 2000) }
    setCart(c => c.map(i => i.key === key ? { ...i, qty: i.qty + d } : i).filter(i => i.qty > 0))
  }, [say])
  // "Order again": each line is rebuilt from the live catalogue (today's price, name and picture), capped by stock;
  // products that were removed or are sold out are skipped and the customer is told.
  const reorder = o => {
    const m = [...cartR.current]; let added = 0, skipped = 0
    for (const i of Array.isArray(o.items) ? o.items : []) {
      const p = byIdR.current.get(String(i.id)); if (!p) { skipped++; continue }
      const variant = (p.variants || []).find(x => x.label === i.variant) || p.variants?.[0], key = p.id + (variant?.label || '')
      const st = stockOf(p), inCart = m.reduce((a, x) => a + (x.id === p.id ? x.qty : 0), 0)
      const k = Math.min(Math.max(1, Math.floor(+i.qty) || 1), st == null ? Infinity : st - inCart)
      if (!(k > 0)) { skipped++; continue }
      const j = m.findIndex(x => x.key === key)
      if (j >= 0) m[j] = { ...m[j], qty: m[j].qty + k }
      else m.push({ key, id: p.id, name: p.name, emoji: p.emoji, image_url: p.image_url, variant: variant?.label, price: p.price * (variant?.mult || 1), qty: k })
      added++
    }
    if (!added) return say(skipped ? 'These items are no longer available' : 'Nothing to add from this order', 2600)
    setCart(m); say(skipped ? `Added to your cart · ${skipped} item${skipped === 1 ? ' is' : 's are'} no longer available` : 'Items added to your cart', skipped ? 3200 : 1800); tab('cart')
  }
  const cartSugg = useMemo(() => { if (s !== 'cart' || !cart.length) return NONE; const inCart = new Set(cart.map(i => i.id)); return suggest(prods, prods.filter(p => inCart.has(p.id)), inCart, 8) }, [s, cart, prods])

  const login = async e => {
    e?.preventDefault?.()
    if (busy) return
    const email = form.id.trim().toLowerCase(), name = form.name.trim(), phone = form.phone.replace(/[\s-]/g, '')
    if (mode === 'signup' && name.length < 2) return bad('Enter your full name')
    if (mode === 'signup' && !/^(?:\+?88)?01[3-9]\d{8}$/.test(phone)) return bad('Enter a valid phone number (01XXXXXXXXX)')
    if (mode !== 'reset' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad('Enter a valid email address')
    if (mode !== 'forgot' && form.pw.length < 6) return bad('Password must be at least 6 characters')
    if ((mode === 'signup' || mode === 'reset') && form.pw !== form.pw2) return bad('Passwords do not match')
    setBusy(true)
    try {
      if (mode === 'forgot') { await api.resetPassword(email); say('Reset link sent. Check your email, including spam.', 4500); setMode('login') }
      else if (mode === 'reset') {
        await api.updatePassword(form.pw); recov.current = false
        setForm(f => ({ ...f, pw: '', pw2: '' })); say('Password updated')
        const u = await api.restoreUser(); if (u) setUser(u); setMode('login'); tab(u ? 'home' : 'auth')
      }
      else if (mode === 'signup') {
        const r = await api.signUp({ name, phone, email, password: form.pw })
        if (r?.needsConfirm) { say('Account created. Check your email to confirm it, then log in.', 5000); setMode('login') }
        else { setUser(r); finishAuth() }
      }
      else { const u = await api.signIn(email, form.pw); setUser(u); finishAuth() }
    }
    catch (err) { bad(err?.message || 'Could not continue. Please try again.') }
    finally { setBusy(false) }
  }
  // ---- coupons: checked by the server against this cart, applied to the next Cash on Delivery order ----
  const applyCode = useCallback(async (code, quiet) => {
    const c = String(code || '').trim().toUpperCase()
    if (!c) return say('Enter a coupon code')
    if (!authed || !realUid(user)) { setPromo(c); writeLS('pk_promo', c); return quiet ? null : needLogin('checkout') }
    setCbusy(true)
    try { const r = await api.applyCoupon(c, cartR.current); setCoupon(r); setPromo(r.code); writeLS('pk_promo', r.code); if (!quiet) say(r.free_delivery ? `${r.code} applied · free delivery` : `${r.code} applied · −৳${Math.round(r.discount)}`, 2400) }
    catch (e) { setCoupon(null); if (!quiet) say(e?.message || 'Could not apply the coupon', 3200) }
    finally { setCbusy(false) }
  }, [authed, user, say, needLogin])
  const dropCoupon = useCallback(() => { setCoupon(null); setPromo(''); writeLS('pk_promo', ''); api.clearCoupon() }, [])
  // "use this voucher" from a product / shop page: kept until the cart
  const keepCode = useCallback(c => { setPromo(c); writeLS('pk_promo', c); say(`${c} saved · it is applied in your cart`, 2400) }, [say])
  // the cart changed: re-check the coupon quietly (it may no longer reach the minimum)
  const cartSig = useMemo(() => cart.map(i => i.id + 'x' + i.qty + (i.variant || '')).join(','), [cart])
  useEffect(() => {
    if (!coupon || !cart.length) { if (coupon && !cart.length) dropCoupon(); return }
    const t = setTimeout(async () => { try { setCoupon(await api.applyCoupon(coupon.code, cartR.current)) } catch (e) { setCoupon(null); say(e?.message || 'Your coupon no longer applies', 3200) } }, 700)
    return () => clearTimeout(t)
  }, [cartSig]) // eslint-disable-line react-hooks/exhaustive-deps
  // entering the cart: try a saved code once, and show the coupons this cart can use
  const shopKey = useMemo(() => [...new Set(cart.map(i => byId.get(String(i.id))?.shop_id).filter(Boolean))].sort().join(','), [cart, byId])
  useEffect(() => {
    if (s !== 'cart' || !cart.length) return
    if (promo && !coupon && authed) applyCode(promo, true)
    let on = true; api.getPublicCoupons(shopKey ? shopKey.split(',') : []).then(r => on && setPubC(r || NONE))
    return () => { on = false }
  }, [s, shopKey, authed]) // eslint-disable-line react-hooks/exhaustive-deps
  const place = async () => {
    if (busy) return
    if (!authed) return needLogin('checkout')
    if (delivery.fee == null) return say(OUT_MSG, 3500)
    if (!delivery.pinned) { say(PIN_MSG, 3500); return go('address') }
    if (pay === 1) { // manual bKash: no order yet. It is created only when the customer submits the TrxID, so leaving keeps the cart
      if (!realUid(user) || !api.supabase) return say('Please sign in with your email to pay with bKash')
      return go('bkash')
    }
    if (pay === 2) { // Nagad: order is created + priced on the server, then we hand off to the gateway
      if (!realUid(user) || !api.supabase) return say('Please sign in with your email to pay with ' + PAYS[pay][0])
      setBusy(true)
      try { location.assign(await api.startOnlinePayment({ provider: 'nagad', items: cart, promo: '', address: { ...addr, lat: loc.lat, lng: loc.lng } })) }
      catch (e) { say(e?.message || 'Could not start payment. Please try again.'); setBusy(false) }
      return
    }
    setBusy(true)
    try {
      const o = await api.placeOrder({ user_id: user?.id, items: cart, total, delivery_fee: delivery.fee, address: { ...addr, lat: loc.lat, lng: loc.lng }, payment: PAYS[pay][0] })
      // Orders are only ever created by place_order() on the server, which prices the cart itself.
      // (The old "copy the local order into the database" step sent browser-made prices and totals, so it is gone.)
      setCart([]); setCoupon(null); setPromo(''); writeLS('pk_promo', '')
      collapse(() => { depth.current = 1; try { history.pushState({ ms: 1 }, '') } catch { /* history blocked */ } setDir('fwd'); setStack([{ s: 'home' }, { s: 'done', order: o }]) })
    } catch (e) { const m = e?.message || 'Could not place order. Please try again.'; if (/coupon/i.test(m)) setCoupon(null); say(m, 4000) }
    finally { setBusy(false) }
  }
  // Coming back from bKash / Nagad: trust only the database (the order must really be marked paid by the server)
  useEffect(() => {
    const unstick = e => { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', unstick)
    const qs = new URLSearchParams(location.search), res = qs.get('pay'), no = qs.get('order')
    if (res) {
      try { history.replaceState(null, '', location.pathname) } catch { /* ignore */ }
      if (no) (async () => {
        const o = await api.getOrderByNo(no)
        if (o?.payment_status === 'paid') {
          setCart([]); depth.current = 1
          try { history.pushState({ ms: 1 }, '') } catch { /* history blocked */ }
          setDir('fwd'); setStack([{ s: 'home' }, { s: 'done', order: o }])
        } else say(res === 'cancel' ? 'Payment cancelled. Your cart is still saved.' : 'Payment was not completed. You have not been charged. Please try again.')
      })()
      else say('Payment was not completed. Please try again.')
    }
    return () => window.removeEventListener('pageshow', unstick)
  }, [say])
  const adminDo = async (fn, ok) => { if (!admin) return; try { await fn(); await load(); say(ok) } catch (e) { say(e?.message || 'Something went wrong. Try again.') } }

  let body
  if (s === 'splash') return <div className="app"><div className="splash"><div className="lgcard sp-card" style={SPLASH.card}><div className="lk col" aria-label="Everymarkt" style={SPLASH.lk}><img className="bmk" src="/logo-mark.webp?v=4" width="76" height="76" alt="" decoding="async" fetchpriority="high" style={SPLASH.img} /><span className="wm" style={SPLASH.wm}><span className="bp">Every</span><span className="bi">markt</span></span></div></div><div>Everything you need, from shops you trust</div><div className="sbar"><i /></div></div></div>

  if (s === 'ob') body = <Welcome user={authed ? user : null} bye={!!cur.bye} onStart={() => tab('home')} onLogin={() => { tab('home'); goLogin() }} onSignup={() => { tab('home'); pending.current = null; setMode('signup'); go('auth') }} />

  if (s === 'auth') body = <AuthScreen mode={mode} setMode={setMode} form={form} setForm={setForm} showPw={showPw} setShowPw={setShowPw} shake={shake} busy={busy} onSubmit={login} onClose={closeAuth}
    onGoogle={() => { try { sessionStorage.setItem('pk_after', pending.current || '') } catch { /* storage unavailable */ } api.signInWithGoogle().catch(e => bad(e?.message || 'Google login failed')) }} />

  // Home header: the location bar and the search stay pinned, the greeting scrolls away between them.
  // "scd" is toggled straight on the element (no re-render) so the pinned bars get their white background.
  if (s === 'home') body = <div className="scr hm hm2" onScroll={e => { const el = e.currentTarget, on = el.scrollTop > 6; if (on !== el.classList.contains('scd')) el.classList.toggle('scd', on) }}>
    <div className="hm-bar">
      <div className="topbar hm-top"><button type="button" className="hm-loc" aria-label="Change delivery location" onClick={() => go('address')}><span className="hl-pin"><Icon n="pin" /></span><span className="hl-t"><small>{okLL(loc.lat, loc.lng) ? 'Delivery to' : 'Set delivery location'}</small><b><span>{fullAddr(loc) || loc.city || 'Tap to pin your address'}</span><i aria-hidden="true">⌄</i></b></span></button><div className="tbr"><NotifBell n={unread} authed={!!user?.id && user.id !== 'local'} onOpen={openBell} /><button className="ib" aria-label="Open cart" onClick={() => tab('cart')}><Icon n="bag" />{count > 0 && <em className="cb" key={count}>{count}</em>}</button></div></div>
    </div>
    {!dq && <h1 className="hm-hl">{greet()}{authed ? ', ' + String(user?.name || 'there').trim().split(/\s+/)[0] : ''}<br /><em>{authed ? 'what are you shopping for?' : 'welcome to Everymarkt.'}</em></h1>}
    <div className="hstick">
      <form className="search" role="search" onSubmit={e => { e.preventDefault(); const t = q.trim(); if (t) addRecent(t); e.currentTarget.querySelector('input')?.blur(); go('search', { q: t }) }}><Icon n="search" /><input type="search" enterKeyHint="search" placeholder="What are you looking for?" aria-label="Search products" value={q} onChange={e => setQ(e.target.value)} onFocus={() => setSgOn(true)} onBlur={() => setTimeout(() => setSgOn(false), 120)} />{q && <button type="button" className="sx" aria-label="Clear search" onMouseDown={e => e.preventDefault()} onClick={() => setQ('')}>✕</button>}<button type="button" className="sf" aria-label="Search with filters" onMouseDown={e => e.preventDefault()} onClick={() => go('search', { q: q.trim() })}><Icon n="sliders" /></button></form>
      {sgOn && <Suggest q={q} idx={idx} cats={cats} shops={shops} recent={recent} onClearRecent={clearRecent} onPick={({ k, v }) => {
        setSgOn(false); document.activeElement?.blur?.()
        if (k === 'q') { addRecent(v); go('search', { q: v }) }
        else if (k === 'p') { addRecent(q); open(v) }
        else if (k === 'c') go('category', { c: v })
        else if (k === 'b') go('search', { q: '', f: { ...F0, brands: [v] } })
        else if (k === 's') go('shop', { shop: v })
      }} />}
    </div>
    {!dq && <>
      <div className="hm-hero"><Banner shop={tab} go={go} open={open} cats={cats} prods={prods} /></div>
      {cats.length > 0 && <section className="hcat"><div className="sec"><span>Shop by category</span><a onClick={() => tab('categories')}>See all</a></div>
        <div className={'hc-grid' + (cats.length > 5 ? ' two' : '') + (cats.length <= 10 ? ' fit' : '')} style={{ '--ct': cats.length <= 7 ? cats.length : Math.ceil(cats.length / 2), '--cd': cats.length <= 12 ? cats.length : Math.ceil(cats.length / 2) }}>{cats.map(c => <button key={c.id} type="button" className="hc" onClick={() => go('category', { c })}><span><CatIcon c={c} /></span><b>{c.name}</b></button>)}</div></section>}
      <QuickRow items={quick} />
      <div className="hst">
        <button type="button" className="hst-c" onClick={() => go('address')}><i><Icon n="pin" /></i><span><small>Deliver to</small><b>{loc.area || loc.city || 'Set your location'}</b></span></button>
        <button type="button" className="hst-c" onClick={() => tab('orders')}><i><Icon n="truck" /></i><span><small>Active orders</small><b>{actN}</b></span></button>
      </div>
      <div className="htr"><span><Icon n="card" />Cash on delivery</span><span><Icon n="ret" />{api.RETURN_DAYS}-day returns</span><span><Icon n="shield" />Verified shops</span></div>
      <ShopRow list={shopList} openShop={openShop} />
      {deals.length > 0 && <Rail title={dealT} list={deals} {...gp} />}
    </>}
    <div className="sec">{dq ? `Results (${hits.length})` : 'Popular products'} {dq ? <a onClick={() => go('search', { q: dq.trim() })}>Filter &amp; sort</a> : <a onClick={() => go('search', { q: '' })}>Show all</a>}</div>
    {!dq && homeChips.length > 1 && <div className="chips hm-chips" role="tablist" aria-label="Filter popular products">{homeChips.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={hc === k} className={hc === k ? 'on' : ''} onClick={() => setHc(k)}>{l}</button>)}</div>}
    <Grid list={homePop} loading={loading} {...gp} />
    {!dq && <>
      {bestList.length > 0 && <Rail title={bestT} list={bestList} {...gp} />}
      {rvList.length > 0 && <Rail title="Recently viewed" action={rvAct} list={rvList} {...gp} />}
    </>}</div>

  if (s === 'categories') body = <><Hdr title="Categories" back={back} /><div className="scr">
    <div className="cats">{cats.map((c, i) => <button key={c.id} style={{ '--i': i }} className="cat rise" onClick={() => go('category', { c })}><span><CatIcon c={c} /></span>{c.name}<small style={{ color: '#8a817a', fontWeight: 400 }}>{catCount.get(c.id) || 0} item{catCount.get(c.id) === 1 ? '' : 's'}</small></button>)}
      {admin && <button className="cat" style={{ background: '#ffffff99', border: '2px dashed #ead4c8' }} onClick={() => go('manage')}><span>＋</span>Add Category</button>}</div></div></>

  if (s === 'category') body = <><Hdr title={cur.c.name} back={() => { setChip('All'); back() }} /><div className="scr">
    <div className="tools"><div className="search"><Icon n="search" /><input type="search" placeholder={`Search ${cur.c.name}...`} aria-label={`Search ${cur.c.name}`} value={q} onChange={e => setQ(e.target.value)} /></div></div>
    <div className="tools ftools"><FBtn n={fCount(cf)} onClick={() => setCsheet(true)} /><select className="inp sort" aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></div>
    {tags.length > 1 && <div className="chips">{tags.map(t => <button key={t} className={chip === t ? 'on' : ''} onClick={() => setChip(t)}>{t}</button>)}</div>}
    <FChips f={cf} set={setCf} shops={shops} />{(fCount(cf) > 0 || dq) && !loading && <p className="rcount"><b>{shown.length}</b> of {catList.length} products</p>}
    {!loading && catList.length > 0 && !shown.length ? <div className="emp"><h3>No matches</h3><p>Try removing a filter.</p><button className="btn" onClick={() => { setCf(F0); setChip('All'); setQ('') }}>Clear filters</button></div> : <Grid list={shown} loading={loading} {...gp} />}
    {csheet && <FilterSheet base={catList} shops={shops} f={cf} onApply={v => { setCf(v); setCsheet(false) }} onClose={closeCsheet} />}</div></>

  if (s === 'search') body = <SearchScreen key={'srch' + stack.length} q0={cur.q || ''} f0={cur.f || F0} {...{ idx, prods, cats, shops, loading, back, gp, go, recent, addRecent, clearRecent }} seen={rvList} />

  if (s === 'notifications') body = <Notifications list={notifs} back={back} onOpen={openNote} onReadAll={readAll} />
  if (s === 'shop') body = <ShopScreen shop={shops[cur.shop?.id] || cur.shop} prods={prods} loading={loading} back={back} gp={gp} follow={{ on: following, toggle: toggleFollow }} keepCode={keepCode} />

  if (s === 'product') body = <ProductScreen key={cur.p.id} {...{ p: byId.get(String(cur.p.id)) || cur.p, back, addToCart, count, go, like, open, user, say, login: needLogin }} shop={cur.p.shop_id ? (shops[cur.p.shop_id] || { missing: true }) : null} prods={prods} wish={wishSet} liked={wishSet.has(cur.p.id)} seen={rvList} keepCode={keepCode} byId={byId} />

  const toCheckout = () => delivery.fee == null ? say(OUT_MSG, 3500) : !authed ? needLogin('checkout') : !delivery.pinned ? (say(PIN_MSG, 3000), go('address')) : go('checkout')
  if (s === 'cart') body = <><Hdr title="My Cart" back={back} right={cart.length > 0 ? <button className="ib" aria-label="Clear cart" onClick={() => { setCart([]); dropCoupon() }}><Icon n="trash" /></button> : <span className="ib ghost" />} /><div className={'scr' + (cart.length ? ' cart2' : ' narrow')}>
    {!cart.length ? <div className="emp"><div className="emp-i"><CartArt /></div><h3>Your cart is empty</h3><p>Browse our categories and add something you like.</p><button className="btn" onClick={() => tab('categories')}>Start shopping</button></div> : <>
      <div className="c2-main">
        <div className="c2-hd"><h2>Shopping cart</h2><span>{count} item{count === 1 ? '' : 's'}</span></div>
        {delivery.pinned && +dcfg.free_over > 0 && (dcfg.free_zones || []).includes(delivery.zone) && <div className={'fdb' + (delivery.free ? ' on' : '')} role="status"><div><b>{delivery.free ? '🎉 Free delivery unlocked' : `Add ৳${delivery.freeLeft} more for free delivery`}</b><small>Cash on Delivery orders over ৳{+dcfg.free_over}</small></div><i><em style={{ width: Math.min(100, (subtotal - disc) / dcfg.free_over * 100) + '%' }} /></i></div>}
        <div className="c2-list">{cart.map(i => <CartItem key={i.key} i={i} qty={qty} />)}</div>
        <button type="button" className="c2-back" onClick={() => tab('home')}><Icon n="back" />Continue shopping</button>
        {coupon ? <div className="cpn on"><span>🎟️</span><div><b>{coupon.code} applied</b><small>{coupon.free_delivery ? 'Free delivery' : `−৳${Math.round(coupon.discount)}`}{coupon.shop_id ? ' · on ' + shopName(coupon.shop_id, shops) + ' items' : ''} · Cash on Delivery</small></div><button type="button" onClick={dropCoupon}>Remove</button></div>
        : <form className="promo" onSubmit={e => { e.preventDefault(); applyCode(promo) }}><input placeholder="Coupon code" aria-label="Coupon code" autoCapitalize="characters" autoComplete="off" maxLength={20} value={promo} onChange={e => setPromo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /><button type="submit" disabled={cbusy}>{cbusy ? '…' : 'Apply'}</button></form>}
        {!coupon && pubC.length > 0 && <div className="vch" role="list" aria-label="Coupons you can use">{pubC.slice(0, 6).map(c => <button type="button" role="listitem" key={c.code} className="vc" disabled={cbusy} onClick={() => applyCode(c.code)}><b>{vText(c)}</b><small>{c.shop_id ? shopName(c.shop_id, shops) : 'All of Everymarkt'}{c.min_order > 0 ? ` · ৳${+c.min_order}+` : ''}{c.first_order_only ? ' · first order' : ''}</small><em>{c.code}</em></button>)}</div>}
      </div>
      <aside className="c2-pay" aria-label="Payment info">
        <h3>Payment info</h3>
        <p className="c2-l">Payment method</p>
        <div className="c2-m" role="radiogroup" aria-label="Payment method">{PAYS.map(([n, d], k) => <button key={n} type="button" role="radio" aria-checked={pay === k} className={'c2-r' + (pay === k ? ' on' : '')} onClick={() => setPay(k)}><i aria-hidden="true" /><PayLogo k={k} /><span><b>{n}</b><small>{d}</small></span></button>)}</div>
        {!cod && (coupon || +dcfg.free_over > 0) && <p className="c2-note">Coupons and free delivery apply to Cash on Delivery only.</p>}
        <button type="button" className={'c2-dl' + (delivery.fee == null ? ' bad' : '')} onClick={() => go('address')}><Icon n="pin" /><span><small>Deliver to {loc.area || loc.city || 'your address'}</small><b>{delivery.fee == null ? OUT_MSG : delivery.label}</b></span><Icon n="chev" /></button>
        <div className="c2-sum">
          <div><span>Subtotal</span><span><Money v={subtotal} /></span></div>
          {disc > 0 && <div><span>Coupon {coupon?.code}</span><span className="c2-save">−<Money v={disc} /></span></div>}
          <div><span>Delivery</span><span className={delivery.fee == null ? 'dl-bad' : ''}>{delivery.free && delivery.base > 0 && <s className="dl-was">৳{delivery.base}</s>}{feeTxt(delivery)}</span></div>
          <div className="t"><span>Total</span><span><Money v={total} /></span></div>
        </div>
        <button type="button" className="c2-go" onClick={toCheckout}>Check out</button>
      </aside>
      <div className="c2-more"><Rail title="Add more to your order" list={cartSugg} {...gp} /></div></>}</div>
    {cart.length > 0 && <div className="buybar c2-bar"><div><small>Total · {count} item{count === 1 ? '' : 's'}</small><b><Money v={total} /></b></div><button className="btn buy" onClick={toCheckout}>Check out</button></div>}</>

  if (s === 'checkout') body = <><Hdr title="Delivery Details" back={back} /><div className="scr narrow"><Steps n={1} />
    {[['name', 'Full Name', 'name'], ['phone', 'Phone Number (+8801XXXXXXXXX)', 'tel'], ['address', 'House, Road, Area, City / District', 'street-address'], ['note', 'Delivery Instructions (Optional)', 'off']].map(([k, l, ac]) => <input key={k} className="inp" placeholder={l} autoComplete={ac} inputMode={k === 'phone' ? 'tel' : undefined} value={addr[k]} onChange={e => setAddr(a => ({ ...a, [k]: e.target.value }))} />)}
    <DeliveryCard d={delivery} />
    {!delivery.pinned ? <button type="button" className="btn o" onClick={() => go('address')}>📍 Pin your delivery location</button> : <button type="button" className="lk-chg" onClick={() => go('address')}>Change delivery location</button>}
    <div className="note">📦 Packed with care and delivered by Everymarkt.</div>
    <button className="btn" onClick={() => delivery.fee == null ? say(OUT_MSG, 3500) : !delivery.pinned ? (say(PIN_MSG, 3000), go('address')) : !addr.name.trim() ? say('Enter your full name') : !BDPHONE.test(addr.phone.replace(/[\s-]/g, '')) ? say('Enter a valid mobile number, like 01712345678', 2600) : !addr.address.trim() ? say('Enter your delivery address') : go('payment')}>Continue to Payment</button></div></>

  if (s === 'payment') body = <><Hdr title="Payment Method" back={back} /><div className="scr narrow"><Steps n={2} /><div className="mini"><span>{count} item{count === 1 ? '' : 's'} · {delivery.fee != null ? `Delivery ${delivery.free ? 'free' : '৳' + delivery.fee} · ${ZONE[delivery.zone]?.name || ''}` : 'Outside delivery area'}</span><b><Money v={total} /></b></div>
    {PAYS.map(([n, d], k) => <button key={n} className={'pay' + (pay === k ? ' on' : '')} onClick={() => setPay(k)}><PayLogo k={k} /><div><b>{n}</b><small>{d}</small></div><i /></button>)}
    {delivery.fee == null
      ? <div className="note" style={{ background: '#fff0f3cc', color: '#c62d4a' }}>⚠️ {OUT_MSG} Please choose a closer address.</div>
      : <div className="note" style={{ background: '#eaf8efcc', color: '#2a8a52' }}>{delivery.mode === 'courier' ? '📦' : '🛵'} {delivery.label}</div>}
    {!cod && (coupon || deliveryFor(loc, { subtotal: subtotal - (+coupon?.discount || 0), cod: true, freeCoupon: !!coupon?.free_delivery }).free) && <div className="note" style={{ background: '#fff4e5cc', color: '#9a5a00' }}>🎟️ Coupons and free delivery apply to Cash on Delivery orders. Choose Cash on Delivery to keep them.</div>}
    <div className="note" style={{ background: '#eaf8efcc', color: '#2a8a52' }}>🛡️ SSL Secured Payment — your information is always protected.</div>
    <button className="btn" disabled={busy || delivery.fee == null} onClick={place}>{delivery.fee == null ? '📦 Outside delivery area' : busy ? <i className="spin" /> : <>{pay === 1 ? 'Continue to bKash' : pay === 2 ? 'Pay Now' : 'Place Order'} · <Money v={total} /></>}</button></div></>

  if (s === 'bkash') body = <BkashPay total={total} cart={cart} promo="" addr={{ ...addr, lat: loc.lat, lng: loc.lng }} back={back} say={say} onDone={o => {
    setCart([]); say('Payment submitted. We are verifying it.', 3000)
    collapse(() => { depth.current = 1; try { history.pushState({ ms: 1 }, '') } catch { /* history blocked */ } setDir('fwd'); setStack([{ s: 'home' }, { s: 'done', order: o }]) })
  }} />

  if (s === 'done') body = <div className="scr ok narrow"><div className="tick">✓</div><h2 style={{ margin: '24px 0 4px' }}>Order Placed Successfully!</h2><div className="pill">Order #{cur.order.order_no}</div>
    <p style={{ color: '#8a817a', marginBottom: 30 }}>Thank you for choosing Everymarkt.<br />{cur.order.payment_status === 'verifying' ? 'We are verifying your bKash payment. We will confirm your order shortly.' : 'Your order will be delivered soon.'}</p>
    <button className="btn" onClick={() => go('tracking', { order: cur.order })}>Track Order</button><button className="btn o" style={{ marginTop: 12 }} onClick={() => tab('home')}>Continue Shopping</button></div>

  if (s === 'orders') { const { rows, n: on } = ordView, list = oflt === 'all' ? rows : rows.filter(r => oflt === 'active' ? r[1] < 3 : r[1] === 3)
    body = <div className="scr narrow ol2"><div className="ol-h"><h2>My Orders</h2>{orders.length > 0 && <small>{on.active ? `${on.active} active · ` : ''}{on.all} order{on.all === 1 ? '' : 's'}</small>}</div>
      {orders.length > 0 && <div className="chips ochips">{[['all', 'All', on.all], ['active', 'Active', on.active], ['done', 'Delivered', on.done]].map(([k, l, c]) => <button key={k} className={oflt === k ? 'on' : ''} onClick={() => setOflt(k)}>{l}<span className="cnt">{c}</span></button>)}</div>}
      {!orders.length ? <div className="emp"><div className="emp-i"><OrdersArt /></div><h3>No orders yet</h3><p>Your orders and their live status will show up here.</p><button className="btn" onClick={() => tab('home')}>Start shopping</button></div>
        : !list.length ? <p className="empty">No {oflt === 'active' ? 'active' : 'delivered'} orders.</p> : list.map(([o, st]) => <OrderCard key={o.id} o={o} st={st} ret={retBy.get(String(o.id))} open={openTrack} />)}</div> }

  if (s === 'tracking') { const o = orders.find(x => x.id === cur.order.id) || cur.order, st0 = liveSt[o.order_no] ?? stIx(o), st = st0 >= 0 && st0 <= 4 ? st0 : 0, t = dOf(o.created_at), its = Array.isArray(o.items) ? o.items : [], ad = o.address || {}, sub = its.reduce((x, i) => x + amt(i.price) * (+i.qty || 1), 0), df = o.delivery_fee == null ? null : amt(o.delivery_fee), dc = Math.max(0, sub + (df || 0) - amt(o.total))
    const cour = modeOf(o) === 'courier', z = orderZone(o), fin = st === 3, off = st === 4
    const pst = o.payment === 'bKash' ? (o.payment_status === 'paid' ? ['Paid', 'ok'] : o.payment_status === 'verifying' ? ['Verifying', 'wait'] : ['Not paid', 'no']) : null
    const sub2 = off ? 'This order was cancelled' : ['We have received your order', 'Your order is being packed', 'Your package is on the way', 'Your package has been delivered'][st]
    const eta = off ? 'Cancelled' : fin ? 'Delivered' : (ZONE[z]?.eta || (cour ? '1–4 days' : 'Today or tomorrow'))
    const note = off ? ['This order was cancelled', 'no'] : [['Order received. We will confirm it shortly', 'wait'], ['Your order is confirmed and being packed', 'ok'], ['Your order is confirmed and in transit', 'ok'], ['Delivered. Thank you for shopping with Everymarkt', 'ok']][st]
    const sub3 = i => { const p = byId.get(String(i.id)); return p?.brand || cats.find(c => String(c.id) === String(p?.category_id))?.name || 'Item' }
    const cpy = () => copyText(String(o.order_no), say, 'Order ID copied')
    const track = () => {
      if (fin || off) return reorder(o)
      const u = cour && safeUrl(o.courier_url); if (u) return void window.open(u, '_blank', 'noopener,noreferrer')
      const el = document.getElementById('os-live')?.firstElementChild
      if (el) return el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
      safe(() => api.getOrders(user?.id), null).then(l => { if (Array.isArray(l)) setOrders(l); say(l ? 'Status is up to date: ' + stLabel(l.find(x => x.id === o.id)?.status ?? st) : 'Could not refresh. Check your connection.', 2400) })
    }
    body = <><Hdr title="Order Status" back={back} right={<button type="button" className="ib" aria-label="Copy order ID" onClick={cpy}><Icon n="copy" /></button>} /><div className="scr narrow os2">
      <div className="os-hero"><OrderArt st={st} /><h2>{off ? 'Order cancelled' : 'Order Status'}</h2><p>{sub2}</p></div>
      {!off && <ol className="os-st" aria-label={'Status: ' + stLabel(st)}>{STEPS.map((l, i) => <li key={l} className={i < st || fin ? 'dn' : i === st ? 'cur' : ''} aria-current={i === st ? 'step' : undefined}><i />{l}</li>)}</ol>}
      {its.length > 0 && <section className="os-card os-items">{its.map((i, k) => <div className="os-it" key={i.key || k}><div className="os-pic"><Pic p={i} /></div><div className="os-tx"><small>{sub3(i)}</small><b>{i.name}</b><span>{i.variant && i.variant !== 'Standard' ? 'Size : ' + i.variant + ' · ' : ''}Qty : {+i.qty || 1}</span></div><b className="os-pr">{taka(amt(i.price) * (+i.qty || 1))}</b></div>)}</section>}
      <section className="os-card os-sum"><h5>Order Summary</h5>
        <div className="os-r"><span>Order ID</span><b className="os-id">{o.order_no}<button type="button" aria-label="Copy order ID" onClick={cpy}><Icon n="copy" /></button></b></div>
        {t && <div className="os-r"><span>Order date</span><b>{t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, {t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b></div>}
        {(ad.address || ad.name) && <div className="os-r"><span>Shipping address</span><b className="os-ad">{ad.address || ad.name}{ad.address && ad.name && <small>{ad.name}{ad.phone ? ' · ' + ad.phone : ''}</small>}</b></div>}
        {o.payment && <div className="os-r"><span>Payment</span><b>{o.payment}{pst && <em className={'os-chip ' + pst[1]}>{pst[0]}</em>}</b></div>}
        <div className="os-r"><span>{cour && o.courier_tracking ? 'Tracking ID' : 'Delivery by'}</span><b>{cour ? (o.courier_tracking || o.courier_name || 'Partner courier') : 'Everymarkt rider'}</b></div>
        <div className="os-r"><span>{fin ? 'Delivery' : 'Estimated delivery'}</span><b className={fin ? 'g' : ''}>{eta}</b></div>
        <div className="os-bill"><div className="os-r"><span>Subtotal</span><b>{taka(sub)}</b></div>{dc > 0.5 && <div className="os-r g"><span>Discount</span><b>−{taka(dc)}</b></div>}<div className="os-r"><span>Delivery{o.delivery_km != null && Number.isFinite(+o.delivery_km) ? ` · ${(+o.delivery_km).toFixed(1)} km` : ''}</span><b className={df == null ? 'g' : ''}>{df == null ? 'Free' : taka(df)}</b></div><div className="os-tot"><span>Total</span><b>{taka(amt(o.total))}</b></div></div></section>
      <div className="os-cta"><button type="button" className="os-go" onClick={track}>{fin || off ? 'Order again' : 'Track order'}</button><p className={'os-note ' + note[1]} role="status">{note[0]}</p></div>
      <div id="os-live"><LiveTrack o={o} st={st} /></div>
      {!cour && dcfg.require_code && <DeliveryCode o={o} st={st} />}
      <ReturnCard o={o} st={st} ret={retBy.get(String(o.id))} onStart={() => (authed ? go('return', { order: { ...o, status: st } }) : needLogin('login'))} />
    </div></> }

  if (s === 'return') body = <ReturnScreen o={cur.order} user={user} back={back} say={say} onDone={r => { if (r) setRets(a => [r, ...a]); say('Request sent. We will update you here and in your notifications.', 3200); back() }} />

  if (s === 'profile') body = <Profile {...{ user, admin, tab, go, pay, setPay, say }} wishCount={wish.length} place={loc.area || loc.city} onLogout={logout} authed={authed} onLogin={goLogin} unread={unread} onBell={openBell} active={actN} fee={+dcfg.inner_fee || 40} orderN={orders.length} followN={following.size} recentN={recent.length} onClearRecent={clearRecent} onShops={toShops} onSaveMe={saveMe} />

  if (s === 'address') body = <AddressScreen key="addr" loc={loc} back={back} onSave={saveLoc} />

  if (s === 'wishlist') body = <><Hdr title="Wishlist" back={back} /><div className="scr">{wishList.length > 0 && <div className="wl-al"><span>🔔</span><p>{realUid(user) ? 'We will notify you when a saved item is back in stock or its price drops.' : 'Log in and we will notify you when a saved item is back in stock or its price drops.'}</p></div>}<Grid list={wishList} loading={loading} {...gp} /></div></>

  if (s === 'manage') body = !admin ? <><Hdr title="Store" back={back} /><div className="scr narrow"><div className="note">🔒 Only store admins can manage categories and products.</div></div></> : <><Hdr title="Manage Store" back={back} /><div className="scr narrow">
    <div className="sec">Add Category</div>
    <div className="row" style={{ gap: 8 }}><input className="inp" style={{ width: 70, textAlign: 'center', marginBottom: 0 }} value={nc.icon} onChange={e => setNc(c => ({ ...c, icon: e.target.value }))} /><input className="inp" style={{ marginBottom: 0 }} placeholder="e.g. Lubricants, Pregnancy Tests" value={nc.name} onChange={e => setNc(c => ({ ...c, name: e.target.value }))} /></div>
    <button className="btn" style={{ margin: '12px 0 20px' }} onClick={() => { if (!nc.name.trim()) return say('Enter category name'); adminDo(async () => { await api.addCategory(nc.name.trim(), nc.icon || '🛍️'); setNc({ name: '', icon: '🛍️' }) }, 'Category added') }}>Add Category</button>
    {cats.map(c => <div key={c.id} className="menu"><span><CatIcon c={c} /></span><span>{c.name}</span><span role="button" aria-label={`Delete ${c.name}`} onClick={() => adminDo(() => api.deleteCategory(c.id), 'Category deleted')}>🗑️</span></div>)}
    <div className="sec" style={{ marginTop: 22 }}>Add Product</div>
    <input className="inp" placeholder="Product name" value={np.name} onChange={e => setNp(p => ({ ...p, name: e.target.value }))} />
    <input className="inp" type="number" inputMode="decimal" placeholder="Price (৳)" value={np.price} onChange={e => setNp(p => ({ ...p, price: e.target.value }))} />
    <input className="inp" placeholder="Image URL (optional)" value={np.image_url} onChange={e => setNp(p => ({ ...p, image_url: e.target.value }))} />
    <select className="inp" value={np.category_id} onChange={e => setNp(p => ({ ...p, category_id: e.target.value }))}><option value="">Select category</option>{cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
    <button className="btn" onClick={() => { if (!np.name || !np.price || !np.category_id) return say('Fill all fields'); adminDo(async () => { await api.addProduct({ ...np, price: +np.price, image_url: np.image_url || null }); setNp({ name: '', price: '', category_id: '', image_url: '' }) }, 'Product added') }}>Add Product</button></div></>

  return <div className="app">{!['ob', 'auth'].includes(s) && <Nav {...{ s, count, tab, onSearch: openSearch }} />}<main className="main"><div key={s + stack.length} className={'pg ' + dir}>{body}</div></main><Toast api={toastR} />{gate && <LoginSheet why={gate} onLogin={() => openAuth('login')} onSignup={() => openAuth('signup')} onGoogle={googleGate} onClose={() => setGate(null)} />}</div>
}


const GATE_TXT = {
  checkout: ['Log in to place your order', 'Your cart is saved. Log in or sign up to checkout and track your delivery.'],
  ask: ['Log in to ask the seller', 'Log in or sign up to send your question and see the answer here.'],
  follow: ['Log in to follow shops', 'Log in or sign up to hear about new products and deals.'],
  notifications: ['Log in to see updates', 'Log in or sign up to get order updates and seller answers.'],
  login: ['Log in to continue', 'Please log in or sign up to continue.'],
}
function LoginSheet({ why, onLogin, onSignup, onGoogle, onClose }) {
  const [t, d] = GATE_TXT[why] || GATE_TXT.login, [dy, setDy] = useState(0), [mode, setMode] = useState(''), y0 = useRef(null), ref = useRef(null)
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k)
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev }
  }, [onClose])
  // swipe the sheet down to dismiss (only when it is scrolled to the top)
  const ts = e => { y0.current = ref.current && ref.current.scrollTop <= 0 ? e.touches[0].clientY : null }
  const tm = e => { if (y0.current == null) return; const v = e.touches[0].clientY - y0.current; if (v > 0) { setMode('drag'); setDy(v) } }
  const te = () => { if (y0.current == null) return; y0.current = null; setMode('rel'); if (dy > 110) onClose(); else setDy(0) }
  return <div className="gt-bg" onClick={onClose}><div ref={ref} className={'gt ' + mode} style={dy ? { transform: `translateY(${dy}px)` } : undefined} role="dialog" aria-modal="true" aria-label={t} onClick={e => e.stopPropagation()} onTouchStart={ts} onTouchMove={tm} onTouchEnd={te} onTouchCancel={te}>
    <span className="gt-bar" aria-hidden="true" /><button type="button" className="gt-x" aria-label="Close" onClick={onClose}>✕</button>
    <span className="gt-ic"><Icon n="lock" /></span><h3>{t}</h3><p>{d}</p>
    <div className="gt-pts" aria-hidden="true"><span><i><Icon n="shield" /></i>Verified sellers</span><span><i><Icon n="truck" /></i>Fast delivery</span><span><i><Icon n="box" /></i>Track orders</span></div>
    <button type="button" className="btn gg" onClick={onGoogle}><GoogleG />Continue with Google</button>
    <div className="gt-or"><span>or</span></div>
    <button type="button" className="btn" onClick={onLogin}>Log in with email</button>
    <button type="button" className="btn o" onClick={onSignup}>Create new account</button>
    <button type="button" className="gt-no" onClick={onClose}>Not now, keep browsing</button>
    <p className="gt-fine"><Icon n="lock" />Private by design · Your data stays safe</p></div></div>
}

function safeAdmin(u) { try { return api.isAdmin(u) } catch { return false } }

// Shop-only coupons shown on the product and shop pages. Tapping one keeps it for the cart.
const VCACHE = new Map()
const vText = c => c.kind === 'percent' ? `${+c.value}% off${c.max_discount ? ' (up to ৳' + (+c.max_discount) + ')' : ''}` : c.kind === 'amount' ? `৳${+c.value} off` : 'Free delivery'
function ShopVouchers({ shopId, keepCode }) {
  const [list, setList] = useState(() => VCACHE.get(shopId) || NONE)
  useEffect(() => { if (!shopId) return; let on = true; api.getPublicCoupons([shopId]).then(r => { const v = (r || []).filter(c => c.shop_id === shopId); VCACHE.set(shopId, v); on && setList(v) }); return () => { on = false } }, [shopId])
  if (!list.length) return null
  return <div className="vch" role="list" aria-label="Shop vouchers">{list.map(c => <button type="button" role="listitem" key={c.code} className="vc" onClick={() => keepCode?.(c.code)}><b>{vText(c)}</b><small>{c.min_order > 0 ? `On ৳${+c.min_order}+ from this shop` : 'On this shop'}{c.ends_at ? ' · ends ' + new Date(c.ends_at).toLocaleDateString([], { day: 'numeric', month: 'short' }) : ''}</small><em>{c.code}</em></button>)}</div>
}

function ShopScreen({ shop, prods, loading, back, gp, follow, keepCode = null }) {
  const [q, setQ] = useState(''), [fc, setFc] = useState(null), followed = !!shop.id && !!follow?.on.has(shop.id)
  useEffect(() => { let on = true; if (shop.id) api.getFollowerCount(shop.id).then(n => on && setFc(n)); return () => { on = false } }, [shop.id])
  const list = useMemo(() => prods.filter(x => x.shop_id === shop.id), [prods, shop.id])
  const shown = useMemo(() => { const k = q.trim().toLowerCase(); return k ? list.filter(x => `${x.name} ${x.brand || ''} ${x.tag || ''}`.toLowerCase().includes(k)) : list }, [list, q])
  const name = shop.name || 'Shop'
  return <><Hdr title={name} back={back} /><div className="scr">
    {shop.cover_url && <div className="shp-cv"><img src={shop.cover_url} alt="" decoding="async" fetchpriority="high" draggable="false" /></div>}
    <div className={'shp' + (shop.cover_url ? ' has-cv' : '')}><span className="shp-lg">{shop.logo_url ? <img src={shop.logo_url} alt="" decoding="async" draggable="false" /> : <em>{name.trim().charAt(0).toUpperCase()}</em>}</span>
      <div className="shp-t"><b>{name}<i className="vf">✓</i></b><small>{shop.city ? 'Seller · ' + shop.city : 'Verified seller on Everymarkt'}</small><span className="shp-n">{loading ? 'Loading…' : list.length + (list.length === 1 ? ' product' : ' products')}{fc != null && ' · ' + fc + (fc === 1 ? ' follower' : ' followers')}</span></div>
      {shop.id && follow && <button className={'fol' + (followed ? ' on' : '')} aria-pressed={followed} onClick={async () => { const r = await follow.toggle(shop.id); if (r != null) setFc(c => c == null ? c : Math.max(0, c + (r ? 1 : -1))) }}>{followed ? 'Following ✓' : '+ Follow'}</button>}</div>
    <ShopVouchers shopId={shop.id} keepCode={keepCode} />
    <Fulfil />
    {list.length > 6 && <div className="tools"><div className="search">🔍<input placeholder={`Search ${name}...`} value={q} onChange={e => setQ(e.target.value)} /></div></div>}
    <Grid list={shown} loading={loading} {...gp} />
  </div></>
}

function ProductScreen({ p, back, addToCart, count, go, liked, like, prods = [], open, wish, shop = null, user = null, say = () => {}, login = null, seen = NONE, keepCode = null, byId = null }) {
  const [v, setV] = useState(p.variants?.[0]), [added, setAdded] = useState(false), [n, setN] = useState(1)
  const t = useRef(0)
  useEffect(() => () => clearTimeout(t.current), [])
  const price = p.price * (v?.mult || 1), st = stockOf(p), out = st === 0, maxQ = st == null ? 20 : Math.max(1, Math.min(20, st))
  const add = () => { if (out) return; addToCart(p, v, n); setAdded(true); clearTimeout(t.current); t.current = setTimeout(() => setAdded(false), 1200) }
  const more = () => { if (n >= maxQ) { if (st != null) say(`Only ${st} in stock`); return } setN(n + 1) }
  const multi = (p.variants || []).length > 1
  const sugg = useMemo(() => suggest(prods, [p], new Set([p.id]), 8), [prods, p])
  const deal = api.dealLive(p), [alsoIds, setAlsoIds] = useState([])
  useEffect(() => { let on = true; api.getAlsoBought(p.id, 8).then(r => on && setAlsoIds(r)); return () => { on = false } }, [p.id])
  // the shared id lookup from the app is reused instead of building a new one for the whole catalogue
  const also = useMemo(() => { const m = byId || new Map(prods.map(x => [String(x.id), x])); return alsoIds.map(id => m.get(String(id))).filter(Boolean) }, [alsoIds, prods, byId])
  // More from this shop: in stock first, then best rated / most reviewed, never the product itself or "also bought" repeats
  const moreShop = useMemo(() => { if (!p.shop_id) return NONE; const skip = new Set([p.id, ...also.map(x => x.id)]); return prods.filter(x => x.shop_id === p.shop_id && !skip.has(x.id) && x.is_active !== false).sort((a, b) => (stockOf(a) === 0) - (stockOf(b) === 0) || (+b.rating || 0) - (+a.rating || 0) || (+b.reviews || 0) - (+a.reviews || 0)).slice(0, 10) }, [prods, p.id, p.shop_id, also])
  const seenHere = useMemo(() => seen.filter(x => x.id !== p.id).slice(0, 10), [seen, p.id])
  const shopObj = shop?.id ? shop : p.shop_id ? { id: p.shop_id, name: 'this shop' } : null
  return <><Hdr title="Details" back={back} right={<button className="ib" aria-label="Open cart" onClick={() => go('cart')}><Icon n="bag" />{count > 0 && <em className="cb" key={count}>{count}</em>}</button>} />
    <div className="scr pd"><div className="pdp"><Gallery p={p} /><div className="fadeUp pdp-info">
      <small className="pk">{[p.brand, p.tag].filter(Boolean).join(' · ') || 'Everymarkt'}</small>
      <div className="row"><h3>{p.name}</h3><div className="pacts"><button className="ib shr" aria-label="Share this product" onClick={() => shareProduct(p, say)}><Icon n="share" /></button><Heart on={liked} toggle={() => like(p.id)} inl /></div></div>
      {deal && <div className="dealbar"><b className="rt"><i className="rt-i bolt sm"><BoltIc /></i>Flash deal -{api.dealPct(p)}%</b><span>Ends in <Countdown end={p.deal_ends_at} /></span></div>}
      {/* only real reviews get stars; a product without reviews says "New" instead of a made-up rating */}
      {(p.reviews || 0) > 0 && p.rating != null
        ? <small style={{ color: '#8a817a' }}>★ {Number(p.rating).toFixed(1)} ({p.reviews > 999 ? (p.reviews / 1000).toFixed(1) + 'k' : p.reviews} review{p.reviews === 1 ? '' : 's'})</small>
        : <small style={{ color: '#8a817a' }}>New on Everymarkt · no reviews yet</small>}
      {out ? <div className="stl so" role="status"><i />Sold out · check back soon</div> : st != null && st <= LOW ? <div className="stl" role="status"><i />Only {st} left in stock · order soon</div> : null}
      {shop ? (() => { const sh = shop.id ? shop : { id: p.shop_id, name: 'Marketplace seller' }; const openShop = () => go('shop', { shop: sh }); return <div className="store link" role="button" tabIndex={0} aria-label={'View shop ' + (sh.name || '')} onClick={openShop} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openShop() } }}><span className="sl shop">{sh.logo_url ? <img src={sh.logo_url} alt="" decoding="async" draggable="false" /> : <em>{(sh.name || 'S').trim().charAt(0).toUpperCase()}</em>}</span><div><b>{sh.name || 'Marketplace seller'}<i className="vf">✓</i></b><small>{sh.city ? 'Seller · ' + sh.city : 'Verified seller on Everymarkt'}</small></div><span className="fl">View shop</span></div> })()
        : <div className="store"><span className="sl"><Glyph v="🛡️" /></span><div><b><span className="bp">Every</span><span className="bi">markt</span> Store<i className="vf">✓</i></b><small>Official store</small></div><span className="fl">Verified</span></div>}
      {p.shop_id && <ShopVouchers shopId={p.shop_id} keepCode={keepCode} />}
      {p.shop_id && <Fulfil shop={shop?.id ? shop : null} />}
      <div className="opt"><div className="opt-l">{multi && <><span>Select option</span><div className="var">{p.variants.map(x => <button key={x.label} className={v?.label === x.label ? 'on' : ''} onClick={() => setV(x)}>{x.label}</button>)}</div></>}</div>
        <div className="opt-r"><span>QTY</span><div className="qty"><button aria-label="Decrease" onClick={() => setN(x => Math.max(1, x - 1))}>−</button><span className="qn">{n}</span><button aria-label="Increase" onClick={more}>+</button></div></div></div>
      <div className="dsc"><h5>Description</h5><ul className="ck">{(p.features || []).filter(f => !/discre/i.test(f)).map(f => <li key={f}>{f}</li>)}</ul></div></div></div>
      {also.length > 0 && <Rail title="Customers also bought" list={also} add={addToCart} open={open} wish={wish} like={like} />}
      {p.shop_id && <QA p={p} user={user} say={say} login={login} />}
      {moreShop.length > 0 && <Rail title={'More from ' + (shopObj?.name || 'this shop')} action={shopObj?.id && <a onClick={() => go('shop', { shop: shopObj })}>View shop</a>} list={moreShop} add={addToCart} open={open} wish={wish} like={like} />}
      {sugg.length > 0 && <Rail title="You may also like" list={sugg} add={addToCart} open={open} wish={wish} like={like} />}
      {seenHere.length > 0 && <Rail title="Recently viewed" list={seenHere} add={addToCart} open={open} wish={wish} like={like} />}</div>
    <div className="buybar"><div><small>Total price</small><b><Money v={price * n} />{deal && <s className="old">{taka(p.old_price * (v?.mult || 1) * n)}</s>}</b></div><button className={'btn buy' + (added ? ' done' : '')} disabled={out} onClick={add}><Icon n="bag" />{out ? 'Sold out' : added ? 'Added ✓' : 'Add to Cart'}</button></div></>
}
/* ===== Motion system: every effect animates transform / opacity only, so the GPU does the work ===== */

/* ===== Welcome screen: brand plum, doodle pattern, hand-drawn mascot ===== */
/* ================= Home v2: modern mobile shopping layout (same Everymarkt colours) =================
   Loaded last by useLiquid(), so these rules win over the older ones without editing them. */
