import { sendConfiguredTurn } from './research-turn'
import { verifyCloudAccount } from './research-cloud-history'
import { cloudOptions } from './research-models'
import { app } from 'electron'
import type { WebContents } from 'electron'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readWindowsCodexAppBinDirectoriesAsync } from '../../shared/shell/command-resolution/windows-codex-app-dirs'
import {
  cloudUuid,
  validEnvironment,
  type CloudSend,
  type CloudEvent,
  type CloudTarget
} from '../../shared/research-cloud'

const running = new Map<string, { owner: number; stop: () => void }>()
const threads = new Set<string>()
export async function cloudTargets(): Promise<CloudTarget[]> {
  const text = await readFile(
    join(app.getPath('userData'), 'research-cloud-environments.json'),
    'utf8'
  ).catch(() => '[]')
  const targets: unknown = JSON.parse(text)
  if (!Array.isArray(targets)) {
    return []
  }
  return targets
    .filter(
      (t) => typeof t?.id === 'string' && validEnvironment.test(t.id) && typeof t.name === 'string'
    )
    .map(({ id, name }) => ({ id, name }))
}
export function stopCloud(owner: WebContents, request: string) {
  const job = running.get(request)
  if (job?.owner === owner.id) {
    job.stop()
  }
}
export async function sendCloud(owner: WebContents, input: CloudSend) {
  const { request, prompt, thread, environment } = input
  if (
    typeof request !== 'string' ||
    !cloudUuid.test(request) ||
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    prompt.length > 64000
  ) {
    throw new Error('消息格式无效')
  }
  const agy = input.provider === 'antigravity'
  if (!agy && input.provider !== undefined && input.provider !== 'codex') {
    throw new Error('未知云服务。')
  }
  if (
    thread !== undefined
      ? typeof thread !== 'string' || !cloudUuid.test(thread) || environment !== undefined
      : !agy && (typeof environment !== 'string' || !validEnvironment.test(environment))
  ) {
    throw new Error('请确认云环境或会话 ID')
  }
  if (agy || input.model !== undefined || input.effort !== undefined || input.speed !== undefined) {
    const prefix = agy ? 'agy/' : ''
    let lock = thread && prefix + thread.toLowerCase()
    if (owner.isDestroyed() || running.has(request) || (lock && threads.has(lock))) {
      throw new Error('窗口已关闭或云对话正在运行，未重复发送。')
    }
    const controller = new AbortController()
    const stop = () => controller.abort()
    running.set(request, { owner: owner.id, stop })
    if (lock) {
      threads.add(lock)
    }
    owner.once('destroyed', stop)
    owner.once('render-process-gone', stop)
    const emit = (event: CloudEvent) => {
      if (!owner.isDestroyed() && !controller.signal.aborted) {
        if (event.type === 'thread' && !lock) {
          lock = prefix + event.id.toLowerCase()
          threads.add(lock)
        }
        owner.send('research:cloudEvent', event)
      }
    }
    try {
      const options = await cloudOptions(input)
      if (agy) {
        const { runAntigravity } = await import('../antigravity/research-remote')
        await runAntigravity(input, controller.signal, emit, options)
      } else {
        await sendConfiguredTurn(owner, input, controller.signal, emit)
      }
    } finally {
      owner.off('destroyed', stop)
      owner.off('render-process-gone', stop)
      running.delete(request)
      if (lock) {
        threads.delete(lock)
      }
    }
    return
  }
  if (input.account !== undefined && !(await verifyCloudAccount(owner, input.account))) {
    throw new Error('Codex 账号或工作区已变化，请切回原账号并刷新历史。')
  }
  const [dir] = await readWindowsCodexAppBinDirectoriesAsync()
  if (!dir) {
    throw new Error('没有找到 Windows 版 Codex，请检查桌面版安装。')
  }
  if (running.has(request) || (thread && threads.has(thread.toLowerCase()))) {
    throw new Error('该云对话正在运行，未重复发送。')
  }
  if (owner.isDestroyed()) {
    throw new Error('窗口已关闭')
  }
  const args = thread
    ? ['exec', 'resume', '--cloud', '--json', '--skip-git-repo-check', thread, '-']
    : ['exec', '--cloud', '--json', '--skip-git-repo-check', '--env', environment!, '-']
  const child = spawn(join(dir, 'codex.exe'), args, {
    cwd: app.getPath('userData'),
    windowsHide: true,
    stdio: 'pipe'
  })
  let stopped = false
  const stop = () => {
    stopped = true
    child.kill()
  }
  const emit = (event: CloudEvent) => {
    if (!owner.isDestroyed()) {
      owner.send('research:cloudEvent', event)
    }
  }
  let bound = thread?.toLowerCase()
  running.set(request, { owner: owner.id, stop })
  if (bound) {
    threads.add(bound)
  }
  owner.once('destroyed', stop)
  try {
    await new Promise<void>((resolve, reject) => {
      let done = false,
        replied = false,
        failure = '',
        diagnostic = ''
      child.stderr.setEncoding('utf8').on('data', (s: string) => {
        diagnostic = (diagnostic + s).slice(-2048)
      })
      child.on('error', () => {
        failure = '无法启动 Codex Cloud CLI'
      })
      child.stdin.on('error', () => {
        failure = '消息未交付到 Codex Cloud CLI'
      })
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
      lines.on('line', (line) => {
        if (stopped) {
          return
        }
        let event
        try {
          event = JSON.parse(line)
        } catch {
          return
        }
        if (event?.type === 'thread.started') {
          const id = event.thread_id
          if (typeof id !== 'string' || !cloudUuid.test(id) || (bound && bound !== id)) {
            failure = '云会话 ID 不匹配，已停止接收。'
            child.kill()
            return
          }
          bound = id
          threads.add(id)
          emit({ request, type: 'thread', id })
        } else if (event?.type === 'turn.started') {
          emit({ request, type: 'progress', text: '云端处理中…', accepted: true })
        } else if (event?.type === 'item.started') {
          emit({
            request,
            type: 'progress',
            text: event.item?.type === 'command_execution' ? '正在云端执行命令…' : '云端处理中…'
          })
        } else if (
          event?.type === 'item.completed' &&
          event.item?.type === 'agent_message' &&
          typeof event.item.text === 'string' &&
          event.item.text.trim()
        ) {
          replied = true
          emit({ request, type: 'message', text: event.item.text })
        } else if (event?.type === 'turn.completed') {
          done = true
        } else if (event?.type === 'turn.failed' || event?.type === 'error') {
          diagnostic = String(event.error?.message ?? event.message ?? '').slice(0, 500)
          if (event.type === 'turn.failed') {
            failure = '云端执行失败，请查看云端历史。'
          }
        }
      })
      child.once('close', (code) => {
        lines.close()
        if (stopped) {
          return reject(new Error('已停止本地接收。云任务可能仍在运行，请从云端历史确认。'))
        }
        if (!failure && code === 0 && done && bound && replied) {
          return resolve()
        }
        const message = /unauthorized|401|sign in|login/i.test(diagnostic)
          ? '请检查 Codex 登录状态。'
          : /(?:environment|thread) (?:was )?not found|\b404\b/i.test(diagnostic)
            ? '请检查云环境或会话 ID 及访问权限。'
            : /unexpected argument|not supported/i.test(diagnostic)
              ? '请更新支持云对话的 Codex 桌面版。'
              : /quota|rate limit|429/i.test(diagnostic)
                ? '云端额度或请求频率受限。'
                : failure || '未收到完整回复，请先检查云端历史，避免重复发送。'
        reject(new Error(message))
      })
      child.stdin.end(prompt, 'utf8')
    })
  } finally {
    owner.off('destroyed', stop)
    running.delete(request)
    if (bound) {
      threads.delete(bound)
    }
  }
}
