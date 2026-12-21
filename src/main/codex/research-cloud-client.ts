import type { WebContents } from 'electron'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { connect, type IncomingHttpHeaders } from 'node:http2'
import type { ClientRequest } from 'node:http'
import { TLSSocket } from 'node:tls'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { codexRequest } from './research-models'
import { verifyCloudAccount } from './research-cloud-history'

const host = 'codex-cloud-backend.chatgpt.com'
export const origin = `https://${host}`

const unavailable = '无法连接 Codex Cloud，请检查网络和登录状态。'
export async function cloudSession(owner: WebContents, expected?: string) {
  const result = await codexRequest('getAuthStatus')
  if (result.authMethod !== 'chatgpt' || typeof result.authToken !== 'string') {
    throw new Error(unavailable)
  }
  const claims = JSON.parse(Buffer.from(result.authToken.split('.')[1], 'base64url').toString())[
    'https://api.openai.com/auth'
  ]
  const account = claims.chatgpt_account_id
  const digest = createHash('sha256')
    .update(`orca-research/cloud-reader/v1\0${claims.chatgpt_user_id}\0${account}`)
    .digest('hex')
  if (
    (expected !== undefined && digest !== expected) ||
    !(await verifyCloudAccount(owner, digest))
  ) {
    throw new Error('Codex 账号或工作区已变化，请切回原账号并刷新历史。')
  }
  const headers = { authorization: `Bearer ${result.authToken}`, 'chatgpt-account-id': account }
  const systemProxy = await owner.session.resolveProxy(origin)
  const proxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    (/^PROXY ([^; ]+)/.test(systemProxy) ? `http://${systemProxy.split(/[; ]/)[1]}` : '')

  return { headers, proxy, account: digest }
}
type Method = 'Prewarm' | 'ReadThread' | 'AddUserMessage' | 'ListTurns' | 'ListItems'
export async function rpc(
  { headers, proxy }: Awaited<ReturnType<typeof cloudSession>>,
  method: Method | 'Attach',
  body: Buffer,
  abort: AbortSignal,
  receive?: (frame: Buffer) => void
) {
  const signal = receive ? abort : AbortSignal.any([abort, AbortSignal.timeout(45000)])
  signal.throwIfAborted()
  const socket = proxy
    ? await new HttpsProxyAgent(proxy, { timeout: 12000 }).connect(
        new EventEmitter() as ClientRequest,
        {
          host,
          servername: host,
          secureEndpoint: true,
          port: 443,
          ALPNProtocols: ['h2']
        }
      )
    : undefined
  if (socket && !(socket instanceof TLSSocket)) {
    socket.destroy()
    throw new Error(unavailable)
  }
  const client = connect(origin, socket ? { createConnection: () => socket } : {})
  client.on('error', () => client.destroy())
  try {
    const stream = client.request(
      {
        ':method': 'POST',
        ':path': `/oaiproto.codex_app_server_backend.ThreadService/${method}`,
        'content-type': 'application/grpc',
        te: 'trailers',
        ...headers
      },
      { signal }
    )

    let status: string | undefined
    const inspect = (t: IncomingHttpHeaders) => {
      if (typeof t['grpc-status'] === 'string') {
        status = t['grpc-status']
      }
    }
    stream.once('response', inspect)
    stream.once('trailers', inspect)
    const prefix = Buffer.alloc(5)
    prefix.writeUInt32BE(body.length, 1)
    stream.end(Buffer.concat([prefix, body]))
    if (receive) {
      let pending: Buffer = Buffer.alloc(0)
      for await (const chunk of stream) {
        pending = Buffer.concat([pending, chunk])
        while (pending.length >= 5) {
          const size = pending.readUInt32BE(1)
          if (pending[0] !== 0 || size > 8 * 1024 * 1024) throw new Error(unavailable)
          if (pending.length < size + 5) break
          receive(pending.subarray(5, size + 5))
          pending = pending.subarray(size + 5)
        }
      }
      return Buffer.alloc(0)
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const part of stream) {
      if ((size += part.length) > 8 * 1024 * 1024) {
        throw new Error(unavailable)
      }
      chunks.push(part)
    }
    if (status !== '0') {
      const messages: Record<string, string> = {
        '3': '云端拒绝参数，请检查模型、思考强度和环境。',
        '5': '云端未找到指定的会话或环境。',
        '7': '当前账号没有访问该云会话的权限。',
        '8': '云端额度或请求频率受限。',
        '9': '云会话暂不可用，请确认会话未归档且上次任务已完成。',
        '16': '请检查 Codex 登录状态。'
      }
      throw new CloudError(messages[status ?? ''] ?? unavailable)
    }
    const data = Buffer.concat(chunks)
    if (data.length < 5 || data[0] !== 0 || data.readUInt32BE(1) !== data.length - 5) {
      throw new Error(unavailable)
    }
    return data.subarray(5)
  } finally {
    client.destroy()
  }
}
export class CloudError extends Error {}
