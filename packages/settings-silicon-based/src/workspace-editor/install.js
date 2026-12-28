import React from 'react'
import { IconPersonalizationOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createHostConfig } from '../../../../shared/host-config.js'
import { createSharedStore } from '../shared-store.js'
import { META_VERSION, createMetaStore, mergeWorkspaces } from './meta.js'
import { WorkspaceEditorDialog } from './dialog.js'
import { WorkspaceRowDecorator } from './decorator.js'

const h = React.createElement

/** Add a separate appearance action alongside the native workspace editor. */
export function installWorkspaceEditor(ctx, { t, name }) {
  // Host broadcasts carry a revision. An unversioned storage event could erase a pending edit.
  const meta = createMetaStore({ listen: !globalThis.window?.__DSH_BOOT__ })
  const hostConfig = createHostConfig({
    id: 'workspace-editor',
    defaults: { version: META_VERSION, workspaces: {} },
    mergeFields: { workspaces: mergeWorkspaces },
    onError: (error, phase) => {
      console.warn(`[settings-silicon-based] workspace-editor config ${phase} failed (${error?.code ?? 'unknown'})`)
    },
    collect: meta.toDocument,
    apply: meta.replace,
  })
  ctx.effect(() => () => {
    hostConfig.dispose()
    meta.dispose()
  }, `${name}: workspace appearance`)

  const request = createSharedStore(null)
  const id = `${name}-workspace-appearance`
  const wt = (key, values) => t(`workspaceEditor.${key}`, values)
  const canEdit = workspaceId => ctx.workspaces.list.getSnapshot().items.some(row => row.workspaceId === workspaceId)
    && ctx.remoteAccess.source('workspace', workspaceId, 'workspace/rename').getSnapshot()

  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
    name: 'contextMenu.icon', key: id,
  }, IconPersonalizationOutlineRegular))
  ctx.effect(() => ctx.contextMenus.register({
    id, target: 'workspace', order: 110,
    resolve: ({ workspaceId, displayTitle }) => canEdit(workspaceId) ? [{
      id, label: wt('menu'), icon: { key: id },
      run() {
        if (canEdit(workspaceId)) request.set({ workspaceId, displayTitle })
      },
    }] : [],
  }), `${name}: workspace appearance menu`)

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id, order: 80, locale: name,
  }, function WorkspaceAppearance({ useWorkspaces }) {
    const workspaces = useWorkspaces(value => value)
    const snapshot = React.useSyncExternalStore(meta.subscribe, meta.getSnapshot)
    const current = React.useSyncExternalStore(request.subscribe, request.getSnapshot)
    const close = () => { if (request.getSnapshot() === current) request.set(null) }
    const exists = current && workspaces.items.some(row => row.workspaceId === current.workspaceId)
    React.useEffect(() => {
      if (current && !exists) close()
    }, [current, exists])
    return h(React.Fragment, null,
      h(WorkspaceRowDecorator, { meta: snapshot, workspaces }),
      exists && h(WorkspaceEditorDialog, {
        key: current.workspaceId, title: current.displayTitle, t: wt, close,
        initial: meta.get(current.workspaceId),
        save(value) {
          if (request.getSnapshot() !== current || !canEdit(current.workspaceId)) throw new Error('workspace unavailable')
          meta.set(current.workspaceId, value)
          return hostConfig.sync()
        },
      }))
  }))
}
