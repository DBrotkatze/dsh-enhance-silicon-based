/**
 * 插件的 Electron 集成测试在临时目录内启动真实 DSH 服务。
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { CORDIS_VERSION, DSH_VERSION } from '../shared/agent-lifecycle.js'

/** Isolated real DSH services, no profile, provider, HTTP listener, or user storage. */
export async function withRuntime(run, { compression = 'zstd' } = {}) {
  const requireDsh = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  assert.equal(requireDsh('@deepseek-ai/dsh/package.json').version, DSH_VERSION, 'DSH runtime version')
  assert.equal(requireDsh('@deepseek-ai/cordis/package.json').version, CORDIS_VERSION, 'Cordis runtime version')
  const { Context } = requireDsh('@deepseek-ai/cordis')
  const ctx = new Context()
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(join(parent, 'dsh-rewind-test-'))
  const cwd = join(root, 'workspace')
  const mount = async (name, config) => {
    const mod = requireDsh(`@deepseek-ai/dsh-${name}`)
    const fiber = await ctx.plugin(mod.default ?? mod, config)
    assert.equal(fiber.state, 2, `${name} must be active`)
  }
  try {
    await mkdir(cwd)
    ctx.provide('profileContext')
    ctx.set('profileContext', { installAnchor: join(process.env.DSH_INSTALL_DIR, 'package.json'), dir: root, home: root })
    await mount('session-data-persisted')
    await mount('session-store')
    await mount('session-persistence-jsonl', { root: join(root, 'logs'), compression })
    await mount('session-projection')
    await mount('agent')
    await mount('llm')
    await mount('system-prompt')
    await mount('tools')
    await mount('agent-loop')
    await mount('session-query-sqlite', { path: join(root, 'search.db') })
    await mount('storage')
    await mount('storage-json', { root: join(root, 'data') })
    await mount('storage-domain', { backend: 'json' })
    await mount('workspace')
    await mount('session-title', { fallbackMaxWords: 8, fallbackMaxBytes: 96, maxTitleBytes: 120 })
    const workspace = await ctx.workspaceRegistry.create(cwd)
    const create = async (sessionId, options) => {
      const handle = await ctx.agents.create({ sessionId, meta: { cwd }, ...options })
      await workspace.attachSession(sessionId)
      return handle
    }
    const resume = (resumeSessionId, options) => ctx.agents.resume({ resumeSessionId, ...options })
    return await run({ ctx, root, cwd, create, resume, requireDsh, workspace, mount })
  } finally {
    await ctx.fiber.dispose()
    assert.equal(await realpath(root), root)
    assert.equal(dirname(root), parent)
    assert.match(basename(root), /^dsh-rewind-test-[a-zA-Z0-9]{6}$/)
    await rm(root, { recursive: true })
  }
}
