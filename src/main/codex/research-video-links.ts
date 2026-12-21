import type { WebContents } from 'electron'
import { cloudVideoPath, type CloudHistory } from '../../shared/research-cloud'

const grants = new WeakMap<WebContents, Set<string>>()
export function rememberVideos(owner: WebContents, page: Extract<CloudHistory, { ok: true }>) {
  const paths = grants.get(owner) ?? new Set<string>()
  for (const message of page.messages) {
    if (message.role !== 'assistant') continue
    for (const match of message.text.matchAll(
      /sandbox:\/workspace\/[^\s<>"?#]{1,2000}?\.(?:mp4|webm|m4v|mov)(?=[\s)>"']|$)/gi
    )) {
      const path = cloudVideoPath(match[0])
      if (path) paths.add(JSON.stringify([page.account, page.thread, path]))
      if (paths.size > 512) paths.delete(paths.values().next().value!)
    }
  }
  grants.set(owner, paths)
}
export function grantedVideo(owner: WebContents, account: string, thread: string, path: string) {
  return grants.get(owner)?.has(JSON.stringify([account, thread, path]))
}
