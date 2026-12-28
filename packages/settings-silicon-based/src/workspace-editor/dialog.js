import React from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { DEFAULT_ICON_ID } from './icon-ids.js'
import { ICON_CHOICES } from './icons.js'
import { COLORS } from './colors.js'
import { styles } from './styles.js'

const h = React.createElement

/** Untouched fields follow Host updates while the dialog is open. */
export function WorkspaceEditorDialog({ title, initial, save, close, t }) {
  const [icon = initial.icon, setIcon] = React.useState()
  const [color = initial.color, setColor] = React.useState()
  const [saving, setSaving] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const pending = React.useRef(false)
  const dismiss = () => { if (!pending.current) close() }
  const submit = async () => {
    if (pending.current) return
    // A failed Host write may already be in the local cache. Retry it even
    // when the two choices now match the cache.
    if (!failed && icon === initial.icon && color === initial.color) return close()
    pending.current = true
    setSaving(true)
    setFailed(false)
    try {
      await save({ icon, color })
      close()
    } catch {
      setFailed(true)
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return h(Modal, {
    open: true, onClose: dismiss, title: t('title'), description: title, closeLabel: t('close'),
    className: 'wsed-dialog', contentClassName: 'wsed-content',
    footer: h(React.Fragment, null,
      h(Button, { variant: 'outline', onClick: dismiss, disabled: saving }, t('cancel')),
      h(Button, { variant: 'primary', onClick: submit, disabled: saving }, t(saving ? 'saving' : 'save'))),
  },
  h('style', null, styles),
  h('fieldset', { className: 'wsed-section' },
    h('legend', null, t('icon')),
    h('div', { className: 'wsed-grid' }, ICON_CHOICES.map(({ id, Icon }) => {
      const selected = (icon ?? DEFAULT_ICON_ID) === id
      return h(Button, {
        key: id, className: 'wsed-choice', disabled: saving,
        'data-modal-autofocus': selected || undefined,
        'aria-label': t(id === DEFAULT_ICON_ID ? 'systemIcon' : `icon.${id}`),
        'aria-pressed': selected,
        style: selected && color ? { color } : undefined,
        onClick: () => setIcon(id === DEFAULT_ICON_ID ? null : id),
      }, h(Icon, { size: 18 }))
    }))),
  h('fieldset', { className: 'wsed-section' },
    h('legend', null, t('color')),
    h('div', { className: 'wsed-grid' }, [null, ...COLORS].map(hex => h(Button, {
      key: hex ?? 'system', className: 'wsed-choice', disabled: saving,
      'aria-label': hex ? t('colorLabel', { color: hex }) : t('systemColor'),
      'aria-pressed': color === hex,
      onClick: () => setColor(hex),
    }, h('span', { className: 'wsed-swatch', style: hex ? { background: hex } : undefined }))))),
  failed && h('p', { className: 'wsed-error', role: 'alert' }, t('appearanceSaveFailed')))
}
