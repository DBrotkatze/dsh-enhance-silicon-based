import React from 'react'
import { createModelDirectory } from './model-catalog.js'
import { ModelPicker } from './model-picker/ModelPicker.js'

/** A plugin preference reads the shared catalog without switching a live session. */
export function ModelPreference({ value, onChange, catalog, loadError, ...props }) {
  const current = React.useRef(null)
  current.current = { value, onChange, loadError }
  const directory = React.useMemo(() => createModelDirectory(catalog, {
    readValue: () => current.current.value,
    onChange: next => current.current.onChange(next),
    errorText: () => current.current.loadError,
  }), [catalog])
  React.useEffect(() => { void catalog.load() }, [catalog])
  return React.createElement(ModelPicker, {
    ...props, directory, load: directory.load,
    select: selection => selection === null ? directory.clear() : directory.select(selection),
  })
}
