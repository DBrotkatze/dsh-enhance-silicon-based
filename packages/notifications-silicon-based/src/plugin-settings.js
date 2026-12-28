import React from 'react'
import { Button, IconChevronDownOutlineRegular, Menu, Switch, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import styles from './plugin-settings.css'

const h = React.createElement
const switches = ['enabled', 'completed', 'input', 'errors', 'whenFocused']
const sounds = [
  ['off', 'soundOff'],
  ['system', 'soundSystem'],
  ['silicon', 'soundSilicon'],
]

export function PluginSettings({ form, t }) {
  const subscribe = React.useCallback(listener => form.subscribe(listener), [form])
  const getSnapshot = React.useCallback(() => form.getSnapshot(), [form])
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot)
  const [soundOpen, setSoundOpen] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const value = snapshot.status === 'ready' ? snapshot.value : undefined
  const disabled = snapshot.status !== 'ready' || !snapshot.writable || saving

  async function setField(field, next) {
    if (disabled) return
    setSaving(true)
    setFailed(false)
    try {
      if (await form.set(field, next) === false) setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const sound = value?.sound ?? 'system'
  const soundLabel = t(sounds.find(([id]) => id === sound)?.[1] ?? 'soundSystem')

  return h(React.Fragment, null,
    h('style', null, styles),
    failed && h(Toast, { text: t('saveFailed'), onDone: () => setFailed(false) }),
    switches.map(field => h('div', { className: 'nsc-row', 'data-control': 'switch', key: field },
      h('div', { className: 'nsc-text' },
        h('span', { className: 'nsc-label' }, t(field))),
      h(Switch, { checked: value?.[field] === true, onChange: next => { void setField(field, next) }, label: t(field), disabled }))),
    h('div', { className: 'nsc-row', 'data-control': 'choice' },
      h('div', { className: 'nsc-text' }, h('span', { className: 'nsc-label' }, t('sound'))),
      h('div', { className: 'nsc-select-wrap' },
        h(Menu, {
          open: soundOpen,
          onClose: () => setSoundOpen(false),
          onSelect: next => { setSoundOpen(false); void setField('sound', next) },
          portal: true,
          align: 'end',
          selectedId: sound,
          items: sounds.map(([id, key]) => ({ id, label: t(key) })),
          anchor: h(Button, {
            variant: 'outline', disabled,
            'aria-label': `${t('sound')} ${soundLabel}`, 'aria-haspopup': 'menu', 'aria-expanded': soundOpen,
            onClick: () => setSoundOpen(open => !open),
          }, soundLabel, h(IconChevronDownOutlineRegular, { size: 14 })),
        }))))
}
