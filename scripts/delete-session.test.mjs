import assert from 'node:assert/strict'
import fs, { readFileSync } from 'node:fs'
import os from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import * as plugin from '../packages/delete-session-silicon-based/index.js'
import { deleteSession } from '../packages/delete-session-silicon-based/host/delete-session.js'
import { withRuntime } from './runtime-fixture.mjs'
import { clientRequire, primitivesStub } from './primitives-stub.mjs'

function host(t) {
  const root = fs.mkdtempSync(join(fs.realpathSync(os.tmpdir()), 'dsh-delete-test-'))
  t.after(() => {
    assert.equal(dirname(fs.realpathSync(root)), fs.realpathSync(os.tmpdir()))
    assert.match(root, /dsh-delete-test-[a-zA-Z0-9]{6}$/)
    fs.rmSync(root, { recursive: true })
  })
  const dir = join(root, '--workspace--', 'a')
  const path = join(dir, 'session.v4.jsonl.zstd')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path, 'owned by DSH')
  const calls = []
  let route
  const snapshot = { header: { id: 'a', cwd: '/workspace' }, location: { kind: 'jsonl', path } }
  const services = {
    agents: new Map(), sessions: new Map(),
    sessionPersistence: { config: { root }, stat: async () => snapshot, capabilities: () => ({ delete: true }) },
    workspaceRegistry: { deleteSession: async id => { calls.push(id); return [id, 'child'] } },
    connection: { fetch: { register(value) { route = value } } },
  }
  const ctx = { get: key => services[key], waterfall: async () => [], effect: fn => fn() }
  plugin.apply(ctx)
  assert.equal(route.path, plugin.DELETE_SESSION_PATH)
  assert.deepEqual(route.methods, ['POST'])
  const post = (body = { sessionId: 'a', includeDescendants: true }, version = '2', type = 'application/json') =>
    route.fetch(new Request('http://localhost' + route.path, {
      method: 'POST', headers: { 'x-dsh-delete-session': version, 'content-type': type },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }))
  return { ctx, services, snapshot, dir, path, calls, post }
}

test('旧协议、未同意级联、非法请求均不调用 DSH', async t => {
  const { post, calls } = host(t)
  for (const args of [[undefined, '1'], [{ sessionId: 'a' }], [{ sessionId: 'a', includeDescendants: 1 }],
    [{ sessionId: ' ', includeDescendants: true }], ['{'], [null], [undefined, '2', 'text/plain']]) {
    assert.equal((await post(...args)).status, 400)
  }
  assert.deepEqual(calls, [])
})

test('只委托一次给官方删除，插件不直接操作日志', async t => {
  const { services, path, post, calls } = host(t)
  let release
  const wait = new Promise(resolve => { release = resolve })
  const remove = services.workspaceRegistry.deleteSession
  services.workspaceRegistry.deleteSession = async id => { await wait; return remove(id) }
  const first = post()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await (await post()).json()).code, 'delete-in-progress')
  release()
  assert.deepEqual(await (await first).json(), { ok: true, removed: ['a', 'child'] })
  assert.deepEqual(calls, ['a'])
  assert.equal(readFileSync(path, 'utf8'), 'owned by DSH')
})

test('拒绝运行中、排队、维护、活动未知或刚刚开始工作以及缺少服务的会话', async t => {
  const { ctx, services, post, calls } = host(t)
  for (const agent of [{ status: 'running' }, { status: 'idle', inbox: { hasPending: true } },
    { status: 'idle', phase: { kind: 'maintenance' }, inbox: {} }]) {
    services.agents.set('a', agent)
    assert.equal((await (await post()).json()).code, 'session-running')
  }
  services.agents.clear()
  let checks = 0
  ctx.waterfall = async () => ++checks === 1 ? [] : [{ kind: 'job' }]
  assert.equal((await (await post()).json()).code, 'session-running')
  ctx.waterfall = async () => { throw Error('private') }
  assert.equal((await (await post()).json()).code, 'activity-unavailable')
  services.sessionPersistence.capabilities = () => ({ delete: false })
  assert.equal((await (await post()).json()).code, 'no-storage')
  assert.deepEqual(calls, [])
})

