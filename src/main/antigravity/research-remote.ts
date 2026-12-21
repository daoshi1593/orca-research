import { validateRemoteInput } from './research-remote-input'
import type * as NodePty from 'node-pty'
import { Terminal } from '@xterm/headless'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { lstatSync, mkdirSync, readdirSync } from 'node:fs'
import { cloudUuid, type CloudEvent, type CloudSend } from '../../shared/research-cloud'

const cols = 200
const rows = 120
const border = '─'.repeat(cols)
const turn = '─'.repeat(60)
const stopped = '已停止本地接收。云任务可能仍在运行，请从 Antigravity 云端历史确认。'
const interrupted = '未收到完整回复，请先检查 Antigravity 云端历史，避免重复发送。'

function screen(term: Terminal) {
  const buffer = term.buffer.active
  const lines: string[] = []
  for (let i = buffer.length - 1; i >= 0; i--) {
    const line = buffer.getLine(i)?.translateToString(true).trimEnd() ?? ''
    if (line || lines.length) {
      lines.push(line)
    }
    if (line === turn) {
      break
    }
  }
  return lines.toReversed()
}

function reply(lines: string[]) {
  if (lines[0] !== turn || !lines[1]?.startsWith('> ')) {
    return ''
  }
  const start = lines.indexOf('', 2)
  if (start === -1) {
    return ''
  }
  const text: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^[⠀-⣿]|^└ Tip:|^ ┃ |^▸ Thought Process|^▾ Thought Process/.test(line)) {
      continue
    }
    if (line.startsWith('  ') || !line) {
      text.push(line.slice(2))
    }
  }
  return text.join('\n').trim()
}

