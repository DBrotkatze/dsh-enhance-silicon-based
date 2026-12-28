import test from 'node:test'
import assert from 'node:assert/strict'
import { build as esbuildBuild } from 'esbuild'
import { primitivesStub } from './primitives-stub.mjs'
import { createHostConfig } from '../shared/host-config.js'
import {
  createMetaStore, EMPTY_META, META_STORAGE_KEY, mergeWorkspaces, normalizeAll, normalizeMeta,
} from '../packages/settings-silicon-based/src/workspace-editor/meta.js'
import { buildDecorationCss, svgMaskDataUrl } from '../packages/settings-silicon-based/src/workspace-editor/decoration-css.js'
import { dictionaries } from '../packages/settings-silicon-based/src/workspace-editor/locale.js'
import { COLORS, isColor, normalizeColor } from '../packages/settings-silicon-based/src/workspace-editor/colors.js'
import { ICON_DEFS, isIconId } from '../packages/settings-silicon-based/src/workspace-editor/icon-ids.js'

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, value) },
    removeItem(key) { map.delete(key) },
  }
}

test('图标和颜色清单：唯一 id、稳定 name 及系统默认值', () => {
  assert.equal(new Set(ICON_DEFS.map(def => def.id)).size, ICON_DEFS.length)
  assert.equal(ICON_DEFS[0].id, 'folder')
  assert.equal(isIconId('folder'), true)
  assert.equal(isIconId('not-an-icon'), false)
  assert.equal(COLORS.length, 14)
  assert.equal(new Set(COLORS).size, COLORS.length)
  assert.equal(COLORS.every(isColor), true)
  assert.equal(normalizeColor('#A371F7'), '#a371f7')
  assert.equal(normalizeColor('red'), null)
})

test('normalizeMeta：只保留图标与颜色，旧文件夹字段被忽略', () => {
  assert.equal(normalizeMeta(null), EMPTY_META)
  assert.equal(normalizeMeta({ icon: 'folder', color: null }), EMPTY_META)
  assert.equal(normalizeMeta({ icon: 'bogus', color: '#zzzzzz' }), EMPTY_META)

  const meta = normalizeMeta({ icon: 'code', color: '#A371F7', folders: ['/legacy', '/legacy2'] })
  assert.deepEqual(meta, { icon: 'code', color: '#a371f7' })
  assert.equal('folders' in meta, false)
  assert.equal(Object.isFrozen(meta), true)
})

test('normalizeAll：跳过空 id、原型键和空条目', () => {
  const all = normalizeAll(JSON.parse('{"__proto__":{"icon":"code"},"constructor":{"icon":"terminal"}}'))
  assert.deepEqual(Object.keys(all), [])
  assert.equal(Object.getPrototypeOf(all), Object.prototype)

  const valid = normalizeAll({
    '': { icon: 'code' },
    w1: { icon: 'code' },
    w2: { icon: 'folder', color: null },
  })
  assert.deepEqual(Object.keys(valid), ['w1'])
  assert.equal(valid.w1.icon, 'code')
  assert.equal(Object.getPrototypeOf(valid), Object.prototype)
})

test('meta store：写入、读取、恢复默认时删除条目、订阅快照稳定', () => {
  const storage = fakeStorage()
  const store = createMetaStore({ storage, listen: false })
  const initial = store.getSnapshot()
  assert.equal(store.get('w1'), EMPTY_META)
  let calls = 0
  const unsubscribe = store.subscribe(() => { calls += 1 })

  const saved = store.set('w1', { icon: 'code', color: '#2F81F7', folders: ['/legacy'] })
  assert.equal(saved.icon, 'code')
  assert.deepEqual(saved, { icon: 'code', color: '#2f81f7' })
  assert.equal(store.getSnapshot() === initial, false)
  assert.equal(store.get('w1').color, '#2f81f7')
  assert.equal(calls, 1)
  assert.equal(JSON.parse(storage.getItem(META_STORAGE_KEY)).version, 1)

  const afterSave = store.getSnapshot()
  store.set('w1', { icon: null, color: '#2f81f7' })
  assert.equal(store.getSnapshot() === afterSave, false)
  assert.equal(store.get('w1').icon, null)

  store.set('w1', { icon: null, color: null })
  assert.equal(store.get('w1'), EMPTY_META)
  assert.equal(storage.getItem(META_STORAGE_KEY), null)
  assert.equal(calls, 3)
  unsubscribe()
  store.set('w2', { icon: 'code' })
  assert.equal(calls, 3)
})