test('拒绝错误目录、其它会话和硬链接', async t => {
  const { snapshot, path, dir, post, calls } = host(t)
  for (const invalid of [join(dir, 'other.jsonl'), join(dirname(dir), 'b', 'session.v4.jsonl.zstd')]) {
    snapshot.location.path = invalid
    assert.equal((await (await post()).json()).code, 'unsafe-path')
  }
  snapshot.location.path = path
  snapshot.header.id = 'b'
  assert.equal((await (await post()).json()).code, 'unsafe-path')
  snapshot.header.id = 'a'
  fs.linkSync(path, join(dirname(dir), 'outside'))
  assert.equal((await (await post()).json()).code, 'unsafe-path')
  assert.deepEqual(calls, [])
})

test('不把包含其它文件的目录交给删除接口', async t => {
  const { dir, post, calls } = host(t)
  fs.writeFileSync(join(dir, 'keep.txt'), 'extra')
  assert.equal((await (await post()).json()).code, 'unsafe-path')
  assert.deepEqual(calls, [])
})

test('官方拒绝与可能部分完成的删除分开报告，不暴露存储路径', async t => {
  const { services, post } = host(t)
  for (const [name, code] of Object.entries({ WorkspaceSessionReleaseTimeoutError: 'session-locked',
    SessionAlreadyOwnedError: 'session-locked', WorkspaceSessionDeleteOriginError: 'child-session',
    WorkspaceSessionDeleteUnsupportedError: 'no-storage', WorkspaceUnknownSessionError: 'not-found',
    WorkspaceSessionDeleteFailedError: 'unconfirmed', Error: 'unconfirmed' })) {
    services.workspaceRegistry.deleteSession = async () => { throw Object.assign(Error('/private'), { name }) }
    assert.deepEqual(await (await post()).json(), { ok: false, code })
  }
  services.workspaceRegistry.deleteSession = async () => ['other']
  assert.equal((await (await post()).json()).code, 'unconfirmed')
})

const source = readFileSync(new URL('../packages/delete-session-silicon-based/client.js', import.meta.url), 'utf8')

function fixture({ current = false, other = {}, payload = { ok: true, removed: ['a'] }, ok = true, offline = false, locale = 'zh', fetchImpl, timers } = {}) {
  const target = { id: 'a', retainedBy: { mainView: Number(current) } }
  const byId = { a: target, ...other, external: { updatedAt: 999 } }
  for (const [id, row] of Object.entries(byId)) row.id = id
  const home = { workspaceId: 'home', sessionIds: ['a', ...Object.keys(other)] }
  const calls = [], opened = []
  let client, menu, overlay, dictionary, refreshes = 0
  const ctx = {
    get: key => ctx[key],
    effect: run => run(),
    slots: {
      inject: (_, run) => run(),
      register({ name }, component) { if (name === 'shell.overlay') overlay = component },
    },
    contextMenus: { register(value) { menu = value }, notify(text) { ctx.notice = text } },
    locale: {
      register(_, dictionaries) { dictionary = dictionaries[locale] },
      bind: () => key => dictionary[key],
    },
    sessions: {
      list: { getSnapshot: () => ({ ids: Object.keys(byId), byId, phase: 'ready' }) },
      refresh() { refreshes++ },
    },
    workspaces: { list: { getSnapshot: () => ({
      items: [home, { workspaceId: 'away', sessionIds: ['external'] }], archivedSessionIds: ['archived'], phase: 'ready',
    }) } },
    uiWorkspace: { openSession(id) { opened.push(id); target.retainedBy = {} } },
  }
  const wrappedFetch = async (route, options) => {
    calls.push({ route, ...options })
    if (fetchImpl) return fetchImpl(route, options)
    if (offline) throw Error('connection lost /private')
    return { ok, json: async () => typeof payload === 'function' ? payload() : payload }
  }
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { client = value } } },
    fetch: wrappedFetch,
    AbortController,
    setTimeout: timers?.setTimeout ?? setTimeout,
    clearTimeout: timers?.clearTimeout ?? clearTimeout,
  })
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_, get) => get(),
  }
  client.factory(id => clientRequire(react, id)).apply(ctx)
  const action = (sessionId = 'a') => menu.resolve({ sessionId, displayTitle: `Session ${sessionId}` })[0]
  const read = () => {
    const node = overlay()
    if (!node) return null
    const card = node.type(node.props)
    const [body] = card.children
    const [cancel, confirm] = card.props.footer.children
    return { card, body, cancel, confirm, title: card.props.title,
      subject: body.children[0].children[0], text: body.children[1].children[0], error: body.children[2]?.children[0] }
  }
  action().run()
  return { ctx, target, calls, opened, action, read, submit: () => read().confirm.props.onClick(), refreshes: () => refreshes }
}

