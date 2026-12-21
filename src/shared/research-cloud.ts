export type CloudTarget = { id: string; name: string }
export type CloudMessage = { id: string; role: 'user' | 'assistant'; text: string }
export type CloudQuery = { op: 'read'; thread: string } & {
  account?: string
  page?: true
  cursor?: string
}
export type CloudFailure =
  | 'auth'
  | 'permission'
  | 'account'
  | 'thread'
  | 'unsupported'
  | 'network'
  | 'invalid'
  | 'size'
  | 'timeout'
  | 'limit'
export type CloudHistory =
  | { ok: false; code: CloudFailure }
  | {
      ok: true
      nextCursor?: string | null
      running?: boolean
      account: string
      thread: string
      messages: CloudMessage[]
    }
export type CloudSpeed = 'standard' | 'fast'
export type CloudModel = {
  id: string
  label: string
  efforts: string[]
  defaultEffort?: string
  fast?: boolean
  isDefault?: boolean
}
export type CloudVideo = { thread: string; account: string; href: string }
export type CloudSend = {
  model?: string
  effort?: string
  speed?: CloudSpeed
  account?: string
  provider?: 'antigravity' | 'codex'
  request: string
  prompt: string
  thread?: string
  environment?: string
}
export type CloudEvent = { request: string } & (
  | { type: 'thread'; id: string; account?: string }
  | { type: 'progress'; text: string; accepted?: boolean }
  | { type: 'message' | 'preview'; text: string }
)
export type ResearchCloudApi = {
  models: (provider: 'codex' | 'antigravity') => Promise<CloudModel[]>
  video: (input: CloudVideo) => Promise<Uint8Array>
  history: (input: CloudQuery) => Promise<CloudHistory>
  targets: () => Promise<CloudTarget[]>
  send: (input: CloudSend) => Promise<void>
  stop: (request: string) => Promise<void>
  listen: (listener: (event: CloudEvent) => void) => () => void
}
export const validEnvironment = /^(?:[a-f0-9-]{36}~)?asenvcfg_[a-zA-Z0-9_-]{1,120}$/
export const cloudUuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

export function cloudVideoPath(href: string) {
  if (typeof href !== 'string' || href.length > 2048 || !href.startsWith('sandbox:/workspace/')) {
    return
  }
  try {
    const path = decodeURIComponent(href.slice(8))
    if (!/\.(mp4|webm|mov|m4v)$/i.test(path) || /[\\%?#:\p{Cc}]/u.test(path)) {
      return
    }
    if (
      path
        .slice(1)
        .split('/')
        .some((part) => !part || part === '.' || part === '..')
    ) {
      return
    }
    return path
  } catch {
    return undefined
  }
}
