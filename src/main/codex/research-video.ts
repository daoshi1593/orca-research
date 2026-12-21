import type { IncomingMessage } from 'node:http'
import type { WebContents } from 'electron'
import { get } from 'node:https'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { cloudVideoPath, cloudUuid, type CloudVideo } from '../../shared/research-cloud'
import { grantedVideo } from './research-video-links'
import { cloudSession, origin, rpc } from './research-cloud-client'
import { fields, field } from './research-proto'

const maxBytes = 96 * 1024 * 1024
const unavailable = '无法读取云视频，请检查云环境、文件和登录状态。'
const invalid = '无法确认视频所属的云工作区。'

function environment(data: Buffer, id: string, path: string) {
  const thread = fields(data, 1)[0]
  if (fields(thread, 14)[0]?.toString() !== id) {
    throw new Error(invalid)
  }
  const matches = fields(fields(thread, 8)[0], 1)
    .map((env) => ({
      root: fields(env, 1)[0]?.toString(),
      environmentId: fields(env, 2)[0]?.toString()
    }))
    .filter(
      ({ root, environmentId }) =>
        root?.startsWith('/workspace/') && path.startsWith(`${root}/`) && environmentId
    )
  if (matches.length !== 1) {
    throw new Error(invalid)
  }
  return matches[0]
}

async function download(owner: WebContents, input: CloudVideo, path: string, signal: AbortSignal) {
  const session = await cloudSession(owner, input.account)
  const { headers, proxy } = session
  const metadata = await rpc(session, 'ReadThread', field(1, input.thread), signal)
  const { root, environmentId } = environment(metadata, input.thread, path)
  const query = new URLSearchParams({ root: `file://${root}`, path: `file://${path}` })
  const url = `${origin}/v1/environments/${encodeURIComponent(environmentId)}/file?${query}`
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(url, { headers, signal, agent: proxy ? new HttpsProxyAgent(proxy) : false }, resolve).once(
      'error',
      reject
    )
  })
  if (response.statusCode !== 200) {
    response.destroy()
    throw new Error(unavailable)
  }
  let size = 0
  const chunks: Buffer[] = []
  for await (const part of response) {
    if ((size += part.length) > maxBytes) {
      throw new Error('视频超过 96 MiB 预览上限。')
    }
    chunks.push(part)
  }
  const data = Buffer.concat(chunks)
  if (
    data.length < 12 ||
    !(data.toString('ascii', 4, 8) === 'ftyp' || data.readUInt32BE(0) === 0x1a45dfa3)
  ) {
    throw new Error(unavailable)
  }
  return data
}
const busy = new WeakSet<WebContents>()
export async function cloudVideo(owner: WebContents, input: CloudVideo) {
  const path = cloudVideoPath(input?.href)
  if (
    !path ||
    !cloudUuid.test(input.thread) ||
    !grantedVideo(owner, input.account, input.thread, path)
  ) {
    throw new Error('请刷新历史后再打开视频。')
  }
  if (busy.has(owner)) {
    throw new Error('请等待当前视频加载完成。')
  }
  busy.add(owner)
  const abort = new AbortController()
  const stop = () => abort.abort()
  owner.once('destroyed', stop)
  try {
    return await download(
      owner,
      input,
      path,
      AbortSignal.any([abort.signal, AbortSignal.timeout(60000)])
    )
  } catch (e) {
    if (e instanceof Error && [invalid, '视频超过 96 MiB 预览上限。'].includes(e.message)) {
      throw e
    }
    throw new Error(unavailable)
  } finally {
    owner.off('destroyed', stop)
    busy.delete(owner)
  }
}
