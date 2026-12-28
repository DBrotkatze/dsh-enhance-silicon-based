import { createHostConfig } from '../../../shared/host-config.js'
import { menuPreferences, applyMenuFromHost } from './preferences.js'
import { fontStylePreferences, applyFontStyleFromHost } from './font-style.js'

// Report a bridge failure at most once per minute per phase so an offline Host
// cannot spam the console on every toggle.
const lastReported = new Map()
function reportHostError(error, phase = 'sync') {
  const now = Date.now()
  const code = error?.code ?? 'unknown'
  const key = `${phase}:${code}`
  if (now - (lastReported.get(key) ?? 0) < 60_000) return
  lastReported.set(key, now)
  console.warn(`[settings-silicon-based] host config ${phase} failed (${code}); keeping local preference`)
}

// Read the initial cache after both preference modules have initialized.
let settingsHostConfig
export function connectSettingsHost() {
  const config = createHostConfig({
    id: 'settings-silicon-based',
    defaults: { menu: true, fontStyle: 'default' },
    onError: reportHostError,
    collect: () => ({
      menu: menuPreferences.getSnapshot().menu,
      fontStyle: fontStylePreferences.getSnapshot(),
    }),
    apply: data => {
      applyMenuFromHost(data?.menu)
      applyFontStyleFromHost(data?.fontStyle)
    },
  })
  settingsHostConfig = config
  return () => {
    config.dispose()
    if (settingsHostConfig === config) settingsHostConfig = undefined
  }
}

// Fire-and-forget from toggle callbacks: always handles its rejection. Returns
// a settled promise so callers that do want to inspect delivery can await it.
export function syncSettingsHost() {
  return settingsHostConfig?.sync().catch(error => {
    reportHostError(error, 'sync')
    return { ok: false, error }
  })
}
