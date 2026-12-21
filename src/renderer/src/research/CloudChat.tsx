import { reasons, useCloudHistory } from './cloud-history'
import { empty, transcripts, update, send } from './cloud-transcript'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Cloud, Copy, LoaderCircle, Square, Trash2 } from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { validEnvironment, type CloudTarget } from '../../../shared/research-cloud'
import { go, link, save, useDesk, useLibrary } from './desk'
import { CloudModelPicker, VideoPreview, videoHref } from './CloudControls'
export function CloudChat({ chatKey }: { chatKey: string }) {
  const { rows } = useLibrary()
  const row = rows.find((r) => r.key === chatKey)
  const { project, lineId, error, library } = useDesk()
  const meta = library.links[chatKey]
  const agy = meta.cloudChat?.provider === 'antigravity'
  const label = agy ? 'Antigravity' : 'Codex Cloud'
  const {
    request,
    draft,
    messages: stored,
    progress,
    preview
  } = transcripts((s) => s[chatKey] ?? empty)
  const thread = agy ? undefined : meta.uuid?.toLowerCase()
  const { loading, failure, visible, running, refresh } = useCloudHistory(chatKey, thread, request)
  const messages = visible ? stored : empty.messages
  const follow = useRef(true)
  const [targets, setTargets] = useState<CloudTarget[]>([])
  const [choice, choose] = useState(meta.cloudChat?.environment ?? '')
  const [custom, setCustom] = useState('')
  const [copied, setCopied] = useState('')
  const [forget, setForget] = useState(false)
  const [video, setVideo] = useState<string>()
  const end = useRef<HTMLDivElement>(null)
  const api = window.api.updater.researchCloud
  useEffect(() => {
    if (agy) {
      return
    }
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
  }, [api, agy])
  useEffect(() => {
    if (follow.current || request) {
      end.current?.scrollIntoView({ block: 'end' })
    }
  }, [messages, progress, preview, request])
  function back() {
    go(lineId ? 'line' : 'cloud', project, lineId)
  }
  const recommended = targets.find((t) => t.name === row?.project.displayName)?.id
  const selected = choice || recommended || ''
  const env = agy ? choice.trim() : selected === 'custom' ? custom.trim() : selected
  const enabled =
    !!api &&
    !loading &&
    visible &&
    !!draft.trim() &&
    !request &&
    !!(agy || meta.uuid || validEnvironment.test(env))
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
    <section className="rd rd-desk flex flex-col" aria-label={`${label} 对话`}>
      <header className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <Button size="icon-sm" variant="ghost" aria-label="返回主线或云对话列表" onClick={back}>
          <ArrowLeft />
        </Button>
        <Cloud className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-semibold">{meta.name || '新云对话'}</span>
        <span className="truncate text-xs text-muted-foreground">{row?.project.displayName}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {thread && (
            <Button size="xs" variant="ghost" disabled={loading || !!request} onClick={refresh}>
              {loading ? '正在同步…' : '刷新历史'}
            </Button>
          )}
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
      <div
        className="min-h-0 flex-1 overflow-auto scrollbar-sleek"
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80
        }}
      >
        <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-6 px-5 py-7" role="log">
          {loading && !messages.length && (
            <div
              role="status"
              className="my-auto flex items-center justify-center gap-2 text-muted-foreground"
            >
              <LoaderCircle className="size-4 animate-spin" />
              正在读取云端历史…
            </div>
          )}
          {!messages.length && !loading && !failure && !request && (
            <div className="my-auto space-y-3 text-center">
              <Cloud className="mx-auto size-8 text-muted-foreground" />
              <h1>{meta.uuid ? '继续云端对话' : '在云环境中工作'}</h1>
              <p className="mx-auto max-w-md text-muted-foreground">
                {agy
                  ? meta.uuid
                    ? '使用本机 agy 登录继续远程会话。这里显示本次打开后收发的消息。'
                    : '使用本机 agy 登录。留空使用默认云项目，本机文件不会自动上传。'
                  : meta.uuid
                    ? '此会话暂无可显示的消息。可刷新历史或发送新消息。'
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
                  {label}
                </div>
                <div className="rd-answer">
                  <Markdown
                    remarkPlugins={[remarkGfm]}
                    skipHtml
                    urlTransform={(url) => (videoHref(url, !!thread) ? url : '')}
                    components={{
                      img: ({ alt, src }) =>
                        typeof src === 'string' && videoHref(src, !!thread) ? (
                          <button
                            type="button"
                            className="font-medium underline"
                            onClick={() => setVideo(src)}
                          >
                            {alt || '预览视频'}
                          </button>
                        ) : (
                          <span>{alt}</span>
                        ),
                      a: ({ children, href }) =>
                        href && videoHref(href, !!thread) ? (
                          <button
                            type="button"
                            className="text-left font-medium underline"
                            title="预览视频"
                            onClick={() => setVideo(href)}
                          >
                            {children}
                          </button>
                        ) : (
                          <span>{children}</span>
                        )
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
          {preview && <div className="whitespace-pre-wrap wrap-anywhere">{preview}</div>}
          {running && !request && !failure && (
            <div role="status" className="text-muted-foreground">
              云任务仍在运行，正在自动同步进度…
            </div>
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
        {failure && (
          <div role="alert" className="mb-2 flex items-center gap-2 text-destructive">
            {reasons[failure]}
            <Button size="xs" variant="outline" onClick={refresh}>
              重试
            </Button>
          </div>
        )}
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
            placeholder={`给 ${label} 发消息，Shift + Enter 换行`}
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
            {label}
            {agy ? (
              meta.uuid ? (
                <span>{env || '原云项目'}</span>
              ) : (
                <Input
                  aria-label="Antigravity 云项目"
                  className="min-w-24 flex-1"
                  maxLength={96}
                  placeholder="云项目名称（默认使用 CLI 项目）"
                  disabled={!!request}
                  value={choice}
                  onChange={(e) => choose(e.target.value)}
                />
              )
            ) : meta.uuid ? (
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
            <CloudModelPicker
              agy={agy}
              model={meta.cloudChat?.model}
              effort={meta.cloudChat?.effort}
              speed={meta.cloudChat?.speed}
              disabled={!!request}
              change={(model, effort, speed) => {
                const chat = useDesk.getState().library.links[chatKey]?.cloudChat
                if (chat) {
                  link(chatKey, { cloudChat: { ...chat, model, effort, speed } })
                }
              }}
            />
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
      {video && visible && (
        <VideoPreview
          key={video}
          href={video}
          thread={thread}
          account={meta.cloudChat?.account}
          close={() => setVideo(undefined)}
        />
      )}
    </section>
  )
}