test('meta store：从同一存储重建、损坏文档退回空表、不污染已有条目', () => {
  const storage = fakeStorage()
  const first = createMetaStore({ storage, listen: false })
  first.set('w1', { icon: 'terminal', color: '#3FB950' })

  const second = createMetaStore({ storage, listen: false })
  assert.equal(second.get('w1').icon, 'terminal')
  assert.equal(second.get('w1').color, '#3fb950')

  storage.setItem(META_STORAGE_KEY, '{broken')
  const broken = createMetaStore({ storage, listen: false })
  assert.deepEqual(broken.getSnapshot(), {})

  storage.setItem(META_STORAGE_KEY, JSON.stringify({ version: 99, workspaces: { w1: {} } }))
  assert.deepEqual(createMetaStore({ storage, listen: false }).getSnapshot(), {})
})

test('meta store：导出 Host 文档，并在采纳 Host 值时更新本地缓存', () => {
  const storage = fakeStorage()
  const store = createMetaStore({ storage, listen: false })
  store.set('w1', { icon: 'code', color: '#2f81f7' })
  assert.deepEqual(store.toDocument(), {
    version: 1,
    workspaces: { w1: { icon: 'code', color: '#2f81f7' } },
  })
  store.replace({ version: 1, workspaces: { w2: { icon: 'terminal', color: null } } })
  assert.deepEqual(store.get('w1'), EMPTY_META)
  assert.equal(store.get('w2').icon, 'terminal')
  assert.deepEqual(JSON.parse(storage.getItem(META_STORAGE_KEY)).workspaces.w2.icon, 'terminal')
  store.replace({ version: 99, workspaces: { w3: { icon: 'code' } } })
  assert.deepEqual(store.getSnapshot(), {})
})

test('meta store：存储写入失败不提交内存快照', () => {
  const storage = fakeStorage()
  const store = createMetaStore({ storage, listen: false })
  store.set('w1', { icon: 'code' })
  const before = store.getSnapshot()
  storage.setItem = () => { throw new Error('quota') }
  assert.throws(() => store.set('w1', { icon: 'terminal' }), /quota/)
  assert.equal(store.getSnapshot(), before)
  assert.equal(store.get('w1').icon, 'code')
})

test('工作区合并忽略原型键，未编辑的旧格式记录采纳远端修改', () => {
  const unsafe = JSON.parse('{"__proto__":{"icon":"code"},"constructor":{"icon":"terminal"},"prototype":{"icon":"globe"}}')
  const merged = mergeWorkspaces(
    { w1: { icon: 'code' } },
    { ...unsafe, w1: { icon: 'code', color: null }, w2: { icon: 'terminal' } },
    { ...unsafe, w1: { color: COLORS[1] } },
  )
  assert.deepEqual(merged, { w1: { icon: null, color: COLORS[1] }, w2: { icon: 'terminal', color: null } })
  assert.equal(Object.getPrototypeOf(merged), Object.prototype)
})

