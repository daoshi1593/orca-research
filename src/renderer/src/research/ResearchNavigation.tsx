import { useId, useState } from 'react'
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Cloud,
  History,
  Inbox,
  Layers,
  MessagesSquare,
  Orbit
} from 'lucide-react'
import { go, useDesk, waiting, type useLibrary } from './desk'

function useDisclosure(key: string, initial: boolean) {
  const [open, setOpen] = useState(() => {
    try {
      const value = localStorage.getItem(key)
      return value === null ? initial : value === 'true'
    } catch {
      return initial
    }
  })
  function toggle() {
    setOpen(!open)
    try {
      localStorage.setItem(key, String(!open))
    } catch {
      /* Keep the in-memory preference. */
    }
  }
  return [open, toggle] as const
}

export function ResearchNavigation({ lib }: { lib: ReturnType<typeof useLibrary> }) {
  const { projects, rows, recent } = lib
  const { page, visible, project, chatKey } = useDesk()
  const [open, toggle] = useDisclosure('orca.research.nav.open', true)
  const [sessions, toggleSessions] = useDisclosure('orca.research.sessions.open', false)
  const navId = useId()
  const sessionsId = useId()
  const main = [
    ['home', Layers, '项目总览', projects.length],
    ['recent', History, '最近活跃主线', recent.length]
  ] as const
  const pending = rows.filter(waiting).length
  const extra = [
    ['waiting', Inbox, '待我处理', pending],
    ['working', Activity, '进行中', rows.filter((r) => r.state === 'working').length],
    ['all', MessagesSquare, '全部会话', rows.length],
    ['cloud', Cloud, 'Codex Cloud', rows.filter((r) => r.meta.cloud).length]
  ] as const
  const selected = visible && !project && !chatKey ? page : undefined
  const current = extra.find(([id]) => id === selected)
  function navigationItem(
    [id, Icon, title, count]: (typeof main)[number] | (typeof extra)[number],
    compact = false
  ) {
    return (
      <button
        key={id}
        className={compact ? 'rd-nav rd-compact' : 'rd-nav'}
        data-active={selected === id}
        aria-current={selected === id ? 'page' : undefined}
        aria-label={title}
        title={compact ? title : undefined}
        onClick={() => go(id)}
      >
        <Icon />
        {!compact && (
          <>
            {title}
            <span className="rd-count">{count}</span>
          </>
        )}
      </button>
    )
  }
  return (
    <nav aria-label="研究导航" className="shrink-0 border-b border-border pt-2 pb-1.5">
      <div className="flex items-center gap-0.5">
        <button
          className="rd-nav min-w-0 flex-1"
          aria-controls={navId}
          aria-expanded={open}
          aria-label={open ? '收起研究导航' : '展开研究导航'}
          title={open ? '收起研究导航' : '展开研究导航'}
          onClick={toggle}
        >
          <Orbit className="text-foreground" />
          <span className="truncate font-semibold">
            Orca <span className="font-normal text-muted-foreground">Research</span>
          </span>
          {open ? (
            <ChevronDown className="ml-auto text-muted-foreground" />
          ) : (
            <ChevronRight className="ml-auto text-muted-foreground" />
          )}
        </button>
        {!open && main.map((item) => navigationItem(item, true))}
      </div>
      <div id={navId} hidden={!open} className="mt-1 space-y-0.5">
        {open && main.map((item) => navigationItem(item))}
        <button
          className="rd-nav text-muted-foreground"
          aria-expanded={sessions}
          aria-controls={sessionsId}
          aria-label="会话导航"
          onClick={toggleSessions}
          data-active={!sessions && !!current}
        >
          <MessagesSquare />
          会话
          <span className="rd-count">
            {!sessions && current ? current[2] : pending ? `${pending} 待处理` : null}
          </span>
          {sessions ? <ChevronDown /> : <ChevronRight />}
        </button>
        <div
          hidden={!sessions}
          id={sessionsId}
          className="ml-4 space-y-0.5 border-l border-border pl-1"
        >
          {extra.map((item) => navigationItem(item))}
        </div>
      </div>
    </nav>
  )
}
