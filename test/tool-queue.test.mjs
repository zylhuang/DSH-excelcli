import test from 'node:test'
import assert from 'node:assert/strict'
import { createSerialQueue } from '../src/tool-queue.js'

test('serial queue runs one Excel task at a time in call order and survives failures', async () => {
  const enqueue = createSerialQueue()
  let active = 0
  let maximum = 0
  const order = []
  let releaseFirst
  const firstGate = new Promise(resolve => { releaseFirst = resolve })
  const first = enqueue(async () => {
    active += 1
    maximum = Math.max(maximum, active)
    order.push('first-start')
    await firstGate
    active -= 1
    order.push('first-end')
    throw new Error('expected first failure')
  })
  const second = enqueue(async () => {
    active += 1
    maximum = Math.max(maximum, active)
    order.push('second')
    active -= 1
    return 'second-result'
  })
  const third = enqueue(async () => {
    order.push('third')
    return 'third-result'
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(order, ['first-start'], 'second task must wait while the first is active')
  assert.equal(maximum, 1)
  releaseFirst()
  await assert.rejects(first, /expected first failure/u)
  assert.equal(await second, 'second-result')
  assert.equal(await third, 'third-result')
  assert.deepEqual(order, ['first-start', 'first-end', 'second', 'third'])
  assert.equal(maximum, 1)
})
