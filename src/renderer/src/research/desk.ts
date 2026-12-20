import { googleChats, googleConversation, type GoogleMode } from './google-chat'
import { recentLines } from './recent-lines'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { useMemo } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions as actions } from '@/store/actions'
import { chatPaneAddressTabId } from '../../../shared/agent-session/view/chat-pane-address'
import type { Worktree } from '../../../shared/worktree/types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'
import { cloudUuid } from '../../../shared/research-cloud'

import { go, useDesk, link, patch, recordVisit, type Link } from './desk-state'
export {
  go,
  useDesk,
  link,
  patch,
  changeLine,
  save,
  phases,
  line,
  type Link,
  type Line,
  type CloudEntry
} from './desk-state'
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
        const chat = meta.googleChat
        if (chat && key.startsWith(`${project.id}/google/`)) {
          const tree = trees.find((t) => t.id === chat.treeId)
          if (!tree || !Object.hasOwn(googleChats, chat.mode)) {
            continue
          }
          const tab = groups[tree.id]?.find(
            (t) => t.contentType === 'browser' && t.entityId === chat.workspace
          )
          if (tab || chat.url) {
            const provider = googleChats[chat.mode].title
            rows.push({
              project,
              tree,
              tab,
              key,
              meta,
              title: meta.name || tab?.label || chat.url?.split('/').pop() || provider,
              provider,
              state: 'idle',
              prompt: '',
              timestamp: tab?.lastFocusedAt ?? chat.updated
            })
          }
          continue
        }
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
          provider:
            meta.cloudChat.provider === 'antigravity'
              ? 'Antigravity · 云对话'
              : 'Codex Cloud · Chat',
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
export function openGoogle(
  tree: Worktree,
  lane: string,
  mode: GoogleMode,
  name: string,
  ref = '',
  existingKey?: string
) {
  const parsed = googleConversation(ref)
  if (
    (ref && parsed?.mode !== mode) ||
    tree.runtimeOwnerEnvironmentId ||
    (tree.hostId && tree.hostId !== 'local')
  ) {
    patch({ error: '请从本机仓库打开有效的 Google 对话链接。' })
    return
  }
  const provider = googleChats[mode]
  try {
    activate(tree)
    const browser = actions.createBrowserTab(tree.id, parsed?.url ?? provider.home, {
      activate: true,
      browserRuntimeEnvironmentId: null,
      focusAddressBar: false,
      title: provider.title
    })
    const key = existingKey ?? `${tree.repoId}/google/${createNonSecureContextUuid()}`
    link(key, {
      line: lane,
      cloud: true,
      name: name.trim() || undefined,
      googleChat: {
        mode,
        treeId: tree.id,
        workspace: browser.id,
        updated: Date.now(),
        url: parsed?.url
      }
    })
    patch({ lineId: lane })
  } catch {
    patch({ visible: true, error: '无法打开 Google 对话，请检查 Orca 浏览器设置。' })
  }
}
export function openRow(r: Row) {
  if (!r.tab && r.meta.googleChat) {
    const { mode, url } = r.meta.googleChat
    openGoogle(r.tree, r.meta.line, mode, r.meta.name ?? '', url, r.key)
    return
  }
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
