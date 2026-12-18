import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { changeLine, type Line } from './desk'
export function Progress({ item, repo }: { item: Line; repo: string }) {
  const [task, setTask] = useState('')
  const change = (p: Partial<Line>) => changeLine(repo, { ...item, ...p })
  return (
    <div className="mt-4 space-y-4">
      {item.goal && (
        <p className="max-w-3xl whitespace-pre-wrap wrap-anywhere leading-relaxed text-muted-foreground">
          {item.goal}
        </p>
      )}
      <div className="rd-grid">
        <div className="rd-card gap-3">
          <div className="rd-bar">
            <h2>下一步</h2>
            <small className="ml-auto">
              {item.tasks.filter((t) => t.done).length} / {item.tasks.length}
            </small>
          </div>
          {item.tasks.map((t) => (
            <div key={t.id} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2 wrap-anywhere">
                <input
                  type="checkbox"
                  checked={t.done}
                  onChange={() =>
                    change({
                      tasks: item.tasks.map((x) => (x.id === t.id ? { ...t, done: !t.done } : x))
                    })
                  }
                />
                <span className={t.done ? 'text-muted-foreground line-through' : ''}>
                  {t.title}
                </span>
              </label>
              <button
                className="rd-icon"
                title="移除事项"
                onClick={() => change({ tasks: item.tasks.filter((x) => x.id !== t.id) })}
              >
                <X />
              </button>
            </div>
          ))}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (task.trim()) {
                change({
                  tasks: [
                    ...item.tasks,
                    { id: createNonSecureContextUuid(), title: task.trim(), done: false }
                  ]
                })
                setTask('')
              }
            }}
          >
            <Input
              value={task}
              maxLength={220}
              placeholder="添加下一步，回车保存"
              onChange={(e) => setTask(e.target.value)}
            />
            <Button size="sm" variant="outline" disabled={!task.trim()}>
              <Plus />
            </Button>
          </form>
        </div>
        <label className="rd-card gap-3">
          <h2>
            研究记录 <small className="float-right font-normal">本机自动保存</small>
          </h2>
          <textarea
            className="flex-1"
            rows={3}
            value={item.notes}
            placeholder="关键结论、实验路径、未解决的问题…"
            onChange={(e) => change({ notes: e.target.value })}
          />
        </label>
      </div>
    </div>
  )
}