test('两个窗口同时保存不同工作区并恢复默认，冲突重试不覆盖或复活其他条目', async t => {
  let revision = 1, conflicts = 0
  let data = { version: 1, workspaces: { old: { icon: 'globe', color: null } } }
  async function fetchImpl(_url, init) {
    if (init) {
      const body = JSON.parse(init.body)
      if (body.revision !== revision) {
        conflicts++
        return Response.json({ ok: false, code: 'conflict' }, { status: 409 })
      }
      data = body.data
      revision++
    }
    return Response.json({ ok: true, data, revision })
  }
  function open() {
    const store = createMetaStore({ storage: null, listen: false })
    const bridge = createHostConfig({
      id: 'workspace-editor', force: true, fetchImpl, defaults: { version: 1, workspaces: {} },
      collect: store.toDocument, apply: store.replace, mergeFields: { workspaces: mergeWorkspaces },
    })
    t.after(() => { bridge.dispose(); store.dispose() })
    return { store, bridge }
  }
  const a = open(), b = open()
  await Promise.all([a.bridge.ready, b.bridge.ready])
  a.store.remove('old')
  a.store.set('first', { icon: 'code' })
  b.store.set('second', { icon: 'terminal' })
  await Promise.all([a.bridge.sync(), b.bridge.sync()])
  assert.equal(conflicts, 1)
  assert.deepEqual(data.workspaces, { first: { icon: 'code', color: null }, second: { icon: 'terminal', color: null } })
  assert.deepEqual(b.store.toDocument(), data)

  // The stale first window now deletes a different entry while the second keeps editing.
  a.store.remove('first')
  b.store.set('second', { icon: 'terminal', color: COLORS[0] })
  await b.bridge.sync()
  await a.bridge.sync()
  assert.equal(conflicts, 2)
  assert.deepEqual(data.workspaces, { second: { icon: 'terminal', color: COLORS[0] } })
  assert.deepEqual(a.store.toDocument(), data)
})

