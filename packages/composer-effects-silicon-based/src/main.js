import { ComposerEffects, ComposerEffectsSky } from './layers.js'
import { dictionaries } from './locale.js'
import { connectComposerSettings } from './preference.js'
import { PluginSettings } from './plugin-settings.js'

const name = 'composer-effects-silicon-based'

export default {
  name,
  inject: ['slots', 'locale', 'configForms'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: dictionaries`)
    const form = ctx.configForms.get(name)
    ctx.effect(() => connectComposerSettings(form), `${name}: preferences`)
    // This bundle owns a Host Config, so its page uses the bundle-config slot.
    ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
      name: 'plugins.bundle.config',
      key: name,
      locale: name,
      inject: () => ({ holidayForm: form }),
    }, PluginSettings))
    ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
      name: 'conversation.input.overlay',
      id: name,
      order: -10, // Behind the built-in controls, including the slash menu (0).
      locale: name,
    }, ComposerEffects))
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: `${name}-sky`,
      order: 15, // Keep the falling layer above the queue (20), clear of its controls.
      locale: name,
    }, ComposerEffectsSky))
  },
}
