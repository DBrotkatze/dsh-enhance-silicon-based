/**
 * Find a folder that was moved away from a session's original directory.
 *
 * The search is deliberately conservative: it only matches a directory with
 * the same basename, starts at drive roots, and explores a bounded number of
 * directories. A single candidate is strong enough to relink; several
 * candidates are left to the user.
 *
 * @module workspace-relink-silicon-based/host/search
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse } from 'node:path'

/** Stop collecting after this many matches; two already mean "ask the user". */
export const MAX_CANDIDATES = 5
const DEFAULT_TIMEOUT_MS = 2500
const DEFAULT_MAX_DEPTH = 4
const DEFAULT_MAX_DIRECTORIES = 4000

const WINDOWS_SKIP = new Set([
  '$recycle.bin', '$windows.~bt', '$windows.~ws', '$winreagent', 'appdata',
  'config.msi', 'msocache', 'node_modules', 'perflogs', 'program files',
  'program files (x86)', 'programdata', 'recovery', 'system volume information',
  'windows', 'windows.old',
])
const POSIX_SKIP = new Set([
  '.cache', '.git', '.pnpm-store', 'node_modules', 'snap',
])
const POSIX_COMMON_ROOTS = ['/home', '/Users', '/Volumes', '/mnt', '/media', '/run/media', '/opt', '/srv', '/tmp']
const POSIX_VOLUME_BASES = ['/Volumes', '/mnt', '/media', '/run/media']
// Pseudo filesystems and read-only image mounts are not project destinations.
const PSEUDO_FILESYSTEMS = new Set([
  'autofs', 'binfmt_misc', 'bpf', 'cgroup', 'cgroup2', 'configfs', 'debugfs',
  'devpts', 'devtmpfs', 'efivarfs', 'fusectl', 'hugetlbfs', 'iso9660', 'mqueue',
  'nsfs', 'overlay', 'proc', 'pstore', 'ramfs', 'rpc_pipefs', 'securityfs',
  'selinuxfs', 'squashfs', 'sysfs', 'tracefs', 'tmpfs',
])

