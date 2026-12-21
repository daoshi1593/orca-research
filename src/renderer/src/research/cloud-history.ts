import { useEffect, useState } from 'react'
import type {
  CloudFailure,
  CloudHistory,
  CloudQuery,
  CloudMessage
} from '../../../shared/research-cloud'
import { link, useDesk } from './desk'
import { transcripts, update } from './cloud-transcript'
import { reconcileHistory } from './cloud-merge'

export const reasons: Record<CloudFailure, string> = {
  auth: '请在 Codex 中登录后重试。',
  permission: '当前账号无权读取这段云历史，请检查工作区和权限。',
  account: 'Codex 账号已变化。已隔离原账号的历史，请切回原账号后重试。',
  thread: '未找到这个云会话，请核对会话 ID 或访问权限。',
  network: '云历史连接中断，请检查网络后重试。',
  timeout: '读取云历史超时，请稍后重试。',
  limit: '历史读取达到服务限制，请稍后重试。',
  unsupported: '未找到可用的云历史读取组件。可在 Codex 终端中打开，或更新研究版后重试。',
  invalid: '读取组件返回的历史不完整或版本不兼容，已拒绝显示。',
  size: '历史达到内存保护上限，已停止读取。可在 Codex 终端中打开。'
}

export async function readCloud(query: CloudQuery): Promise<CloudHistory> {
  const api = window.api.updater.researchCloud
  if (!api?.history) {
    return { ok: false, code: 'unsupported' }
  }
  try {
    return await api.history(query)
  } catch {
    return { ok: false, code: 'unsupported' }
  }
}

export function useCloudHistory(
  key: string,
  thread: string | undefined,
  request: string | undefined
) {
  const [revision, setRevision] = useState(0)
  const [failure, setFailure] = useState<CloudFailure>()
  const [loading, setLoading] = useState(!!thread && !request)
  const [verified, setVerified] = useState<string>()
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (!thread || request) {
      if (request && thread) {
        setVerified(thread)
      }
      setLoading(false)
      setRunning(false)
      setFailure(undefined)
      return
    }
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const active = () => {
      const desk = useDesk.getState()
      return (
        alive &&
        desk.chatKey === key &&
        desk.library.links[key]?.uuid?.toLowerCase() === thread &&
        !transcripts.getState()[key]?.request
      )
    }
    async function load(thread: string): Promise<CloudFailure | undefined> {
      const previous = transcripts.getState()[key]
      let account = useDesk.getState().library.links[key]?.cloudChat?.account ?? previous?.account
      const seen = new Set<string>()
      const items = new Map<string, CloudMessage>()
      let bytes = 0
      let cursor: string | undefined
      let paged = false
      do {
        let page = await readCloud({
          op: 'read',
          thread,
          account,
          ...(paged ? { page: true as const, cursor } : {})
        })
        if (!active()) {
          return
        }
        if (
          !paged &&
          !page.ok &&
          (page.code === 'size' || page.code === 'limit' || page.code === 'timeout')
        ) {
          paged = true
          page = await readCloud({ op: 'read', thread, account, page: true })
        }
        if (!active()) {
          return
        }
        if (!page.ok) {
          return page.code
        }
        if (page.thread !== thread) {
          return 'thread'
        }
        if (account && page.account !== account) {
          return 'account'
        }
        account = page.account
        const chat = useDesk.getState().library.links[key]?.cloudChat
        if (!chat || chat.provider || (chat.account && chat.account !== account)) {
          return 'account'
        }
        if (!chat.account) {
          link(key, { cloudChat: { ...chat, account } })
        }
        for (const item of page.messages) {
          const old = items.get(item.id)
          if (old) {
            if (old.role !== item.role || old.text !== item.text) {
              return 'invalid'
            }
            continue
          }
          bytes += 2 * (item.text.length + item.id.length)
          if (bytes > 128 * 1024 * 1024 || items.size >= 262144) {
            return 'size'
          }
          items.set(item.id, item)
        }
        cursor = page.nextCursor ?? undefined
        if (cursor) {
          if (seen.has(cursor) || seen.size >= 32768) {
            return 'invalid'
          }
          seen.add(cursor)
        }
        const snapshot = { account, thread, messages: Array.from(items.values()) }
        if (!cursor) {
          setRunning(!!page.running)
          if (page.running) {
            timer = setTimeout(() => {
              if (active()) {
                setRevision((v) => v + 1)
              }
            }, 10000)
          }
          const prior =
            previous?.thread === thread
              ? { ...previous, account: previous.account ?? account }
              : undefined
          const confirmed = reconcileHistory(prior, snapshot)
          const errors = previous?.messages.filter((m) => m.role === 'error') ?? []
          update(key, { ...confirmed, messages: [...confirmed.messages, ...errors] })
        } else if (!previous?.messages.length) {
          update(key, snapshot)
        }
        setVerified(thread)
      } while (cursor)
      return undefined
    }
    setLoading(true)
    setFailure(undefined)
    void load(thread).then((code) => {
      if (!active()) {
        return
      }
      if (code && ['auth', 'permission', 'account', 'thread', 'invalid'].includes(code)) {
        setVerified(undefined)
      }
      setFailure(code)
      setLoading(false)
    })
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [key, thread, request, revision])
  const visible = !thread || !!request || verified === thread
  return { loading, failure, visible, running, refresh: () => setRevision((v) => v + 1) }
}
