import { create } from 'zustand'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import type { GoogleChat } from './google-chat'
import { appStoreActions as actions } from '@/store/actions'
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
  googleChat?: GoogleChat
  cloudChat?: {
    treeId: string
    updated: number
    environment?: string
    provider?: 'antigravity'
    model?: string
    effort?: string
    speed?: 'fast' | 'standard'
    account?: string
  }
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
export function recordVisit(project: string, id: string) {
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
    if (changes.uuid && !(changes.cloudChat ?? d.links[key]?.cloudChat)?.provider) {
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
