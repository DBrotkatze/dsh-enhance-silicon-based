import React from 'react'
import { ModelPreference } from '../../../shared/model-preference.js'

const h = React.createElement

const PICKER_LABELS = {
  title: 'modelTitle', search: 'modelSearch', saving: 'modelSaving', empty: 'modelEmpty',
  noResults: 'modelNoResults', loading: 'modelLoading',
  retry: 'modelRetry', providerFailure: 'modelProviderFailure', failed: 'modelFailed',
  select: 'modelChoose', providerAccount: 'modelProviderAccount',
  all: 'modelAll', resize: 'modelResize',
}

export function ModelChoice({
  label, hintId, value, onChange, disabled, catalog, t,
  useDocumentPortal, useDocumentViewport, useMobile,
}) {
  const translate = React.useMemo(() => key => t(PICKER_LABELS[key] ?? 'modelTitle'), [t])
  return h('div', { className: 'sbc-model-field' },
    h(ModelPreference, {
      value, onChange, catalog, loadError: t('modelLoadFailed'),
      unsetLabel: t('modelFollow'),
      labelText: label,
      hintId,
      locked: disabled,
      t: translate,
      useDocumentPortal, useDocumentViewport, useMobile,
    }))
}
