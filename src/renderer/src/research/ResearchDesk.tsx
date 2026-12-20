import { useEffect } from 'react'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { googleConversation, type GoogleChat } from './google-chat'
import { launch } from './launch'
import { RecentLines } from './RecentLines'
import { Projects } from './Projects'
import { LineEditor } from './LineEditor'
import { Progress } from './Progress'
import {
  Archive,
  ChevronRight,
  Cloud,
  FolderPlus,
  GitBranch,
  MessagesSquare,
  Pencil,
  Plus,
  Search,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Launcher } from './Launcher'
import { appStoreActions as actions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  go,
  save,
  openRow,
  patch,
  useDesk,
  useLibrary,
  waiting,
  link,
  uuid,
  changeLine,
  phases
} from './desk'
import type { CloudEntry } from './desk'
import { Session } from './Session'
import { CloudChat } from './CloudChat'

const titles = {
  home: '项目总览',
  recent: '最近活跃主线',
  line: '未归类',
  waiting: '待我处理',
  working: '进行中',
  cloud: '云对话',
  all: '全部会话',
  archive: '已归档主线'
}
function SaveGoogleConversation({ id, chat }: { id: string; chat: GoogleChat }) {
  const url = useAppStoreEntry(
    'browserTabsByWorktree',
    chat.treeId,
    (tabs) => tabs?.find((t) => t.id === chat.workspace)?.url
  )
  useEffect(() => {
    if (!url) {
      return
    }
    const ref = googleConversation(url)
    if (
      ref?.mode === chat.mode &&
      ref.url !== chat.url &&
      useDesk.getState().library.links[id]?.googleChat === chat
    ) {
      link(id, { googleChat: { ...chat, url: ref.url, updated: Date.now() } })
    }
  }, [id, chat, url])
  return null
}
export function ResearchDesk() {
  const links = useDesk((s) => s.library.links)
  return (
    <>
      {Object.entries(links).map(([id, item]) =>
        item.googleChat ? <SaveGoogleConversation key={id} id={id} chat={item.googleChat} /> : null
      )}
      <ResearchContent />
    </>
  )
}
function ResearchContent() {
  const { visible, native, chatKey, library } = useDesk()
  const view = useAppStoreKey('activeView')
  if (!visible || native || view !== 'terminal') {
    return null
  }
  if (chatKey && library.links[chatKey]?.cloudChat) {
    return <CloudChat key={chatKey} chatKey={chatKey} />
  }
  return <DeskBody />
}
function DeskBody() {
  const lib = useLibrary()
  const { projects, rows, lines } = lib
  const { page, project, lineId, query, error, library, panel } = useDesk()
  const launching = panel && panel !== 'edit' ? panel : undefined
  const start = (value: boolean | CloudEntry) =>
    patch({ panel: value === true ? 'launch' : value || undefined })
  const repo = projects.find((p) => p.id === project) ?? projects[0]
  const selected = project && repo?.id === project ? repo : undefined
  const item = selected && lines[selected.id]?.find((l) => l.id === lineId)
  const home = page === 'home'
  const recent = page === 'recent'
  const atLine = page === 'line'
  const archive = page === 'archive'
  const q = query.trim().toLowerCase()
  const matches = (s: string) => s.toLowerCase().includes(q)
  const filtered = rows.filter(
    (r) =>
      (!project || r.project.id === project) &&
      (!atLine || r.meta.line === lineId) &&
      (page !== 'waiting' || waiting(r)) &&
      (page !== 'working' || r.state === 'working') &&
      (page !== 'cloud' || r.meta.cloud) &&
      matches(
        [
          r.title,
          r.prompt,
          r.provider,
          r.project.displayName,
          lines[r.project.id]?.find((l) => l.id === r.meta.line)?.name
        ].join(' ')
      )
  )
  const pinnedCloud = Object.entries(library.links).filter(
    ([key, v]) =>
      v.uuid &&
      uuid.test(v.uuid) &&
      !rows.some((r) => r.key === key || r.meta.uuid === v.uuid) &&
      (!project || key.startsWith(`${project}/`)) &&
      (!atLine || v.line === lineId) &&
      matches((v.name ?? '') + v.uuid)
  )
  const close = () => {
    if (lineId === 'new') {
      go('home', project)
    }
    patch({ panel: undefined })
  }
  const add = async () => {
    const p = await actions.addRepo()
    if (p) {
      if (p.kind === 'folder') {
        patch({ native: true, visible: false })
        return
      }
      go('home', p.id)
    }
  }
  return (
    <section
      className="rd rd-desk scrollbar-sleek"
      aria-label="研究工作台"
      key={page + project + lineId}
    >
      <div className="titlebar flex h-(--app-header-height) items-center border-b px-4 text-xs text-muted-foreground">
        <button
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          onClick={() => go('home')}
        >
          研究工作台
        </button>
        {selected && (
          <>
            <ChevronRight className="mx-2 size-3" />
            <button
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              className="max-w-56 truncate"
              onClick={() => go('home', project)}
            >
              {selected.displayName}
            </button>
          </>
        )}
      </div>
      <div className="rd-wrap">
        {error && (
          <p role="alert" className="mb-3 text-destructive">
            {error}
          </p>
        )}
        {selected && atLine && (lineId === 'new' || (item && panel === 'edit')) ? (
          <LineEditor key={lineId} project={selected} lib={lib} item={item} cancel={close} />
        ) : (
          <>
            <div className="rd-bar mb-2">
              <h1 className="mr-auto">
                {item?.name ?? (home && selected ? selected.displayName : titles[page])}
              </h1>
              {item && (
                <>
                  <select
                    aria-label="主线阶段"
                    value={item.phase}
                    onChange={(e) =>
                      changeLine(project, { ...item, phase: Number(e.target.value) })
                    }
                  >
                    {phases.map((p, i) => (
                      <option value={i} key={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="ghost" onClick={() => patch({ panel: 'edit' })}>
                    <Pencil />
                    编辑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      changeLine(project, { ...item, archived: !item.archived })
                      go('home', project)
                    }}
                  >
                    <Archive />
                    {item.archived ? '恢复' : '归档'}
                  </Button>
                </>
              )}
              {home && !selected && (
                <Button variant="outline" size="sm" onClick={() => void add()}>
                  <FolderPlus />
                  关联仓库
                </Button>
              )}
              {home && selected && (
                <Button variant="outline" size="sm" onClick={() => go('line', project, 'new')}>
                  <Plus />
                  新建主线
                </Button>
              )}
              {repo && !archive && !recent && !item?.archived && (
                <Button size="sm" onClick={() => start(true)}>
                  <Plus />
                  {page === 'cloud' ? '连接云端' : '新建会话'}
                </Button>
              )}
            </div>
            {selected && (
              <div className="rd-bar text-xs text-muted-foreground">
                <GitBranch className="size-3" />
                <span className="truncate" title={selected.path}>
                  {selected.path}
                </span>
              </div>
            )}
            {!projects.length && (
              <div className="rd-card mt-6 gap-3">
                <FolderPlus />
                <h2>选择第一个研究项目</h2>
                <p>关联本机 Git 仓库，按研究主线组织本地和云端会话。已有分支与文件保持原样。</p>
                <div>
                  <Button size="sm" onClick={() => void add()}>
                    选择仓库
                  </Button>
                </div>
              </div>
            )}
            {page === 'cloud' && (
              <p className="my-4 text-muted-foreground">
                选择「连接云端」新建 Gemini、Antigravity 或 Codex 对话，也可以粘贴已有对话链接续聊。
              </p>
            )}
            {recent ? repo && <RecentLines lib={lib} /> : <Projects lib={lib} />}
            {item && <Progress key={item.id} item={item} repo={project} />}
            {!archive && !recent && repo && (
              <>
                <div className="rd-bar mt-7 mb-2">
                  <h2 className="mr-auto">
                    {home ? '项目会话' : '会话'} · {filtered.length}
                  </h2>
                  <label className="relative flex items-center">
                    <Search className="absolute left-2 size-3.5 text-muted-foreground" />
                    <Input
                      className="h-8 w-56 pl-7"
                      placeholder="查找会话、主线或 Agent"
                      value={query}
                      onChange={(e) => patch({ query: e.target.value })}
                    />
                  </label>
                </div>
                {filtered.map((row) => (
                  <Session key={row.key} row={row} lib={lib} />
                ))}
                {!filtered.length && (
                  <div className="rd-bar border-t py-5 text-muted-foreground">
                    <MessagesSquare className="size-4" />
                    {q
                      ? '没有匹配的会话'
                      : page === 'waiting'
                        ? '没有等待你处理的会话'
                        : page === 'working'
                          ? '没有正在运行的会话'
                          : '暂无打开的会话'}
                    {!q && (home || atLine || page === 'cloud') && !item?.archived && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="ml-auto"
                        onClick={() => start(true)}
                      >
                        <Plus />
                        选择 Agent
                      </Button>
                    )}
                  </div>
                )}
                {(atLine || page === 'cloud' || page === 'all') &&
                  pinnedCloud.map(([key, v]) => {
                    const p = projects.find((x) => key.startsWith(`${x.id}/`))
                    const tree = p && lib.worktrees[p.id]?.find((t) => t.isMainWorktree)
                    return (
                      tree && (
                        <div className="rd-row" key={key}>
                          <Cloud className="size-4" />
                          <span className="truncate">{v.name || v.uuid}</span>
                          <Button
                            variant="outline"
                            className="ml-auto"
                            size="xs"
                            onClick={() => launch(tree, v.line, 'resume', v.uuid, v.name)}
                          >
                            恢复云会话
                          </Button>
                          <button
                            title="移除本地绑定"
                            onClick={() => link(key, { uuid: undefined })}
                          >
                            <X className="size-4" />
                          </button>
                        </div>
                      )
                    )
                  })}
              </>
            )}
            {page === 'cloud' && !!library.cloud?.length && repo && (
              <div className="mt-7">
                <div className="rd-bar mb-3">
                  <h2>最近的 Codex 云对话</h2>
                  <small>首次导入 · {library.cloud.length} 条</small>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => save((d) => ({ ...d, cloud: [] }))}
                  >
                    清除本地索引
                  </Button>
                </div>
                <p className="rd-caption mb-3">
                  仅保留标题、ID 和更新时间。查看最新列表请用「连接云端 → Codex 历史」。
                </p>
                {library.cloud
                  .filter((x) => uuid.test(x.id) && matches((x.title ?? '') + x.id))
                  .map((x) => {
                    const live = rows.find(
                      (r) => r.meta.cloudChat && !r.meta.cloudChat.provider && r.meta.uuid === x.id
                    )
                    return (
                      <button
                        key={x.id}
                        className="rd-row rd-hover w-full text-left"
                        onClick={() => (live ? openRow(live) : start(x))}
                      >
                        <Cloud className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{x.title || x.id}</span>
                        <small className="ml-auto shrink-0">
                          {new Date(x.updatedAt * 1000).toLocaleDateString()}
                        </small>
                        <small className="shrink-0">{live ? '切换' : '绑定并打开'}</small>
                      </button>
                    )
                  })}
              </div>
            )}
            {launching && repo && (
              <Launcher
                repo={repo}
                lane={item}
                lib={lib}
                close={() => start(false)}
                preset={typeof launching === 'object' ? launching : undefined}
                cloud={page === 'cloud' || panel === 'cloud'}
              />
            )}
          </>
        )}
      </div>
    </section>
  )
}
