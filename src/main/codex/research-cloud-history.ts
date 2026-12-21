import type { WebContents } from 'electron'
import { spawn } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
import type { CloudHistory, CloudQuery } from '../../shared/research-cloud'
import { HistoryPages, historyQuery, historyReply } from './research-cloud-wire'
import { rememberVideos } from './research-video-links'

type ReaderResult = CloudHistory | { ok: true; account: string; verified: true }
const jobs = new Map<number, () => void>()
const continuations = new WeakMap<WebContents, HistoryPages>()
const maxBytes = 64 * 1024 * 1024

export async function cloudHistory(owner: WebContents, input: unknown): Promise<CloudHistory> {
  const query = historyQuery(input)
  if (!query || owner.isDestroyed()) return { ok: false, code: 'invalid' }
  let pages = continuations.get(owner)
  if (!pages) {
    pages = new HistoryPages()
    continuations.set(owner, pages)
    owner.once('destroyed', () => continuations.delete(owner))
  }
  const wire = pages.resolve(query)
  if (!wire) return { ok: false, code: 'invalid' }
  const result = await runReader(owner, wire)
  if (owner.isDestroyed()) return { ok: false, code: 'invalid' }
  if (!result.ok) return pages.expose(result)
  if ('verified' in result) return { ok: false, code: 'invalid' }
  rememberVideos(owner, result)
  if (!result.nextCursor && result.messages.length) {
    const running = await activeTurn(owner, result.account, result.thread).catch(() => undefined)
    return pages.expose({ ...result, running })
  }
  return pages.expose(result)
}

async function activeTurn(owner: WebContents, account: string, thread: string) {
  const { cloudSession, rpc } = await import('./research-cloud-client')
  const { field, fields, scalar } = await import('./research-proto')
  const session = await cloudSession(owner, account)
  const body = Buffer.concat([field(1, thread), field(3, 1), field(4, 2)])
  const page = await rpc(session, 'ListTurns', body, AbortSignal.timeout(8000))
  const latest = fields(fields(page, 1)[0], 1)[0]
  return !!latest && scalar(latest, 8) === 4
}

// Internal preflight only. Never accept a renderer-supplied command or executable.
export async function verifyCloudAccount(owner: WebContents, account: string): Promise<boolean> {
  if (owner.isDestroyed() || typeof account !== 'string' || !/^[a-f0-9]{64}$/.test(account))
    return false
  const result = await runReader(owner, { op: 'account', account })
  return result.ok && result.account === account
}

async function runReader(
  owner: WebContents,
  query: CloudQuery | { op: 'account'; account: string }
): Promise<ReaderResult> {
  const exe = join(process.resourcesPath, 'bin', 'orca-cloud-reader.exe')
  if (
    process.platform !== 'win32' ||
    !/^[a-z]:[\\/]/i.test(exe) ||
    basename(exe).toLowerCase() !== 'orca-cloud-reader.exe'
  )
    return { ok: false, code: 'unsupported' }
  const key = owner.id
  if (query.op !== 'account') jobs.get(key)?.()
  return new Promise<ReaderResult>((resolve) => {
    const child = spawn(exe, [], {
      windowsHide: true,
      cwd: dirname(exe),
      stdio: ['pipe', 'pipe', 'ignore']
    })
    let finished = false
    const finish = (result: ReaderResult) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      owner.off('destroyed', cancel)
      if (jobs.get(key) === cancel) jobs.delete(key)
      if (child.exitCode === null) child.kill()
      resolve(result)
    }
    const cancel = () => finish({ ok: false, code: 'network' })
    const timer = setTimeout(() => finish({ ok: false, code: 'timeout' }), 120_000)
    if (query.op !== 'account') jobs.set(key, cancel)
    owner.once('destroyed', cancel)
    const chunks: Buffer[] = []
    let bytes = 0
    child.on('error', () => finish({ ok: false, code: 'unsupported' }))
    child.stdin.on('error', cancel)
    child.stdout.on('error', cancel)
    child.stdout.on('data', (part: Buffer) => {
      if (finished) return
      bytes += part.length
      if (bytes > maxBytes) {
        finish({ ok: false, code: 'size' })
        return
      }
      chunks.push(part)
    })
    child.once('close', (code) => {
      if (finished) return
      try {
        const reply = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (query.op === 'account') {
          finish(
            code === 0 && reply?.ok === true && reply.account === query.account
              ? { ok: true, account: query.account, verified: true }
              : { ok: false, code: 'account' }
          )
          return
        }
        const result = historyReply(query, reply)
        finish(code !== 0 && result.ok ? { ok: false, code: 'invalid' } : result)
      } catch {
        finish({ ok: false, code: 'invalid' })
      }
    })
    child.stdin.end(JSON.stringify(query) + '\n')
  }).catch(() => ({ ok: false, code: 'unsupported' }) as const)
}
