// Each plugin bundles its own store. The browser's storage event only reaches
// other windows, so local changes also notify the other bundles in this one.

const ICONS_KEY = 'dsh.silicon-based.model-picker.show-icons'
const RAIL_WIDTH_KEY = 'dsh.silicon-based.model-picker.rail-width'
const LOCAL_CHANGE = 'dsh.silicon-based.model-picker.change'
const source = Symbol()
export const RAIL_WIDTH_DEFAULT = 176
export const RAIL_WIDTH_MIN = 110
export const RAIL_WIDTH_MAX = 360

export const clampRailWidth = value => Math.min(RAIL_WIDTH_MAX, Math.max(RAIL_WIDTH_MIN, value))

let snapshot = { showModelIcons: true }
let railWidth = RAIL_WIDTH_DEFAULT
let railWidthStored = null
let memoryOnly = false
let memoryRailOnly = false
const listeners = new Set()
const railListeners = new Set()
const userChangeListeners = new Set()

function emit(set) { for (const notify of [...set]) notify() }
function publish(field, value, fromHost) {
  if (!fromHost) emit(userChangeListeners)
  window.dispatchEvent?.(new CustomEvent(LOCAL_CHANGE, { detail: { source, field, value, fromHost } }))
}

function receive({ detail }) {
  if (!detail || detail.source === source) return
  const { field, value, fromHost } = detail
  if (field === 'showModelIcons' && typeof value === 'boolean') {
    if (snapshot.showModelIcons === value) return
    snapshot = { showModelIcons: value }
    emit(listeners)
  } else if (field === 'railWidth' && Number.isFinite(value)) {
    railWidthStored = railWidth = clampRailWidth(value)
    emit(railListeners)
  } else return
  if (!fromHost) emit(userChangeListeners)
}

function readRailFromStorage() {
  try {
    const raw = window.localStorage?.getItem(RAIL_WIDTH_KEY)
    const value = raw === null || raw === undefined || raw === '' ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? clampRailWidth(value) : null
  } catch {
    return railWidthStored
  }
}

function restoreFromStorage() {
  try {
    const showModelIcons = window.localStorage.getItem(ICONS_KEY) !== 'false'
    if (showModelIcons !== snapshot.showModelIcons) snapshot = { showModelIcons }
    const nextRail = readRailFromStorage()
    railWidthStored = nextRail
    railWidth = nextRail ?? RAIL_WIDTH_DEFAULT
    memoryOnly = false
    memoryRailOnly = false
  } catch {
    // Keep the last usable value if storage is inaccessible.
  }
}

function onStorage(event) {
  if (event.key === null || event.key === ICONS_KEY) {
    const prevIcons = snapshot
    try {
      const next = window.localStorage.getItem(ICONS_KEY) !== 'false'
      if (next !== snapshot.showModelIcons) snapshot = { showModelIcons: next }
      if (snapshot !== prevIcons) emit(listeners)
    } catch { /* ignore */ }
  }
  if (event.key === null || event.key === RAIL_WIDTH_KEY) {
    const nextRail = event.newValue === null ? null : Number(event.newValue)
    railWidthStored = nextRail !== null && Number.isFinite(nextRail) ? clampRailWidth(nextRail) : null
    const nextW = railWidthStored ?? RAIL_WIDTH_DEFAULT
    if (nextW !== railWidth) {
      railWidth = nextW
      emit(railListeners)
    }
  }
}

let attached = false
function syncWindowAttachment() {
  const need = listeners.size > 0 || railListeners.size > 0 || userChangeListeners.size > 0
  if (need && !attached) {
    attached = true
    window.addEventListener?.('storage', onStorage)
    window.addEventListener?.(LOCAL_CHANGE, receive)
  } else if (!need && attached) {
    attached = false
    window.removeEventListener?.('storage', onStorage)
    window.removeEventListener?.(LOCAL_CHANGE, receive)
  }
}

export const pickerPreferences = {
  getSnapshot() {
    if (!listeners.size && !memoryOnly) {
      try {
        const showModelIcons = window.localStorage.getItem(ICONS_KEY) !== 'false'
        if (showModelIcons !== snapshot.showModelIcons) snapshot = { showModelIcons }
      } catch { /* ignore */ }
    }
    return snapshot
  },
  subscribe(notify) {
    const wasEmpty = listeners.size === 0
    listeners.add(notify)
    syncWindowAttachment()
    if (wasEmpty) {
      try { restoreFromStorage() } catch { /* ignore */ }
      emit(railListeners)
    }
    let active = true
    return () => {
      if (!active) return
      active = false
      listeners.delete(notify)
      syncWindowAttachment()
    }
  },
}

export function setShowModelIcons(value, { fromHost = false } = {}) {
  const next = value !== false
  if (next !== snapshot.showModelIcons) snapshot = { showModelIcons: next }
  try { window.localStorage.setItem(ICONS_KEY, String(next)); memoryOnly = false } catch { memoryOnly = true }
  emit(listeners)
  publish('showModelIcons', next, fromHost)
}

export function getRailWidthSnapshot() {
  return railWidth
}

export function getStoredRailWidth() {
  return railWidthStored
}

export function subscribeRailWidth(notify) {
  const wasEmpty = railListeners.size === 0
  railListeners.add(notify)
  syncWindowAttachment()
  if (wasEmpty && !memoryRailOnly) restoreFromStorage()
  let active = true
  return () => {
    if (!active) return
    active = false
    railListeners.delete(notify)
    syncWindowAttachment()
  }
}

export function setRailWidth(value, { fromHost = false } = {}) {
  const clamped = Number.isFinite(value) ? clampRailWidth(value) : RAIL_WIDTH_DEFAULT
  railWidthStored = clamped
  if (clamped !== railWidth) railWidth = clamped
  try { window.localStorage?.setItem(RAIL_WIDTH_KEY, String(clamped)); memoryRailOnly = false } catch { memoryRailOnly = true }
  emit(railListeners)
  publish('railWidth', clamped, fromHost)
}

export function applyHostPickerPreferences(data) {
  if (!data || typeof data !== 'object') return
  if (typeof data.showModelIcons === 'boolean' && data.showModelIcons !== pickerPreferences.getSnapshot().showModelIcons) {
    setShowModelIcons(data.showModelIcons, { fromHost: true })
  }
  if (typeof data.railWidth === 'number' && Number.isFinite(data.railWidth)) {
    const next = clampRailWidth(data.railWidth)
    if (next !== railWidth || data.railWidth !== railWidthStored) setRailWidth(next, { fromHost: true })
  }
}

export function onPickerUserChange(listener) {
  if (!attached) restoreFromStorage()
  userChangeListeners.add(listener)
  syncWindowAttachment()
  return () => {
    userChangeListeners.delete(listener)
    syncWindowAttachment()
  }
}
