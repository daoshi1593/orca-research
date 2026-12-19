import { empty, transcripts, update, send } from './cloud-transcript'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Cloud, Copy, LoaderCircle, Square, Trash2 } from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { validEnvironment, type CloudTarget } from '../../../shared/research-cloud'
import { go, save, useDesk, useLibrary } from './desk'
export function CloudChat({ chatKey }: { chatKey: string }) {
  const { rows } = useLibrary()
  const row = rows.find((r) => r.key === chatKey)
  const { project, lineId, error, library } = useDesk()
  const meta = library.links[chatKey]
  const { request, draft, messages, progress } = transcripts((s) => s[chatKey] ?? empty)
  const [targets, setTargets] = useState<CloudTarget[]>([])
  const [choice, choose] = useState(meta.cloudChat?.environment ?? '')
  const [custom, setCustom] = useState('')
  const [copied, setCopied] = useState('')
  const [forget, setForget] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const api = window.api.updater.researchCloud
  useEffect(() => {
    let active = true
    api
      ?.targets()
      .then((list) => {
        if (active) {
          setTargets(list)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [api])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages, progress])
  function back() {
    go(lineId ? 'line' : 'cloud', project, lineId)
  }
  const recommended = targets.find((t) => t.name === row?.project.displayName)?.id
  const selected = choice || recommended || ''
  const env = selected === 'custom' ? custom.trim() : selected
  const enabled = !!api && !!draft.trim() && !request && !!(meta.uuid || validEnvironment.test(env))
  const envName = targets.find((t) => t.id === env)?.name
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(text)
      setTimeout(() => setCopied(''), 1500)
    } catch {
      setCopied('')
    }
  }
  return (
    <section className="rd rd-desk flex flex-col" aria-label="Codex Cloud 对话">
      <header className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <Button size="icon-sm" variant="ghost" aria-label="返回主线或云对话列表" onClick={back}>
          <ArrowLeft />
        </Button>
        <Cloud className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-semibold">{meta.name || '新云对话'}</span>
        <span className="truncate text-xs text-muted-foreground">{row?.project.displayName}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {meta.uuid && (
            <Button
              size="xs"
              variant="ghost"
              title={meta.uuid}
              onClick={() => void copy(meta.uuid!)}
            >
              <Copy />
              {copied === meta.uuid ? '已复制' : '会话 ID'}
            </Button>
          )}
          {forget ? (
            <>
              <Button variant="ghost" size="xs" onClick={() => setForget(false)}>
                取消
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={!!request}
                onClick={() => {
                  back()
                  save((data) => {
                    delete data.links[chatKey]
                    return data
                  })
                  update(chatKey, empty)
                }}
              >
                仅移除本地记录
              </Button>
            </>
          ) : (
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={!!request}
              title="移除本地记录"
              aria-label="移除本地记录"
              onClick={() => setForget(true)}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto scrollbar-sleek">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-6 px-5 py-7" role="log">
          {!messages.length && (
            <div className="my-auto space-y-3 text-center">
              <Cloud className="mx-auto size-8 text-muted-foreground" />
              <h1>{meta.uuid ? '继续云端对话' : '在云环境中工作'}</h1>
              <p className="mx-auto max-w-md text-muted-foreground">
                {meta.uuid
                  ? '云端保留原会话上下文。这里显示本次打开研究版后收发的消息，完整记录请在「云端历史」查看。'
                  : '确认下方云环境后发送第一条消息。本机未提交的文件不会自动同步。'}
              </p>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div
                key={i}
                className="max-w-[85%] self-end rounded-2xl bg-muted px-4 py-2 whitespace-pre-wrap wrap-anywhere"
              >
                {m.text}
              </div>
            ) : m.role === 'error' ? (
              <div key={i} role="alert" className="text-destructive">
                {m.text}
              </div>
            ) : (
              <div key={i}>
                <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Cloud className="size-4" />
                  Codex Cloud
                </div>
                <div className="rd-answer">
                  <Markdown
                    remarkPlugins={[remarkGfm]}
                    skipHtml
                    components={{
                      img: ({ alt }) => <span>{alt}</span>,
                      a: ({ children }) => <span>{children}</span>
                    }}
                  >
                    {m.text}
                  </Markdown>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  className="mt-2 text-muted-foreground"
                  onClick={() => void copy(m.text)}
                >
                  <Copy />
                  {copied === m.text ? '已复制' : '复制'}
                </Button>
              </div>
            )
          )}
          {progress && (
            <div role="status" className="flex items-center gap-2 text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              {progress}
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl shrink-0 px-5 pb-4">
        {error && (
          <div role="alert" className="text-destructive">
            {error}
          </div>
        )}
        <div className="rounded-xl border bg-card p-3 shadow-xs">
          <Textarea
            aria-label="云对话消息"
            variant="composite"
            rows={3}
            maxLength={64000}
            placeholder="给 Codex Cloud 发消息，Shift + Enter 换行"
            className="max-h-44"
            value={draft}
            onChange={(e) => update(chatKey, { draft: e.target.value })}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                if (enabled) {
                  void send(chatKey, env)
                }
              }
            }}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Cloud className="size-4" />
            Codex Cloud
            {meta.uuid ? (
              <span>{envName || '原会话环境'}</span>
            ) : (
              <>
                <select
                  aria-label="云环境"
                  disabled={!!request}
                  value={selected}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="" disabled>
                    选择云环境
                  </option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                  <option value="custom">输入环境 ID</option>
                </select>
                {selected === 'custom' && (
                  <Input
                    aria-label="云环境 ID"
                    className="min-w-24 flex-1"
                    placeholder="asenvcfg_…"
                    value={custom}
                    disabled={!!request}
                    onChange={(e) => setCustom(e.target.value)}
                  />
                )}
              </>
            )}
            {request ? (
              <Button
                size="sm"
                className="ml-auto"
                variant="outline"
                onClick={() => void api?.stop(request)}
              >
                <Square />
                停止接收
              </Button>
            ) : (
              <Button
                size="sm"
                className="ml-auto"
                disabled={!enabled}
                onClick={() => void send(chatKey, env)}
              >
                <ArrowUp />
                发送
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
