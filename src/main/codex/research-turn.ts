import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { cloudUuid, type CloudEvent, type CloudSend } from '../../shared/research-cloud'
import { cloudSession, rpc, CloudError } from './research-cloud-client'
import { field, fields, scalar } from './research-proto'

const unknown = '未能确认云端结果，请先刷新历史，避免重复发送。'
const stopped = '已停止本地接收。云任务可能仍在运行，请从云端历史确认。'

export async function sendConfiguredTurn(
  owner: WebContents,
  input: CloudSend,
  signal: AbortSignal,
  emit: (event: CloudEvent) => void
) {
  const { model, effort, speed, request, prompt, environment } = input
  const session = await cloudSession(owner, input.account)
  const call = (method: Parameters<typeof rpc>[1], ...args: Buffer[]) =>
    rpc(session, method, Buffer.concat(args), signal)
  let submitted = false
  try {
    let id = input.thread?.toLowerCase()
    if (!id) {
      const warm = await call(
        'Prewarm',
        effort ? field(5, field(10, effort)) : Buffer.alloc(0),
        field(10, field(1, field(1, field(1, environment)))),
        field(15, model),
        field(28, field(1, 'codex')),
        field(29, 1)
      )
      id = fields(fields(warm, 14)[0], 14)[0]?.toString()
      if (!id || !cloudUuid.test(id)) {
        throw new CloudError('未能创建云会话，消息未发送。')
      }
    }
    signal.throwIfAborted()
    emit({ request, type: 'thread', id, account: session.account })
    // StartIfIdle never steers a concurrent turn. Never retry a mutation on disconnect.
    submitted = true
    const response = await call(
      'AddUserMessage',
      field(4, request),
      field(9, effort),
      field(11, field(1, field(1, field(1, prompt)))),
      field(12, model),
      // Omitting service_tier inherits the thread. Explicit null clears priority.
      field(
        20,
        speed === undefined
          ? undefined
          : speed === 'fast'
            ? field(1, 'priority')
            : field(2, Buffer.alloc(0))
      ),
      field(23, id),
      field(30, 3)
    )
    if (fields(response, 3)[0]?.toString() !== request || scalar(response, 2) !== 1) {
      throw new CloudError(unknown)
    }
    const turn = fields(fields(response, 1)[0], 4)[0]?.toString()
    if (!turn) {
      throw new CloudError(unknown)
    }
    emit({ request, type: 'progress', text: '云端处理中…', accepted: true })
    const thread = field(1, id)
    const live = new Map<string, string>()
    const published = new Set<string>()
    const preview = () => {
      emit({ request, type: 'preview', text: Array.from(live.values()).join('\n\n') })
    }
    const publish = (message: Buffer) => {
      const key = fields(message, 2)[0]?.toString()
      const text = fields(message, 6)[0]?.toString()
      if (!key || !text?.trim() || published.has(key)) return
      published.add(key)
      live.delete(key)
      emit({ request, type: 'message', text })
      preview()
    }
    const activity = (text: string) => emit({ request, type: 'progress', text })
    const receive = (frame: Buffer) => {
      const notification = fields(frame, 1)[0]
      if (!notification) return
      for (const tag of [32, 31, 27]) {
        const envelope = fields(notification, tag)[0]
        if (!envelope) continue
        const params = fields(envelope, 2)[0]
        if (
          !params ||
          fields(params, 3)[0]?.toString() !== id ||
          fields(params, 4)[0]?.toString() !== turn
        )
          continue
        if (tag === 32) {
          const key = fields(params, 2)[0]?.toString()
          const delta = fields(params, 1)[0]?.toString()
          if (key && delta && !published.has(key)) {
            live.set(key, (live.get(key) ?? '') + delta)
            preview()
          }
        } else {
          const item = fields(params, tag === 31 ? 2 : 1)[0]
          if (!item) continue
          const message = fields(item, 3)[0]
          if (message && tag === 31) publish(message)
          if (fields(item, 7).length)
            activity(tag === 27 ? '正在云端执行命令…' : '云端命令已完成，继续处理中…')
        }
      }
    }
    const detach = new AbortController()
    const watch = AbortSignal.any([signal, detach.signal])
    void rpc(session, 'Attach', thread, watch, receive)
      .catch(() => {})
      .finally(() => {
        if (!watch.aborted) activity('实时连接已断开，正在同步云端进度…')
      })
    const sync = async (final: boolean) => {
      const pages: Buffer[][] = []
      let cursor: Buffer | undefined
      const seen = new Set<string>()
      do {
        const page = await call(
          'ListItems',
          thread,
          field(2, turn),
          field(3, cursor),
          field(4, 100),
          field(5, 2)
        )
        const messages: Buffer[] = []
        let overlap = false
        for (const entry of fields(fields(page, 1)[0], 1)) {
          if (fields(entry, 1)[0]?.toString() !== turn) continue
          const message = fields(fields(entry, 2)[0], 3)[0]
          if (!message) continue
          const key = fields(message, 2)[0]?.toString()
          if (key && published.has(key)) overlap = true
          if (final || fields(entry, 4, true).length) messages.push(message)
        }
        pages.push(messages)
        cursor = !final && (overlap || pages.length >= 2) ? undefined : fields(page, 2)[0]
        if (cursor) {
          const token = cursor.toString('hex')
          if (seen.has(token) || seen.size >= 256) throw new CloudError(unknown)
          seen.add(token)
        }
      } while (cursor?.length)
      for (const page of pages.toReversed())
        for (const message of page.toReversed()) publish(message)
    }
    try {
      let missed = 0
      for (let i = 0; ; i++) {
        await delay(Math.min(1500 + i * 500, 6500), undefined, { signal })
        const page = await call('ListTurns', thread, field(3, 10), field(4, 2)).catch((error) => {
          if (signal.aborted || error instanceof CloudError || ++missed > 2) throw error
          activity('正在重新连接云端…')
          return undefined
        })
        if (!page) continue
        missed = 0
        const row = fields(fields(page, 1)[0], 1).find((t) => fields(t, 4)[0]?.toString() === turn)
        if (!row && i < 3) continue
        if (!row) throw new CloudError(unknown)
        const status = scalar(row, 8)
        if (status === 4) {
          if (i % 2 === 0) await sync(false).catch(() => {})
          continue
        }
        if (status !== 1)
          throw new CloudError(status === 2 ? '云任务已中断。' : '云端执行失败，请检查云端历史。')
        await sync(true)
        if (!published.size) throw new CloudError('云任务已完成，请刷新历史查看结果。')
        break
      }
    } finally {
      detach.abort()
    }
  } catch (error) {
    if (signal.aborted) {
      throw new Error(stopped)
    }
    if (error instanceof CloudError) {
      throw error
    }
    throw new Error(submitted ? unknown : '未能连接云环境，消息未发送。')
  }
}
