import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { readWindowsCodexAppBinDirectoriesAsync } from '../../shared/shell/command-resolution/windows-codex-app-dirs'
import type { CloudModel, CloudSend } from '../../shared/research-cloud'

export async function codexRequest(method: 'model/list' | 'getAuthStatus') {
  const [dir] = await readWindowsCodexAppBinDirectoriesAsync()
  if (!dir) {
    throw new Error('找不到 Codex。')
  }
  const child = spawn(join(dir, 'codex.exe'), ['app-server'], {
    cwd: dir,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']
  })
  const timer = setTimeout(() => child.kill(), 20000)
  const stop = () => child.kill()
  child.on('error', stop)
  child.stdin.on('error', stop)
  try {
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    const write = (id: number, name: string, params: object) =>
      child.stdin.write(`${JSON.stringify({ id, method: name, params })}\n`)
    write(1, 'initialize', {
      clientInfo: { name: 'orca_research', version: '1.0' },
      capabilities: { experimentalApi: true }
    })
    for await (const line of lines) {
      const event = JSON.parse(line)
      if (event.id === 1 && event.result) {
        write(
          2,
          method,
          method === 'model/list' ? { limit: 100 } : { includeToken: true, refreshToken: false }
        )
      }
      if (event.id === 2 && event.result) {
        return event.result
      }
      if (event.error) {
        break
      }
    }
    throw new Error('Codex 服务不可用。')
  } finally {
    clearTimeout(timer)
    child.kill()
  }
}

const validId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/
const levels = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
type CatalogItem = CloudModel & { variants?: Record<string, string> }
async function list(provider: string): Promise<CatalogItem[]> {
  if (provider === 'antigravity' && process.env.LOCALAPPDATA) {
    const exe = join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')
    const { stdout } = await promisify(execFile)(exe, ['models'], {
      windowsHide: true,
      timeout: 18000
    })
    const models = new Map<string, CatalogItem>()
    for (const line of stdout.split(/\r?\n/)) {
      const [variant, label] = line.split('\t')
      if (!label || !validId.test(variant)) {
        continue
      }
      const effort = levels.find((e) => variant.endsWith(`-${e}`))
      const id = effort ? variant.slice(0, -effort.length - 1) : variant
      const model: CatalogItem = models.get(id) ?? {
        id,
        label: effort ? label.replace(/ \(\w+\)$/, '') : label,
        efforts: [],
        variants: {}
      }
      if (effort) {
        model.variants![effort] = variant
        model.efforts = levels.filter((e) => model.variants![e])
        model.defaultEffort = model.efforts.includes('high') ? 'high' : model.efforts[0]
      }
      models.set(id, model)
    }
    return Array.from(models.values())
  }
  if (provider !== 'codex') {
    throw new Error('未知云服务。')
  }
  const { data } = await codexRequest('model/list')
  const models: CatalogItem[] = []
  for (const item of data) {
    if (!validId.test(item.id) || item.hidden) {
      continue
    }
    const efforts = levels.filter((e) =>
      item.supportedReasoningEfforts.some(
        (v: { reasoningEffort: string }) => v.reasoningEffort === e
      )
    )
    models.push({
      id: item.id,
      label: item.displayName || item.id,
      isDefault: item.isDefault === true,
      fast:
        item.serviceTiers?.some((tier: { id: string }) => tier.id === 'priority') ??
        item.additionalSpeedTiers?.includes('fast') ??
        false,
      efforts,
      defaultEffort: efforts.includes(item.defaultReasoningEffort)
        ? item.defaultReasoningEffort
        : efforts[0]
    })
  }
  return models
}
const cache = new Map<string, { until: number; value: Promise<CatalogItem[]> }>()
async function catalog(provider: string) {
  if (provider !== 'antigravity' && provider !== 'codex') {
    throw new Error('未知云服务。')
  }
  const prior = cache.get(provider)
  if (prior && prior.until > Date.now()) {
    return prior.value
  }
  const value = list(provider).catch(() => {
    cache.delete(provider)
    throw new Error('模型列表不可用，请检查登录。')
  })
  cache.set(provider, { until: Date.now() + 120000, value })
  return value
}
export async function cloudModels(provider: string): Promise<CloudModel[]> {
  return (await catalog(provider)).map(
    ({ id, label, efforts, defaultEffort, fast, isDefault }) => ({
      id,
      label,
      efforts,
      defaultEffort,
      fast,
      isDefault
    })
  )
}
export async function cloudOptions({
  provider = 'codex',
  model,
  effort,
  speed
}: CloudSend): Promise<string[]> {
  if (speed !== undefined && (provider !== 'codex' || (speed !== 'standard' && speed !== 'fast'))) {
    throw new Error('云端速度设置无效。')
  }
  if (model === undefined && effort === undefined && speed !== 'fast') {
    return []
  }
  const models = await catalog(provider)
  const selected = models.find((m) => m.id === model)
  if (!selected || (effort !== undefined && !selected.efforts.includes(effort))) {
    throw new Error('所选模型或思考强度不可用，请重新选择。')
  }
  if (speed === 'fast' && !selected.fast) {
    throw new Error('所选模型不支持快速模式，请切换到标准模式。')
  }
  if (provider === 'antigravity') {
    const variant = selected.variants?.[effort ?? selected.defaultEffort ?? '']
    return [`--model=${variant ?? selected.id}`, ...(effort ? [`--effort=${effort}`] : [])]
  }
  return []
}
