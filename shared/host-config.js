// Client bridge to the Host config files owned by settings-silicon-based.
// localStorage stays the synchronous cache; the Host file is the durable authority.
// Contract:
// - Initial GET and every POST share one serial queue (never concurrent).
// - sync() returns a Promise that resolves once this batch is persisted on the
//   Host and rejects on failure (offline, malformed, exhausted conflicts).
// - A 409 conflict rebases local changes made since the last sync onto fresh
//   server data and retries; it never blindly rolls local edits back.
// - Local edits made while the initial GET is in flight are not overwritten by
//   that GET response; a push on the fresh revision persists them instead.
const API = '/api/settings-silicon-based/config'
const MAX_CONFLICT_RETRIES = 5

function clone(value) {
  if (value === undefined || value === null) return value
  return JSON.parse(JSON.stringify(value))
}

function deepEqual(a, b) {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  if (typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  }
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]))
}

export function createHostConfig({ id, collect, apply, defaults = {}, fetchImpl, force = false, onError, mergeFields = {} }) {
  const enabled = force || Boolean(globalThis.window?.__DSH_BOOT__)
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const instanceToken = Math.random().toString(36).slice(2)
  let revision = 0
  let serverData = {}
  let lastSynced
  let disposed = false
  let chain = Promise.resolve()
  let openBatch = null
  let dirty = false

  function enqueue(run) {
    const task = chain.then(run)
    chain = task.catch(() => { /* a failed save must not block the next one */ })
    return task
  }

  function assertOpen() {
    if (disposed) throw Object.assign(new Error('config bridge disposed'), { code: 'closed' })
  }

  function adoptRemote(data) {
    revision = data.revision ?? 0
    serverData = clone(data.data ?? {})
    const remote = { ...defaults, ...serverData }
    if (!dirty) {
      apply(remote)
      lastSynced = clone(collect())
      return
    }
    // Rebase against the last confirmed values. Merged local fields remain
    // unsaved until POST succeeds, including across successive conflicts.
    const merged = { ...remote }
    const local = collect()
    for (const key of Object.keys(local)) {
      if (lastSynced && deepEqual(local[key], lastSynced[key])) continue
      // Keep structured choices such as { provider, model } atomic unless explicitly opted in.
      merged[key] = Object.hasOwn(mergeFields, key)
        ? mergeFields[key](lastSynced?.[key], local[key], remote[key])
        : local[key]
    }
    lastSynced = clone(remote)
    if (!deepEqual(merged, local)) apply(merged)
  }

  const useChannel = enabled && typeof fetchImpl !== 'function'
    && typeof globalThis.window !== 'undefined'
    && typeof globalThis.BroadcastChannel === 'function'
  let channel = null
  if (useChannel) {
    try {
      channel = new globalThis.BroadcastChannel('dsh-silicon-host-config')
      channel.onmessage = (event) => {
        const msg = event?.data
        if (disposed || !msg || msg.type !== 'config-written' || msg.id !== id || msg.senderId === instanceToken) return
        if (!Number.isSafeInteger(msg.revision) || !msg.data || typeof msg.data !== 'object') return
        // Never advance the revision separately from its data. With unsaved
        // edits, a stale POST must conflict so that the Host can supply a fresh base.
        enqueue(() => {
          if (!disposed && !dirty && msg.revision > revision) adoptRemote(msg)
        })
      }
    } catch { channel = null }
  }

  async function request(method, body) {
    assertOpen()
    const res = await doFetch(
      method === 'GET' ? `${API}?id=${encodeURIComponent(id)}` : API,
      method === 'GET' ? undefined : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    const data = await res.json().catch(() => null)
    if (!res.ok || data?.ok !== true) {
      throw Object.assign(new Error(data?.message || `config ${method} failed (${res.status})`), {
        code: data?.code ?? 'http', status: res.status,
      })
    }
    return data
  }

  async function pushLoop() {
    dirty = true
    let attempts = 0
    while (true) {
      assertOpen()
      const sent = clone(collect())
      const payload = { ...defaults, ...serverData, ...sent }
      try {
        const res = await request('POST', { id, data: payload, revision })
        revision = res.revision ?? revision + 1
        serverData = clone(res.data && typeof res.data === 'object' ? res.data : payload)
        lastSynced = sent
        dirty = Boolean(openBatch)
        try { channel?.postMessage({ type: 'config-written', id, revision, data: serverData, senderId: instanceToken }) } catch { /* closed channel */ }
        return { ok: true, data: serverData }
      } catch (error) {
        if (error?.code !== 'conflict' || attempts >= MAX_CONFLICT_RETRIES) throw error
        attempts += 1
        const fresh = await request('GET')
        assertOpen()
        adoptRemote(fresh)
      }
    }
  }

  function sync() {
    if (!enabled) return Promise.resolve({ ok: true, localOnly: true })
    if (disposed) return Promise.reject(Object.assign(new Error('config bridge disposed'), { code: 'closed' }))
    dirty = true
    openBatch ??= enqueue(() => {
      openBatch = null
      return pushLoop()
    })
    return openBatch
  }

  function init() {
    if (!enabled || disposed) return Promise.resolve({ ok: false })
    return enqueue(async () => {
      try {
        const data = await request('GET')
        assertOpen()
        if (data.absent) {
          revision = data.revision ?? 0
          serverData = {}
          lastSynced = clone(defaults)
          if (openBatch) return { ok: true, deferredToQueuedPush: true }
          if (!deepEqual(collect(), defaults)) return await pushLoop()
        } else {
          adoptRemote(data)
        }
        return openBatch ? { ok: true, deferredToQueuedPush: true } : { ok: true, seeded: false }
      } catch (error) {
        if (disposed) return { ok: false }
        try { onError?.(error, 'init') } catch { /* observer cannot break init */ }
        return { ok: false, error }
      }
    })
  }

  // Capture the cache before the first queued GET so even synchronous edits
  // can be distinguished from untouched values in a stale local cache.
  if (enabled) {
    try { lastSynced = clone(collect()) } catch { /* unknown baseline: retain all fields on an early edit */ }
  }
  const ready = init()

  return {
    sync,
    ready,
    reload: () => init(),
    dispose() {
      disposed = true
      try { channel?.close() } catch { /* already closed */ }
      channel = null
    },
  }
}
