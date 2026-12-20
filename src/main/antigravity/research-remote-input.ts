import { cloudUuid, type CloudSend } from '../../shared/research-cloud'

export function validateRemoteInput(input: CloudSend) {
  const { thread, environment, prompt } = input
  if (thread !== undefined && (!cloudUuid.test(thread) || environment !== undefined)) {
    throw new Error('Antigravity 云会话 ID 无效。')
  }
  if (
    environment !== undefined &&
    (typeof environment !== 'string' || !/^[\p{L}\p{N}_. /()-]{0,96}$/u.test(environment))
  ) {
    throw new Error('请检查 Antigravity 云项目名称或 ID。')
  }
  const message = prompt.replace(/\r\n?/g, '\n').trim()
  if (
    !message ||
    /^[!/]/.test(message) ||
    Array.from(message).some(
      (c) => (c < ' ' && c !== '\n' && c !== '\t') || (c >= '\x7f' && c <= '\x9f')
    )
  ) {
    throw new Error('只支持普通聊天消息，请移除控制字符或开头的 /、! 命令。')
  }
  return message
}
