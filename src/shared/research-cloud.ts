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
      account: string
      thread: string
      messages: CloudMessage[]
    }
export type CloudSend = {
  account?: string
  provider?: 'antigravity' | 'codex'
  request: string
  prompt: string
  thread?: string
  environment?: string
}
export type CloudEvent = { request: string } & (
  | { type: 'thread'; id: string }
  | { type: 'progress' | 'message' | 'preview'; text: string }
)
export type ResearchCloudApi = {
  history: (input: CloudQuery) => Promise<CloudHistory>
  targets: () => Promise<CloudTarget[]>
  send: (input: CloudSend) => Promise<void>
  stop: (request: string) => Promise<void>
  listen: (listener: (event: CloudEvent) => void) => () => void
}
export const validEnvironment = /^(?:[a-f0-9-]{36}~)?asenvcfg_[a-zA-Z0-9_-]{1,120}$/
export const cloudUuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
