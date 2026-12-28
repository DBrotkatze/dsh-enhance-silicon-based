import { resolveSelectable, seasonalEffect } from './effects/registry.js'
import { createHostConfig } from '../../../shared/host-config.js'

const storageKey = 'dsh.silicon-based.composer-effects.environment'
const listeners = new Set()

// Keep the current selection usable even when storage rejects writes.
let sessionEffect
let cachedEffect
let composerHostConfig

export function readComposerEffect() {
  if (sessionEffect !== undefined) return sessionEffect
  if (cachedEffect !== undefined) return cachedEffect
  try {
    const selected = resolveSelectable(window.localStorage?.getItem(storageKey))
    // Only cache while the storage listener can invalidate it.
    if (listeners.size) cachedEffect = selected
    return selected
  } catch {
    return resolveSelectable()
  }
}

function notify() {
  for (const listener of Array.from(listeners)) listener()
}

export function readActiveEffect(now = new Date()) {
  const seasonal = holidayEnabled() ? seasonalEffect(now) : undefined
  return seasonal ?? readComposerEffect()
}

// The existing Host switch is an opt-out. Outside the window it cannot turn
// the seasonal atmosphere on, and an opted-out user keeps their own choice.
let holidayForm

function holidayEnabled() {
  return holidayForm?.getSnapshot()?.value?.holiday !== false
}

export function isHolidayShowing(now = new Date()) {
  return holidayEnabled() && Boolean(seasonalEffect(now))
}

export function connectComposerSettings(form) {
  holidayForm = form
  const config = createHostConfig({
    id: 'composer-effects-silicon-based',
    defaults: { environment: resolveSelectable().id },
    collect: () => ({ environment: readComposerEffect().id }),
    apply: data => {
      if (composerHostConfig === config) applyPreference(data?.environment)
    },
  })
  composerHostConfig = config
  const unsubscribe = form.subscribe(() => {
    scheduleMidnight()
    notify()
  })
  scheduleMidnight()
  notify()
  return () => {
    unsubscribe()
    config.dispose()
    if (composerHostConfig !== config) return
    composerHostConfig = undefined
    holidayForm = undefined
    scheduleMidnight()
    notify()
  }
}

// The seasonal window is date-based, so React needs one notification when the
// local date rolls over even if the user does not type or open Settings.
let midnightTimer

function scheduleMidnight() {
  clearTimeout(midnightTimer)
  midnightTimer = undefined
  if (!listeners.size || !holidayForm || !holidayEnabled()) return
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  midnightTimer = setTimeout(() => {
    scheduleMidnight()
    notify()
  }, Math.max(1, next.getTime() - now.getTime()))
}

function onStorage(event) {
  if (event.key !== null && event.key !== storageKey) return
  sessionEffect = undefined
  cachedEffect = undefined
  notify()
}

export function subscribeComposerEffect(listener) {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('storage', onStorage)
    scheduleMidnight()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('storage', onStorage)
      cachedEffect = undefined
      scheduleMidnight()
    }
  }
}

export function writeComposerEffect(value) {
  applyPreference(value)
  void composerHostConfig?.sync().catch(() => { /* local choice already applied; Host sync is best-effort */ })
}

function applyPreference(value) {
  const next = resolveSelectable(value)
  cachedEffect = undefined
  try {
    window.localStorage.setItem(storageKey, next.id)
    sessionEffect = undefined
  } catch {
    sessionEffect = next
  }
  notify()
}
