import React from 'react'
import { Button, IconCheckOutlineRegular, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ModelLogo } from './ModelLogo.js'
import { pickerPreferences } from './preferences.js'

const h = React.createElement

export function ModelList({
  visibleGroups, showHeadings, selectedIndex, activeIndex, highlight, highlightedRef, unsetLabel,
  anchorName, rowsBusy, chooseModel, initialLoading, showEmpty, hasProviders, t, resolveText,
}) {
  const { showModelIcons } = React.useSyncExternalStore(pickerPreferences.subscribe, pickerPreferences.getSnapshot)
  const rows = []
  let rowIndex = 0
  function option(label, group, model) {
    const index = rowIndex++
    const selected = index === selectedIndex
    return h(Button, {
      key: model ? JSON.stringify([group.id, model.id]) : 'unset',
      id: `${anchorName}-row-${index}`,
      ref: index === activeIndex ? highlightedRef : null,
      variant: 'ghost', role: 'option', tabIndex: -1,
      'aria-selected': selected, 'aria-label': label, disabled: rowsBusy,
      title: model && model.id !== model.name ? `${label} · ${model.id}` : label,
      className: 'lmp-row',
      'data-highlight': index === activeIndex && (highlight !== null || !selected) ? '' : undefined,
      onMouseDown: event => event.preventDefault(),
      onClick: () => chooseModel(index),
    },
    showModelIcons && model && h(ModelLogo, { key: 'logo', model, group }),
    h('span', { className: 'lmp-name' }, model ? model.name : label),
    model?.badge && resolveText && h(Tag, { tone: model.badge.tone }, resolveText(model.badge.text)),
    selected ? h('span', { className: 'lmp-check', 'aria-hidden': true }, h(IconCheckOutlineRegular, { size: 16 })) : null)
  }
  if (unsetLabel) rows.push(option(unsetLabel))
  for (const group of visibleGroups) {
    if (showHeadings) rows.push(h('div', { key: `g:${group.id}`, role: 'presentation', className: 'lmp-group' }, group.displayName))
    for (const model of group.models) {
      rows.push(option(`${group.displayName} · ${model.name}`, group, model))
    }
  }

  return h(
    'div',
    { className: 'lmp-list scrollable', id: `${anchorName}-models`, role: 'listbox', 'aria-label': t('title') },
    initialLoading ? h('div', { className: 'lmp-status', role: 'status' }, t('loading')) : null,
    showEmpty ? h('div', { className: 'lmp-status', role: 'status' }, t(hasProviders ? 'noResults' : 'empty')) : null,
    ...rows,
  )
}
