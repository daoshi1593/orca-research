import { launch, type Mode } from './launch'
import { useState } from 'react'
import {
  MessageSquare,
  Terminal,
  Orbit,
  MessagesSquare,
  History,
  CloudUpload,
  Cloud
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { link, openRow, useDesk, uuid } from './desk'
import type { useLibrary, Line, CloudEntry } from './desk'
type Library = ReturnType<typeof useLibrary>
type Project = Library['projects'][number]
const modes = [
  ['chat', MessageSquare, 'Codex 对话', 'Orca 原生聊天'],
  ['codex', Terminal, 'Codex CLI', '在终端中工作'],
  ['antigravity', Orbit, 'Antigravity', '使用已配置的 Gemini'],
  ['claude', MessagesSquare, 'Claude Code', '本机或远程 CLI'],
  ['gemini', Terminal, 'Gemini CLI', '命令行会话'],
  ['terminal', Terminal, '终端', '打开当前工作目录'],
  ['localResume', History, '本地历史', '恢复 Codex 会话'],
  ['cloud', CloudUpload, '新建云对话', 'Chat · 选择云环境后发送'],
  ['resume', Cloud, '云端历史', '终端 · 搜索和查看完整历史'],
  ['cloudTerminal', Terminal, '云端终端', 'CLI · 交互式选择环境']
] as const
export function Launcher({
  repo,
  lane,
  lib,
  close,
  preset,
  cloud
}: {
  repo: Project
  lane?: Line
  lib: Library
  close: () => void
  preset?: CloudEntry
  cloud: boolean
}) {
  const [repoId, setRepo] = useState(repo.id)
  const project = lib.projects.find((p) => p.id === repoId) ?? repo
  const lines = (lib.lines[project.id] ?? []).filter((l) => !l.archived)
  const [lineId, setLine] = useState(lane?.id ?? '')
  const current = lines.find((l) => l.id === lineId)
  const trees = lib.worktrees[project.id] ?? []
  const [treeId, setTree] = useState('')
  const tree =
    trees.find((w) => w.id === (treeId || current?.workspace)) ??
    trees.find((w) => w.isMainWorktree) ??
    trees[0]
  const [name, setName] = useState(preset?.title ?? '')
  const [id, setId] = useState(preset?.id ?? '')
  const cloudList = useDesk((s) => s.library.cloud)
  const remote = !!(
    tree?.runtimeOwnerEnvironmentId ||
    (tree?.hostId && tree.hostId !== 'local') ||
    project.connectionId ||
    (project.executionHostId && project.executionHostId !== 'local')
  )
  const start = (mode: Mode, ref = '') => {
    if (!tree) {
      return
    }
    const existing =
      ref &&
      lib.rows.find((r) => r.meta.cloudChat && r.meta.uuid === ref && r.project.id === project.id)
    if (existing) {
      close()
      link(existing.key, { ...existing.meta, line: lineId, name: name || existing.meta.name })
      openRow({ ...existing, meta: { ...existing.meta, line: lineId } })
      return
    }
    close()
    launch(tree, lineId, mode, ref, name)
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          close()
        }
      }}
    >
      <DialogContent className="rd max-h-[88vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{cloud ? 'Codex Cloud' : '新建会话'}</DialogTitle>
          <DialogDescription>
            会话归入所选主线。工作目录决定本地执行位置，云环境由 Codex 单独选择。
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="项目"
            value={project.id}
            onChange={(e) => {
              setRepo(e.target.value)
              setTree('')
              setLine('')
            }}
          >
            {lib.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
          <select
            aria-label="所属主线"
            value={lineId}
            onChange={(e) => {
              setLine(e.target.value)
              setTree('')
            }}
          >
            <option value="">未归类</option>
            {lines.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <select
          aria-label="工作目录"
          value={tree?.id ?? ''}
          onChange={(e) => setTree(e.target.value)}
        >
          {trees.map((t) => (
            <option key={t.id} value={t.id}>
              {t.isMainWorktree ? '主目录 · ' : ''}
              {t.path}
            </option>
          ))}
        </select>
        {!tree && <p className="text-destructive">没有可用的工作目录，请在原生工作区检查仓库。</p>}
        <Input
          placeholder="会话标题（可选）"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
        {!preset && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {modes
              .filter(([m]) => !cloud || m === 'cloud' || m === 'resume' || m === 'cloudTerminal')
              .map(([m, Icon, label, hint]) => (
                <button
                  key={m}
                  className="rd-action disabled:opacity-40"
                  disabled={
                    !tree || (remote && (m === 'cloud' || m === 'resume' || m === 'cloudTerminal'))
                  }
                  onClick={() => start(m)}
                >
                  <Icon />
                  <b className="font-medium">{label}</b>
                  <small>{hint}</small>
                </button>
              ))}
          </div>
        )}
        {remote ? (
          <small>云端入口需要本机仓库和已登录的 Codex CLI。</small>
        ) : (
          <div className="space-y-2 border-t pt-3">
            <div className="rd-caption">绑定云会话后，关闭标签也能从主线重新打开。</div>
            {!!cloudList?.length && (
              <select
                className="w-full"
                aria-label="选择云会话"
                value={id}
                onChange={(e) => {
                  const chosen = cloudList.find((x) => x.id === e.target.value)
                  setId(chosen?.id ?? '')
                  setName(chosen?.title ?? '')
                }}
              >
                <option value="">从本机导入的云历史中选择</option>
                {cloudList.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title || x.id}
                  </option>
                ))}
              </select>
            )}
            <div className="flex gap-2">
              <Input
                placeholder="云会话 UUID 或包含 UUID 的链接"
                value={id}
                onChange={(e) =>
                  setId(
                    e.target.value.trim().split(/[?#]/)[0].replace(/\/$/, '').split('/').pop() ?? ''
                  )
                }
              />
              <Button
                variant="outline"
                size="sm"
                disabled={!tree || !uuid.test(id)}
                onClick={() => start('resume', id)}
              >
                用 Chat 续聊
              </Button>
            </div>
            {id && !uuid.test(id) && <small>需要完整的会话 UUID。</small>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
