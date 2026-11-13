import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { EMPTY_DIGEST, condense, foldDigest } from '../src/digest.ts'
import type { DigestEventLike, DigestOptions } from '../src/digest.ts'

const OPTIONS: DigestOptions = { entries: 4, entryChars: 40 }

function event(type: string, seq: number, data: unknown, time = 1000 + seq): DigestEventLike {
  return { type, seq, time, data }
}

function assistant(
  seq: number,
  content: readonly unknown[],
  source: { provider: string; model: string } = { provider: 'p', model: 'm' },
  turn = 1,
  step = 1,
): DigestEventLike {
  return event('assistant/message', seq, {
    turn,
    step,
    message: { role: 'assistant', content, source: { kind: 'model', ...source } },
    stream: [],
  })
}

describe('condense', () => {
  test('把换行与连续空白压成单个空格', () => {
    assert.equal(condense('  a\n\n b\t\tc  ', 40), 'a b c')
  })

  test('恰好等于上限时不加省略号', () => {
    assert.equal(condense('abcd', 4), 'abcd')
  })

  test('超限时截断到上限减一再加省略号', () => {
    assert.equal(condense('abcdefgh', 5), 'abcd…')
  })
})

describe('foldDigest', () => {
  test('只收助手正文与工具入参，丢弃思考块', () => {
    const state = foldDigest(EMPTY_DIGEST, [
      assistant(0, [
        { type: 'reasoning', text: '这段思考不该出现' },
        { type: 'text', text: '正在修改配置' },
        { type: 'tool-call', id: 'c1', name: 'bash', arguments: '{"command":"pnpm test"}' },
      ]),
    ], OPTIONS)
    assert.deepEqual(state.entries.map(entry => [entry.kind, entry.tool, entry.text]), [
      ['output', undefined, '正在修改配置'],
      ['tool', 'bash', '{"command":"pnpm test"}'],
    ])
  })

  test('工具结果不进摘要，只累计错误次数', () => {
    const state = foldDigest(EMPTY_DIGEST, [
      assistant(0, [{ type: 'tool-call', id: 'c1', name: 'bash', arguments: '{}' }]),
      event('tool/result', 1, {
        turn: 1,
        step: 1,
        message: { role: 'tool', content: [{ type: 'text', text: '这是一大段工具输出' }] },
      }),
      event('tool/result', 2, {
        turn: 1,
        step: 1,
        message: { role: 'tool', content: [], isError: true },
      }),
    ], OPTIONS)
    assert.equal(state.toolErrors, 1)
    assert.equal(state.entries.length, 1)
    assert.equal(state.entries.some(entry => entry.text.includes('大段工具输出')), false)
  })

  test('回合开闭更新运行状态与回合计数', () => {
    const started = foldDigest(EMPTY_DIGEST, [event('turn/start', 0, { turn: 3 })], OPTIONS)
    assert.equal(started.running, true)
    assert.equal(started.turn, 3)
    assert.equal(started.turnCount, 1)
    const ended = foldDigest(started, [event('turn/end', 1, { turn: 3, reason: { kind: 'completed' } })], OPTIONS)
    assert.equal(ended.running, false)
    assert.equal(ended.turnCount, 1)
  })

  test('条目数超出上限时保留最新的若干条', () => {
    const events = Array.from({ length: 6 }, (_value, index) => (
      assistant(index, [{ type: 'text', text: `第${index}条` }])
    ))
    const state = foldDigest(EMPTY_DIGEST, events, OPTIONS)
    assert.deepEqual(state.entries.map(entry => entry.text), ['第2条', '第3条', '第4条', '第5条'])
  })

  test('同一段事件重复折叠是幂等的', () => {
    const events = [
      event('turn/start', 0, { turn: 1 }),
      assistant(1, [{ type: 'text', text: '第一次' }]),
    ]
    const once = foldDigest(EMPTY_DIGEST, events, OPTIONS)
    const twice = foldDigest(once, events, OPTIONS)
    assert.deepEqual(twice, once)
    assert.equal(twice.turnCount, 1)
  })

  test('记录助手消息声明的 provider 与模型', () => {
    const state = foldDigest(EMPTY_DIGEST, [
      assistant(0, [{ type: 'text', text: 'x' }], { provider: 'mclans-grok', model: 'grok-4.6' }),
    ], OPTIONS)
    assert.equal(state.provider, 'mclans-grok')
    assert.equal(state.model, 'grok-4.6')
  })

  test('纯空白的助手正文不产生条目', () => {
    const state = foldDigest(EMPTY_DIGEST, [
      assistant(0, [{ type: 'text', text: ' \n\t ' }]),
    ], OPTIONS)
    assert.equal(state.entries.length, 0)
  })

  test('被压缩遮蔽的助手消息不进摘要，但回合计数照常', () => {
    const events = [
      event('turn/start', 0, { turn: 1 }),
      assistant(1, [{ type: 'text', text: '已被遮蔽的历史' }]),
      event('user/message', 2, { turn: 1, step: 1, message: { role: 'user', content: [] } }),
      event('turn/end', 3, { turn: 1, reason: { kind: 'completed' } }),
      event('turn/start', 4, { turn: 2 }),
    ]
    const state = foldDigest(EMPTY_DIGEST, events, OPTIONS, new Set([2, 4]))
    assert.equal(state.turnCount, 2)
    assert.equal(state.running, true)
    assert.equal(state.turn, 2)
    assert.deepEqual(state.entries, [])
  })

  test('从继承切点之后才开始折叠', () => {
    const events = [
      assistant(0, [{ type: 'text', text: '父会话的输出' }]),
      assistant(5, [{ type: 'text', text: '本会话的输出' }]),
    ]
    const state = foldDigest({ ...EMPTY_DIGEST, nextSeq: 5 }, events, OPTIONS)
    assert.deepEqual(state.entries.map(entry => entry.text), ['本会话的输出'])
  })
})
