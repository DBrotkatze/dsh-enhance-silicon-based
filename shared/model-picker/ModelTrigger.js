import React from 'react'
import { Button, IconChevronDownOutlineRegular, IconDataOutlineRegular, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ModelLogo } from './ModelLogo.js'
import { pickerPreferences } from './preferences.js'

const h = React.createElement
const labelStyle = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

export function ModelTrigger({
  currentModel, currentGroup, loading, t, triggerRef, anchorName, locked, open, busy, setPanel,
  placeholder, labelText, hintId, onKeyDown, composer, effortName, resolveText,
}) {
  const { showModelIcons } = React.useSyncExternalStore(pickerPreferences.subscribe, pickerPreferences.getSnapshot)
  const label = currentModel?.name ?? placeholder ?? (loading ? t('loading') : t('select'))
  const title = [currentModel && currentGroup.displayName, label, effortName].filter(Boolean).join(' · ')
  const display = composer ? 'var(--dsh-composer-model-text-display, block)' : 'block'
  const badge = composer && currentModel?.badge
  return h(Button, {
    variant: 'ghost', size: composer ? 'sm' : 'md', ref: triggerRef, disabled: locked,
    className: composer ? 'lmp-trigger lmp-trigger-composer' : 'lmp-trigger lmp-trigger-setting',
    style: composer
      ? { anchorName, maxWidth: 360, color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: '20px' }
      : { anchorName, maxWidth: '100%', gap: 12, backgroundColor: 'var(--dsw-alias-bg-module-platform)' },
    'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-busy': busy,
    'aria-label': labelText ? `${labelText} ${title}` : title,
    'aria-describedby': hintId, title,
    onClick: event => setPanel(!open, event?.detail === 0), onKeyDown,
  },
  composer && (showModelIcons && currentModel ? h(ModelLogo, { model: currentModel, group: currentGroup })
    : h('span', { style: { display: 'var(--dsh-composer-model-icon-display, none)' } }, h(IconDataOutlineRegular, { size: 16 }))),
  badge && h('span', { style: { display, flex: 'none' } }, h(Tag, { tone: badge.tone }, resolveText(badge.text))),
  h('span', { style: { ...labelStyle, display } }, label),
  effortName && h('span', { style: { ...labelStyle, display, flexShrink: 1000, color: 'var(--dsw-alias-label-caption)' } }, `· ${effortName}`),
  h(IconChevronDownOutlineRegular, { size: 12, style: { flex: 'none', color: 'var(--dsw-alias-label-caption)', transform: open ? 'rotate(180deg)' : undefined } }))
}
