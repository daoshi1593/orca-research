import { recentLines } from './recent-lines'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { create } from 'zustand'
import { useMemo } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions as actions } from '@/store/actions'
import { chatPaneAddressTabId } from '../../../shared/agent-session/view/chat-pane-address'
import type { Worktree } from '../../../shared/worktree/types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'
import { cloudUuid } from '../../../shared/research-cloud'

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
  activeAt?: number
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
  cloudChat?: { treeId: string; updated: number; environment?: string }
}
export type CloudEntry = { id: string; title: string; updatedAt: number }
type Library = { cloud?: CloudEntry[]; lines: Record<string, Line[]>; links: Record<string, Link> }
type Page = 'home' | 'recent' | 'line' | 'waiting' | 'working' | 'cloud' | 'all' | 'archive'
type Panel = 'edit' | 'launch' | 'cloud' | CloudEntry
type State = {
  chatKey?: string
  cloudRuns: Record<string, string>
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
  cloudRuns: {},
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
    item = { ...item, activeAt: Date.now() }
    const list = d.lines[repo] ?? []
    d.lines[repo] = list.some((l) => l.id === item.id)
      ? list.map((l) => (l.id === item.id ? item : l))
      : [...list, item]
    return d
  })
}
function recordVisit(project: string, id: string) {
  if (!id || id === 'new') {
    return
  }
  save((data) => {
    const item = data.lines[project]?.find((l) => l.id === id)
    if (item && !item.archived) {
      item.activeAt = Date.now()
    }
    return data
  })
}
export function link(key: string, changes: Partial<Link>) {
  save((d) => {
    if (changes.uuid) {
      for (const [old, ref] of Object.entries(d.links)) {
        if (
          !ref.cloudChat &&
          old !== key &&
          ref.uuid === changes.uuid &&
          old.split('/')[0] === key.split('/')[0]
        ) {
          delete ref.uuid
        }
      }
    }
    d.links[key] = { ...d.links[key], ...changes, line: changes.line ?? d.links[key]?.line ?? '' }
    const item = d.lines[key.split('/')[0]]?.find((l) => l.id === d.links[key].line)
    if (item) {
      item.activeAt = Date.now()
    }
    return d
  })
}
export function go(page: Page, project = '', lineId = '', panel?: Panel) {
  if (page === 'line') {
    recordVisit(project, lineId)
  }
  actions.setActiveView('terminal')
  actions.setSidebarOpen(true)
  patch({
    page,
    project,
    lineId,
    panel,
    visible: true,
    native: false,
    query: '',
    chatKey: undefined
  })
}
export type Row = {
  project: Repo
  tree: Worktree
  tab?: Tab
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
  const cloudRuns = useDesk((x) => x.cloudRuns)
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
      const trees = worktrees[project.id] ?? []
      for (const [key, meta] of Object.entries(data.links)) {
        if (!key.startsWith(`${project.id}/cloud/`) || !meta.cloudChat) {
          continue
        }
        const tree =
          trees.find((t) => t.id === meta.cloudChat?.treeId) ?? trees.find((t) => t.isMainWorktree)
        if (!tree) {
          continue
        }
        rows.push({
          project,
          tree,
          key,
          meta,
          title: meta.name || '新云对话',
          provider: 'Codex Cloud · Chat',
          state: cloudRuns[key] ?? 'idle',
          prompt: '',
          timestamp: meta.cloudChat.updated
        })
      }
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
    const recent = recentLines(projects, rows, data.lines)
    return { projects, rows, worktrees, lines: data.lines, epoch, recent }
  }, [repos, worktrees, groups, data, states, epoch, cloudRuns])
}
export const waiting = (r: Row) => r.state === 'waiting' || r.state === 'blocked'
export function activate(tree: Worktree) {
  actions.setActiveView('terminal')
  actions.setActiveWorktree(tree.id, tree.hostId, { skipActivationSpawn: true })
  patch({
    visible: false,
    native: false,
    panel: undefined,
    project: tree.repoId,
    chatKey: undefined
  })
}
export function openRow(r: Row) {
  if (!r.tab) {
    showCloud(r.key, r.project.id, r.meta.line)
    return
  }
  recordVisit(r.project.id, r.meta.line)
  activate(r.tree)
  actions.activateTab(r.tab.id, { worktreeId: r.tree.id, recordFocus: true })
  patch({ lineId: r.meta.line })
}
export const uuid = cloudUuid
export function showCloud(key: string, project: string, lane: string) {
  go(lane ? 'line' : 'cloud', project, lane)
  patch({ chatKey: key })
}
