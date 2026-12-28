import { createModelCatalog, normalizeModel } from '../../../shared/model-catalog.js'

export const MODELS_NS = 'subagent-model-selection-settings'

export function routeKey(route) { return `${route.provider}\0${route.model}` }

// Only the current template's saved model may be missing from the live catalog.
export function pickerGroups(groups, retained, unavailable, authorized) {
  if (!authorized && !retained) return groups
  const byProvider = new Map()
  let missing = retained && (!authorized || authorized.has(routeKey(retained)))
  for (const group of groups) {
    const models = group.models.filter(model => {
      if (retained?.provider === group.id && retained.model === model.id) missing = false
      return !authorized || authorized.has(routeKey({ provider: group.id, model: model.id }))
    })
    if (models.length) byProvider.set(group.id, { ...group, models })
  }
  if (missing) {
    const { provider, model } = retained
    if (!byProvider.has(provider)) byProvider.set(provider, { id: provider, name: provider, models: [] })
    byProvider.get(provider).models.push({ id: model, name: `${provider}/${model} · ${unavailable}` })
  }
  return [...byProvider.values()]
}

// The official Subagent page owns all writes. Templates follow its saved policy.
export function createSettingsController(ctx) {
  const models = ctx.configForms.get(MODELS_NS)
  const listeners = new Set()
  let generation = 0
  let cached
  function publish() {
    cached = undefined
    for (const listener of listeners) listener()
  }
  const unsubscribe = models.subscribe(publish)
  return {
    catalog: createModelCatalog(ctx.modelDirectories),
    store: {
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      getSnapshot() {
        if (cached) return cached
        const { status, value } = models.getSnapshot()
        cached = {
          generation, modelsPending: status === 'loading',
          savedDefault: normalizeModel(value?.defaultModel),
          allowed: status === 'ready' && value?.enabled === true
            ? new Set((value.allowedModels ?? []).map(normalizeModel).filter(Boolean).map(routeKey)) : null,
        }
        return cached
      },
    },
    resetConnection() { generation++; publish() },
    dispose() { unsubscribe(); listeners.clear() },
  }
}
