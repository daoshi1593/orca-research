import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { create } from 'zustand'
import { useMemo } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions as actions } from '@/store/actions'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { chatPaneAddressTabId } from '../../../shared/agent-session/view/chat-pane-address'
import type { Worktree } from '../../../shared/worktree/types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'

export const phases = ['准备', '推进中', '等待', '已完成']
export type Line = {
  id: string
  name: string
  goal: string
  phase: number
  tasks: { id: string; title: string; done: boolean }[]
  notes: string
  workspace?: string
  archived?: boolean
}
export function line(name: string): Line {
  return { id: createNonSecureContextUuid(), name, goal: '', phase: 0, tasks: [], notes: '' }
}
export type Link = {
  line: string
  name?: string
  cloud?: boolean
  uuid?: string
  provider?: string
  pin?: boolean
}
export type CloudEntry = { id: string; title: string; updatedAt: number }
type Library = { cloud?: CloudEntry[]; lines: Record<string, Line[]>; links: Record<string, Link> }
type Page = 'home' | 'line' | 'waiting' | 'working' | 'cloud' | 'all' | 'archive'
type Panel = 'edit' | 'launch' | 'cloud' | CloudEntry
type State = {
  panel?: Panel
  library: Library
  page: Page
  project: string
  lineId: string
  query: string
  visible: boolean
  native: boolean
  error: string
}
const key = 'orca.research.desk.v1'
const empty = (): Library => ({ lines: {}, links: {} })
function load(): Pick<State, 'library' | 'error'> {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null') ?? empty()
    if (!data.lines || !data.links || !Object.values(data.lines).every(Array.isArray)) {
      throw new Error('Invalid research library')
    }
    return { library: data, error: '' }
  } catch {
    return { library: empty(), error: '无法读取研究数据，已暂停写入。请保留资料目录。' }
  }
}
const initial = load()
export const useDesk = create<State>(() => ({
  ...initial,
  page: 'home',
  project: '',
  lineId: '',
  visible: true,
  native: false,
  query: ''
}))
export const patch = useDesk.setState
export function save(update: (data: Library) => Library) {
  if (initial.error) {
    return
  }
  try {
    const previous = localStorage.getItem(key)
    const next = update(previous ? JSON.parse(previous) : empty())
    localStorage.setItem(key, JSON.stringify(next))
    patch({ library: next, error: '' })
  } catch {
    patch({ error: '本地保存失败，请检查资料目录与可用空间。' })
  }
}
window.addEventListener('storage', (e) => {
  if (e.key === key) {
    patch(load())
  }
})
export function changeLine(repo: string, item: Line) {
  save((d) => {
    const list = d.lines[repo] ?? []
    d.lines[repo] = list.some((l) => l.id === item.id)
      ? list.map((l) => (l.id === item.id ? item : l))
      : [...list, item]
    return d
  })
}
export function link(key: string, changes: Partial<Link>) {
  save((d) => {
    if (changes.uuid) {
      for (const [old, ref] of Object.entries(d.links)) {
        if (old !== key && ref.uuid === changes.uuid && old.split('/')[0] === key.split('/')[0]) {
          delete ref.uuid
        }
      }
    }
    d.links[key] = { ...d.links[key], ...changes, line: changes.line ?? d.links[key]?.line ?? '' }
    return d
  })
}
export function go(page: Page, project = '', lineId = '', panel?: Panel) {
  actions.setActiveView('terminal')
  actions.setSidebarOpen(true)
  patch({ page, project, lineId, panel, visible: true, native: false, query: '' })
}
export type Row = {
  project: Repo
  tree: Worktree
  tab: Tab
  key: string
  meta: Link
  title: string
  state: string
  timestamp: number
  provider: string
  prompt: string
}
export function useLibrary() {
  const data = useDesk((x) => x.library)
  const repos = useAppStoreKey('repos')
  const worktrees = useAppStoreKey('worktreesByRepo')
  const groups = useAppStoreKey('unifiedTabsByWorktree')
  const states = useAppStoreKey('agentStatusByPaneKey')
  const epoch = useAppStoreKey('agentStatusEpoch')
  return useMemo(() => {
    const projects = repos.filter((p) => !p.hiddenAt && p.kind !== 'folder')
    const rows: Row[] = []
    const byTab = new Map<string, AgentStatusEntry>()
    for (const [pane, entry] of states) {
      const tab = pane.slice(0, pane.lastIndexOf(':'))
      if ((byTab.get(tab)?.updatedAt ?? 0) <= entry.updatedAt) {
        byTab.set(tab, entry)
      }
    }
    for (const project of projects) {
      for (const tree of worktrees[project.id] ?? []) {
        for (const tab of groups[tree.id] ?? []) {
          if (tab.executionHostId && tree.hostId && tab.executionHostId !== tree.hostId) {
            continue
          }
          if (tab.contentType !== 'terminal' && tab.contentType !== 'agent-session') {
            continue
          }
          const chat = tab.contentType === 'agent-session'
          const status =
            byTab.get(chat ? chatPaneAddressTabId(tab.entityId) : tab.id) ?? byTab.get(tab.id)
          const key = `${project.id}/${tab.id}`
          const meta = data.links[key] ??
            data.links[`${project.id}/chat/${tab.entityId}`] ?? { line: '' }
          const title =
            meta.name || tab.customLabel || tab.generatedLabel || tab.quickCommandLabel || tab.label
          const provider = meta.cloud
            ? 'Codex Cloud'
            : meta.provider ||
              tab.agentSessionAgent ||
              status?.agentType ||
              (chat ? 'Chat' : '终端')
          rows.push({
            project,
            tree,
            tab,
            key,
            meta,
            title,
            provider,
            state: status?.state ?? 'idle',
            prompt: status?.prompt ?? '',
            timestamp: status?.updatedAt ?? tab.lastFocusedAt ?? tab.createdAt
          })
        }
      }
    }
    rows.sort((a, b) => Number(!!b.meta.pin) - Number(!!a.meta.pin) || b.timestamp - a.timestamp)
    return { projects, rows, worktrees, lines: data.lines, epoch }
  }, [repos, worktrees, groups, data, states, epoch])
}
export const waiting = (r: Row) => r.state === 'waiting' || r.state === 'blocked'
function activate(tree: Worktree) {
  actions.setActiveView('terminal')
  actions.setActiveWorktree(tree.id, tree.hostId, { skipActivationSpawn: true })
  patch({ visible: false, native: false, panel: undefined, project: tree.repoId })
}
export function openRow(r: Row) {
  activate(r.tree)
  actions.activateTab(r.tab.id, { worktreeId: r.tree.id, recordFocus: true })
  patch({ lineId: r.meta.line })
}
export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export type Mode =
  | 'codex'
  | 'antigravity'
  | 'claude'
  | 'gemini'
  | 'chat'
  | 'cloud'
  | 'resume'
  | 'terminal'
  | 'localResume'
