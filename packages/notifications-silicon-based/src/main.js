import { installFocusReporter } from './focus.js'
import { dictionaries } from './locale.js'
import { registerPluginSettings } from './settings.js'

const name = 'notifications-silicon-based'

export default {
  name,
  inject: ['slots', 'locale', 'configForms'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: dictionaries`)
    const form = ctx.configForms.get(name)
    ctx.effect(() => installFocusReporter(form), `${name}: focus reports`)
    registerPluginSettings(ctx, form)
  },
}
