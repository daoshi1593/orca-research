import type { Line, Row } from './desk'
export function recentLines(
  projects: Row['project'][],
  rows: Row[],
  lines: Record<string, Line[]>
) {
  const activity = new Map<string, { at: number; count: number }>()
  for (const row of rows) {
    if (!row.meta.line) {
      continue
    }
    const id = `${row.project.id}/${row.meta.line}`
    const previous = activity.get(id)
    activity.set(id, {
      at: Math.max(previous?.at ?? 0, row.timestamp || 0, row.tab?.lastFocusedAt ?? 0),
      count: (previous?.count ?? 0) + 1
    })
  }
  return projects
    .flatMap((project) => {
      const siblings = (lines[project.id] ?? []).filter((l) => !l.archived)
      return siblings.map((line) => {
        const event = activity.get(`${project.id}/${line.id}`)
        return {
          project,
          line,
          siblings,
          count: event?.count ?? 0,
          at: Math.max(line.activeAt ?? 0, event?.at ?? 0)
        }
      })
    })
    .filter((l) => l.at > 0 && l.at <= 8640000000000000)
    .sort((a, b) => b.at - a.at)
}
