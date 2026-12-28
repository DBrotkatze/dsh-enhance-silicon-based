export const isComposing = (event) => event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229

/** Drag continuously, but move one advertised level per keystroke. */
export function stepEffort(event, index, max, commit) {
  if (isComposing(event)) return
  const next = {
    ArrowLeft: index - 1, ArrowDown: index - 1, PageDown: index - 1,
    ArrowRight: index + 1, ArrowUp: index + 1, PageUp: index + 1,
    Home: 0, End: max,
  }[event.key]
  if (typeof next !== 'number') return
  event.preventDefault()
  event.stopPropagation()
  commit(Math.max(0, Math.min(max, next)))
}
