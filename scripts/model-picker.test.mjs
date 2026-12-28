import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { PRIMITIVES_ID, clientRequire, primitivesStub } from './primitives-stub.mjs'
import { withRuntime } from './runtime-fixture.mjs'

// The composer and settings use separate entry points. Exercise both without
// adding test-only exports to either shipped client.
const source = buildSync({
  stdin: {
    contents: `export { default } from './packages/model-picker-silicon-based/src/main.js'
      export { ModelPicker } from './shared/model-picker/ModelPicker.js'`,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true, write: false, format: 'cjs', external: ['react', PRIMITIVES_ID], loader: { '.css': 'text' },
}).outputFiles[0].text

const levels = ['Low', 'High', 'Max'].map(name => ({ id: name.toLowerCase(), name }))
const route = { provider: 'deepseek-account', model: 'org/shared' }
const shared = { id: route.model, name: 'DeepSeek Flash', reasoning: { efforts: levels } }
const groups = [
  { id: 'all', name: 'Proxy', models: [
    { ...shared, reasoning: { efforts: levels, defaultEffort: 'high' } },
    { id: 'mini', name: 'MiniMax', description: 'Basic' },
  ] },
  { id: route.provider, name: 'Account', models: [shared] },
  { id: 'empty', name: 'Empty', models: [] },
]

const seat = 'conversation.input.model'
function fixture(overrides = {}, { localStorage, pickerProps = {}, hostFetch, boot = false, ownerWindow,
  composer = false, team, directories = {}, core } = {}) {
  let state = { current: route, pending: null, groups, status: 'ready', failures: [], error: null, ...overrides }
  const calls = []
  let settle, loads = 0
  const directory = {
    store: { getSnapshot: () => state },
    async load() { loads++ },
    select(selection) {
      calls.push(selection === null ? null : { ...selection })
      assert.equal(state.pending, null, 'only one write at a time')
      state = { ...state, pending: selection, status: 'selecting', error: null }
      return new Promise(resolve => {
        settle = error => {
          state = { ...state, pending: null, ...(error
            ? { status: 'error', error: error.message }
            : { status: 'ready', current: selection }) }
          resolve(error ? { ok: false, error } : { ok: true })
        }
      })
    },
  }

  // Retain local state across explicit callback invocations. No DOM, layout,
  // React scheduler or live service is involved. Timers are never run here.
  const listeners = new Map(), timers = new Set()
  const events = {
    addEventListener(name, fn) { listeners.set(name, fn) },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name) },
  }
  let cursor, dirty, effects
  const cells = []
  function onEffect(fn, deps) {
    const i = cursor++, previous = cells[i]
    if (previous && deps.every((value, j) => Object.is(previous.deps[j], value))) return
    effects.push(() => {
      previous?.dispose?.()
      cells[i] = { deps, dispose: fn() }
    })
  }
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useId: () => 'unit',
    useMemo: fn => fn(),
    useSyncExternalStore: (_, read) => read(),
    useEffect: onEffect,
    useLayoutEffect: onEffect,
    useRef(initial) { return cells[cursor++] ??= { current: initial } },
    useState(initial) {
      const i = cursor++
      if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial
      return [cells[i], value => {
        const next = typeof value === 'function' ? value(cells[i]) : value
        if (!Object.is(cells[i], next)) dirty = true
        cells[i] = next
      }]
    },
  }
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, require: id => clientRequire(react, id),
    window: ownerWindow ?? { ...events, localStorage, __DSH_BOOT__: boot }, CustomEvent,
    document: events,
    ...(hostFetch ? { fetch: hostFetch } : {}),
    setTimeout(fn) { timers.add(fn); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  })
  const { default: plugin, ModelPicker } = module.exports
  const slots = new Map()
  const disposers = []
  const ctx = {
    locale: { register() {}, resolveText: text => text.zh, bind: () => key => key },
    sessions: { subagentAddress: id => id === 'session' ? undefined : { mode: id } },
    modelDirectories: { directoryFor: id => directories[id] ?? directory },
    inject(deps, run) {
      assert.deepEqual([...deps], ['remote', 'remote:agentTeams'])
      if (team) run({ ...ctx, remote: { agentTeams: team }, get: () => ({ get: () => team }) })
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    slots: {
      inject: (_, fn) => fn(),
      register(options, component) {
        slots.set(options.name, { ...options, component })
        if (core) disposers.push(core.register(options, component))
      },
    },
  }
  plugin.apply(ctx)
  const settings = slots.get('plugins.bundle.settings').inject()
  const entry = slots.get(seat)
  const props = {
    directory: directory.store, load: directory.load, select: directory.select,
    locked: false, t: key => key, useDocumentPortal: () => 'portal',
    useDocumentViewport: () => ({ width: 1024, height: 768 }), useMobile: () => false,
    useMediaQuery: () => false,
    ...composer && { sessionId: 'session', ...entry.inject('session') },
    ...pickerProps,
  }
  let nodes
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node || typeof node !== 'object') return
    if (typeof node.type === 'function' && !node.type.displayName) return visit(node.type(node.props))
    nodes.push(node)
    node.children.forEach(visit)
  }
  function refresh(patch) {
    state = { ...state, ...patch }
    for (let pass = 0; pass < 6; pass++) {
      cursor = 0
      dirty = false
      effects = []
      nodes = []
      visit(composer ? entry.component(props) : ModelPicker(props))
      effects.forEach(run => run())
      if (!dirty) return
    }
    assert.fail('callback state did not settle')
  }
  const all = cls => nodes.filter(node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(`lmp-${cls}`))
  const one = cls => all(cls)[0]?.props
  const search = () => nodes.find(node => node.props?.role === 'combobox')?.props
  const key = (name, target = search(), extra = {}) => {
    target.onKeyDown({ key: name, preventDefault() {}, stopPropagation() {}, ...extra })
    refresh()
  }
  refresh()
  one('trigger').onClick()
  refresh()
  return {
    calls, slots, plugin, settings, props, key, all, one, search, refresh, timers, listeners,
    headings: () => all('group').map(node => node.children[0]),
    toast: () => nodes.find(node => node.type === primitivesStub.Toast)?.props,
    escape(target = one('pop'), extra = {}) {
      const flags = { prevented: false, stopped: false }
      target?.onKeyDown?.({
        key: 'Escape',
        preventDefault() { flags.prevented = true },
        stopPropagation() { flags.stopped = true },
        ...extra,
      })
      refresh()
      return flags
    },
    loads: () => loads,
    query(value) { search().onChange({ target: { value } }); refresh() },
    rail(title) { all('pnav').find(node => node.props.title === title).props.onClick(); refresh() },
    async settle(error) {
      settle(error)
      // Drain both the Node and VM promise continuations before observing errors.
      await new Promise(resolve => setImmediate(resolve))
      refresh()
    },
    dispose() {
      for (const cell of cells) cell?.dispose?.()
      for (const dispose of disposers) dispose()
    },
  }
}