test('确认目标、不可恢复提示、默认取消和官方弹窗关闭行为', async () => {
  const f = fixture()
  const { card, cancel, confirm, subject, text } = f.read()
  assert.equal(subject, 'Session a')
  assert.match(text, /子智能体和侧聊.*永久删除.*普通分支会保留.*无法恢复/)
  assert.equal(card.type, primitivesStub.Modal)
  assert.equal(card.props.tone, 'warning')
  assert.equal(cancel.type, primitivesStub.Button)
  assert.equal(cancel.props['data-modal-autofocus'], true)
  assert.equal(confirm.type, primitivesStub.Button)
  card.props.onClose()
  assert.equal(f.read(), null)
  await confirm.props.onClick()
  assert.equal(f.calls.length, 0)
})

test('重复点击、再次打开菜单和忙时取消均不改变请求', async () => {
  const f = fixture()
  const { confirm } = f.read()
  f.action('external').run()
  const first = confirm.props.onClick()
  const busy = f.read()
  assert.ok(busy.cancel.props.disabled && busy.confirm.props.disabled)
  busy.card.props.onClose()
  busy.cancel.props.onClick()
  f.action('external').run()
  assert.equal(f.read().subject, 'Session a')
  await Promise.all([first, confirm.props.onClick(), busy.confirm.props.onClick()])
  assert.equal(f.calls.length, 1)
  const [request] = f.calls
  assert.equal(request.route, 'api/delete-session-silicon-based')
  assert.equal(request.method, 'POST')
  assert.equal(request.headers['content-type'], 'application/json')
  assert.equal(request.headers['x-dsh-delete-session'], '2')
  assert.deepEqual(JSON.parse(request.body), { sessionId: 'a', includeDescendants: true })
  assert.deepEqual(f.opened, [])
  assert.equal(f.refreshes(), 1)
  assert.equal(f.read(), null)
})

test('优先切换到同工作区最近的普通会话，跳过归档、侧聊、子代理和空白草稿', async () => {
  const f = fixture({ current: true, other: {
    old: { updatedAt: 1 }, recent: { updatedAt: 2 }, blank: { blank: true, updatedAt: 10 },
    archived: { updatedAt: 20 }, side: { origin: 'side', updatedAt: 30 }, child: { origin: 'subagent', updatedAt: 40 },
  } })
  await f.submit()
  assert.deepEqual(f.opened, ['recent'])
  assert.equal(f.calls.length, 1)
})

test('同工作区没有其他会话时等待切换完成，空白目标不能被复用', async () => {
  const f = fixture({ current: true })
  let resolve
  const promise = new Promise(done => { resolve = done })
  f.ctx.uiWorkspace.openWorkspace = async id => {
    assert.equal(id, 'home')
    await promise
    f.target.retainedBy = {}
  }
  const done = f.submit()
  assert.equal(f.calls.length, 0)
  resolve()
  await done
  assert.equal(f.calls.length, 1)
  const blank = fixture({ current: true })
  blank.target.blank = true
  blank.ctx.sessions.create = async options => options.workspaceId === 'home' ? 'new' : 'a'
  await blank.submit()
  assert.deepEqual(blank.opened, ['new'])
  assert.equal(blank.calls.length, 1)
})

