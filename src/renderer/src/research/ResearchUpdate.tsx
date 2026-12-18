import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'

export function ResearchUpdate() {
  const [state, setState] = useState({ busy: false, message: '' })
  const [starting, setStarting] = useState(false)
  useEffect(() => {
    if (starting) {
      return
    }
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const next = await window.api.updater.researchState()
        if (!active) {
          return
        }
        setState(next)
        timer = setTimeout(() => void refresh(), next.busy ? 2500 : 15000)
      } catch {
        if (active) {
          setState({ busy: false, message: '无法读取进度，请查看更新日志' })
        }
      }
    }
    timer = setTimeout(() => void refresh(), 500)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [starting])
  async function start() {
    setStarting(true)
    try {
      setState(await window.api.updater.researchStart())
    } catch {
      setState({ busy: false, message: '启动失败，请使用桌面更新快捷方式' })
    } finally {
      setStarting(false)
    }
  }
  const busy = starting || state.busy
  return (
    <>
      <button
        className="rd-nav"
        data-research-update=""
        disabled={busy}
        onClick={() => void start()}
        title="检查 Orca 稳定版，由本机 Codex 合并修改并验证。下次启动生效。"
      >
        <RefreshCw className={busy ? 'animate-spin' : undefined} />
        {busy ? '更新中…' : '用 Codex 更新'}
      </button>
      {state.message && (
        <div role="status" className="px-2 pb-1 text-xs text-muted-foreground break-words">
          {state.message}
        </div>
      )}
    </>
  )
}
