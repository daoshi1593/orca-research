import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { go, line, changeLine, type Line, type useLibrary } from './desk'
type Library = ReturnType<typeof useLibrary>
type Project = Library['projects'][number]
export function LineEditor({
  project,
  item,
  lib,
  cancel
}: {
  project: Project
  item?: Line
  lib: Library
  cancel: () => void
}) {
  const [draft, set] = useState(() => item ?? line(''))
  const name = draft.name.trim()
  const duplicate = lib.lines[project.id]?.some(
    (l) => l.id !== draft.id && l.name.toLowerCase() === name.toLowerCase()
  )
  return (
    <form
      className="mx-auto mt-8 max-w-xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name || duplicate) {
          return
        }
        changeLine(project.id, { ...draft, name })
        cancel()
        go('line', project.id, draft.id)
      }}
    >
      <div>
        <small>{project.displayName}</small>
        <h1>{item ? '编辑主线' : '新建主线'}</h1>
      </div>
      <label className="block space-y-2">
        <h2>主线名称</h2>
        <Input
          autoFocus
          value={draft.name}
          maxLength={80}
          placeholder="例如，基线复现与对照实验"
          onChange={(e) => set({ ...draft, name: e.target.value })}
        />
      </label>
      {duplicate && <p className="text-destructive">同一项目已有这条主线，请换个名称。</p>}
      <label className="block space-y-2">
        <h2>研究目标</h2>
        <textarea
          rows={4}
          value={draft.goal}
          placeholder="要回答什么问题？怎样判断已经完成？"
          onChange={(e) => set({ ...draft, goal: e.target.value })}
        />
      </label>
      <label className="block space-y-2">
        <h2>默认工作目录</h2>
        <select
          className="w-full"
          value={draft.workspace ?? ''}
          onChange={(e) => set({ ...draft, workspace: e.target.value })}
        >
          <option value="">仓库主目录</option>
          {lib.worktrees[project.id]?.map((t) => (
            <option value={t.id} key={t.id}>
              {t.path}
            </option>
          ))}
        </select>
      </label>
      <small className="block">
        主线只组织会话。共用目录的 Agent 会看到相同文件，并行改代码时可分别指定工作目录。
      </small>
      <div className="rd-bar justify-end">
        <Button type="button" variant="ghost" onClick={cancel}>
          取消
        </Button>
        <Button disabled={!name || duplicate} type="submit">
          {item ? '保存' : '创建主线'}
        </Button>
      </div>
    </form>
  )
}
