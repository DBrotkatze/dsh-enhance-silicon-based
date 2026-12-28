import React from 'react'
import { PluginSettings } from './plugin-settings.js'

const name = 'notifications-silicon-based'
const h = React.createElement

/** Put the notifications settings on this bundle's own Plugins page. */
export function registerPluginSettings(ctx, form) {
  ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
    name: 'plugins.bundle.settings',
    id: name,
    order: 10,
    locale: name,
    inject: () => ({ form }),
  }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === name
    ? h(PluginSettings, props)
    : null))
}
