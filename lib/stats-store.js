// stats.json 的 host IO：路径、三态读取、内存 Store 与防抖串行原子写。
import { randomUUID } from 'node:crypto'
import {
  mkdir as fsMkdir,
  readFile as fsReadFile,
  rename as fsRename,
  unlink as fsUnlink,
  writeFile as fsWriteFile,
} from 'node:fs/promises'
import { homedir as osHomedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createEmptyStats, createRouteBook, normalizeStats, reduceToolResult } from './stats.js'

function expandTilde(path, home) {
  if (path === '~') return home
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(home, path.slice(2))
  return path
}

/** 与 startupReportPath 相同，仅将文件名替换为 stats.json。 */
export function statsPath(env = process.env, homedir = osHomedir()) {
  const override = env?.DSH_HOME
  const home = override === undefined || override.trim() === ''
    ? join(homedir, '.dsh')
    : expandTilde(override.trim(), homedir)
  return join(home, 'plugins', 'dsh-rolegroup', 'stats.json')
}

function dateFrom(now) {
  if (typeof now === 'function') return now()
  return now ?? new Date()
}

/** 读取永不抛；missing/unparsable 都附带一个可立即累计的新空态。 */
export async function readStatsFile(opts = {}) {
  const path = statsPath(opts.env, opts.homedir)
  const epoch = dateFrom(opts.now).toISOString()
  const readFile = opts.fsOverrides?.readFile ?? fsReadFile
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return { kind: 'missing', path, stats: createEmptyStats(epoch) }
  }

  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return {
      kind: 'unparsable',
      path,
      reason: `JSON 解析失败：${error?.message ?? error}`,
      stats: createEmptyStats(epoch),
    }
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { kind: 'unparsable', path, reason: '统计快照根节点不是对象', stats: createEmptyStats(epoch) }
  }
  if (raw.version !== 1) {
    return { kind: 'unparsable', path, reason: `不支持的统计版本：${String(raw.version)}`, stats: createEmptyStats(epoch) }
  }
  return { kind: 'ok', path, stats: normalizeStats(raw) }
}

/**
 * @param {{
 *   env?: NodeJS.ProcessEnv, homedir?: string, now?: () => Date, debounceMs?: number,
 *   fsOverrides?: object, setTimeoutFn?: typeof setTimeout, clearTimeoutFn?: typeof clearTimeout,
 *   logger?: object, trackedNames?: Set<string>, routeBook?: object, routeFor?: (name: string) => object,
 * }} options
 */
export function createStatsStore(options = {}) {
  const env = options.env ?? process.env
  const homedir = options.homedir ?? osHomedir()
  const now = options.now ?? (() => new Date())
  const debounceMs = options.debounceMs ?? 1000
  const fsOverrides = options.fsOverrides ?? {}
  const setTimeoutFn = options.setTimeoutFn ?? setTimeout
  const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout
  const logger = options.logger
  const trackedNames = options.trackedNames ?? new Set()
  const routeBook = options.routeBook ?? createRouteBook()
  const routeFor = options.routeFor ?? ((toolName) => routeBook.routeFor(toolName))
  const path = statsPath(env, homedir)

  let stats = createEmptyStats(dateFrom(now).toISOString())
  let loadKind = 'missing'
  let lastWriteError = null
  let revision = 0
  let writtenRevision = 0
  let timer = null
  let closed = false
  let flushRequested = false
  let writeActive = false
  let writeChain = Promise.resolve()

  function warn(message) {
    try { logger?.warn?.(message) } catch { /* 日志失败不得影响统计 */ }
  }

  function noteWriteError(error) {
    lastWriteError = `${error?.message ?? error}`
    warn(`dsh-rolegroup: stats.json 写入失败（${lastWriteError}）；内存统计继续`)
  }

  async function writeSnapshot(snapshot) {
    const directory = dirname(path)
    const temporaryPath = join(directory, `.stats.json.${process.pid}.${randomUUID()}.tmp`)
    const disk = {
      version: snapshot.version,
      statsEpoch: snapshot.statsEpoch,
      updatedAt: snapshot.updatedAt,
      roles: snapshot.roles,
    }
    try {
      await (fsOverrides.mkdir ?? fsMkdir)(directory, { recursive: true })
      await (fsOverrides.writeFile ?? fsWriteFile)(temporaryPath, `${JSON.stringify(disk, null, 2)}\n`, 'utf8')
      await (fsOverrides.rename ?? fsRename)(temporaryPath, path)
      lastWriteError = null
      return true
    } catch (error) {
      try { await (fsOverrides.unlink ?? fsUnlink)(temporaryPath) } catch { /* 清理失败也只降级 */ }
      noteWriteError(error)
      return false
    }
  }

  async function load() {
    try {
      const state = await readStatsFile({ env, homedir, now: dateFrom(now), fsOverrides })
      stats = state.stats
      loadKind = state.kind
      if (state.kind === 'unparsable') {
        warn(`dsh-rolegroup: stats.json 无法读取（${state.reason}）；已从新 statsEpoch 开始`)
      }
    } catch (error) {
      // 防御注入 fs 的非标准异常；内存仍可用。
      loadKind = 'unparsable'
      stats = createEmptyStats(dateFrom(now).toISOString())
      warn(`dsh-rolegroup: stats.json 读取失败（${error?.message ?? error}）；使用内存空态`)
    }
    return getPayload()
  }

  function getPayload() {
    return Object.freeze({
      version: stats.version,
      statsEpoch: stats.statsEpoch,
      updatedAt: stats.updatedAt,
      roles: stats.roles,
      effectiveRoutes: routeBook.snapshot(),
      persistence: Object.freeze({ load: loadKind, path, lastWriteError }),
    })
  }

  function flush() {
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
    flushRequested = true
    if (writeActive) return writeChain

    writeActive = true
    writeChain = writeChain.then(async () => {
      try {
        while (flushRequested) {
          flushRequested = false
          const snapshotRevision = revision
          if (snapshotRevision === writtenRevision) continue
          // 在执行点取最新不可变 snapshot，而不是 schedule 时的旧引用。
          const snapshot = stats
          const succeeded = await writeSnapshot(snapshot)
          if (succeeded) writtenRevision = snapshotRevision
          if (revision !== snapshotRevision) flushRequested = true
        }
      } catch (error) {
        // 非标准 fsOverride 也不能让 flush/rename 失败穿到 listener。
        noteWriteError(error)
      } finally {
        writeActive = false
      }
    })
    return writeChain
  }

  function scheduleFlush() {
    if (closed) return
    if (timer !== null) clearTimeoutFn(timer)
    timer = setTimeoutFn(() => {
      timer = null
      void flush()
    }, debounceMs)
    timer?.unref?.()
  }

  function record(exec, result) {
    if (closed) return stats
    const next = reduceToolResult(stats, exec, result, {
      trackedNames,
      routeFor,
      now: dateFrom(now),
    })
    if (next === stats) return stats
    stats = next
    revision += 1
    scheduleFlush()
    return stats
  }

  async function close() {
    closed = true
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
    try {
      await writeChain
      await flush() // best-effort final flush；flush 自身不 reject
    } catch (error) {
      noteWriteError(error)
    }
  }

  return { load, record, getPayload, scheduleFlush, flush, close }
}
