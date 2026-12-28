import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { createHostConfig } from '../shared/host-config.js'

const id = 'shared-test'
const reply = (revision, data, extra) => Response.json({ ok: true, revision, data, ...extra })
const conflict = () => Response.json({ ok: false, code: 'conflict' }, { status: 409 })

function fixture(t, local = { x: 0, y: 0 }, broadcast = false) {
  const requests = [], applied = [], errors = []
  const fetchImpl = (_url, init) => new Promise((resolve, reject) => {
    requests.push({ body: init?.body && JSON.parse(init.body), resolve, reject })
  })
  let channel
  if (broadcast) {
    const { window, fetch, BroadcastChannel } = globalThis
    t.after(() => {
      if (window === undefined) delete globalThis.window
      else globalThis.window = window
      Object.assign(globalThis, { fetch, BroadcastChannel })
    })
    globalThis.window = {}
    globalThis.fetch = fetchImpl
    globalThis.BroadcastChannel = class {
      constructor() { channel = this }
      postMessage() {}
      close() { this.closed = true }
    }
  }
  const bridge = createHostConfig({
    id, force: true, defaults: { x: 0, y: 0 }, fetchImpl: broadcast ? undefined : fetchImpl,
    collect: () => local,
    apply(data) { applied.push(data); Object.assign(local, data) },
    onError: error => errors.push(error),
  })
  t.after(() => bridge.dispose())
  return {
    bridge, local, requests, applied, errors, channel,
    announce: (revision, data) => channel.onmessage({ data: { id, type: 'config-written', revision, data } }),
  }
}

test('同批保存返回同一 Promise，后续写入和重新加载等待前一次请求完成', async t => {
  const { bridge, local, requests } = fixture(t)
  await flush()
  local.x = 1
  const first = bridge.sync()
  local.x = 2
  assert.equal(bridge.sync(), first)
  requests[0].resolve(reply(3, { x: 0, y: 4 }))
  await flush()
  assert.deepEqual(requests[1].body, { id, revision: 3, data: { x: 2, y: 4 } })

  local.x = 5
  const second = bridge.sync()
  const reload = bridge.reload()
  await flush()
  assert.equal(requests.length, 2, '前一次 POST 在途时不能启动其他请求')
  requests[1].resolve(reply(4, requests[1].body.data))
  assert.deepEqual(await first, { ok: true, data: { x: 2, y: 4 } })
  await flush()
  assert.deepEqual(requests[2].body, { id, revision: 4, data: { x: 5, y: 4 } })
  requests[2].resolve(conflict())
  await flush()
  requests[3].resolve(reply(5, { x: 2, y: 6 }))
  await flush()
  assert.deepEqual(requests[4].body, { id, revision: 5, data: { x: 5, y: 6 } }, '后一次修改未提前记作已保存')
  requests[4].resolve(reply(6, requests[4].body.data))
  await second
  await flush()
  assert.equal(requests[5].body, undefined)
  requests[5].resolve(reply(6, { x: 5, y: 6 }))
  await reload
  assert.deepEqual(local, { x: 5, y: 6 })
})

test('连续冲突保留同一批修改，多次读取都采用最新未编辑字段', async t => {
  const { bridge, local, requests } = fixture(t)
  await flush()
  requests[0].resolve(reply(1, { x: 0, y: 1 }))
  await bridge.ready
  local.x = 8
  const saved = bridge.sync()
  await flush()
  for (const revision of [2, 3]) {
    requests.at(-1).resolve(conflict())
    await flush()
    requests.at(-1).resolve(reply(revision, { x: 0, y: revision }))
    await flush()
    assert.deepEqual(requests.at(-1).body, { id, revision, data: { x: 8, y: revision } })
  }
  requests.at(-1).resolve(reply(4, requests.at(-1).body.data))
  await saved
  assert.deepEqual(local, { x: 8, y: 3 })
})

