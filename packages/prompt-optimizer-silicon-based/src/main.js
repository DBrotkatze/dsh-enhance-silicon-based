import React from 'react'
import { createHostConfig } from '../../../shared/host-config.js'
import { createModelCatalog } from '../../../shared/model-catalog.js'
import { dictionaries } from './locale.js'
import { PluginSettings } from './plugin-settings.js'
import { PromptOptimizerButton } from './PromptOptimizerButton.js'
import { createPreferences, DEFAULT_PREFERENCES } from './preferences.js'
import { readConversationContext } from './context.js'

const name = 'prompt-optimizer-silicon-based'
// Registered in the right-hand list inside .standardControls; CSS `order: 1`
// on .spo-button places the wand after the model selector (before the coffee
// cup) while leaving the exclusive conversation.input.activity seat to native UI.
const slot = 'conversation.input.right'
const h = React.createElement

export default {
  name,
  inject: ['slots', 'locale', 'modelDirectories', 'sessions', 'conversation'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries))
    const preferences = createPreferences(undefined, { onSync: () => host.sync() })
    const host = createHostConfig({
      id: name, defaults: DEFAULT_PREFERENCES,
      collect: preferences.getSnapshot, apply: preferences.applyHost,
    })
    ctx.effect(() => () => host.dispose())
    const modelCatalog = createModelCatalog(ctx.modelDirectories)
    ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
      name: 'plugins.bundle.settings',
      id: name,
      order: 10,
      locale: name,
      inject: () => ({ preferences, catalog: modelCatalog }),
    }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === name
      ? h(PluginSettings, props)
      : null))
    ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: name, order: 20, locale: name,
      inject: sessionId => {
        const directory = ctx.modelDirectories.directoryFor(sessionId)
        const input = ctx.conversation.input.for(ctx.sessions.scope(sessionId))
        return {
          readPreferences: preferences.getSnapshot,
          canEdit: () => input.canInsertReferences(),
          modelDirectory: {
            getSnapshot: () => directory.store.getSnapshot(),
            load: () => directory.load(),
          },
          // InputState omits atomic quotes. Check the shell's semantic snapshot
          // without copying every state update for a plain draft.
          readInput: (state = input.state.getSnapshot()) => {
            const quotes = input.draftSnapshot?.quotes
            return quotes?.length ? { ...state, quotes } : state
          },
          readContext: options => readConversationContext(ctx, sessionId, options),
          notify: (level, text) => input.notify(level, text),
        }
      },
    }, props => h(PromptOptimizerButton, { ...props, key: props.sessionId })))
  },
}
