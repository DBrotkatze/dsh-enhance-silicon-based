// DSH owns discovery, invalidation on reconnect and sharing in-flight requests.
export function createModelCatalog(directories) {
  return {
    getSnapshot: () => directories.catalogState.getSnapshot(),
    subscribe: notify => directories.catalogState.subscribe(notify),
    async load() {
      if (directories.catalogState.getSnapshot().status === 'error') await directories.refreshCatalog()
      const state = await directories.readCatalog()
      return state.status === 'ready' ? state.value : null
    },
  }
}

export function normalizeModel(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || typeof value.provider !== 'string' || !value.provider
    || typeof value.model !== 'string' || !value.model) return null
  return { provider: value.provider, model: value.model }
}

function sameModel(left, right) {
  return left === right || left?.provider === right?.provider && left?.model === right?.model
}

// Keep idle snapshots stable for useSyncExternalStore.
const EMPTY = []

function sameSnapshot(left, right) {
  return left !== null && sameModel(left.current, right.current) && left.groups === right.groups
    && left.failures === right.failures && left.status === right.status && left.error === right.error
}

/** Reuse DSH's model objects. Only persist the selected provider and model. */
export function createModelDirectory(catalog, { readValue, onChange, errorText }) {
  const listeners = new Set()
  let cached = null
  let previousProp = normalizeModel(readValue())
  let current = previousProp
  let unsubscribeCatalog = null

  function notify() { for (const listener of listeners) listener() }

  function getSnapshot() {
    const incoming = normalizeModel(readValue())
    if (!sameModel(incoming, previousProp)) {
      previousProp = incoming
      current = incoming
    }
    const state = catalog.getSnapshot()
    const next = {
      current,
      groups: state.value?.groups ?? EMPTY,
      failures: state.value?.failures ?? EMPTY,
      status: state.status === 'idle' ? 'loading' : state.status,
      pending: null,
      error: state.status === 'error' ? errorText() : null,
    }
    if (!sameSnapshot(cached, next)) cached = next
    return cached
  }

  function update(next) {
    try {
      if (onChange(next) === false) return { ok: false }
    } catch {
      return { ok: false }
    }
    current = next
    notify()
    return { ok: true, value: undefined }
  }

  return {
    getSnapshot,
    subscribe(listener) {
      listeners.add(listener)
      if (!unsubscribeCatalog) unsubscribeCatalog = catalog.subscribe(notify)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          unsubscribeCatalog?.()
          unsubscribeCatalog = null
        }
      }
    },
    load: catalog.load,
    async select(selection) {
      const next = normalizeModel(selection)
      if (!next) return { ok: false, error: { message: 'invalid selection' } }
      return update(next)
    },
    clear() {
      return update(null)
    },
  }
}
