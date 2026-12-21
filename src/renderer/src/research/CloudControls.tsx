import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cloudVideoPath, type CloudModel, type CloudSpeed } from '../../../shared/research-cloud'

const labels: Record<string, string> = {
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '超高',
  max: '最大',
  ultra: '极高'
}
export function CloudModelPicker({
  agy,
  model,
  effort,
  speed,
  disabled,
  change
}: {
  agy: boolean
  model?: string
  effort?: string
  speed?: CloudSpeed
  disabled: boolean
  change: (model?: string, effort?: string, speed?: CloudSpeed) => void
}) {
  const [models, setModels] = useState<CloudModel[]>()
  const [revision, retry] = useState(0)
  useEffect(() => {
    let live = true
    setModels(undefined)
    window.api.updater.researchCloud
      ?.models(agy ? 'antigravity' : 'codex')
      .then((items) => {
        if (live) {
          setModels(items)
        }
      })
      .catch(() => {
        if (live) {
          setModels([])
        }
      })
    return () => {
      live = false
    }
  }, [agy, revision])
  const selected = models?.find((x) => x.id === model)
  const speedModel = model ? selected : models?.find((x) => x.isDefault)
  return (
    <>
      <select
        aria-label="模型"
        title="模型"
        className="max-w-44"
        disabled={disabled || !models}
        value={model ?? ''}
        onChange={(e) => {
          const item = models?.find((x) => x.id === e.target.value)
          change(
            item?.id,
            item?.defaultEffort,
            speed === 'fast' && !item?.fast ? 'standard' : speed
          )
        }}
      >
        <option value="">{!models ? '正在读取模型…' : '默认模型'}</option>
        {model && !selected && (
          <option value={model} disabled>
            {model}
          </option>
        )}
        {models?.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
      <select
        aria-label="思考强度"
        title={selected ? '思考强度' : '先选择模型，再设置思考强度'}
        disabled={disabled || !selected?.efforts.length}
        value={effort ?? ''}
        onChange={(e) => {
          if (selected) {
            change(selected.id, e.target.value || undefined, speed)
          }
        }}
      >
        <option value="">思考强度 · 默认</option>
        {selected?.efforts.map((value) => (
          <option key={value} value={value}>
            思考 · {labels[value] ?? value} ({value})
          </option>
        ))}
      </select>
      {!agy && (
        <select
          aria-label="云端速度"
          title="快速模式可能消耗更多额度。标准模式会关闭快速模式。"
          disabled={disabled || !models}
          value={speed ?? ''}
          onChange={(e) => {
            const value = e.target.value
            if (value === 'fast' && speedModel?.fast) {
              change(speedModel.id, model ? effort : speedModel.defaultEffort, 'fast')
            } else {
              change(model, effort, value === 'standard' ? 'standard' : undefined)
            }
          }}
        >
          <option value="">速度 · 跟随云端</option>
          <option value="standard">标准</option>
          <option value="fast" disabled={!speedModel?.fast}>
            {speedModel?.fast ? (model ? '快速' : `快速 · ${speedModel.label}`) : '快速（不可用）'}
          </option>
        </select>
      )}
      {models && !models.length && (
        <Button variant="ghost" size="xs" onClick={() => retry(revision + 1)}>
          重试模型列表
        </Button>
      )}
    </>
  )
}

export function videoHref(href: string, cloud: boolean) {
  if (cloud && cloudVideoPath(href)) {
    return true
  }
  if (!href.startsWith('https://')) {
    return false
  }
  try {
    const url = new URL(href)
    return !url.username && !url.password && /\.(mp4|webm|m4v|mov)$/i.test(url.pathname)
  } catch {
    return false
  }
}

export function VideoPreview({
  href,
  thread,
  account,
  close
}: {
  href: string
  thread?: string
  account?: string
  close: () => void
}) {
  const [src, setSrc] = useState<string>()
  const [error, setError] = useState('')
  const [revision, retry] = useState(0)
  const path = cloudVideoPath(href)
  const title = (path || new URL(href).pathname).split('/').pop()
  useEffect(() => {
    let active = true
    let url = ''
    setError('')
    setSrc(undefined)
    async function load() {
      if (!path) {
        setSrc(href)
        return
      }
      const api = window.api.updater.researchCloud
      if (!thread || !account || !api) {
        throw new Error('请先刷新历史，再预览视频。')
      }
      const bytes = await api.video({ href, thread, account })
      if (!active) {
        return
      }
      url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], {
          type: /\.webm$/i.test(path) ? 'video/webm' : 'video/mp4'
        })
      )
      setSrc(url)
    }
    void load().catch((e) => {
      if (active) {
        setError(
          e instanceof Error
            ? e.message.replace(/^Error invoking remote method .*?: Error: /, '')
            : '视频加载失败'
        )
      }
    })
    return () => {
      active = false
      if (url) {
        URL.revokeObjectURL(url)
      }
    }
  }, [href, thread, account, path, revision])
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate">{title}</DialogTitle>
          <DialogDescription>{path ? 'Codex Cloud · 视频预览' : '视频预览'}</DialogDescription>
        </DialogHeader>
        {error ? (
          <div role="alert">
            {error}{' '}
            <Button size="sm" variant="outline" onClick={() => retry(revision + 1)}>
              重试
            </Button>
          </div>
        ) : src ? (
          <video
            className="w-full rounded-md"
            style={{ maxHeight: '65vh' }}
            controls
            playsInline
            autoPlay
            src={src}
            onError={() => setError('视频无法播放，请检查地址或编码格式。')}
          />
        ) : (
          <p role="status">正在读取视频…</p>
        )}
      </DialogContent>
    </Dialog>
  )
}
