import { ChevronRight, History, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { go, patch, phases, useDesk, type useLibrary } from './desk'
import { LineMenu } from './LineMenu'

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

export function RecentLines({ lib }: { lib: ReturnType<typeof useLibrary> }) {
  const query = useDesk((s) => s.query)
  const q = query.trim().toLowerCase()
  const matches = lib.recent.filter(({ project, line }) =>
    [project.displayName, line.name, line.goal].some((v) => v?.toLowerCase().includes(q))
  )
  if (!lib.recent.length) {
    return (
      <div className="rd-card mt-6 items-start gap-3">
        <History className="size-5 text-muted-foreground" />
        <h2>还没有活跃主线</h2>
        <p className="text-muted-foreground">
          打开或编辑一条主线，或在主线中开始会话，就会显示在这里。
        </p>
        <button className="font-medium hover:underline" onClick={() => go('home')}>
          查看项目总览
        </button>
      </div>
    )
  }
  return (
    <>
      <div className="rd-bar mt-5 mb-3">
        <small className="mr-auto">按最近活动排序 · {matches.length} 条主线</small>
        <label className="relative flex items-center">
          <Search className="absolute left-2 size-3.5 text-muted-foreground" />
          <Input
            className="h-8 w-56 pl-7"
            aria-label="搜索最近活跃主线"
            placeholder="搜索项目、主线或目标"
            value={query}
            onChange={(e) => patch({ query: e.target.value })}
          />
        </label>
      </div>
      <div className="divide-y divide-border rounded-lg border border-border">
        {matches.map(({ project, line, at, count, siblings }) => {
          const next = line.tasks.find((t) => !t.done)?.title || line.goal
          return (
            <LineMenu
              key={`${project.id}/${line.id}`}
              project={project.id}
              line={line}
              siblings={siblings}
              recent
            >
              <button
                className="rd-recent flex w-full items-center gap-3 px-4 py-3 text-left"
                onClick={() => go('line', project.id, line.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="max-w-full truncate font-medium">{project.displayName}</span>
                    <span>{phases[line.phase]}</span>
                    <span>{count} 会话</span>
                    <time className="ml-auto tabular-nums" dateTime={new Date(at).toISOString()}>
                      {dateTime.format(at)}
                    </time>
                  </span>
                  <span className="mt-1 block font-semibold wrap-anywhere">{line.name}</span>
                  {next && (
                    <span className="mt-1 block truncate text-sm text-muted-foreground">
                      {next}
                    </span>
                  )}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </LineMenu>
          )
        })}
        {!matches.length && <p className="p-4 text-muted-foreground">没有匹配的主线</p>}
      </div>
    </>
  )
}