test('模型字段保持整组覆盖，不把远端供应商和本地模型拼在一起', async t => {
  const { bridge, local, requests } = fixture(t)
  await flush()
  requests[0].resolve(reply(1, { model: { provider: 'a', model: 'one' } }))
  await bridge.ready
  local.model = { provider: 'a', model: 'two' }
  const saved = bridge.sync()
  await flush()
  requests[1].resolve(conflict())
  await flush()
  requests[2].resolve(reply(2, { model: { provider: 'b', model: 'one' } }))
  await flush()
  assert.deepEqual(requests[3].body.data.model, { provider: 'a', model: 'two' })
  requests[3].resolve(reply(3, requests[3].body.data))
  await saved
})

test('跨窗口广播拒绝过时版本，保存中或离线时不会冲掉本地修改', async t => {
  const { bridge, local, requests, announce, channel } = fixture(t, undefined, true)
  await flush()
  announce(3, { x: 0, y: 3 })
  requests[0].resolve(reply(1, { x: 0, y: 1 }))
  await bridge.ready
  await flush()
  announce(2, { x: 0, y: 2 })
  await flush()
  assert.deepEqual(local, { x: 0, y: 3 })
  local.x = 4
  const pending = bridge.sync()
  await flush()
  announce(4, { x: 0, y: 4 })
  await flush()
  assert.equal(local.x, 4)
  requests[1].reject(new Error('offline'))
  await assert.rejects(pending, /offline/)
  announce(5, { x: 0, y: 5 })
  await flush()
  assert.equal(local.x, 4)
  const retry = bridge.sync()
  await flush()
  assert.equal(requests[2].body.revision, 3, '未合并远端字段前不应直接使用新版本覆盖文件')
  requests[2].resolve(conflict())
  await flush()
  requests[3].resolve(reply(5, { x: 0, y: 5 }))
  await flush()
  requests[4].resolve(reply(6, requests[4].body.data))
  await retry
  assert.deepEqual(local, { x: 4, y: 5 })
  local.x = 5
  const save = bridge.sync()
  await flush()
  announce(8, { x: 6, y: 7 })
  requests.at(-1).resolve(reply(7, requests.at(-1).body.data))
  await save
  await flush()
  assert.deepEqual(local, { x: 6, y: 7 }, '保存请求返回后仍应接纳来自其他窗口的更新版本')
  bridge.dispose()
  assert.equal(channel.closed, true)
})

test('卸载后忽略延迟读取，不再回写、重试冲突或启动已排队的请求', async t => {
  for (const absent of [true, false]) {
    const { bridge, requests, applied, errors } = fixture(t, { x: 1, y: 2 })
    await flush()
    const saved = bridge.sync()
    bridge.dispose()
    requests[0].resolve(reply(1, { x: 0, y: 0 }, { absent }))
    assert.equal((await bridge.ready).ok, false)
    await assert.rejects(saved, { code: 'closed' })
    assert.equal(requests.length, 1)
    assert.deepEqual(applied, [])
    assert.deepEqual(errors, [])
  }
  const { bridge, requests, applied, local } = fixture(t)
  await flush()
  requests[0].resolve(reply(1, { x: 0, y: 0 }))
  await bridge.ready
  local.x = 7
  const pending = bridge.sync()
  await flush()
  requests[1].resolve(conflict())
  await flush()
  bridge.dispose()
  requests[2].resolve(reply(2, { x: 0, y: 5 }))
  await assert.rejects(pending, { code: 'closed' })
  assert.equal(requests.length, 3)
  assert.equal(applied.length, 1)
})

test('首个读取前已卸载时不发请求，读取缓存失败也不妨碍宿主加载', async () => {
  let reads = 0, local
  const makeBridge = () => createHostConfig({
    id, force: true,
    collect: () => {
      if (!local) throw new Error('cache unavailable')
      return local
    },
    apply: data => { local = data },
    fetchImpl: async () => { reads++; return reply(1, { x: 1 }) },
  })
  const removed = makeBridge()
  removed.dispose()
  assert.equal((await removed.ready).ok, false)
  assert.equal(reads, 0)
  const active = makeBridge()
  assert.equal((await active.ready).ok, true)
  assert.equal(reads, 1)
  assert.deepEqual(local, { x: 1 })
  active.dispose()
})
