import type { CloudMessage } from '../../../shared/research-cloud'

export type Message = { id?: string; role: 'user' | 'assistant' | 'error'; text: string }
export type Timeline = {
  account?: string
  thread?: string
  anchor?: string
  pending?: Message[]
  messages: Message[]
}
type Confirmed = { account: string; thread: string; messages: CloudMessage[] }

const textKey = (text: string) => text.replaceAll('\r\n', '\n').trimEnd()

export function reconcileHistory(previous: Timeline | undefined, remote: Confirmed): Timeline {
  const { account, thread, messages } = remote
  const snapshot: Timeline = { account, thread, messages, anchor: messages.at(-1)?.id, pending: [] }
  if (previous?.account !== account || previous.thread !== thread || !previous.pending?.length) {
    return snapshot
  }
  // Compare only after the last ID observed before sending. Identical older turns stay intact.
  const anchor = previous.anchor
  const start = anchor ? messages.findIndex((item) => item.id === anchor) + 1 : 0
  if (anchor && !start) {
    const old =
      previous.messages.some((item) => item.id === anchor) &&
      messages.every((item, i) => previous.messages[i]?.id === item.id)
    return {
      account,
      thread,
      anchor,
      pending: previous.pending,
      messages: old ? previous.messages : [...messages, ...previous.pending]
    }
  }
  const pending = previous.pending
  let cursor = start
  let matched = 0
  let acknowledged = anchor
  while (matched < pending.length) {
    const prompt = pending[matched]
    if (prompt.role !== 'user') {
      break
    }
    let end = matched + 1
    while (end < pending.length && pending[end].role === 'assistant') {
      end++
    }
    let confirmed = false
    let projection: { at: number; skip: number; seen: number } | undefined
    // A matching question may have been sent by a different machine. Only advance
    // the anchor after matching the answer in the same turn, never on a prefix.
    for (; cursor < messages.length; cursor++) {
      const user = messages[cursor]
      if (user.role !== 'user' || textKey(user.text) !== textKey(prompt.text)) {
        continue
      }
      const turn = user.id.includes('/') ? `${user.id.split('/')[0]}/` : undefined
      let seen = 1
      for (; matched + seen < end; seen++) {
        const row = messages[cursor + seen]
        const local = pending[matched + seen]
        if (!row || row.role !== 'assistant' || (turn && !row.id.startsWith(turn))) {
          projection = { at: cursor + seen, skip: 0, seen }
          break
        }
        if (textKey(row.text) !== textKey(local.text)) {
          if (
            row.text &&
            local.text.startsWith(row.text) &&
            cursor + seen + 1 === messages.length
          ) {
            projection = { at: cursor + seen, skip: 1, seen }
          }
          break
        }
      }
      if (matched + seen === end) {
        cursor += seen
        acknowledged = messages[cursor - 1].id
        matched = end
        confirmed = true
        break
      }
    }
    if (confirmed) {
      continue
    }
    if (projection) {
      const { at, skip, seen } = projection
      return {
        ...snapshot,
        anchor: acknowledged,
        pending: pending.slice(matched),
        messages: [
          ...messages.slice(0, at),
          ...pending.slice(matched + seen, end),
          ...messages.slice(at + skip),
          ...pending.slice(end)
        ]
      }
    }
    break
  }
  if (matched === pending.length) {
    return snapshot
  }
  const tail = pending.slice(matched)
  return { ...snapshot, anchor: acknowledged, pending: tail, messages: [...messages, ...tail] }
}
