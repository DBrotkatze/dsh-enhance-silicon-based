import React from 'react'
import { TemplatesManager } from './TemplatesManager.js'
import css from './styles.css'

const h = React.createElement

export function SubagentsPanel({ controller, templateStore, templateDraft, t, useDocumentViewport, useMobile }) {
  const generation = React.useSyncExternalStore(controller.store.subscribe, () => controller.store.getSnapshot().generation)
  const mobile = useMobile()
  const inset = mobile ? 20 : 'max(clamp(24px, 4vw, 48px), (100% - 960px) / 2)'
  return h('div', { className: 'sbs-page' },
    h('style', null, css),
    h('header', { className: 'sbs-head', 'data-window-drag': '', style: { paddingInline: inset } },
      h('h1', { className: 'sbs-title' }, t('title')),
      h('p', { className: 'sbs-desc' }, t('description'))),
    h('div', { className: 'sbs-body', style: { paddingInline: inset } },
      h(TemplatesManager, {
        key: generation, store: templateStore, controller, t, draftStore: templateDraft,
        useDocumentViewport, useMobile,
      })))
}
