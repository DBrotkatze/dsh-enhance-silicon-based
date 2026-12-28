import React from 'react'

export const sameModel = (selection, provider, model) => selection?.provider === provider && selection.model === model
export const isSaving = (state) => state.pending !== null || state.status === 'selecting'

export function useDirectoryState(directory) {
  const subscribe = React.useMemo(() => listener => directory.subscribe(listener), [directory])
  return React.useSyncExternalStore(subscribe, () => directory.getSnapshot())
}

/** Both /model's session directory and standalone preferences publish snapshots. */
export function useSelection({ directory, select, locked, t }) {
  const state = useDirectoryState(directory)
  const writing = React.useRef(false)
  const [error, setError] = React.useState(null)
  const current = state.current
  const busy = isSaving(state)

  const fail = (reason) => {
    if (!reason) { setError(t('failed')); return }
    if (reason.code === 'session/writer-held') { setError(t('inUse')); return }
    const message = reason.message ?? String(reason)
    setError(`${t('failed')}: ${message}`)
  }
  const submit = async (selection) => {
    // Local settings can finish synchronously without publishing a pending state.
    if (locked || writing.current || isSaving(directory.getSnapshot())) return false
    writing.current = true
    setError(null)
    try {
      const result = await select(selection)
      if (result?.ok === false) { fail(result.error); return false }
      return true
    } catch (reason) {
      fail(reason)
      return false
    } finally {
      writing.current = false
    }
  }
  return { state, current, busy, error, submit, clearError: () => setError(null) }
}
