import { describe, expect, it } from 'vitest'
import { reconcileHistory, type Timeline } from './cloud-merge'

const scope = { account: 'a'.repeat(64), thread: '11111111-0000-4000-8000-000000000001' }
const question = { role: 'user', text: 'same question' } as const
const answer = { role: 'assistant', text: 'same reply' } as const
const previous = [
  { ...question, id: '1:q' },
  { ...answer, id: '1:a' }
]
const snapshot = (count: number) => ({
  ...scope,
  messages: [...previous, { ...question, id: '2:q' }, { ...answer, id: '2:a' }].slice(0, count)
})
const local: Timeline = {
  ...scope,
  messages: [...previous, question, answer],
  anchor: '1:a',
  pending: [question, answer]
}

describe('cloud history reconciliation', () => {
  it('keeps the new repeated turn through a lagging page and partial acknowledgements', () => {
    const stale = reconcileHistory(local, snapshot(1))
    expect(stale.messages).toEqual([...previous, question, answer])
    const old = reconcileHistory(stale, snapshot(2))
    expect(old.messages).toEqual([...previous, question, answer])
    const part = reconcileHistory(old, snapshot(3))
    expect(part.messages).toEqual([...previous, { ...question, id: '2:q' }, answer])
    expect(part.pending).toEqual([question, answer])
    const done = reconcileHistory(part, snapshot(4))
    expect(done.messages).toEqual(snapshot(4).messages)
    expect(done.pending).toEqual([])
    expect(reconcileHistory(done, snapshot(4)).messages).toEqual(snapshot(4).messages)
  })
  it('keeps first-send output until that exact account and thread have caught up', () => {
    const first = { ...scope, messages: [question, answer], pending: [question, answer] }
    expect(reconcileHistory(first, snapshot(0)).messages).toEqual([question, answer])
    expect(reconcileHistory(first, snapshot(2)).messages).toEqual(previous)
    for (const change of [
      { account: undefined },
      { account: 'b'.repeat(64) },
      { thread: 'other' }
    ]) {
      expect(reconcileHistory({ ...first, ...change }, snapshot(0)).messages).toEqual([])
    }
  })
  it('preserves an interleaved remote turn and an incomplete assistant echo', () => {
    const other = { ...question, text: 'from another client', id: 'other' }
    const messages = [
      ...previous,
      other,
      { ...question, id: '2:q' },
      { ...answer, id: '2:a', text: 'same' }
    ]
    const staged = reconcileHistory(local, { ...scope, messages })
    expect(staged.pending).toEqual([question, answer])
    expect(staged.messages.map((x) => x.text)).toEqual([
      question.text,
      answer.text,
      other.text,
      question.text,
      answer.text
    ])
    messages[4].text = answer.text
    const done = reconcileHistory(staged, { ...scope, messages })
    expect(done.messages).toEqual(messages)
    expect(done.pending).toEqual([])
  })
  it('does not acknowledge an answer from another turn', () => {
    const records = [
      ...previous,
      { ...question, id: 'turn-a/q' },
      { ...question, text: 'other', id: 'turn-b/q' },
      { ...answer, id: 'turn-b/a' }
    ]
    const partial = reconcileHistory(local, { ...scope, messages: records })
    expect(partial.pending).toEqual([question, answer])
    const inserted = [...records.slice(0, 3), { ...answer, id: 'turn-a/a' }, ...records.slice(3)]
    expect(reconcileHistory(partial, { ...scope, messages: inserted }).messages).toEqual(inserted)
    const changed = reconcileHistory(local, { ...scope, messages: records.slice(2) })
    expect(changed.messages).toEqual([...records.slice(2), question, answer])
  })

  it('reconsiders a question-only acknowledgement when another machine answers differently', () => {
    const foreign = { ...question, id: 'other/q' }
    const first = reconcileHistory(local, { ...scope, messages: [...previous, foreign] })
    expect(first.anchor).toBe(local.anchor)
    const third = { ...question, id: 'mine/q' }
    const messages = [
      ...previous,
      foreign,
      { ...answer, id: 'other/a', text: 'foreign reply' },
      third,
      { ...answer, id: 'mine/a' }
    ]
    for (const state of [local, first]) {
      const result = reconcileHistory(state, { ...scope, messages })
      expect(result.messages).toEqual(messages)
      expect(result.pending).toEqual([])
      expect(reconcileHistory(result, { ...scope, messages })).toEqual(result)
    }
  })
  it('keeps unanswered local work when a foreign answer shares a prefix', () => {
    const foreign = [
      ...previous,
      { ...question, id: 'outside/q' },
      { ...answer, id: 'outside/a', text: 'same' }
    ]
    const partial = reconcileHistory(local, { ...scope, messages: foreign })
    const messages = [...foreign.slice(0, -1), { ...foreign.at(-1)!, text: 'same but different' }]
    expect(reconcileHistory(partial, { ...scope, messages }).messages).toEqual([
      ...messages,
      question,
      answer
    ])
  })
  it('acknowledges multiple identical complete local turns at most once each', () => {
    const batch = { ...local, pending: [question, answer, question, answer] }
    const first = reconcileHistory(batch, snapshot(4))
    expect(first.pending).toEqual([question, answer])
    expect(reconcileHistory(first, snapshot(4))).toEqual(first)
    const messages = [
      ...snapshot(4).messages,
      { ...question, id: 'third/q' },
      { ...answer, id: 'third/a' }
    ]
    expect(reconcileHistory(first, { ...scope, messages }).messages).toEqual(messages)
  })
})
