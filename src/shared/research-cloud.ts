export type CloudTarget = { id: string; name: string }
export type CloudSend = { request: string; prompt: string; thread?: string; environment?: string }
export type CloudEvent = { request: string } & (
  | { type: 'thread'; id: string }
  | { type: 'progress' | 'message'; text: string }
)
export type ResearchCloudApi = {
  targets: () => Promise<CloudTarget[]>
  send: (input: CloudSend) => Promise<void>
  stop: (request: string) => Promise<void>
  listen: (listener: (event: CloudEvent) => void) => () => void
}
export const validEnvironment = /^(?:[a-f0-9-]{36}~)?asenvcfg_[a-zA-Z0-9_-]{1,120}$/
export const cloudUuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