test('切换报错、未生效、会话开始运行时均不发送删除请求', async () => {
  for (const open of [() => { throw Error('private') }, async () => { throw Error('private') }, () => {}]) {
    const f = fixture({ current: true, other: { b: {} } })
    f.ctx.uiWorkspace.openSession = open
    await f.submit()
    assert.match(f.read().error, /切换失败/)
    assert.equal(f.calls.length, 0)
  }
  const f = fixture({ current: true })
  f.target.running = true
  await f.submit()
  assert.match(f.read().error, /运行/)
  f.target.running = false
  f.ctx.uiWorkspace.openWorkspace = async () => { f.target.retainedBy = {}; f.target.running = true }
  await f.submit()
  assert.match(f.read().error, /运行/)
  assert.equal(f.calls.length, 0)
})

test('明确拒绝时保留确认，已知错误本地化，未知错误不泄露细节', async () => {
  const refusals = {
    'session-running': /运行/, 'session-locked': /占用/, 'activity-unavailable': /活动/, 'unsafe-path': /安全/,
    'not-found': /未找到/, 'no-storage': /存储/, 'delete-in-progress': /正在删除/, 'child-session': /父会话/,
  }
  for (const [code, expected] of Object.entries(refusals)) {
    const f = fixture({ ok: false, payload: { ok: false, code, error: '/private/path' } })
    await f.submit()
    assert.match(f.read().error, expected)
    assert.doesNotMatch(f.read().error, /private/)
    assert.ok(f.read().confirm)
  }
})

test('断连、非法响应或 HTTP 与返回值矛盾时只能关闭并核对，不重发', async () => {
  for (const options of [{ offline: true }, { ok: false }, { payload: { ok: false } }, { payload: { ok: 1 } }, { payload: null },
    { payload: { ok: true, removed: ['other'] } }, { ok: false, payload: { ok: false, code: 'unconfirmed' } },
    { ok: false, payload: { ok: false, code: 'internal', error: '/private' } }, { payload: () => { throw Error('/private') } }]) {
    const f = fixture({ ...options, locale: 'en' })
    const original = f.read().confirm
    await original.props.onClick()
    const result = f.read()
    assert.equal(result.title, 'Deletion not confirmed')
    assert.match(result.text, /Refresh the session list/)
    assert.doesNotMatch(result.text, /private/)
    assert.equal(result.confirm, null)
    await original.props.onClick()
    result.cancel.props.onClick()
    assert.equal(f.read(), null)
    assert.equal(f.calls.length, 1)
    assert.equal(f.refreshes(), 0)
  }
})

test('列表刷新前屏蔽所有已删除的会话，旧回调无法重发', async () => {
  const f = fixture({ other: { child: {} }, payload: { ok: true, removed: ['a', 'child'] } })
  f.ctx.sessions.refresh = () => new Promise(() => {})
  const original = f.read().confirm
  await original.props.onClick()
  assert.equal(f.read(), null)
  assert.equal(f.action(), undefined)
  assert.equal(f.action('child'), undefined)
  await original.props.onClick()
  assert.equal(f.calls.length, 1)
})

test('刷新失败独立提示，不影响已确认的删除', async () => {
  const f = fixture()
  f.ctx.sessions.refresh = () => { throw Error('/private') }
  await f.submit()
  assert.equal(f.read(), null)
  assert.match(f.ctx.notice, /已删除.*刷新失败/)
  assert.equal(f.calls.length, 1)
})

function createFakeTimers() {
  let now = 0
  let nextId = 1
  const tasks = new Map()
  return {
    setTimeout(fn, delay) { const id = nextId++; tasks.set(id, { fn, at: now + delay }); return id },
    clearTimeout(id) { tasks.delete(id) },
    advance(ms) {
      now += ms
      for (const [id, task] of [...tasks]) {
        if (task.at <= now) { tasks.delete(id); task.fn() }
      }
    },
  }
}

