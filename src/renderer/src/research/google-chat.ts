export const googleChats = {
  geminiWeb: { title: 'Gemini 云对话', home: 'https://gemini.google.com/app' },
  geminiRemote: { title: 'Antigravity 云项目', home: 'https://antigravity.google.com/remote' }
} as const
export type GoogleMode = keyof typeof googleChats
export type GoogleChat = {
  mode: GoogleMode
  treeId: string
  workspace: string
  updated: number
  url?: string
}

export function googleConversation(input: string) {
  try {
    const url = new URL(input)
    if (url.username || url.password || url.pathname.length > 512) {
      return
    }
    const path = url.pathname.replace(/\/$/, '')
    const mode =
      url.origin === 'https://gemini.google.com' &&
      /^\/(?:u\/\d+\/)?app\/[a-zA-Z0-9_-]+$/.test(path)
        ? 'geminiWeb'
        : url.origin === 'https://antigravity.google.com' &&
            /^\/(?:u\/\d+\/)?remote(?:\/[a-zA-Z0-9_-]+)+$/.test(path)
          ? 'geminiRemote'
          : undefined
    if (mode) {
      return { mode, url: url.origin + path } as const
    }
    return undefined
  } catch {
    return undefined
  }
}
