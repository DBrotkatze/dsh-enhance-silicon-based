import React from 'react'
import { IconDataOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { MODEL_LOGOS } from './logos.js'

const h = React.createElement
const STEP_BRAND = /^(?:step(?:[-_ ]?fun(?:[-_ ]?ai)?)?|阶跃星辰)$/i

/**
 * Brand detection order: the first rule that matches the model name (or its
 * id, when the name is a routing label) decides the mark. Model vendors come
 * before the platform that resells them, so "DeepSeek V4.1 · Trae CN" shows
 * DeepSeek rather than Trae. The supplied 商汤小浣熊 mark is the exception and
 * leads: its models are listed as "MiniMax-M4 · 商汤小浣熊" (id raccoon/…).
 */
const MODEL_LOGO_RULES = [
  // 商汤小浣熊 models carry the platform suffix in their name (e.g.
  // "MiniMax-M4 · 商汤小浣熊"); prefer the raccoon mark the user supplied.
  ['xiaohuanxiong', /小浣熊|xiaohuanxiong|\braccoon\b/i],
  ['deepseek', /\bdeepseek\b|\bds\b/i],
  ['claude', /claude|anthropic/i],
  // Match explicit Step models ahead of OpenAI-compatible routes. Requiring
  // a model or route boundary excludes phrases such as "multi-step-3"; the
  // separator or leading digit covers every "step-<family>" model, including
  // ones without a version such as "step-canvas-internal", and a repeated
  // "step" keeps ordinary phrases such as "Step-by-step" generic.
  ['stepfun', STEP_BRAND],
  ['stepfun', /(?:^|[/:])step(?!.*\bstep\b)(?:[-_ ][a-z0-9]|\d)/i],
  ['openai', /openai|chatgpt|\bgpt-|\bo[134](?:[\s-]|$)/i],
  ['gemini', /gemini|bard/i],
  ['minimax', /minimax|\babab\b/i],
  ['kimi', /\bkimi\b|moonshot/i],
  ['qwen', /qwen|tongyi|通义|千问/i],
  ['mistral', /mistral|codestral|devstral/i],
  ['grok', /\bgrok\b|\bxai\b/i],
  ['llama', /\bllama\b/i],
  ['cohere', /\bcohere\b|\bcommand[-\s]?r\b/i],
  ['perplexity', /perplexity|\bsonar\b/i],
  ['zhipu', /\bglm\b|zhipu|chatglm|智谱/i],
  ['hunyuan', /\bhy\d|hunyuan|混元/i],
  ['doubao', /doubao|豆包|bytedance|volcengine/i],
  ['ernie', /\bernie\b|wenxin|文心/i],
  ['stepfun', /(?:^|[^a-z0-9])step[-_ ]?fun(?:ai)?(?![a-z])|阶跃星辰/i],
  ['nvidia', /nvidia|nemotron/i],
  ['ollama', /\bollama\b/i],
  ['huggingface', /hugging\s?face|\bhf\b/i],
  ['trae', /\btrae\b/i],
]

/**
 * Pick the brand mark for one model.
 * @param {string} name - the display name the row shows.
 * @param {string} id - the provider-owned model id.
 * @param {{id: string, name: string}} group - the provider for opaque model aliases.
 * @returns {{viewBox: string, color: string | null, paths: string[]} | null} the mark, or null when nothing matches.
 */
function matchModelLogo(name, id, group) {
  const label = name?.trim() ?? ''
  const modelId = id?.trim() ?? ''
  for (const [slug, pattern] of MODEL_LOGO_RULES) {
    if (!pattern.test(label) && !pattern.test(modelId)) continue
    const logo = MODEL_LOGOS[slug]
    if (logo !== undefined) return logo
  }
  return STEP_BRAND.test(group?.id?.trim()) || STEP_BRAND.test(group?.name?.trim())
    ? MODEL_LOGOS.stepfun : null
}

// Native model labels render outside the settings picker's stylesheet.
export function ModelLogo({ model, group }) {
  const logo = matchModelLogo(model.name, model.id, group)
  return h('span', {
    className: 'lmp-logo', 'aria-hidden': true, 'data-generic': logo ? undefined : '',
    style: { display: 'inline-flex', flex: 'none', color: logo ? logo.color : 'var(--dsw-alias-label-tertiary)' },
  }, logo ? h('svg', {
    width: 16, height: 16, viewBox: logo.viewBox, fill: 'currentColor', 'aria-hidden': true,
  }, logo.paths.map((d, index) => h('path', { key: index, d }))) : h(IconDataOutlineRegular, { size: 16 }))
}
