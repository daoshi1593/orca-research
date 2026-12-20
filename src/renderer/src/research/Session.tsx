import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Check, X, ArrowUpRight, Pencil, Pin } from 'lucide-react'
import { save, link, openRow, waiting, type Row, type useLibrary } from './desk'
import { Status } from './ResearchSidebar'
type Library = ReturnType<typeof useLibrary>
export function Session({ row: r, lib }: { row: Row; lib: Library }) {
  const [edit, set] = useState(false)
  const [title, rename] = useState('')
  const lanes = lib.lines[r.project.id] ?? []
  const lane = lanes.find((l) => l.id === r.meta.line)
  const update = (p: Partial<Row['meta']>) => link(r.key, { ...r.meta, ...p })
  return (
    <div className="rd-row">
      {edit ? (
        <form
          className="flex min-w-0 flex-1 items-center"
          onSubmit={(e) => {
            e.preventDefault()
            update({ name: title.trim() })
            set(false)
          }}
        >
          <Input
            autoFocus
            value={title}
            onChange={(e) => rename(e.target.value)}
            maxLength={100}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                set(false)
              }
            }}
          />
          <Button variant="ghost" size="xs">
            <Check />
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => set(false)}>
            <X />
          </Button>
        </form>
      ) : (
        <button
          className="rd-hover flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 text-left"
          title={r.tree.path}
          onClick={() => openRow(r)}
        >
          <Status row={r} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{r.title || r.provider}</span>
            <small className="mt-1 block truncate">
              {r.provider} · {r.project.displayName} ·{' '}
              {waiting(r)
                ? '待处理'
                : r.state === 'working'
                  ? '进行中'
                  : r.state === 'done'
                    ? '本轮结束'
                    : '暂无状态'}
              {r.prompt ? ` · ${r.prompt}` : ''}
            </small>
          </span>
          <ArrowUpRight className="size-4 text-muted-foreground" />
        </button>
      )}
      <select
        aria-label="移至主线"
        value={lane?.id ?? ''}
        onChange={(e) => update({ line: e.target.value })}
      >
        <option value="">未归类</option>
        {lanes
          .filter((l) => !l.archived || l.id === lane?.id)
          .map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
      </select>
      {r.meta.googleChat && (
        <button
          className="rd-icon"
          title="仅移除本地绑定"
          aria-label="仅移除本地绑定"
          onClick={() =>
            save((data) => {
              delete data.links[r.key]
              return data
            })
          }
        >
          <X />
        </button>
      )}
      <button
        className="rd-icon"
        title="重命名会话"
        onClick={() => {
          rename(r.title)
          set(!edit)
        }}
      >
        <Pencil />
      </button>
      <button
        className="rd-icon"
        title={r.meta.pin ? '取消置顶' : '置顶'}
        onClick={() => update({ pin: !r.meta.pin })}
      >
        <Pin fill={r.meta.pin ? 'currentColor' : 'none'} />
      </button>
    </div>
  )
}