test('删除请求挂起超过 60s 后进入待确认并解锁弹窗，可关闭、不重发、迟到响应不重开', async () => {
  const timers = createFakeTimers()
  const pendingFetches = []
  const fetchImpl = (_route, options) => new Promise((resolve, reject) => {
    const entry = { signal: options.signal, resolve, settled: false }
    options.signal.addEventListener('abort', () => {
      if (entry.settled) return
      entry.settled = true
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    }, { once: true })
    pendingFetches.push(entry)
  })
  const f = fixture({ fetchImpl, timers })
  const done = f.submit()
  assert.equal(f.read().confirm.props.disabled, true, '正常 busy 短窗口内防误关')
  f.read().card.props.onClose()
  assert.ok(f.read(), '未到超时前 Escape 不解锁')
  timers.advance(59_000)
  await Promise.resolve()
  assert.equal(f.read().title, '删除这个会话？')
  timers.advance(2_000)
  await done
  const result = f.read()
  assert.equal(result.title, '无法确认删除结果')
  assert.match(result.text, /刷新会话列表/)
  assert.equal(result.confirm, null, '待确认结果不展示再次删除按钮')
  assert.equal(result.cancel.props.disabled, false)
  assert.equal(result.body.props['aria-busy'], false)

  // Escape closes the local dialog only; no automatic retry and no removal mark.
  result.card.props.onClose()
  assert.equal(f.read(), null)
  assert.equal(f.calls.length, 1)
  assert.equal(f.refreshes(), 0)
  assert.ok(f.action('a'), '用户手动核对后仍可显式再次发起')

  // A late response after timeout/dismiss must neither throw nor reopen the dialog.
  pendingFetches[0].resolve({ ok: true, json: async () => ({ ok: true }) })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(f.read(), null)
  assert.equal(f.calls.length, 1)

  // Also closeable via mask and cancel when triggered again.
  for (const mode of ['mask', 'cancel']) {
    const timers2 = createFakeTimers()
    const f2 = fixture({ fetchImpl, timers: timers2 })
    const second = f2.submit()
    await Promise.resolve()
    timers2.advance(61_000)
    await second
    assert.equal(f2.read().title, '无法确认删除结果')
    if (mode === 'mask') f2.read().card.props.onClose()
    else f2.read().cancel.props.onClick()
    assert.equal(f2.read(), null)
    assert.equal(f2.calls.length, 1)
  }
})

const skip = !process.versions.electron || !process.env.DSH_INSTALL_DIR

test('挂载真实插件路由，删除由会话控制器持有的会话并接收官方删除事件', { skip }, () => withRuntime(async ({ ctx, cwd, workspace, requireDsh }) => {
  const { Service } = requireDsh('@deepseek-ai/cordis')
  const owner = await ctx.plugin(class extends Service {
    static inject = ['agents']
    constructor(parent) { super(parent, 'sessionController') }
  })
  let endpoint
  ctx.provide('connection')
  ctx.set('connection', { fetch: { register(route) { endpoint = route; return () => { endpoint = undefined } } } })
  const mounted = await ctx.plugin(plugin)
  assert.equal(mounted.state, 2)
  const events = []
  ctx.on('workspace/session-deleted', ({ sessionIds }) => { events.push(...sessionIds) })
  const { agent } = await owner.ctx.agents.create({ sessionId: 'controller', meta: { cwd } })
  await workspace.attachSession(agent.id)
  ctx.sessionTitle.rename(agent.session, 'owned')
  const post = () => endpoint.fetch(new Request('http://localhost' + endpoint.path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-delete-session': '2' },
    body: JSON.stringify({ sessionId: agent.id, includeDescendants: true }),
  }))
  await agent.runMaintenance(async () => {
    assert.equal((await (await post()).json()).code, 'session-running')
    assert.deepEqual(events, [])
    assert.equal(ctx.agents.get(agent.id), agent)
  })
  assert.deepEqual(await (await post()).json(), { ok: true, removed: [agent.id] })
  assert.deepEqual(events, [agent.id])
  assert.equal(owner.state, 2)
  assert.equal(ctx.sessions.get(agent.id), undefined)
  assert.equal(await ctx.sessionPersistence.stat(agent.id), undefined)
  await mounted.dispose()
  assert.equal(endpoint, undefined)
}, { compression: 'none' }))

