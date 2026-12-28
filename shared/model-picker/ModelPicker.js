import React from 'react'
import { Button, IconSearchOutlineRegular, Input, MenuSurface, MENU_TRANSITION_MS, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { isComposing } from './keyboard.js'
import { ModelList } from './ModelList.js'
import { ModelTrigger } from './ModelTrigger.js'
import { ProviderRail, useRailWidth } from './ProviderRail.js'
import { orderedGroups, rankModels } from './search.js'
import { isSaving, sameModel, useSelection } from './selection.js'
import { EffortSlider } from './effort/EffortSlider.js'
import { useEffort } from './effort/useEffort.js'
import effortCss from './styles/effort.css'
import pickerCss from './styles/picker.css'

const h = React.createElement

function usePicker(props) {
  const selection = useSelection(props)
  const [open, setOpen] = React.useState(false)
  const [leaving, setLeaving] = React.useState(false)
  const [railSel, setRailSel] = React.useState(null)
  const [query, setQuery] = React.useState('')
  const { state, current } = selection
  const accountName = props.t('providerAccount')
  const groups = React.useMemo(
    () => orderedGroups(state.groups).filter(group => group.models.length > 0).map(group => ({
      ...group,
      displayName: group.id === 'deepseek-account' ? accountName : group.name,
    })),
    [state.groups, accountName],
  )
  const currentGroup = current && groups.find(group => group.id === current.provider)
  const currentModel = currentGroup?.models.find(model => model.id === current.model)
  const activeRail = groups.some(group => group.id === railSel) ? railSel : null
  const visible = open || leaving
  const visibleGroups = React.useMemo(() => {
    if (!visible) return []
    const scoped = activeRail === null ? groups : groups.filter(group => group.id === activeRail)
    if (!query.trim()) return scoped
    return scoped.map(group => ({ ...group, models: rankModels(group.models, query) }))
      .filter(group => group.models.length > 0)
  }, [visible, groups, query, activeRail])
  const showUnset = Boolean(props.unsetLabel) && !query.trim() && activeRail === null
  const choices = React.useMemo(() => {
    const rows = visibleGroups.flatMap(group => group.models.map(model => ({ group, model })))
    if (showUnset) rows.unshift(null)
    return rows
  }, [visibleGroups, showUnset])
  const selectedIndex = choices.findIndex(row => row === null
    ? current === null : sameModel(current, row.group.id, row.model.id))
  return { ...selection, groups, accountName, currentGroup, currentModel, open, setOpen,
    leaving, setLeaving, activeRail, setRailSel, query, setQuery, visibleGroups, showUnset, choices, selectedIndex }
}

/** Preferences and templates never write reasoning effort or change a live session. */
export function ModelPicker(props) {
  return h(PickerPanel, { ...props, ...usePicker(props) })
}

export function ComposerModelPicker(props) {
  const picker = usePicker(props)
  const reducedMotion = props.useMediaQuery('(prefers-reduced-motion: reduce)')
  const effort = useEffort({ ...props, ...picker, reducedMotion, visible: picker.selectedIndex >= 0 })
  // Keep slider code and CSS out of bundles that only use the preference picker.
  const slider = effort.slider && h(React.Fragment, null,
    h('style', null, effortCss), h(EffortSlider, { ...effort.slider, t: props.t }))
  return h(PickerPanel, { ...props, ...picker, effort, slider })
}

function PickerPanel({
  locked, directory, load, t, useDocumentPortal, useDocumentViewport, useMobile,
  unsetLabel, labelText, hintId, resolveText, effort, slider,
  state, current, busy, error, submit, clearError, groups, accountName, currentGroup, currentModel, open, setOpen,
  leaving, setLeaving, activeRail, setRailSel, query, setQuery, visibleGroups, showUnset, choices, selectedIndex,
}) {
  const Portal = useDocumentPortal()
  const viewport = useDocumentViewport()
  const mobile = useMobile()
  const sizing = useRailWidth(viewport.width)
  const closeTimer = React.useRef(null)
  const [highlight, setHighlight] = React.useState(null)
  const triggerRef = React.useRef(null)
  const searchRef = React.useRef(null)
  const keyboardOpen = React.useRef(false)
  const highlightedRef = React.useRef(null)
  const popRef = React.useRef(null)
  const anchorName = '--lmp-' + React.useId().replace(/[^\w-]/g, '')

  const rowsBusy = locked || busy || !open
  const activeIndex = Math.min(highlight ?? Math.max(0, selectedIndex), choices.length - 1)

  React.useLayoutEffect(() => {
    if (open && (!mobile || keyboardOpen.current)) searchRef.current?.focus()
  }, [open, mobile])
  React.useLayoutEffect(() => {
    if (open) highlightedRef.current?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex, choices])

  React.useEffect(() => {
    if (!open) return
    const onPointerDown = ({ target }) => {
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) return
      setPanel(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])
  React.useEffect(() => () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current)
  }, [])

  const setPanel = (next, keyboard = false) => {
    if (next === open || (next && locked)) return
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (next) {
      keyboardOpen.current = keyboard
      setRailSel(null)
      setQuery('')
      setHighlight(null)
      clearError()
      load()
    } else {
      effort?.cancelEffort()
      closeTimer.current = setTimeout(() => {
        closeTimer.current = null
        setLeaving(false)
      }, MENU_TRANSITION_MS.dismiss)
    }
    setLeaving(!next)
    setOpen(next)
  }
  const dismiss = () => {
    setPanel(false)
    triggerRef.current?.focus()
  }
  const onEscapeKey = event => {
    if (event.key !== 'Escape' || isComposing(event) || event.defaultPrevented || !open) return
    event.preventDefault()
    event.stopPropagation()
    dismiss()
  }
  const onPanelKey = event => {
    if (event.key !== 'Tab') return onEscapeKey(event)
    if (event.defaultPrevented || isComposing(event) || !open) return
    // A portal is outside its parent modal's tab order. Return to the trigger
    // at the edges instead of letting focus move behind the dialog.
    const stops = event.currentTarget.querySelectorAll('button:enabled:not([tabindex="-1"]), input:enabled, [tabindex="0"]')
    if (event.target !== stops[event.shiftKey ? 0 : stops.length - 1]) return
    event.preventDefault()
    event.stopPropagation()
    dismiss()
  }
  const chooseModel = async index => {
    if (rowsBusy || isSaving(directory.getSnapshot())) return
    if (index === selectedIndex) return dismiss()
    if (!mobile || keyboardOpen.current) searchRef.current?.focus()
    setHighlight(index)
    const row = choices[index]
    const selection = row === null ? null : { provider: row.group.id, model: row.model.id }
    // Leave the session picker open for an immediate effort adjustment.
    if (!await submit(selection)) return
    if (effort) setHighlight(null)
    else dismiss()
  }
  const onSearchKey = event => {
    if (isComposing(event)) { event.stopPropagation(); return }
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (activeIndex < 0 || rowsBusy) return
    if (event.key === 'Enter') { void chooseModel(activeIndex); return }
    const step = event.key === 'ArrowDown' ? 1 : -1
    setHighlight((activeIndex + step + choices.length) % choices.length)
  }
  const chooseRail = provider => {
    setRailSel(provider)
    setHighlight(null)
    if (!mobile || keyboardOpen.current) searchRef.current?.focus()
  }

  const trigger = h(ModelTrigger, {
    currentModel, currentGroup, loading: state.status === 'loading', t,
    composer: Boolean(effort), effortName: effort?.effortName, resolveText,
    triggerRef, anchorName, locked, open, busy, setPanel, labelText, hintId,
    onKeyDown: onEscapeKey,
    placeholder: current === null ? unsetLabel : `${current.provider} · ${current.model}`,
  })
  const root = { style: { minWidth: 0 } }
  // Keep late failures visible if the user dismissed the menu during a write.
  const warning = !open && error && h(Toast, { text: error, onDone: clearError })
  if (!open && !leaving) return h('div', root, trigger, warning)

  const problem = error ?? state.error
  const failures = activeRail === null ? state.failures : []
  const initialLoading = state.status === 'loading' && groups.length === 0
  const showEmpty = !initialLoading && !problem && (!failures.length || groups.length) && !choices.length
  const popup = h(MenuSurface, {
    ref: popRef, className: 'lmp-pop', role: 'dialog', 'aria-label': t('title'),
    'data-menu-popup': open ? '' : undefined,
    phase: leaving ? 'dismiss' : 'enter', inert: leaving || undefined,
    style: { '--lmp-anchor': anchorName }, onKeyDown: onPanelKey,
    onBlur: ({ relatedTarget }) => {
      if (relatedTarget && !popRef.current?.contains(relatedTarget) && !triggerRef.current?.contains(relatedTarget)) setPanel(false)
    },
  },
  h('style', null, pickerCss),
  h('div', { className: 'lmp-search' },
    h(Input, {
      ref: searchRef, className: 'lmp-input', icon: h(IconSearchOutlineRegular, { size: 16 }),
      type: 'text', placeholder: t('search'), value: query, 'aria-label': t('search'),
      role: 'combobox', 'aria-expanded': open, 'aria-autocomplete': 'list',
      'aria-controls': `${anchorName}-models`,
      'aria-activedescendant': activeIndex >= 0 ? `${anchorName}-row-${activeIndex}` : undefined,
      onChange: event => { setQuery(event.target.value); setHighlight(0) },
      onKeyDown: onSearchKey,
    }),
    busy && h('span', { className: 'lmp-saving', role: 'status' }, t('saving'))),
  problem && h('div', { className: 'lmp-error', role: 'alert' }, problem,
    error === null && h(Button, { size: 'sm', onClick: load }, t('retry'))),
  failures.length > 0 && h('div', { className: 'lmp-error lmp-warning', role: 'status' }, t('providerFailure'), failures.map(failure =>
    h('div', { key: failure.id }, `${failure.id === 'deepseek-account' ? accountName : failure.name} · ${failure.message}`))),
  h('div', { className: 'lmp-body' },
    h(ProviderRail, { sizing, anchorName, groups, activeRail, chooseRail, t }),
    h(ModelList, {
      unsetLabel: showUnset ? unsetLabel : undefined, showHeadings: activeRail === null && groups.length > 1,
      visibleGroups, selectedIndex, activeIndex, highlight, highlightedRef,
      anchorName, rowsBusy, chooseModel, initialLoading, showEmpty, hasProviders: groups.length > 0, t, resolveText,
    })),
  slider)
  return h('div', root, trigger, warning, h(Portal, null, popup))
}