test('装饰 CSS：默认文件夹只染色，自定义图标用蒙版并隐藏原生图标', () => {
  const workspaces = { items: [{ workspaceId: 'w1' }, { workspaceId: 'w2' }] }
  const maskFor = () => 'url("mask")'
  assert.equal(buildDecorationCss({ meta: {}, workspaces, maskFor }), '')

  const folder = buildDecorationCss({
    meta: { w1: normalizeMeta({ color: '#2f81f7' }) },
    workspaces,
    maskFor,
  })
  assert.match(folder, /--wsed-color:#2f81f7/)
  assert.match(folder, /color:var\(--wsed-color,var\(--dsw-alias-label-tertiary\)\)/)
  assert.doesNotMatch(folder, /::before/)

  const custom = buildDecorationCss({
    meta: { w1: normalizeMeta({ icon: 'code', color: '#2f81f7' }) },
    workspaces,
    maskFor,
  })
  assert.match(custom, /display:none/)
  assert.match(custom, /::before/)
  assert.match(custom, /--wsed-mask:url\("mask"\)/)
  assert.doesNotMatch(custom, /w2/)
})

test('装饰 CSS：无颜色继承三级文字色，缺蒙版时不破坏宿主图标', () => {
  const workspaces = { items: [{ workspaceId: 'w1' }] }
  const noColor = buildDecorationCss({
    meta: { w1: normalizeMeta({ icon: 'code' }) },
    workspaces,
    maskFor: () => 'mask',
  })
  assert.match(noColor, /background-color:var\(--wsed-color,var\(--dsw-alias-label-tertiary\)\)/)

  const unavailable = buildDecorationCss({
    meta: { w1: normalizeMeta({ icon: 'code' }) },
    workspaces,
    maskFor: () => null,
  })
  assert.equal(unavailable, '')
})

test('svgMaskDataUrl 把图标转成自包含蒙版', () => {
  assert.equal(svgMaskDataUrl(null), null)
  assert.equal(svgMaskDataUrl(''), null)
  const url = svgMaskDataUrl('<svg stroke="currentColor"><path/></svg>')
  assert.match(url, /^url\("data:image\/svg\+xml,/)
  assert.equal(url.includes('currentColor'), false)
  assert.equal(decodeURIComponent(url.slice('url("data:image/svg+xml,'.length, -2)).includes('currentColor'), false)
})

test('中英文文案键一致，弹窗标题已更名', () => {
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  assert.equal(dictionaries.zh.title, '编辑工作区外观')
  assert.equal(dictionaries.en.title, 'Edit workspace appearance')
})

test('外观 locale：弹窗引用的每个键在 zh/en 中都存在', () => {
  for (const key of [
    'menu', 'title', 'close', 'save', 'cancel', 'icon', 'color', 'systemIcon', 'systemColor', 'colorLabel', 'saving', 'appearanceSaveFailed',
    ...ICON_DEFS.map(def => `icon.${def.id}`),
  ]) {
    assert.equal(typeof dictionaries.zh[key], 'string', `zh.${key}`)
    assert.equal(typeof dictionaries.en[key], 'string', `en.${key}`)
  }
})

const editorCode = esbuildBuild({
  entryPoints: [new URL('../packages/settings-silicon-based/src/workspace-editor/install.js', import.meta.url).pathname],
  bundle: true, format: 'cjs', write: false, platform: 'browser',
  external: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'],
}).then(result => result.outputFiles[0].text)

async function fixture(t, initial = {}) {
  const storage = fakeStorage({ [META_STORAGE_KEY]: JSON.stringify({ version: 1, workspaces: initial }) })
  const previousStorage = globalThis.localStorage
  globalThis.localStorage = storage
  let cursor = 0
  const hooks = []
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    Fragment: Symbol('Fragment'),
    useEffect: fn => fn(),
    useSyncExternalStore: (_, read) => read(),
    useState(initial) {
      const i = cursor++
      if (!(i in hooks)) hooks[i] = initial
      return [hooks[i], value => { hooks[i] = value }]
    },
    useRef(initial) { return hooks[cursor++] ??= { current: initial } },
  }
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', await editorCode)(id => {
    if (id === 'react') return React
    if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return primitivesStub
    throw new Error(`unexpected ${id}`)
  }, mod, mod.exports)
  const slots = new Map()
  const menus = []
  const cleanups = []
  const target = { workspaceId: 'w1', displayTitle: 'Demo' }
  const state = { editable: true, items: [target] }
  const ctx = {
    workspaces: { list: { getSnapshot: () => state } },
    remoteAccess: { source(...args) {
      assert.deepEqual(args, ['workspace', 'w1', 'workspace/rename'])
      return { getSnapshot: () => state.editable }
    } },
    effect(run) { cleanups.push(run()) },
    slots: {
      inject(_slot, run) { cleanups.push(run()) },
      register(options, component) {
        assert.ok(!slots.has(options.name))
        slots.set(options.name, { options, component })
        return () => slots.delete(options.name)
      },
    },
    contextMenus: { register(menu) { menus.push(menu); return () => menus.pop() } },
  }
  t.after(() => {
    for (const cleanup of cleanups.reverse()) cleanup()
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  })
  mod.exports.installWorkspaceEditor(ctx, {
    name: 'test-wsed',
    t: (key, params) => dictionaries.zh[key.slice('workspaceEditor.'.length)].replace('{color}', params?.color),
  })
  const entry = () => menus[0].resolve(target)[0]
  const dialog = () => slots.get('shell.overlay').component({ useWorkspaces: read => read(state) }).children[1]
  function render(overrides) {
    const node = dialog()
    cursor = 0
    const modal = node.type({ ...node.props, ...overrides })
    assert.equal(modal.type, primitivesStub.Modal)
    const choices = modal.children.filter(child => child?.type === 'fieldset').flatMap(group => group.children[1].children)
    const choice = label => choices.find(node => node.props['aria-label'] === label).props
    const [cancel, save] = modal.props.footer.children
    return { modal, choices, choice, cancel: cancel.props, save: save.props }
  }
  return { state, storage, menus, slots, dialog, entry, render }
}