test('从输入框按钮打开插件分栏，官方徽标和图标开关互不影响', () => {
  const model = { ...shared, badge: { tone: 'info', text: { zh: '免费' } } }
  const f = fixture({ groups: [{ ...groups[1], models: [model] }] }, { composer: true })
  assert.deepEqual([...f.slots.keys()], [seat, 'plugins.bundle.settings'])
  const slot = f.slots.get(seat)
  assert.ok(slot.priority < 0)
  assert.equal(slot.children, undefined)
  assert.equal(slot.component(slot.inject('read-only')), null)
  assert.equal(slot.component({ ...slot.inject('continuable'), sessionId: 'child' }).props.key, 'child')
  assert.ok(f.one('trigger-composer')['aria-expanded'])
  assert.ok(f.one('rail') && f.one('list') && f.search() && f.one('effort-input'))
  assert.equal(f.all('logo').length, 2)
  f.settings.setShowModelIcons(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  for (const cls of ['row', 'trigger']) {
    const tag = f.all(cls)[0].children.find(child => child?.type === primitivesStub.Tag || child?.children?.[0]?.type === primitivesStub.Tag)
    assert.equal((tag.type === primitivesStub.Tag ? tag : tag.children[0]).children[0], '免费')
  }
})

test('两种入口都保留分组和单选勾，Tab 离开浮层不提交或穿透父弹框', () => {
  for (const composer of [true, false]) {
    const f = fixture({}, { composer })
    assert.deepEqual(f.headings(), ['providerAccount', 'Proxy'])
    assert.equal(f.one('pop')['data-menu-popup'], '')
    assert.ok([...f.all('pnav'), ...f.all('row')].every(node => node.props.variant === 'ghost'))
    assert.equal(f.one('pnav')['aria-pressed'], true)
    assert.equal(f.all('check').length, 1)
    f.rail('Proxy')
    assert.deepEqual(f.headings(), [])
    assert.deepEqual(f.all('pnav').filter(node => node.props['aria-pressed']).map(node => node.props.title), ['Proxy'])
    const stops = [f.search(), f.one('pnav'), f.one('resizer')]
    const currentTarget = { querySelectorAll: () => stops }
    f.key('Tab', f.one('pop'), { currentTarget, target: stops[1] })
    assert.equal(f.one('trigger')['aria-expanded'], true)
    f.key('Tab', f.one('pop'), { currentTarget, target: stops[2] })
    assert.equal(f.one('trigger')['aria-expanded'], false)
    assert.equal(f.one('pop')['data-menu-popup'], undefined)
    assert.deepEqual(f.calls, [])
    f.dispose()
  }
})

test('模型用勾选标记，方向键只移动高亮，保存后清除临时高亮', async () => {
  const f = fixture({}, { composer: true })
  const selected = () => f.all('row').filter(row => row.props['aria-selected']).map(row => row.props.id)
  const highlighted = () => f.all('row').filter(row => row.props['data-highlight'] !== undefined).map(row => row.props.id)
  const [first, second] = f.all('row').map(row => row.props.id)
  assert.deepEqual(selected(), [first])
  assert.deepEqual(highlighted(), [])
  f.key('ArrowDown')
  assert.deepEqual(selected(), [first])
  assert.deepEqual(highlighted(), [second])
  assert.deepEqual(f.calls, [])
  f.key('Enter')
  await f.settle()
  assert.deepEqual(selected(), [second])
  assert.deepEqual(highlighted(), [])
  assert.equal(f.all('check').length, 1)
  assert.equal(f.search()['aria-activedescendant'], second)
  f.dispose()
})

test('主选择器跨供应商切同名模型、保持菜单调整强度，外部 /model 更新时撤掉旧滑条', async () => {
  const f = fixture({ current: { ...route, reasoningEffort: 'max' } }, { composer: true })
  f.rail('Proxy')
  f.query('shared')
  f.key('Enter')
  assert.deepEqual(f.calls, [{ provider: 'all', model: 'org/shared' }])
  assert.equal(f.one('effort-input'), undefined)
  await f.settle()
  assert.equal(f.one('trigger').title, 'Proxy · DeepSeek Flash · High')
  assert.equal(f.one('trigger')['aria-expanded'], true)
  assert.equal(f.one('row')['aria-selected'], true)
  f.key('End', f.one('effort-input'))
  assert.deepEqual(f.calls.at(-1), { provider: 'all', model: 'org/shared', reasoningEffort: 'max' })
  await f.settle()
  assert.match(f.one('trigger').title, /Max$/)
  f.refresh({ current: { provider: 'all', model: 'mini' } })
  assert.equal(f.one('effort-input'), undefined)
  assert.equal(f.one('trigger').title, 'Proxy · MiniMax')
})

test('原强度滑块跟随指针，抵达端点或松手吸附时触发最高档动效，保存不重播', async () => {
  for (const value of ['3', '2.8']) {
    const f = fixture({}, { composer: true })
    const bar = () => f.one('effort-bar')
    const slider = () => f.one('effort-input')
    const captures = []
    slider().onPointerDown({ button: 0, pointerId: 9, currentTarget: { setPointerCapture: id => captures.push(id) } })
    slider().onChange({ target: { value } })
    f.refresh()
    assert.deepEqual(captures, [9])
    assert.ok(f.one('effort-thumb') && f.one('effort-glow'))
    assert.equal(bar()['data-dragging'], '')
    assert.equal(bar().style['--lmp-frac'], String(Number(value) / 3))
    assert.equal(bar()['data-peak'], value === '3' ? '' : undefined)
    assert.equal(f.calls.length, 0)
    slider().onPointerUp()
    f.refresh()
    assert.equal(bar()['data-dragging'], undefined)
    assert.equal(bar()['data-peak'], '')
    assert.equal(f.one('effort').style['--lmp-tone'], 'var(--lmp-violet)')
    assert.ok(f.one('effort-spark') && f.one('effort-particle'))
    slider().onLostPointerCapture()
    slider().onBlur()
    await f.settle()
    assert.equal(bar()['data-peak'], '')
    assert.deepEqual(f.calls, [{ ...route, reasoningEffort: 'max' }])
    f.query('mini')
    f.query('')
    assert.equal(bar()['data-peak'], undefined)
    assert.equal(bar()['data-max'], '')
    f.dispose()
  }
})

test('最高档附近小幅回拖不重复播放，取消不写入，减少动态效果只保留静态档位', async () => {
  const f = fixture({}, { composer: true })
  const slider = () => f.one('effort-input')
  slider().onPointerDown({ button: 0 })
  for (const value of ['3', '2.99', '3', '2.9']) {
    slider().onChange({ target: { value } })
    f.refresh()
    assert.equal(f.one('effort-bar')['data-peak'], '')
  }
  slider().onPointerCancel()
  slider().onLostPointerCapture()
  f.refresh()
  assert.equal(f.calls.length, 0)
  assert.equal(slider().value, 0)
  assert.equal(f.one('effort-bar')['data-dragging'], undefined)
  f.props.useMediaQuery = query => query === '(prefers-reduced-motion: reduce)'
  f.refresh()
  f.key('End', slider())
  await f.settle()
  assert.equal(f.one('effort-bar')['data-max'], '')
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
  f.props.useMediaQuery = () => false
  f.refresh()
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
  f.dispose()
})

test('连续拖动在松手后只提交一次，写锁拒绝保留选择，默认档不发送强度', async () => {
  const f = fixture({ current: { ...route, reasoningEffort: 'high' } }, { composer: true })
  const slider = f.one('effort-input')
  slider.onChange({ target: { value: '2.85' } })
  assert.equal(f.calls.length, 0)
  slider.onPointerUp()
  slider.onLostPointerCapture()
  f.refresh()
  assert.deepEqual(f.calls, [{ ...route, reasoningEffort: 'max' }])
  await f.settle({ code: 'session/writer-held', message: 'locked' })
  assert.equal(f.all('error')[0].children[0], 'inUse')
  assert.match(f.one('trigger').title, /High$/)
  f.key('Home', f.one('effort-input'))
  assert.deepEqual(f.calls.at(-1), route)
  await f.settle()
  assert.equal(f.one('effort-input')['aria-valuetext'], 'providerDefault')
})

test('关闭分栏后仍能看见晚到的写锁错误，失败后可重试', async () => {
  const f = fixture({}, { composer: true })
  f.rail('Proxy')
  f.key('Enter')
  f.escape()
  for (const end of f.timers) end()
  await f.settle({ code: 'session/writer-held', message: 'locked' })
  assert.equal(f.one('pop'), undefined)
  assert.equal(f.toast().text, 'inUse')
  f.toast().onDone()
  f.refresh()
  assert.equal(f.toast(), undefined)
  f.one('trigger').onClick()
  f.refresh()
  f.rail('Proxy')
  f.key('Enter')
  await f.settle()
  assert.match(f.one('trigger').title, /^Proxy/)
})

test('DeepSeek 隐藏非默认关闭档，其他供应商及明确默认关闭时保留', () => {
  const withOff = [{ id: 'off', name: 'Off' }, ...levels]
  for (const [provider, defaultEffort, max] of [['deepseek-account', 'low', 2], ['deepseek-official', 'high', 2],
    ['deepseek-official', 'off', 3], ['proxy', 'low', 3]]) {
    const model = { ...shared, reasoning: { efforts: withOff, defaultEffort } }
    const f = fixture({ current: { ...route, provider }, groups: [{ id: provider, name: 'Test', models: [model] }] }, { composer: true })
    assert.equal(f.one('effort-input').max, max)
    f.dispose()
  }
})

test('快速连续调档只排队最后一档，切换到其他模型时不重放旧操作', async () => {
  const f = fixture({}, { composer: true })
  const step = () => f.key('ArrowRight', f.one('effort-input'))
  step(); step(); step()
  assert.deepEqual(f.calls, [{ ...route, reasoningEffort: 'low' }])
  await f.settle()
  assert.deepEqual(f.calls[1], { ...route, reasoningEffort: 'max' })
  f.key('Home', f.one('effort-input'))
  f.refresh({ current: { provider: 'all', model: 'mini' }, pending: null, status: 'ready' })
  assert.equal(f.calls.length, 2)
  assert.equal(f.one('effort-input'), undefined)
  f.dispose()
})

test('团队按钮先切换当前会话，成功后保存新会话默认值，分别报告两种失败', async () => {
  const calls = []
  const team = {
    setEnabled(id, value) { calls.push([id, value]); return { ok: true } },
    set(key, value) { calls.push([key, value]); return false },
  }
  const f = fixture({}, { team })
  const { selectTeamMode, directory } = f.slots.get('conversation.input.right').inject('session')
  assert.equal(directory, f.props.directory)
  assert.equal(await selectTeamMode(true), 'mode.defaultFailed')
  assert.deepEqual(calls, [['session', true], ['defaultEnabled', true]])
  team.setEnabled = () => ({ ok: false, error: new Error('locked') })
  await assert.rejects(selectTeamMode(false), /locked/)
  assert.equal(calls.length, 2)
})

// The desktop application ships the slot and model services as module-loader factories.
// Adapt only the shell's snapshot store and transport here, with isolated Agent logs.
function loadPickerServices(requireDsh) {
  const local = createRequire(import.meta.url)
  function createSnapshotStore(initial) {
    let value = initial
    const listeners = new Set()
    const set = next => { value = next; for (const notify of listeners) notify() }
    return {
      set, getSnapshot: () => value,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
      update(fn) { const next = { ...value }; fn(next); set(next) },
    }
  }
  function client(id) {
    let definition
    const previous = globalThis.window
    globalThis.window = { __ModuleLoader__: { load(value) { definition = value } } }
    try {
      requireDsh(`@deepseek-ai/dsh-client-ui-${id}/client`)
      return definition.factory(name => {
        if (name === '@deepseek-ai/dsh-client-store') return { createSnapshotStore }
        if (name === PRIMITIVES_ID) return primitivesStub
        if (name === 'react' || name === 'react/jsx-runtime') return local(name)
        return requireDsh(name)
      })
    } finally {
      if (previous === undefined) delete globalThis.window
      else globalThis.window = previous
    }
  }
  return { SlotCore: client('slots').SlotCore, ModelDirectory: client('model-selection').ModelDirectory, createSnapshotStore }
}

test('DSH 主槽、模型目录和真实 Agent 共同切换，卸载恢复官方按钮，重开会话仍保留强度', {
  skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR,
}, () => withRuntime(async ({ create, resume, requireDsh }) => {
  const { SlotCore, ModelDirectory, createSnapshotStore } = loadPickerServices(requireDsh)
  const core = new SlotCore()
  const stop = core.register({ name: 'root', children: {
    [seat]: { kind: 'single', scope: 'session' },
    'plugins.bundle.settings': { kind: 'list', scope: 'root' },
  } }, () => null)
  core.register({ name: seat, children: { [`${seat}.label`]: { kind: 'single', scope: 'session', inline: true } } }, () => null)
  const { agent, dispose } = await create('session')
  agent.model.select({ ...route, reasoningEffort: 'low' })
  const projected = createSnapshotStore({ next: agent.model.current() })
  const catalog = {
    store: createSnapshotStore({ status: 'ready', value: { groups, failures: [] }, error: null }),
    reasoningFor: ({ provider, model }) => groups.find(g => g.id === provider)?.models.find(m => m.id === model)?.reasoning,
    async load() {},
  }
  const directory = new ModelDirectory(async selection => {
    agent.model.select({ ...selection })
    projected.set({ next: agent.model.current() })
    return { ok: true }
  }, agent.id, () => undefined, catalog, projected, () => true)
  const f = fixture({}, { composer: true, core, directories: { session: directory } })
  const occupants = () => core.snapshot(seat)[0].occupants.map(o => [o.priority, o.active])
  assert.deepEqual(occupants(), [[-10, true], [0, false]])
  assert.match(f.one('trigger').title, /Low$/)
  f.rail('Proxy')
  await f.one('row').onClick()
  f.refresh()
  const selected = { provider: 'all', model: route.model }
  assert.deepEqual(agent.model.current(), selected)
  assert.equal(f.one('trigger').title, 'Proxy · DeepSeek Flash · High')
  f.key('End', f.one('effort-input'))
  await new Promise(resolve => setImmediate(resolve))
  f.refresh()
  const expected = { ...selected, reasoningEffort: 'max' }
  assert.deepEqual(directory.store.getSnapshot().current, expected)
  assert.deepEqual(agent.model.current(), expected)
  assert.match(f.one('trigger').title, /Max$/)
  f.dispose()
  assert.deepEqual(occupants(), [[0, true]])
  directory.dispose()
  stop()
  await dispose()
  const reopened = await resume('session')
  assert.deepEqual(reopened.agent.model.current(), expected)
}))

test('StepFun 按型号、路由和供应商匹配随主题变色的圆标，保留原图五处镂空', () => {
  const source = readFileSync(new URL('../packages/model-picker-silicon-based/assets/stepfun-model-icon.svg', import.meta.url), 'utf8')
  const [path] = [...source.matchAll(/<path d="([^"]+)"/g)].map(match => match[1])
  const f = fixture({ current: null, groups: [
    { id: 'proxy', name: 'Proxy', models: [
      { id: 'step-3.5-flash', name: 'Flash' },
      { id: 'openai/step3', name: 'Step 3' },
      { id: 'stepfun-ai/alternate', name: 'Alternate' },
      { id: 'audio', name: 'Step-Audio 2' },
      { id: 'alias', name: '阶跃星辰' },
      { id: 'bare', name: 'Step' },
      { id: 'multi-step-by-step', name: 'Step-by-step' },
      { id: 'quickstep-3', name: 'QuickStep' },
    ] },
    { id: 'stepfun', name: 'StepFun', models: [{ id: 'default', name: 'Default' }, { id: 'qwen3', name: 'Qwen' }] },
  ] })
  const logos = f.all('logo')
  assert.equal(logos.length, 10)
  for (const i of [0, 1, 2, 3, 4, 5, 8]) {
    const logo = logos[i], svg = logo.children[0]
    assert.equal(svg.props.viewBox, '0 0 36 36', `row ${i}`)
    assert.equal(svg.props.fill, 'currentColor')
    assert.equal(logo.props.style.color, null)
    assert.deepEqual(svg.children.flat().map(child => child.props.d), [path])
  }
  assert.equal(path.match(/Z/g).length, 6)
  for (const i of [6, 7]) assert.ok(logos[i].props['data-generic'] !== undefined)
  assert.equal(logos[9].props.style.color, '#615CED')
  f.settings.setShowModelIcons(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
})

test('模型名称前默认匹配图标，关闭时品牌图标和通用图标一起消失，不改变选择或搜索', () => {
  const saved = new Map()
  const localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const data = { groups: [...groups, { id: 'custom', name: 'Local', models: [{ id: 'other', name: 'Other' }] }] }
  const f = fixture(data, { localStorage })
  const { preferences: store, setShowModelIcons } = f.settings
  assert.equal(store.getSnapshot().showModelIcons, true)
  assert.equal(store.getSnapshot(), store.getSnapshot())
  assert.equal(saved.size, 0)
  assert.equal(f.all('logo').length, 4)
  assert.equal(f.all('logo').filter(n => n.props['data-generic'] !== undefined).length, 1)
  const before = f.all('row').map(n => n.props['aria-label'])
  setShowModelIcons(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  assert.deepEqual(f.all('row').map(n => n.props['aria-label']), before)
  assert.equal(f.all('check').length, 1)
  assert.equal(f.one('trigger')['aria-expanded'], true)
  f.query('ds flash')
  assert.equal(f.all('row').length, 2)
  assert.equal(f.all('logo').length, 0)
  assert.equal(fixture(data, { localStorage }).all('logo').length, 0)
  setShowModelIcons(true)
  f.refresh()
  assert.equal(f.all('logo').length, 2)
  assert.equal(f.search().value, 'ds flash')
  assert.equal(fixture(data, { localStorage }).all('logo').length, 4)
  assert.deepEqual(f.calls, [])
})

test('Step 型号不跨字段拼接，明确品牌优先于路由，普通短语不误匹配', () => {
  const f = fixture({ current: null, groups: [{ id: 'proxy', name: 'Proxy', models: [
    { id: '3', name: 'Next Step' },
    { id: 'multi-step-3', name: 'Multi-step-3' },
    { id: 'stepfun/qwen3', name: 'Qwen multi-step-3' },
    { id: 'openai/alias', name: 'StepFun' },
    { id: 'openai/step-3.5-flash', name: 'Flash' },
    { id: 'superapi/step-canvas-internal', name: 'step-canvas-internal · SuperAPI' },
    { id: 'other', name: 'o3' },
  ] }] })
  const logos = f.all('logo')
  for (const i of [0, 1]) assert.ok(logos[i].props['data-generic'] !== undefined)
  assert.equal(logos[2].props.style.color, '#615CED')
  for (const i of [3, 4, 5]) assert.equal(logos[i].children[0].props.viewBox, '0 0 36 36')
  assert.equal(logos[6].children[0].props.viewBox, '0 0 256 260')
})

test('图标偏好随其他窗口更新，清空后默认开启，存储不可用时仍能切换', () => {
  const key = 'dsh.silicon-based.model-picker.show-icons'
  const storage = { raw: 'invalid', getItem(id) { return id === key ? this.raw : null }, setItem() { throw new Error('blocked') } }
  const f = fixture({}, { localStorage: storage })
  const { preferences: store, setShowModelIcons } = f.settings
  const seen = []
  const stop = store.subscribe(() => seen.push(store.getSnapshot().showModelIcons))
  const changed = f.listeners.get('storage')
  assert.equal(f.all('logo').length, 3)
  storage.raw = 'false'
  changed({ key: 'unrelated' })
  assert.deepEqual(seen, [])
  changed({ key })
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  storage.raw = null
  changed({ key: null })
  setShowModelIcons(false)
  assert.deepEqual(seen, [false, true, false])
  stop()
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  f.dispose()
  assert.notEqual(f.listeners.get('storage'), changed)
})

test('供应商筛选约束同名模型搜索，保留关键词，空结果和输入法确认不提交', () => {
  const f = fixture()
  assert.deepEqual(f.all('pnav').map(n => n.props.title), ['all', 'providerAccount', 'Proxy'])
  f.query(' ｄｓ FLASH ')
  assert.equal(f.all('row').length, 2)
  f.rail('Proxy') // A real provider can have the ID "all".
  assert.equal(f.all('row').length, 1)
  assert.equal(f.one('effort-input'), undefined)
  assert.match(f.one('row')['aria-label'], /Proxy/)
  f.query('absent')
  assert.equal(f.all('row').length, 0)
  f.key('Enter')
  f.query('shared')
  f.key('Enter', f.search(), { nativeEvent: { isComposing: true } })
  f.key('Enter', f.search(), { keyCode: 229 })
  assert.equal(f.calls.length, 0)
  f.key('Enter')
  assert.deepEqual(f.calls, [{ ...route, provider: 'all' }])
})

test('连续输入命中同一目录，刷新后按新名称和说明检索同一模型', () => {
  const f = fixture()
  f.query('mini')
  f.query('mini basic')
  assert.equal(f.all('row').length, 1)
  f.refresh({ groups: [{ ...groups[0], models: [{ id: 'mini', name: 'Small', description: 'Updated' }] }] })
  assert.equal(f.all('row').length, 0)
  f.query('mini updated')
  assert.equal(f.one('row')['aria-label'], 'Proxy · Small')
})

test('键盘跨组循环选择，待写入时禁用切换，写入失败后可以重试', async () => {
  const f = fixture({ current: null })
  f.key('ArrowUp')
  assert.equal(f.search()['aria-activedescendant'], f.all('row').at(-1).props.id)
  f.key('Enter')
  assert.deepEqual(f.calls, [{ provider: 'all', model: 'mini' }])
  assert.ok(f.all('row').every(node => node.props.disabled))
  f.key('ArrowDown')
  f.key('Enter')
  assert.equal(f.calls.length, 1)
  await f.settle({ message: 'offline' })
  assert.equal(f.all('error')[0].children[0], 'failed: offline')
  f.key('ArrowDown')
  f.key('Enter')
  assert.deepEqual(f.calls.at(-1), route)
})

test('设置页双击只写一次，保存成功自动关闭，重复选择不写入', async () => {
  const f = fixture()
  const proxy = f.all('row')[1].props
  proxy.onClick()
  proxy.onClick()
  f.refresh()
  assert.deepEqual(f.calls, [{ ...route, provider: 'all' }])
  assert.ok(f.one('trigger')['aria-busy'])
  await f.settle()
  assert.equal(f.one('trigger')['aria-expanded'], false)
  assert.equal(f.one('trigger').title, 'Proxy · DeepSeek Flash')
  f.one('trigger').onClick()
  f.refresh()
  f.key('Enter')
  assert.equal(f.calls.length, 1)
  assert.equal(f.one('trigger')['aria-expanded'], false)
})

test('本地写入不发布 pending 时，重复事件仍只触发一次并恢复焦点', async () => {
  let writes = 0, focused = 0
  const f = fixture({}, { pickerProps: { select() { writes++; return { ok: true } } } })
  const row = f.all('row')[1]
  assert.equal(row.type, primitivesStub.Button)
  assert.equal(f.all('pop')[0].type, primitivesStub.MenuSurface)
  assert.equal(f.all('input')[0].type, primitivesStub.Input)
  f.one('trigger').ref.current = { focus() { focused++ } }
  await Promise.all([row.props.onClick(), row.props.onClick()])
  f.refresh()
  assert.equal(writes, 1)
  assert.equal(focused, 1)
  assert.equal(f.one('pop').phase, 'dismiss')
  assert.equal(f.one('trigger')['aria-expanded'], false)
})

test('设置可恢复跟随当前模型，保存期间或只读时不能重复更改', async () => {
  const f = fixture({}, { pickerProps: { unsetLabel: 'Follow' } })
  const reset = f.one('row')
  reset.onClick()
  reset.onClick()
  f.refresh()
  assert.deepEqual(f.calls, [null])
  await f.settle()
  assert.equal(f.one('trigger').title, 'Follow')
  f.props.locked = true
  f.refresh()
  assert.equal(f.one('trigger').disabled, true)
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.one('trigger')['aria-expanded'], false)
})

test('目录异常和部分失败可见，不将缺失的模型标为已选', () => {
  const f = fixture({ groups: [], status: 'error', error: 'offline' })
  assert.equal(f.one('trigger').title, `${route.provider} · ${route.model}`)
  assert.equal(f.all('error')[0].children[0], 'offline')
  f.all('error')[0].children[1].props.onClick()
  assert.equal(f.loads(), 2)
  f.refresh({ status: 'ready', groups, error: null, failures: [{ id: 'x', name: 'X', message: 'timeout' }] })
  assert.equal(f.all('error')[0].children[0], 'providerFailure')
  assert.match(f.all('error')[0].children[1][0].children[0], /X.*timeout/)
  assert.ok(!f.one('row').disabled)
})

test('供应商分隔条随指针调整，松手记住宽度，不触发选模型', () => {
  const saved = new Map()
  const localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, String(value)) }
  const f = fixture({}, { composer: true, localStorage })
  const bar = () => f.one('resizer')
  const initial = bar()['aria-valuenow']
  const captures = []
  bar().onPointerDown({ button: 0, pointerId: 2, clientX: 120, preventDefault() {},
    currentTarget: { setPointerCapture: id => captures.push(id) } })
  assert.deepEqual(captures, [2])
  bar().onPointerMove({ pointerId: 9, clientX: 175 })
  f.refresh()
  assert.equal(bar()['aria-valuenow'], initial)
  bar().onPointerMove({ pointerId: 2, clientX: 152 })
  f.refresh()
  assert.equal(bar()['aria-valuenow'], initial + 32)
  bar().onLostPointerCapture({ pointerId: 2 })
  assert.deepEqual(f.calls, [])
  f.dispose()
  const reopened = fixture({}, { composer: true, localStorage })
  assert.equal(reopened.one('resizer')['aria-valuenow'], initial + 32)
  reopened.dispose()
})

