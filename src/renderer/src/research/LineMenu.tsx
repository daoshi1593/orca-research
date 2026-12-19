import type { ReactElement } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Cloud,
  FolderOpen,
  ListOrdered,
  Pencil,
  Plus,
  Waypoints
} from 'lucide-react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { go, phases, save, useDesk, type Line } from './desk'

type Props = {
  project: string
  line: Line | null
  siblings: Line[]
  recent?: boolean
  children: ReactElement
}

export function LineMenu({ project, line, siblings, children, recent }: Props) {
  if (!line) {
    return children
  }
  const { id, archived } = line
  const index = siblings.findIndex((l) => l.id === id)
  function update(changes: Partial<Pick<Line, 'phase' | 'archived'>>) {
    save((data) => {
      const current = data.lines[project]?.find((l) => l.id === id)
      if (current) {
        Object.assign(current, changes, { activeAt: Date.now() })
      }
      return data
    })
  }
  function move(direction: 'top' | 'up' | 'down') {
    save((data) => {
      const list = data.lines[project] ?? []
      const visible = list.filter((l) => !l.archived)
      const from = visible.findIndex((l) => l.id === id)
      const to = direction === 'top' ? 0 : from + (direction === 'up' ? -1 : 1)
      if (from === -1 || to < 0 || to >= visible.length || from === to) {
        return data
      }
      const [entry] = visible.splice(from, 1)
      visible.splice(to, 0, entry)
      let next = 0
      data.lines[project] = list.map((l) => (l.archived ? l : visible[next++]))
      return data
    })
  }
  function toggleArchive() {
    update({ archived: !archived })
    const state = useDesk.getState()
    if (
      state.visible &&
      state.page === 'line' &&
      state.project === project &&
      state.lineId === id &&
      !state.error
    ) {
      go('home', project)
    }
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        className="w-60"
        onCloseAutoFocus={(event) => {
          if (useDesk.getState().panel) {
            event.preventDefault()
          }
        }}
      >
        <ContextMenuLabel className="whitespace-normal wrap-anywhere">{line.name}</ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => go('line', project, id)}>
          <FolderOpen />
          打开主线
        </ContextMenuItem>
        {!archived && (
          <>
            <ContextMenuItem onSelect={() => go('line', project, id, 'launch')}>
              <Plus />
              新建会话
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => go('line', project, id, 'cloud')}>
              <Cloud />
              连接 Codex Cloud
            </ContextMenuItem>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => go('line', project, id, 'edit')}>
          <Pencil />
          重命名与编辑
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Waypoints />
            更改阶段
            <span className="ml-auto text-xs text-muted-foreground">{phases[line.phase]}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuRadioGroup
              value={String(line.phase)}
              onValueChange={(value) => update({ phase: Number(value) })}
            >
              {phases.map((name, i) => (
                <ContextMenuRadioItem key={name} value={String(i)}>
                  {name}
                </ContextMenuRadioItem>
              ))}
            </ContextMenuRadioGroup>
          </ContextMenuSubContent>
        </ContextMenuSub>
        {!recent && !archived && siblings.length > 1 && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <ListOrdered />
              调整顺序
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuItem disabled={index <= 0} onSelect={() => move('top')}>
                <ArrowUpToLine />
                移至顶部
              </ContextMenuItem>
              <ContextMenuItem disabled={index <= 0} onSelect={() => move('up')}>
                <ArrowUp />
                上移
              </ContextMenuItem>
              <ContextMenuItem
                disabled={index === siblings.length - 1}
                onSelect={() => move('down')}
              >
                <ArrowDown />
                下移
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={toggleArchive}>
          {archived ? <ArchiveRestore /> : <Archive />}
          {archived ? '恢复主线' : '归档主线'}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
