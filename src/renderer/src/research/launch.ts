import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { appStoreActions as actions } from '@/store/actions'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import type { Worktree } from '../../../shared/worktree/types'
import { activate, link, patch, useDesk, uuid, showCloud } from './desk'
export type Mode =
  | 'codex'
  | 'antigravity'
  | 'claude'
  | 'gemini'
  | 'chat'
  | 'cloud'
  | 'cloudTerminal'
  | 'resume'
  | 'terminal'
  | 'localResume'
export function launch(tree: Worktree, lane: string, mode: Mode, id = '', name = '') {
  const cloud = mode === 'resume' || mode === 'cloud' || mode === 'cloudTerminal'
  if (id && (!uuid.test(id) || mode !== 'resume')) {
    return
  }
  const remote = tree.runtimeOwnerEnvironmentId || (tree.hostId && tree.hostId !== 'local')
  if (cloud && remote) {
    patch({ error: '请从本机仓库连接 Codex Cloud。' })
    return
  }
  if (mode === 'cloud' || (mode === 'resume' && id)) {
    const prior =
      id &&
      Object.entries(useDesk.getState().library.links).find(
        ([k, v]) => k.startsWith(`${tree.repoId}/cloud/`) && v.uuid === id
      )
    const key = prior ? prior[0] : `${tree.repoId}/cloud/${createNonSecureContextUuid()}`
    if (!prior) {
      link(key, {
        line: lane,
        cloud: true,
        name: name || undefined,
        uuid: id || undefined,
        cloudChat: { treeId: tree.id, updated: Date.now() }
      })
    }
    if (useDesk.getState().library.links[key]) {
      showCloud(key, tree.repoId, lane)
    }
    return
  }
  const exe = navigator.userAgent.includes('Windows') && !remote ? 'codex.exe' : 'codex'
  const label = mode === 'resume' ? '云端历史' : mode === 'cloudTerminal' ? '新云会话' : '本地历史'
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
            (mode === 'cloudTerminal'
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
