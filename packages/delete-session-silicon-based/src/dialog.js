import React from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'

const h = React.createElement

export function DeleteSessionDialog({ request, pending, t }) {
  const { busy, error, result } = request
  const dismiss = () => pending.dismiss(request)
  return h(Modal, {
    open: true, title: t(result?.title ?? 'title'), tone: 'warning', closeLabel: t('close'), onClose: dismiss,
    footer: h(React.Fragment, null,
      h(Button, { variant: 'outline', 'data-modal-autofocus': true, disabled: busy, onClick: dismiss },
        t(result ? 'close' : 'cancel')),
      result ? null : h(Button, {
        variant: 'primary', disabled: busy, onClick: () => pending.confirm(request),
        style: { background: 'var(--dsw-alias-state-error-primary)' },
      }, busy ? t('working') : t('confirm'))),
  }, h('div', { 'aria-busy': busy, style: { overflowWrap: 'anywhere', maxHeight: '45dvh', overflowY: 'auto' } },
    h('strong', null, request.displayTitle || request.sessionId),
    h('p', { role: result ? 'status' : undefined }, result?.text ?? t('body')),
    error && h('div', { role: 'alert' }, t(error))))
}
