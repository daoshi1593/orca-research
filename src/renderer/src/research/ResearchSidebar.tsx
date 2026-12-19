import { ResearchNavigation } from './ResearchNavigation'
import { LineMenu } from './LineMenu'
import { ResearchUpdate } from './ResearchUpdate'
import { useId, useState } from 'react'
import {
  ArrowLeft,
  Blocks,
  CircleDashed,
  ChevronDown,
  ChevronRight,
  Cloud,
  FolderGit2,
  ListFilter,
  Plus,
  Archive,
  Pin,
  PanelLeft
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { appStoreActions as actions } from '@/store/actions'
import { go, openRow, patch, useDesk, useLibrary, waiting } from './desk'
import type { Row } from './desk'
import './research.css'

export function Status({ row }: { row: Row }) {
  return (
    <span
      className="rd-state"
      data-state={row.state}
      title={
        waiting(row)
          ? '待处理'
          : row.state === 'working'
            ? '进行中'
            : row.state === 'done'
              ? '本轮结束'
              : '暂无状态'
      }
    />
  )
}
export function NativeToggle() {
  return (
    <Button size="sm" variant="ghost" className="m-2 justify-start" onClick={() => go('home')}>
      <ArrowLeft />
      研究工作台
    </Button>
  )
}
export function ResearchSidebar() {
  const lib = useLibrary()
  const { projects, rows, lines } = lib
  const { page, project, lineId, visible, chatKey } = useDesk()
  const [collapsed, set] = useState<string[]>([])
  const [expanded, show] = useState<string[]>([])
  const [toolsOpen, setToolsOpen] = useState(false)
  const toolsId = useId()
  const active = project || projects[0]?.id
  const toggle = (key: string) =>
    set((list) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]))
  return (
    <div className="rd-side rd flex min-h-0 flex-1 flex-col">
      <ResearchNavigation lib={lib} />
      <div className="mt-2 mb-1 flex items-center px-2 text-xs font-medium text-muted-foreground">
        项目
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto"
          title="关联仓库"
          onClick={() =>
            void actions.addRepo().then((p) => {
              if (p) {
                go('home', p.id)
              }
            })
          }
        >
          <Plus />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto scrollbar-sleek">
        {projects.map((p) => {
          const projRows = rows.filter((r) => r.project.id === p.id)
          const lanes = (lines[p.id] ?? []).filter((l) => !l.archived)
          return (
            <div key={p.id} className="mb-2">
              <div className="flex items-center">
                <button aria-label="折叠项目" className="rd-icon" onClick={() => toggle(p.id)}>
                  {collapsed.includes(p.id) ? <ChevronRight /> : <ChevronDown />}
                </button>
                <button
                  className="rd-nav min-w-0 flex-1"
                  data-active={page === 'home' && project === p.id && visible}
                  title={p.path}
                  onClick={() => go('home', p.id)}
                >
                  <FolderGit2 />
                  <b className="truncate font-semibold">{p.displayName}</b>
                  <span className="rd-count">{projRows.length}</span>
                </button>
              </div>
              {!collapsed.includes(p.id) && (
                <div className="ml-3 border-l border-border pl-1">
                  {[...lanes, null].map((line) => {
                    const l = line ?? { id: '', name: '未归类' }
                    const sessions = projRows.filter((r) => r.meta.line === l.id)
                    if (!sessions.length && !l.id) {
                      return null
                    }
                    const k = `${p.id}/${l.id}`
                    const open =
                      expanded.includes(k) ||
                      (active === p.id &&
                        lineId === l.id &&
                        page === 'line' &&
                        !collapsed.includes(k))
                    return (
                      <div key={k}>
                        <LineMenu line={line} project={p.id} siblings={lanes}>
                          <div className="rd-line-row flex items-center">
                            <button
                              className="rd-icon"
                              title="展开会话"
                              disabled={!sessions.length}
                              onClick={() => {
                                if (open) {
                                  show(expanded.filter((x) => x !== k))
                                  if (!collapsed.includes(k)) {
                                    toggle(k)
                                  }
                                } else {
                                  show([...expanded, k])
                                }
                              }}
                            >
                              {sessions.length ? (
                                open ? (
                                  <ChevronDown />
                                ) : (
                                  <ChevronRight />
                                )
                              ) : (
                                <CircleDashed />
                              )}
                            </button>
                            <button
                              className="rd-nav min-w-0 flex-1"
                              title={l.name}
                              data-active={active === p.id && lineId === l.id && page === 'line'}
                              onClick={() => {
                                go('line', p.id, l.id)
                                if (collapsed.includes(k)) {
                                  toggle(k)
                                }
                              }}
                            >
                              <span className="truncate">{l.name}</span>
                              <span className="rd-count">{sessions.length}</span>
                            </button>
                          </div>
                        </LineMenu>
                        {open &&
                          sessions.map((r) => (
                            <button
                              key={r.key}
                              className="rd-nav pl-6 text-muted-foreground"
                              title={r.title}
                              data-active={r.key === chatKey}
                              onClick={() => openRow(r)}
                            >
                              <Status row={r} />
                              {r.meta.pin && <Pin />}
                              {r.meta.cloud && <Cloud />}
                              <span className="truncate">{r.title}</span>
                            </button>
                          ))}
                      </div>
                    )
                  })}
                  <button
                    className="rd-nav text-muted-foreground"
                    onClick={() => go('line', p.id, 'new')}
                  >
                    <Plus />
                    新建主线
                  </button>
                </div>
              )}
            </div>
          )
        })}
        {!projects.length && (
          <button className="rd-nav" onClick={() => void actions.addRepo()}>
            <FolderGit2 />
            关联项目仓库
          </button>
        )}
      </div>
      <div className="mt-2 border-t border-border pt-2">
        {!visible && (
          <button className="rd-nav" onClick={() => go(lineId ? 'line' : 'home', active, lineId)}>
            <PanelLeft />
            返回研究主线
          </button>
        )}
        <Button
          variant="ghost-inset"
          size="sm"
          className="rd-nav justify-start"
          aria-expanded={toolsOpen}
          aria-controls={toolsId}
          onClick={() => setToolsOpen((open) => !open)}
        >
          {toolsOpen ? <ChevronDown /> : <ChevronRight />}
          更多工具
        </Button>
        <div id={toolsId} hidden={!toolsOpen}>
          <button className="rd-nav" onClick={() => go('archive')}>
            <Archive />
            已归档主线
          </button>
          <ResearchUpdate />
          <button className="rd-nav" onClick={() => patch({ native: true, visible: false })}>
            <Blocks />
            原生工作区
            <ListFilter className="ml-auto" />
          </button>
        </div>
      </div>
    </div>
  )
}