test('独立外观入口和原生编辑并列，权限不足或工作区消失时不允许打开或继续保存', async t => {
  const { state, menus, slots, dialog, entry } = await fixture(t)
  assert.equal(menus.length, 1)
  assert.equal(menus[0].target, 'workspace')
  assert.equal(menus[0].order, 110)
  assert.notEqual(slots.get('shell.overlay').options.id, 'workspace.edit-project')
  const action = entry()
  assert.equal(action.label, '编辑工作区外观…')
  assert.equal(action.icon.key, slots.get('contextMenu.icon').options.key)
  state.editable = false
  assert.equal(entry(), undefined)
  action.run()
  assert.ok(!dialog())
  state.editable = true
  action.run()
  const open = dialog()
  assert.equal(open.props.title, 'Demo')
  state.editable = false
  assert.throws(() => open.props.save({ icon: 'code' }))
  state.editable = true
  state.items = []
  assert.equal(entry(), undefined)
  assert.ok(!dialog())
  state.items = [{ workspaceId: 'w1' }]
  assert.ok(!dialog())
})

test('外观弹窗使用官方按钮，读取已有选择，无修改保存和取消不写入', async t => {
  const { entry, render, dialog } = await fixture(t, { w1: { icon: 'terminal', color: COLORS[0] } })
  entry().run()
  const save = () => assert.fail('unexpected write')
  const view = render({ save })
  assert.equal(view.modal.props.description, 'Demo')
  assert.equal(view.choices.length, ICON_DEFS.length + COLORS.length + 1)
  assert.ok(view.choices.every(item => item.type === primitivesStub.Button && item.props['aria-label']))
  assert.equal(view.choice('终端')['data-modal-autofocus'], true)
  assert.equal(view.choice('终端')['aria-pressed'], true)
  assert.equal(view.choice(`颜色 ${COLORS[0]}`)['aria-pressed'], true)
  await view.save.onClick()
  assert.ok(!dialog())
  entry().run()
  render({ save }).choice('代码').onClick()
  render({ save }).cancel.onClick()
  assert.ok(!dialog())
})

test('外观以工作区 ID 保存，恢复系统默认只删除当前条目', async t => {
  const { entry, render, storage, dialog } = await fixture(t, { w2: { icon: 'globe' } })
  const read = () => JSON.parse(storage.getItem(META_STORAGE_KEY)).workspaces
  entry().run()
  render().choice('代码').onClick()
  render().choice(`颜色 ${COLORS[2]}`).onClick()
  await render().save.onClick()
  assert.ok(!dialog())
  assert.deepEqual(read().w1, { icon: 'code', color: COLORS[2] })
  entry().run()
  render().choice('系统默认图标').onClick()
  render().choice('跟随系统').onClick()
  await render().save.onClick()
  assert.deepEqual(read(), { w2: { icon: 'globe', color: null } })
})

test('保存时禁用重复提交和关闭，Host 失败后即使缓存已更新也能重试，错误不泄露细节', async t => {
  const { entry, render, dialog } = await fixture(t)
  entry().run()
  const writeLocal = dialog().props.save
  let attempts = 0, reject
  const save = value => {
    attempts++
    const result = writeLocal(value)
    return attempts === 1 ? new Promise((_, fail) => { reject = fail }) : result
  }
  render({ save }).choice('代码').onClick()
  const view = render({ save })
  const pending = view.save.onClick()
  await view.save.onClick()
  view.modal.props.onClose()
  assert.equal(attempts, 1)
  const busy = render({ save })
  assert.ok(busy.save.disabled && busy.cancel.disabled && busy.choices.every(item => item.props.disabled))
  reject(new Error('private details'))
  await pending
  const retry = render({ save })
  assert.deepEqual(retry.modal.children.find(node => node?.props?.role === 'alert').children, [dictionaries.zh.appearanceSaveFailed])
  await retry.save.onClick()
  assert.equal(attempts, 2)
  assert.ok(!dialog())
})
