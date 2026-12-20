import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { validEnvironment } from '../../../shared/research-cloud'
import { link, patch, useDesk } from './desk'
import { create } from 'zustand'
import type { Timeline, Message } from './cloud-merge'

type Transcript = Timeline & {
  draft: string
  progress?: string
  request?: string
  preview?: string
}
export const empty: Transcript = { draft: '', messages: [] }
export const transcripts = create<Record<string, Transcript>>(() => ({}))
export function update(key: string, change: Partial<Transcript>) {
  transcripts.setState((s) => ({ [key]: { ...(s[key] ?? empty), ...change } }))
}
function append(key: string, message: Message) {
  const current = transcripts.getState()[key]
  update(key, {
    messages: [...(current?.messages ?? []), message],
    ...(message.role === 'error' ||
    useDesk.getState().library.links[key]?.cloudChat?.provider === 'antigravity'
      ? {}
      : { pending: [...(current?.pending ?? []), message] })
  })
}
function status(key: string, state: string) {
  patch((s) => ({ cloudRuns: { ...s.cloudRuns, [key]: state } }))
}
export async function send(key: string, environment: string) {
  const api = window.api.updater.researchCloud
  const meta = useDesk.getState().library.links[key]
  const current = transcripts.getState()[key]
  const prompt = current?.draft.trim()
  const agy = meta?.cloudChat?.provider === 'antigravity'
  if (
    !api ||
    !meta?.cloudChat ||
    !prompt ||
    current.request ||
    (!agy && !meta.uuid && !validEnvironment.test(environment))
  ) {
    return
  }
  const request = createNonSecureContextUuid()
  update(key, {
    request,
    progress: agy ? '正在连接 Antigravity 云端…' : '正在连接 Codex Cloud…',
    draft: '',
    messages: current.messages.filter((m) => m.role !== 'error')
  })
  append(key, { role: 'user', text: prompt })
  status(key, 'working')
  link(key, {
    name: meta.name || prompt.slice(0, 46),
    cloudChat: {
      ...meta.cloudChat,
      updated: Date.now(),
      environment: meta.uuid ? meta.cloudChat.environment : environment
    }
  })
  const off = api.listen((event) => {
    if (event.request !== request) {
      return
    }
    if (event.type === 'thread') {
      if (!agy) {
        update(key, { thread: event.id.toLowerCase() })
      }
      link(key, { uuid: event.id })
    } else if (event.type === 'preview') {
      update(key, { preview: event.text })
    } else if (event.type === 'message') {
      update(key, { preview: undefined })
      append(key, { role: 'assistant', text: event.text })
    } else {
      update(key, { progress: event.text })
    }
  })
  try {
    await api.send({
      request,
      prompt,
      account: agy ? undefined : (meta.cloudChat.account ?? current.account),
      provider: meta.cloudChat.provider ?? 'codex',
      ...(meta.uuid ? { thread: meta.uuid } : { environment })
    })
    status(key, 'done')
  } catch (e) {
    append(key, {
      role: 'error',
      text:
        e instanceof Error
          ? e.message.replace(/^Error invoking remote method .*?: Error: /, '')
          : '未完成，请检查云端历史。'
    })
    status(key, 'blocked')
    if (!transcripts.getState()[key]?.draft) {
      update(key, { draft: prompt })
    }
  } finally {
    off()
    update(key, { request: undefined, progress: undefined, preview: undefined })
  }
}