export async function runAntigravity(
  input: CloudSend,
  signal: AbortSignal,
  emit: (event: CloudEvent) => void,
  options: string[] = []
) {
  const { request, thread, environment } = input
  const message = validateRemoteInput(input)
  if (signal.aborted) {
    throw new Error(stopped)
  }
  const local = process.env.LOCALAPPDATA
  if (process.platform !== 'win32' || !local) {
    throw new Error('请使用本机 Windows 版 Antigravity CLI。')
  }
  const cwd = join(local, 'OrcaResearchCloud', 'agy-empty')
  mkdirSync(cwd, { recursive: true })
  if (lstatSync(cwd).isSymbolicLink() || readdirSync(cwd).length) {
    throw new Error('Antigravity 隔离目录必须为空。')
  }
  const args = ['--remote-agent', ...options]
  if (thread) {
    args.push(`--conversation=${thread}`)
  } else if (environment) {
    args.push(`--project=${environment}`)
  }
  const pty: typeof NodePty = createRequire(__filename)('node-pty')
  const term = new Terminal({ cols, rows, scrollback: 3000, allowProposedApi: true })
  const child = pty.spawn(join(local, 'agy', 'bin', 'agy.exe'), args, {
    cwd,
    cols,
    rows,
    env: { ...process.env, TERM: 'xterm-256color' }
  })
  await new Promise<void>((resolve, reject) => {
    let phase: 'start' | 'verify' | 'prepare' | 'running' | 'exit' = 'start'
    let ended = false
    let exited = false
    let since = Date.now()
    let settled = 0
    let last = ''
    let answer = ''
    let busy = false
    let prior = ''
    const abort = () => finish(stopped)
    function finish(error?: string) {
      if (ended) {
        return
      }
      ended = true
      clearInterval(timer)
      signal.removeEventListener('abort', abort)
      // Release ConPTY's input handle and output worker even after a normal /exit.
      try {
        child.kill()
      } catch {
        /* Process already disposed. */
      }
      term.dispose()
      if (error) {
        reject(new Error(error))
      } else {
        resolve()
      }
    }
    function inspect() {
      if (ended) {
        return
      }
      const now = Date.now()
      const lines = screen(term)
      const content = lines.join('\n')
      const footer = lines.at(-1) ?? ''
      const bottom = lines.lastIndexOf(border)
      const ready =
        bottom > 1 &&
        lines[bottom - 2] === border &&
        lines[bottom - 1] === '>' &&
        footer.includes('? for shortcuts') &&
        footer.includes('remote ·')
      if (phase === 'exit') {
        if (!exited && now - since < 12000) {
          return
        }
        const id = footer.trim().match(/^agy --remote-agent --conversation=([a-f0-9-]+)$/i)?.[1]
        emit({ request, type: 'message', text: answer })
        if (!exited || !id || !cloudUuid.test(id) || (thread && thread !== id)) {
          return finish('已收到回复，但未确认远程会话 ID。请从云端历史核对。')
        }
        emit({ request, type: 'thread', id })
        return finish()
      }
      if (exited) {
        return finish(interrupted)
      }
      if (phase !== 'running' && now - since > 45000) {
        return finish('未确认 Antigravity 远程会话，消息未发送。请检查 agy 登录、项目和会话 ID。')
      }
      if (phase === 'start') {
        if (
          /Terms of Service & Data Use|Choose your color scheme|Do you trust the contents|Sign in with Google/.test(
            content
          )
        ) {
          return finish(`请先在 ${cwd} 中运行 agy --remote-agent 完成首次设置和登录。`)
        }
        if (
          /Conversation Not (Found|Opened)|Project Not Found|is a local conversation/i.test(content)
        ) {
          return finish('未找到指定的远程项目或会话，已阻止发送。')
        }
        if (
          !ready ||
          content.includes('Loading conversation') ||
          (!content.includes('remote workspace') && !thread)
        ) {
          settled = 0
          return
        }
        if (!settled) {
          settled = now
        }
        if (now - settled < 700) {
          return
        }
        phase = 'verify'
        since = now
        child.write('/help\r')
        return
      }
      if (phase === 'verify') {
        const help = lines.slice(bottom + 1).join('\n')
        if (!help.includes('esc Close')) {
          return
        }
        const target = help.match(/^Remote project:\s+(.+) \(([a-f0-9-]+)\)$/im)
        const actual = help.match(/^Conversation:\s+(\S+)/m)?.[1]
        if (
          !target ||
          (environment && target[1] !== environment && target[2] !== environment) ||
          actual !== thread
        ) {
          return finish('Antigravity 返回的项目或会话与所选目标不符，消息未发送。')
        }
        phase = 'prepare'
        since = now
        child.write('\x1b')
        return
      }
      if (phase === 'prepare') {
        if (!ready || !content.includes('Exited /help command') || now - since < 350) {
          return
        }
        phase = 'running'
        settled = 0
        since = now
        emit({ request, type: 'progress', text: 'Antigravity 云端处理中…' })
        child.write(`\x1b[200~${message}\x1b[201~\r`)
        return
      }
      if (now - since > 1800000) {
        return finish(interrupted)
      }
      if (
        /enter (Confirm|Select)|allow once|approve once|permission required/i.test(
          lines.slice(-4).join('\n')
        )
      ) {
        return finish('云端需要交互确认，请在 Antigravity 云端历史中处理。')
      }
      const body = lines.slice(0, bottom - 2)
      if (
        !busy &&
        (footer.includes('esc to cancel') || (body[0] === turn && !body.includes('> /help')))
      ) {
        busy = true
      }
      if (!busy) {
        if (now - since > 20000) {
          finish(interrupted)
        }
        return
      }
      if (!ready) {
        settled = 0
        if (footer.includes('esc to cancel') && bottom > 1 && lines[bottom - 2] === border) {
          const preview = reply(body)
          if (preview && preview !== prior) {
            prior = preview
            emit({ request, type: 'preview', text: preview })
          }
        }
        return
      }
      if (content !== last) {
        last = content
        settled = now
        return
      }
      if (now - settled < 650) {
        return
      }
      answer = reply(body)
      if (!answer || body.some((line) => /^(✗|⚠|Error:)/.test(line))) {
        return finish(interrupted)
      }
      phase = 'exit'
      since = now
      child.write('/exit\r')
    }
    const timer = setInterval(() => {
      try {
        inspect()
      } catch {
        finish(interrupted)
      }
    }, 160)
    signal.addEventListener('abort', abort, { once: true })
    child.onData((data) => {
      if (!ended) {
        term.write(data)
      }
    })
    term.onData((data) => {
      if (!ended && !exited) {
        child.write(data)
      }
    })
    child.onExit(() => {
      if (!ended) {
        term.write('', () => {
          exited = true
        })
      }
    })
  })
}