test('键盘调整分栏，窄屏限制和恢复宽度，ARIA 与可调范围一致', () => {
  const f = fixture()
  const bar = () => f.one('resizer')
  assert.equal(bar().tabIndex, 0)
  assert.equal(bar()['aria-controls'], f.one('rail').id)
  f.key('Home', bar())
  assert.equal(bar()['aria-valuenow'], bar()['aria-valuemin'])
  f.key('ArrowRight', bar())
  assert.equal(bar()['aria-valuenow'], 120)
  f.key('End', bar())
  assert.equal(bar()['aria-valuenow'], 360)
  f.props.useDocumentViewport = () => ({ width: 320, height: 600 })
  f.refresh()
  assert.equal(bar()['aria-valuemax'], 136)
  assert.equal(bar()['aria-valuenow'], 136)
  f.props.useDocumentViewport = () => ({ width: 800, height: 600 })
  f.refresh()
  assert.equal(bar()['aria-valuenow'], 360)
  f.key('ArrowLeft', bar())
  assert.equal(bar()['aria-valuenow'], 350)
})

test('窄屏默认收窄供应商栏，键盘打开时聚焦搜索，触屏点击不弹软键盘', () => {
  const f = fixture({}, { composer: true, pickerProps: { useMobile: () => true, useDocumentViewport: () => ({ width: 320 }) } })
  assert.equal(f.one('resizer')['aria-valuenow'], 110)
  let focused = 0
  f.search().ref.current = { focus() { focused++ } }
  f.escape()
  f.one('trigger').onClick({ detail: 1 })
  f.refresh()
  assert.equal(focused, 0)
  f.escape()
  f.one('trigger').onClick({ detail: 0 })
  f.refresh()
  assert.equal(focused, 1)
})

