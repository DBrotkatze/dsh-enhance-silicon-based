function parentRoute(parent) {
  const route = parent.model.current()
  if (!route?.provider || !route.model) throw new Error('Parent model is unavailable')
  return route
}

function denied(provider, model) {
  return Object.assign(new Error(`Unauthorized subagent model route ${provider}/${model}. Check list_subagent_models.`), {
    code: 'MODEL_ROUTE_NOT_ALLOWED',
  })
}

export function childOptions(ctx, parent, args, template, selectable, toolConfig) {
  const defaults = toolConfig.agentOptions
  const selection = ctx.get('subagentModelSelection')
  const explicit = args.provider || args.model || args.reasoning_effort
  if (explicit && (!selectable || !args.provider || !args.model)) {
    throw new Error('Explicit model selection requires both provider and model on a selectable tool')
  }
  // DSH applies the Host default only in place of parent inheritance.
  const route = explicit ? args : template.model ?? (selectable && defaults?.provider === undefined
    && defaults?.model === undefined && ctx.subagents.getProvider(toolConfig.provider)?.agentRouteDefaults === undefined
    ? selection?.defaultRoute() : undefined)
  if (!route) return defaults
  const { provider, model } = route
  if (explicit || template?.model) {
    const allowed = selection?.allowedRoutes() ?? (explicit ? [parentRoute(parent)] : undefined)
    if (allowed && !allowed.some(item => item.provider === provider && item.model === model)) throw denied(provider, model)
  }
  // An explicit undefined clears inherited reasoning effort even on the same route.
  return { ...defaults, provider, model, reasoningEffort: args.reasoning_effort || undefined }
}