export function launch(tree: Worktree, lane: string, mode: Mode, id = '', name = '') {
  const cloud = mode === 'resume' || mode === 'cloud'
  if (id && (!uuid.test(id) || mode !== 'resume')) {
    return
  }
  const remote = tree.runtimeOwnerEnvironmentId || (tree.hostId && tree.hostId !== 'local')
  if (cloud && remote) {
    patch({ error: '请从本机仓库连接 Codex Cloud。' })
    return
  }
  const exe = navigator.userAgent.includes('Windows') && !remote ? 'codex.exe' : 'codex'
  const label = mode === 'resume' ? '云端历史' : mode === 'cloud' ? '新云会话' : '本地历史'
  try {
    activate(tree)
    patch({ lineId: lane, error: '' })
    const remember = (tab: string, provider: string) =>
      link(`${tree.repoId}/${tab}`, {
        line: lane,
        provider,
        cloud,
        uuid: id || undefined,
        name: name.trim() || undefined
      })
    if (cloud || mode === 'terminal' || mode === 'localResume') {
      const command =
        mode === 'terminal'
          ? ''
          : exe +
            (mode === 'cloud'
              ? ' --cloud'
              : mode === 'resume'
                ? ` resume --cloud${id ? ` ${id}` : ''}`
                : ' resume')
      const tab = actions.createTab(
        tree.id,
        undefined,
        undefined,
        command ? { quickCommandLabel: label, pendingStartup: { command } } : undefined
      )
      actions.setActiveTabType('terminal', tree.id)
      remember(tab.id, cloud ? 'Codex Cloud' : mode === 'terminal' ? '终端' : 'Codex')
      return
    }
    const agent = mode === 'chat' ? 'codex' : mode
    const result = launchAgentInNewTabWithOutcome({
      agent,
      worktreeId: tree.id,
      workspaceExecutionHostId: tree.hostId,
      requestId: createNonSecureContextUuid(),
      requestedSurface: mode === 'chat' ? 'chat' : 'terminal'
    })
    if (!result || 'refused' in result) {
      throw new Error('启动未完成，请检查 Orca 的 Agent 与账号设置。')
    }
    if (result.surface.kind !== 'host-published') {
      remember(result.surface.tabId, agent)
    }
    void result.structuredSettlement?.then((outcome) => {
      if (outcome.kind === 'structured') {
        remember(`chat/${outcome.sessionId}`, agent)
      }
    })
  } catch (e) {
    patch({ visible: true, error: e instanceof Error ? e.message : '会话启动失败' })
  }
}