test('Esc 关闭后重开复位，卸载清理监听器和计时器', () => {
  const f = fixture()
  assert.equal(f.listeners.get('keydown'), undefined, '不在 document 上注册全局 Escape 监听')
  f.rail('Proxy')
  f.query('mini')
  f.escape(f.one('pop'), { nativeEvent: { isComposing: true } })
  f.escape(f.one('pop'), { defaultPrevented: true })
  assert.equal(f.one('trigger')['aria-expanded'], true)
  const flags = f.escape()
  assert.equal(flags.prevented && flags.stopped, true)
  assert.equal(f.one('trigger')['aria-expanded'], false)
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.search().value, '')
  assert.equal(f.all('row').length, 3)
  assert.equal(f.timers.size, 0)
  // 触发器上的 Escape 同样只关弹层
  f.escape(f.one('trigger'))
  assert.equal(f.one('trigger')['aria-expanded'], false)
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.listeners.get('keydown'), undefined)
  f.escape()
  f.dispose()
  assert.equal(f.timers.size, 0)
  assert.equal(f.listeners.size, 0)
})

test('清理未引用的品牌 SVG 死数据，关键词仍命中现有图标规则', () => {
  const logosSrc = readFileSync(new URL('../shared/model-picker/logos.js', import.meta.url), 'utf8')
  const rulesSrc = readFileSync(new URL('../shared/model-picker/ModelLogo.js', import.meta.url), 'utf8')
  const keys = [...logosSrc.matchAll(/^  (\w+): \{/gm)].map(m => m[1])
  const ruleSlugs = new Set([...rulesSrc.matchAll(/\['(\w+)',\s*\//g)].map(m => m[1]))
  assert.equal(keys.length, 22)
  for (const dead of ['anthropic', 'moonshot', 'meta']) {
    assert.ok(!keys.includes(dead), `${dead} 不应残留在 MODEL_LOGOS`)
  }
  for (const key of keys) assert.ok(ruleSlugs.has(key), `logo ${key} 必须有匹配规则引用`)
  const f = fixture({ groups: [{ id: 'p', name: 'P', models: [
    { id: 'a', name: 'anthropic claude-4' },
    { id: 'b', name: 'moonshot kimi-k2' },
    { id: 'c', name: 'llama-3 meta' },
  ] }] })
  assert.equal(f.all('logo').length, 3)
  assert.ok(f.all('logo').every(n => n.props['data-generic'] === undefined), '三个模型仍分别命中 claude/kimi/llama 图标')
})

test('Host 配置回写 railWidth 经共享 store 立即更新滑栏且不触发回环 POST，collect 数值已 clamp', async () => {
  const runCase = async (hostRail, expectedRail) => {
    const saved = new Map()
    const localStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)) }
    const posts = []
    const hostFetch = async (url, init) => {
      if (!init) return { ok: true, json: async () => ({ ok: true, revision: 1, data: { railWidth: hostRail, showModelIcons: true } }) }
      const body = JSON.parse(init.body)
      posts.push(body)
      return { ok: true, json: async () => ({ ok: true, revision: 2, data: body.data }) }
    }
    const f = fixture({}, { localStorage, hostFetch, boot: true })
    for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve))
    f.refresh()
    assert.equal(f.one('rail').style.flex, `0 0 ${expectedRail}px`)
    assert.equal(f.one('resizer')['aria-valuenow'], expectedRail)
    assert.equal(Number(localStorage.getItem('dsh.silicon-based.model-picker.rail-width')), expectedRail)
    assert.equal(posts.length, 0, 'Host apply 不得通过 onPickerUserChange 回环 POST')

    // 用户调整宽度后 collect() 上报数值类型且已 clamp 的 railWidth。
    f.key('ArrowLeft', f.one('resizer'))
    for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve))
    assert.equal(posts.length, 1, '用户改动触发一次 Host 同步')
    assert.equal(typeof posts[0].data.railWidth, 'number')
    assert.equal(posts[0].data.railWidth, Math.max(110, expectedRail - 10))
    f.dispose()
  }
  await runCase(300, 300)
  await runCase(999, 360)
})

