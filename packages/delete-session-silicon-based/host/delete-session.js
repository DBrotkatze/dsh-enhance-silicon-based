import { DeleteError, unavailable } from './errors.js'
import { findDisposer } from './lifecycle.js'
import { inspectFiles, sessionLog } from './session-logs.js'

async function requireIdle(ctx, sessionId) {
  let activity
  try {
    activity = await ctx.waterfall('workspace/session-activity', { sessionId }, async () => [])
  } catch {
    throw unavailable()
  }
  const agents = ctx.get('agents')
  if (!Array.isArray(activity) || !agents) throw unavailable()
  const agent = agents.get(sessionId)
  if (activity.length || agent?.status === 'running' || agent?.inbox?.hasPending ||
      agent?.inbox?.nextTurn?.length || agent?.inbox?.nextStep?.length ||
      (agent && agent.phase?.kind !== 'idle')) {
    throw new DeleteError('This session still has work in progress.', 409, 'session-running')
  }
  if (agent && (agent.status !== 'idle' || !agent.inbox)) throw unavailable()
  return agent
}

// The registry owns descendant discovery, stop notifications, locks and deletion.
// An idle GUI Agent still holds its writer after the user switches sessions.
export async function deleteSession(ctx, sessionId) {
  const registry = ctx.get('workspaceRegistry')
  const store = ctx.get('sessionPersistence')
  const sessions = ctx.get('sessions')
  if (!store?.capabilities?.().delete || typeof registry?.deleteSession !== 'function') {
    throw new DeleteError('Session deletion is unavailable.', 503, 'no-storage')
  }
  if (!sessions) throw unavailable()
  const agent = await requireIdle(ctx, sessionId)
  const live = sessions.get(sessionId)
  if (agent?.session !== live) throw unavailable()
  const seq = live?.seq
  const close = agent && findDisposer(ctx, agent)
  if (agent && !close) throw unavailable()
  const snapshot = await store.stat(sessionId)
  if (!live || snapshot?.location) inspectFiles(sessionLog(store, snapshot, sessionId))
  if (live) {
    if (!await sessions.flush(live)) throw unavailable()
    const flushed = await store.stat(sessionId)
    inspectFiles(sessionLog(store, flushed, sessionId))
    if (await requireIdle(ctx, sessionId) !== agent || live.seq !== seq ||
        sessions.get(sessionId) !== live || flushed.header.createdAt !== live.header.createdAt ||
        ctx.get('sessionPersistence')?.identity !== store.identity) throw unavailable()
    await close()
    const closed = await store.stat(sessionId)
    if (closed?.revision !== flushed.revision || closed?.header?.createdAt !== flushed.header.createdAt) throw unavailable()
  }
  if (await requireIdle(ctx, sessionId) || sessions.get(sessionId) ||
      ctx.get('sessionPersistence')?.identity !== store.identity) throw unavailable()
  const removed = await registry.deleteSession(sessionId)
  if (!Array.isArray(removed) || !removed.includes(sessionId)) {
    throw new DeleteError('Deletion not confirmed.', 500, 'unconfirmed')
  }
  return { ok: true, removed }
}