test('真实 DSH 冷会话写锁互斥，释放后由官方清理日志、置顶和工作区', { skip }, () => withRuntime(async ({ ctx, create, workspace }) => {
  const { agent, dispose } = await create('cold')
  ctx.sessionTitle.rename(agent.session, 'stored')
  await ctx.sessions.flush(agent.session)
  const { location } = await ctx.sessionPersistence.stat(agent.id)
  await ctx.workspaceRegistry.pinSession(agent.id)
  await dispose()
  const writer = await ctx.sessionPersistence.open(agent.id, 'write')
  try {
    await assert.rejects(deleteSession(ctx, agent.id), { name: 'SessionAlreadyOwnedError' })
    assert.equal(fs.existsSync(location.path), true)
  } finally { await writer.close() }
  assert.deepEqual((await deleteSession(ctx, agent.id)).removed, ['cold'])
  assert.equal(await ctx.sessionPersistence.stat(agent.id), undefined)
  assert.equal(fs.existsSync(location.path), false)
  assert.equal(workspace.sessionIds.includes(agent.id), false)
  assert.equal(ctx.workspaceRegistry.pinnedSessionIds.includes(agent.id), false)
}))

test('级联删除遇到子会话写锁时保留所有日志和置顶，并释放已取得的父会话锁', { skip }, () => withRuntime(async ({ ctx, create, cwd, workspace, resume }) => {
  const root = await create('root')
  ctx.sessionTitle.rename(root.agent.session, 'keep root')
  await ctx.workspaceRegistry.pinSession('root')
  const child = await create('child', { meta: { cwd, origin: 'subagent', parentSession: 'root', delegationDepth: 1 } })
  ctx.sessionTitle.rename(child.agent.session, 'keep child')
  await child.dispose()
  const before = [...workspace.sessionIds]
  const deleted = []
  ctx.on('workspace/session-deleted', ({ sessionIds }) => { deleted.push(...sessionIds) })
  const writer = await ctx.sessionPersistence.open('child', 'write')
  try {
    const original = await writer.read()
    await assert.rejects(deleteSession(ctx, 'root'), { name: 'SessionAlreadyOwnedError' })
    assert.deepEqual(workspace.sessionIds, before)
    assert.deepEqual(ctx.workspaceRegistry.pinnedSessionIds, ['root'])
    assert.deepEqual(deleted, [])
    assert.ok(await ctx.sessionPersistence.stat('child'))
    assert.deepEqual((await writer.read()).events, original.events)
    const reopened = await resume('root')
    assert.equal(ctx.sessionTitle.get(reopened.agent.session).title, 'keep root')
  } finally { await writer.close() }
  assert.deepEqual((await deleteSession(ctx, 'root')).removed, ['root', 'child'])
  assert.deepEqual(deleted.sort(), ['child', 'root'])
}))

test('真实 DSH 释放空闲会话，级联子智能体与嵌套侧聊，普通分支保留', { skip }, () => withRuntime(async ({ ctx, create, cwd }) => {
  const { agent } = await create('root')
  ctx.sessionTitle.rename(agent.session, 'root')
  for (const [id, origin, parentSession] of [['child', 'subagent', 'root'], ['side', 'side', 'child'], ['fork', undefined, 'root']]) {
    const child = await create(id, { meta: { cwd, origin, parentSession, delegationDepth: 1 } })
    ctx.sessionTitle.rename(child.agent.session, id)
    await ctx.sessions.flush(child.agent.session)
    await child.dispose()
  }
  await assert.rejects(deleteSession(ctx, 'child'), { name: 'WorkspaceSessionDeleteOriginError' })
  const result = await deleteSession(ctx, 'root')
  assert.deepEqual(result.removed.slice().sort(), ['child', 'root', 'side'])
  for (const id of result.removed) {
    assert.equal(ctx.agents.get(id), undefined)
    assert.equal(ctx.sessions.get(id), undefined)
    assert.equal(await ctx.sessionPersistence.stat(id), undefined)
  }
  assert.ok(await ctx.sessionPersistence.stat('fork'))
}))
