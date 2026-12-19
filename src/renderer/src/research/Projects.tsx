import { LineMenu } from './LineMenu'
import { ArrowRight, ArrowUpRight, ChevronRight, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { go, waiting, phases, useDesk, type useLibrary } from './desk'
export function Projects({ lib }: { lib: ReturnType<typeof useLibrary> }) {
  const { projects, lines, rows } = lib
  const { project, page } = useDesk()
  const home = page === 'home'
  const archive = page === 'archive'
  return (
    <>
      {home && !project && (
        <div className="rd-bar my-5">
          {(
            [
              ['waiting', '待我处理', rows.filter(waiting).length],
              ['working', '进行中', rows.filter((r) => r.state === 'working').length],
              ['all', '全部会话', rows.length]
            ] as const
          ).map(([id, label, count]) => (
            <button className="rd-card flex-1 gap-2" key={id} onClick={() => go(id)}>
              <span className="rd-bar justify-between text-muted-foreground">
                {label}
                <ArrowUpRight className="size-4" />
              </span>
              <strong className="text-2xl font-semibold">{count}</strong>
            </button>
          ))}
        </div>
      )}
      {(home || archive) &&
        projects
          .filter((p) => !project || p.id === project)
          .map((p) => {
            const lanes = (lines[p.id] ?? []).filter((l) => !!l.archived === archive)
            if (archive && !lanes.length) {
              return null
            }
            return (
              <div key={p.id} className="my-6">
                <div className="rd-bar mb-3">
                  <button
                    className="flex items-center gap-1 font-semibold"
                    onClick={() => go('home', p.id)}
                  >
                    {project ? '研究主线' : p.displayName}
                    <ChevronRight className="size-4" />
                  </button>
                  <small>{lanes.length} 条主线</small>
                  {!archive && !project && (
                    <Button
                      className="ml-auto"
                      variant="ghost"
                      size="xs"
                      onClick={() => go('line', p.id, 'new')}
                    >
                      <Plus />
                      新建主线
                    </Button>
                  )}
                </div>
                <div className="rd-grid">
                  {lanes.map((l) => {
                    const sessions = rows.filter(
                      (r) => r.project.id === p.id && r.meta.line === l.id
                    )
                    const count = sessions.filter(waiting).length
                    return (
                      <LineMenu key={l.id} project={p.id} line={l} siblings={lanes}>
                        <button
                          className="rd-card gap-3"
                          title={l.name}
                          onClick={() => go('line', p.id, l.id)}
                        >
                          <div className="rd-bar">
                            <h2 className="mr-auto truncate">{l.name}</h2>
                            <small>{phases[l.phase]}</small>
                          </div>
                          <p className="line-clamp-2 min-h-10 text-sm wrap-anywhere text-muted-foreground">
                            {l.tasks.find((t) => !t.done)?.title ||
                              l.goal ||
                              '填写研究目标，记录下一步'}
                          </p>
                          <div className="rd-bar mt-auto">
                            <small>{sessions.length} 会话</small>
                            {count > 0 && (
                              <span className="text-xs text-destructive">{count} 待处理</span>
                            )}
                            <ArrowRight className="ml-auto size-4" />
                          </div>
                        </button>
                      </LineMenu>
                    )
                  })}
                  {!lanes.length && !archive && (
                    <button
                      className="rd-card items-center gap-2 border-dashed py-6 text-muted-foreground"
                      onClick={() => go('line', p.id, 'new')}
                    >
                      <Plus className="size-5" />
                      为项目创建第一条主线
                    </button>
                  )}
                </div>
              </div>
            )
          })}
      {archive &&
        !Object.values(lines)
          .flat()
          .some((l) => l.archived) && (
          <p className="mt-6 text-muted-foreground">还没有归档的主线。</p>
        )}
    </>
  )
}
