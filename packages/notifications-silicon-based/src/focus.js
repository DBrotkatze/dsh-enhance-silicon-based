/**
 * Report whether the DSH window is focused so the Host can honor the
 * "notify when focused" setting. Notifications are emitted by the Host, which
 * cannot see the desktop window; this small authenticated report is the only
 * bridge, and it stays entirely local.
 */
const FOCUS_PATH = 'api/notifications-silicon-based/focus'

/** Refresh a focused report well inside the Host's freshness window. */
const HEARTBEAT_MS = 20_000

export function installFocusReporter(form) {
  if (typeof document === 'undefined' || typeof globalThis.fetch !== 'function') return

  // Several windows can be open at once; the Host tracks each one separately.
  const client = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  let timer
  let reported = false
  let disposed = false

  function send(value) {
    try {
      void globalThis.fetch(FOCUS_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        keepalive: true,
        body: JSON.stringify({ client, focused: value }),
      }).catch(() => {})
    } catch {
      // Focus reporting is best-effort; notifications must keep working.
    }
  }

  function report() {
    if (disposed) return
    const settings = form.getSnapshot().value
    const active = document.visibilityState !== 'hidden' && settings?.enabled !== false && !settings?.whenFocused
    const value = active && document.hasFocus()
    if (reported !== value || (timer === undefined && value)) send(value)
    reported = value
    if (!active) {
      clearTimeout(timer)
      timer = undefined
    } else if (timer === undefined) {
      // Check visible windows in case a focus event was missed. Only renew a positive report.
      timer = setTimeout(() => {
        timer = undefined
        report()
      }, HEARTBEAT_MS)
    }
  }

  globalThis.addEventListener('focus', report)
  globalThis.addEventListener('blur', report)
  document.addEventListener('visibilitychange', report)
  const unsubscribe = form.subscribe(report)
  report()

  return () => {
    disposed = true
    unsubscribe()
    clearTimeout(timer)
    globalThis.removeEventListener('focus', report)
    globalThis.removeEventListener('blur', report)
    document.removeEventListener('visibilitychange', report)
    if (reported) send(false)
  }
}