/** Compare two host paths using the host's path rules. */
export function samePath(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function pathKey(value) {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

function addDirectory(roots, path) {
  if (typeof path !== 'string' || !isAbsolute(path)) return false
  try {
    if (!statSync(path).isDirectory()) return false
  } catch {
    return false
  }
  roots.add(path)
  return true
}

function addChildDirectories(roots, base, depth) {
  if (depth < 1) return
  let entries
  try {
    entries = readdirSync(base, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const child = join(base, entry.name)
    addDirectory(roots, child)
    if (depth > 1) addChildDirectories(roots, child, depth - 1)
  }
}

function decodeMountField(value) {
  return value.replace(/\\([0-7]{3})/g, (_, digits) => String.fromCharCode(parseInt(digits, 8)))
}

/**
 * Linux can mount a volume anywhere (for example /data or /mnt/work). The
 * mount table supplies those real volume roots, while the callers below
 * retain the conventional paths as a fallback when /proc is unavailable.
 */
function addLinuxMountRoots(roots) {
  let text
  try {
    text = readFileSync('/proc/self/mountinfo', 'utf8')
  } catch {
    return
  }
  for (const line of text.split('\n')) {
    const separator = line.indexOf(' - ')
    if (separator < 0) continue
    const mountFields = line.slice(0, separator).split(' ')
    const filesystemFields = line.slice(separator + 3).split(' ')
    if (mountFields.length < 5 || filesystemFields.length < 1) continue
    const mountPoint = decodeMountField(mountFields[4])
    const filesystem = filesystemFields[0].toLowerCase()
    if (mountPoint === '/' || PSEUDO_FILESYSTEMS.has(filesystem)) continue
    // Snap payloads live below these system trees; they are not user volumes.
    if (mountPoint === '/snap' || mountPoint.startsWith('/snap/') ||
        mountPoint.startsWith('/var/snap/')) continue
    addDirectory(roots, mountPoint)
  }
}

/** Roots worth probing before the bounded walk. */
export function defaultSearchRoots() {
  const roots = new Set()
  if (process.platform === 'win32') {
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      const root = `${letter}:\\`
      addDirectory(roots, root)
    }
    if (roots.size === 0) addDirectory(roots, process.cwd())
  } else {
    try { addDirectory(roots, homedir()) } catch { /* No home directory is not fatal. */ }
    // Mounted volumes are the POSIX counterpart of Windows drive roots. Add
    // their roots before the wider containers so a direct match is found fast.
    for (const base of POSIX_VOLUME_BASES) {
      addChildDirectories(roots, base, base === '/media' || base === '/run/media' ? 2 : 1)
    }
    if (process.platform === 'linux') addLinuxMountRoots(roots)
    for (const root of POSIX_COMMON_ROOTS) addDirectory(roots, root)
    if (roots.size === 0) addDirectory(roots, process.cwd())
  }
  return [...roots]
}

/**
 * Search for directories carrying the same basename as `fromPath`.
 *
 * Returned candidates are canonical absolute paths. `complete` is false when
 * a time, directory or abort budget stopped the search early.
 *
 * @param {string} fromPath - the missing original directory
 * @param {{ roots?: string[], timeoutMs?: number, maxDepth?: number, maxDirectories?: number, quickRootMatch?: boolean, rootOnly?: boolean, signal?: AbortSignal }} [options]
 * @returns {Promise<{ candidates: string[], complete: boolean }>}
 */
export async function findMovedDirectories(fromPath, options = {}) {
  if (typeof fromPath !== 'string' || !isAbsolute(fromPath)) return { candidates: [], complete: true }
  const name = basename(fromPath)
  if (!name || name === parse(fromPath).root) return { candidates: [], complete: true }

  const roots = [...new Set((options.roots ?? defaultSearchRoots()).filter(root =>
    typeof root === 'string' && isAbsolute(root)))]
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(0, options.timeoutMs) : DEFAULT_TIMEOUT_MS
  const maxDepth = Number.isInteger(options.maxDepth) ? options.maxDepth : DEFAULT_MAX_DEPTH
  const maxDirectories = Number.isInteger(options.maxDirectories) ? options.maxDirectories : DEFAULT_MAX_DIRECTORIES
  const quickRootMatch = options.quickRootMatch !== false
  const signal = options.signal
  const deadline = Date.now() + timeoutMs
  const needle = pathKey(name)
  const skip = process.platform === 'win32' ? WINDOWS_SKIP : POSIX_SKIP
  // Never offer a system/cache directory as the moved project, even when its
  // name happens to match exactly (for example a project named "Windows").
  if (skip.has(needle)) return { candidates: [], complete: true }
  const rootKeys = new Set(roots.map(pathKey))
  // Compare canonical paths too: /home may be a symlink (for example to
  // /var/home on immutable Linux distributions), and /tmp to /private/tmp.
  for (const root of roots) {
    try { rootKeys.add(pathKey(await realpath(root))) } catch { /* Root vanished after discovery. */ }
  }
  const homeParents = new Set()
  if (process.platform !== 'win32') {
    for (const parent of ['/home', '/Users']) {
      homeParents.add(pathKey(parent))
      try { homeParents.add(pathKey(await realpath(parent))) } catch { /* Missing parent cannot hold users. */ }
    }
  }
  const candidates = []
  const seen = new Set()
  let complete = true
  let visited = 0

  const budgetSpent = () => signal?.aborted === true || Date.now() > deadline
  const enough = () => candidates.length >= MAX_CANDIDATES

  const addCandidate = async (candidate) => {
    if (candidates.length >= MAX_CANDIDATES || samePath(candidate, fromPath)) return
    let canonical
    try {
      canonical = await realpath(candidate)
      if (!(await stat(canonical)).isDirectory()) return
    } catch {
      return
    }
    if (samePath(canonical, fromPath)) return
    const key = pathKey(canonical)
    // A search root may also be a volume, mount point or user home. Those
    // containers are locations to search, never candidates themselves.
    if (rootKeys.has(key)) return
    if (homeParents.size > 0 && homeParents.has(pathKey(dirname(canonical)))) return
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(canonical)
  }

  // Drive roots are the most common destination (C:\Users\...\Desktop\name
  // → D:\name), so check them before walking the wider tree.
  for (const root of roots) {
    if (budgetSpent()) { complete = false; break }
    if (enough()) break
    const candidate = join(root, name)
    if (samePath(candidate, fromPath)) continue
    try {
      if ((await stat(candidate)).isDirectory()) await addCandidate(candidate)
    } catch { /* Missing or inaccessible roots are simply not candidates. */ }
  }
  // Callers that must not make a silent guess (the startup sweep) can stop
  // after the high-confidence direct-root candidates.
  if (options.rootOnly === true) return { candidates, complete: true }
  // A direct child of a drive/root is the common Desktop → D:\folder move.
  // It is high-confidence; probing every subtree for a rarer second match is
  // not worth making the next message wait on a full drive walk.
  if (quickRootMatch && candidates.length > 0) return { candidates, complete: false }

  if (!budgetSpent() && !enough()) {
    const queue = roots.map(root => ({ dir: root, depth: 0 }))
    const walked = new Set()
    while (queue.length > 0) {
      if (budgetSpent()) { complete = false; break }
      if (enough()) break
      if (visited >= maxDirectories) { complete = false; break }
      const { dir, depth } = queue.shift()
      const dirKey = pathKey(dir)
      // Nested roots (a home directory inside /home, for example) should not
      // make the same subtree consume the bounded walk twice.
      if (walked.has(dirKey)) continue
      walked.add(dirKey)
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      visited += 1
      for (const entry of entries) {
        if (budgetSpent()) { complete = false; break }
        if (enough()) break
        const path = join(dir, entry.name)
        const lower = pathKey(entry.name)
        if (lower === needle) {
          if (!samePath(path, fromPath)) {
            try {
              if ((await stat(path)).isDirectory()) await addCandidate(path)
            } catch { /* A stale or unreadable entry is not a candidate. */ }
          }
          // A matching directory is a candidate, never a place to keep walking.
          continue
        }
        if (depth >= maxDepth || entry.isSymbolicLink() || !entry.isDirectory()) continue
        if (skip.has(lower) || entry.name.startsWith('.')) continue
        queue.push({ dir: path, depth: depth + 1 })
      }
    }
  }

  if (budgetSpent()) complete = false
  return { candidates, complete }
}
