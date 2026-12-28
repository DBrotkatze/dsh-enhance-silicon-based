import React from 'react'
import { Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ModelPreference } from '../../../shared/model-preference.js'
import {
  CONTEXT_MAX_CHARS_MAX, CONTEXT_MAX_CHARS_MIN, CONTEXT_TURNS_MAX, CONTEXT_TURNS_MIN,
} from './context-limits.js'
import styles from './plugin-settings.css'

const h = React.createElement

function NumberField({ field, label, hint, min, max, value, onChange, t }) {
  const [text, setText] = React.useState(() => String(value))
  const [error, setError] = React.useState(null)
  React.useEffect(() => { setText(String(value)) }, [value])

  function commit(raw) {
    const number = Number(raw)
    if (typeof raw !== 'string' || raw.trim() === '' || !Number.isInteger(number)
      || number < min || number > max) {
      setText(String(value))
      setError(t('numberInvalid'))
      return
    }
    setError(null)
    if (number !== value) onChange(number)
  }

  return h('div', { className: 'po-number-control' },
    h(Input, {
      className: 'po-number',
      type: 'number', inputMode: 'numeric', min, max, step: 1,
      value: text,
      'aria-label': label,
      'data-field': field,
      onChange: event => { setText(event.target.value); setError(null) },
      onBlur: event => commit(event.target.value),
      onKeyDown: event => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault()
          commit(event.target.value)
          event.currentTarget?.blur?.()
        }
      },
    }),
    error !== null && h('p', { className: 'po-error', role: 'alert' }, error))
}

/** The plugin's own page settings: left label and hint, right-aligned control. */
export function PluginSettings({ preferences, catalog, t, useDocumentPortal, useDocumentViewport, useMobile }) {
  const snapshot = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
  return h(React.Fragment, null,
    h('style', null, styles),
    h('div', { className: 'po-row', 'data-control': 'model' },
      h('div', { className: 'po-text' },
        h('span', { className: 'po-label' }, t('modelLabel')),
        h('p', { className: 'po-hint' }, t('modelHint'))),
      h('div', { className: 'po-model' },
        h(ModelPreference, {
          value: snapshot.model,
          onChange: model => preferences.set(model),
          catalog,
          useDocumentPortal,
          useDocumentViewport,
          useMobile,
          unsetLabel: t('modelFollow'), labelText: t('modelLabel'),
          loadError: t('modelLoadFailed'), t: key => t(`picker.${key}`),
        }))),
    h('div', { className: 'po-row', 'data-control': 'switch' },
      h('div', { className: 'po-text' },
        h('span', { className: 'po-label' }, t('contextLabel')),
        h('p', { className: 'po-hint' }, t('contextHint'))),
      h(Switch, {
        checked: snapshot.injectContext,
        onChange: next => preferences.setInjectContext(next),
        label: t('contextLabel'),
      })),
    snapshot.injectContext
      ? h(React.Fragment, null,
        h('div', { className: 'po-row', 'data-control': 'number' },
          h('div', { className: 'po-text' },
            h('span', { className: 'po-label' }, t('contextTurnsLabel')),
            h('p', { className: 'po-hint' }, t('contextTurnsHint'))),
          h(NumberField, {
            field: 'contextTurns', label: t('contextTurnsLabel'), hint: t('contextTurnsHint'),
            min: CONTEXT_TURNS_MIN, max: CONTEXT_TURNS_MAX, value: snapshot.contextTurns,
            onChange: next => preferences.setContextTurns(next), t,
          })),
        h('div', { className: 'po-row', 'data-control': 'number' },
          h('div', { className: 'po-text' },
            h('span', { className: 'po-label' }, t('contextMaxCharsLabel')),
            h('p', { className: 'po-hint' }, t('contextMaxCharsHint'))),
          h(NumberField, {
            field: 'contextMaxChars', label: t('contextMaxCharsLabel'), hint: t('contextMaxCharsHint'),
            min: CONTEXT_MAX_CHARS_MIN, max: CONTEXT_MAX_CHARS_MAX, value: snapshot.contextMaxChars,
            onChange: next => preferences.setContextMaxChars(next), t,
          })))
      : null)
}