test('独立打包的设置页和模型插件在同一窗口同步，卸载后停止写入', async () => {
  const ownerWindow = new EventTarget()
  const storage = new Map()
  ownerWindow.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
  ownerWindow.__DSH_BOOT__ = true
  const posts = []
  const hostFetch = async (_, init) => {
    const data = init ? JSON.parse(init.body).data : { showModelIcons: true, railWidth: 200 }
    if (init) posts.push(data)
    return { ok: true, json: async () => ({ ok: true, revision: posts.length + 1, data }) }
  }
  const other = { exports: {} }
  const store = buildSync({
    entryPoints: [fileURLToPath(new URL('../shared/model-picker/preferences.js', import.meta.url))],
    bundle: true, write: false, format: 'cjs',
  }).outputFiles[0].text
  vm.runInNewContext(store, { module: other, window: ownerWindow, CustomEvent })
  const settings = other.exports
  const stopRail = settings.subscribeRailWidth(() => {})
  const stopIcons = settings.pickerPreferences.subscribe(() => {})
  const plugin = fixture({}, { ownerWindow, hostFetch })
  const flush = () => new Promise(resolve => setImmediate(resolve))
  await flush()
  assert.equal(settings.getRailWidthSnapshot(), 200)
  assert.equal(posts.length, 0)
  settings.setRailWidth(260)
  await flush()
  plugin.settings.setShowModelIcons(false)
  await flush()
  assert.equal(settings.pickerPreferences.getSnapshot().showModelIcons, false)
  assert.deepEqual(posts, [{ showModelIcons: true, railWidth: 260 }, { showModelIcons: false, railWidth: 260 }])
  plugin.dispose()
  settings.setRailWidth(310)
  await flush()
  assert.equal(posts.length, 2)
  stopRail()
  stopIcons()
})
