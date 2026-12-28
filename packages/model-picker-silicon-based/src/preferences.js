import { createHostConfig } from '../../../shared/host-config.js'
import {
  applyHostPickerPreferences, getStoredRailWidth, onPickerUserChange, pickerPreferences,
} from '../../../shared/model-picker/preferences.js'

export { pickerPreferences, setShowModelIcons } from '../../../shared/model-picker/preferences.js'

export function connectPickerPreferences() {
  const config = createHostConfig({
    id: 'model-picker-silicon-based',
    defaults: { showModelIcons: true, railWidth: null },
    collect: () => ({
      showModelIcons: pickerPreferences.getSnapshot().showModelIcons,
      railWidth: getStoredRailWidth(),
    }),
    apply: applyHostPickerPreferences,
  })
  const unsubscribe = onPickerUserChange(() => { void config.sync().catch(() => undefined) })
  return () => {
    unsubscribe()
    config.dispose()
  }
}
