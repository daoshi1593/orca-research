import { createHash } from 'node:crypto'
import {
  cloudUuid,
  type CloudQuery,
  type CloudHistory,
  type CloudMessage
} from '../../shared/research-cloud'

const accountDigest = /^[0-9a-f]{64}$/
const invalid = { ok: false, code: 'invalid' } as const
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export function historyQuery(input: unknown): CloudQuery | null {
  if (!record(input)) {
    return null
  }
  const { account, page, cursor } = input
  if (account !== undefined && (typeof account !== 'string' || !accountDigest.test(account))) {
    return null
  }
  if (page !== undefined && page !== true) {
    return null
  }
  if (
    cursor !== undefined &&
    (!page || !account || typeof cursor !== 'string' || !accountDigest.test(cursor))
  ) {
    return null
  }
  const fields = {
    ...(account ? { account } : {}),
    ...(page ? { page: true as const } : {}),
    ...(cursor ? { cursor } : {})
  }
  if (input.op !== 'read' || typeof input.thread !== 'string' || !cloudUuid.test(input.thread)) {
    return null
  }
  return { op: 'read', thread: input.thread.toLowerCase(), ...fields }
}

// Only the main process sees upstream continuation tokens. A renderer receives
// stable handles so a cursor cycle remains detectable even across requests.
export class HistoryPages {
  private readonly saved = new Map<string, { account: string; thread?: string; cursor: string }>()

  resolve(query: CloudQuery): CloudQuery | null {
    if (!query.cursor) {
      return query
    }
    const token = this.saved.get(query.cursor)
    const thread = query.thread
    if (!token || token.thread !== thread || token.account !== query.account) {
      return null
    }
    return { ...query, cursor: token.cursor }
  }

  expose(result: CloudHistory): CloudHistory {
    if (!result.ok) {
      if (['account', 'auth', 'permission'].includes(result.code)) {
        this.saved.clear()
      }
      return result
    }
    for (const [key, entry] of this.saved) {
      if (entry.account !== result.account) {
        this.saved.delete(key)
      }
    }
    const cursor = result.nextCursor
    if (!cursor) {
      return result
    }
    const thread = result.thread
    const handle = createHash('sha256')
      .update(JSON.stringify([result.account, thread, cursor]))
      .digest('hex')
    this.saved.set(handle, { account: result.account, thread, cursor })
    if (this.saved.size > 16) {
      const oldest = this.saved.keys().next().value
      if (oldest) {
        this.saved.delete(oldest)
      }
    }
    return { ...result, nextCursor: handle }
  }
}

export function historyReply(query: CloudQuery, value: unknown): CloudHistory {
  if (!record(value)) {
    return invalid
  }
  if (value.ok === false) {
    switch (value.code) {
      case 'auth':
      case 'permission':
      case 'account':
      case 'thread':
      case 'unsupported':
      case 'network':
      case 'timeout':
      case 'limit':
        return { ok: false, code: value.code }
      default:
        return invalid
    }
  }
  const account = value.account
  if (value.ok !== true || typeof account !== 'string' || !accountDigest.test(account)) {
    return invalid
  }
  if (query.account && query.account !== account) {
    return { ok: false, code: 'account' }
  }
  const next = value.nextCursor
  if (query.cursor && next === undefined) {
    return invalid
  }
  if (
    next !== undefined &&
    next !== null &&
    (!query.page ||
      typeof next !== 'string' ||
      next.length > 18 * 1024 ||
      !/^[a-f0-9]+$/.test(next) ||
      next === query.cursor)
  ) {
    return invalid
  }
  const continuation = query.page ? { nextCursor: next ?? null } : {}
  if (query.op === 'read') {
    if (value.thread !== query.thread || !Array.isArray(value.messages)) {
      return invalid
    }
    // The reader returns messages oldest first. Same text can belong to different turns.
    const items = new Map<string, CloudMessage>()
    for (const entry of value.messages) {
      if (!record(entry)) {
        return invalid
      }
      const { id, role, text } = entry
      if (
        typeof id !== 'string' ||
        !id ||
        id.length > 1024 ||
        (role !== 'user' && role !== 'assistant') ||
        typeof text !== 'string'
      ) {
        return invalid
      }
      const seen = items.get(id)
      if (seen && (seen.role !== role || seen.text !== text)) {
        return invalid
      }
      items.set(id, { id, role, text })
    }
    return {
      ok: true,
      account,
      thread: query.thread,
      messages: Array.from(items.values()),
      ...continuation
    }
  }
  return invalid
}
