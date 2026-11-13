import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { surfaceSeqs } from '../src/surface.ts'
import type { SurfaceEventLike } from '../src/surface.ts'

/** 构造一条追加事件。 */
function appended(seq: number): SurfaceEventLike {
  return { seq, surfaceOp: 'append' }
}

/** 构造一条替换事件。 */
function replaced(seq: number, startSeq: number, endSeq: number): SurfaceEventLike {
  return { seq, surfaceOp: { op: 'replace', startSeq, endSeq } }
}

/** 构造一条非表面事件。 */
function logOnly(seq: number): SurfaceEventLike {
  return { seq }
}

describe('surfaceSeqs', () => {
  test('只保留带表面操作的事件', () => {
    assert.deepEqual(surfaceSeqs([appended(0), logOnly(1), appended(2)]), [0, 2])
  })

  test('替换按表面位置切片，替换成单条新节点', () => {
    const events = [appended(0), appended(1), appended(2), replaced(3, 0, 1)]
    assert.deepEqual(surfaceSeqs(events), [3, 2])
  })

  test('替换后新节点位于原区间位置，而非尾部', () => {
    const events = [appended(0), appended(1), appended(2), replaced(3, 0, 0), appended(4)]
    assert.deepEqual(surfaceSeqs(events), [3, 1, 2, 4])
  })

  test('单节点替换退化为原位替换', () => {
    assert.deepEqual(surfaceSeqs([appended(0), appended(1), replaced(2, 1, 1)]), [0, 2])
  })

  test('边界不在当前表面上时视为日志损坏', () => {
    assert.throws(
      () => surfaceSeqs([appended(0), replaced(1, 0, 5)]),
      /不在当前表面上/,
    )
  })

  test('边界顺序颠倒时同样视为日志损坏', () => {
    assert.throws(
      () => surfaceSeqs([appended(0), appended(1), replaced(2, 1, 0)]),
      /不在当前表面上/,
    )
  })
})

describe('surfaceSeqs 对畸形操作的处理', () => {
  test('未知形状的 surfaceOp 视为日志损坏', () => {
    assert.throws(
      () => surfaceSeqs([{ seq: 0, surfaceOp: 'append' }, { seq: 1, surfaceOp: { op: 'truncate' } }]),
      /不是已知形状/,
    )
  })
})
