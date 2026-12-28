import React from 'react'
import { ComposerModelPicker } from '../../../shared/model-picker/ModelPicker.js'
import { MODEL_DICTIONARIES } from './locale.js'
import { connectPickerPreferences, pickerPreferences, setShowModelIcons } from './preferences.js'
import { PluginSettings } from './plugin-settings.js'
import { TeamModeButton } from './TeamModeButton.js'

const h = React.createElement
const name = 'model-picker-silicon-based'
const seat = 'conversation.input.model'

// Only DSH's own menu can render its child slots. Keep the optional Team
// control available beside the replacement picker, scoped to this session.
function registerTeam(scope) {
  const tTeam = scope.locale.bind('agent-team')
  scope.slots.inject('conversation.input.right', () => scope.slots.register({
    name: 'conversation.input.right', id: `${name}:agent-team`, order: 15,
    inject: sessionId => ({
      tTeam,
      directory: scope.modelDirectories.directoryFor(sessionId).store,
      async selectTeamMode(enabled) {
        const result = await scope.remote.agentTeams.setEnabled(sessionId, enabled)
        if (!result.ok) throw result.error
        try {
          const saved = await scope.get('configForms')?.get('agent-team')?.set('defaultEnabled', enabled)
          if (saved !== false) return null
        } catch { /* The session changed even if saving the default failed. */ }
        return tTeam('mode.defaultFailed')
      },
    }),
  }, props => h(TeamModeButton, { ...props, key: props.sessionId })))
}

export default {
  name,
  inject: ['slots', 'locale', 'sessions', 'modelDirectories'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, MODEL_DICTIONARIES))
    ctx.effect(connectPickerPreferences)
    ctx.slots.inject(seat, () => ctx.slots.register({
      name: seat, priority: -10, locale: name,
      inject: sessionId => {
        const address = ctx.sessions.subagentAddress(sessionId)
        if (address && address.mode !== 'continuable') return { available: false }
        const directory = ctx.modelDirectories.directoryFor(sessionId)
        return {
          available: true,
          directory: directory.store,
          load: () => directory.load().catch(() => undefined), // Errors are published on the store.
          select: selection => directory.select(selection),
          resolveText: text => ctx.locale.resolveText(text),
        }
      },
    }, props => props.available ? h(ComposerModelPicker, { ...props, key: props.sessionId }) : null))
    ctx.inject(['remote', 'remote:agentTeams'], registerTeam)
    ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
      name: 'plugins.bundle.settings', id: name, order: 10, locale: name,
      inject: () => ({ preferences: pickerPreferences, setShowModelIcons }),
    }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === name
      ? h(PluginSettings, props)
      : null))
  },
}
