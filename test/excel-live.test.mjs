import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runExcelcli } from '../src/excelcli.js'

const enabled = process.platform === 'win32' && process.env.EXCELCLI_RUN_EXCEL === '1'
const example = fileURLToPath(new URL('../examples/live-demo.xlsx', import.meta.url))

async function cli(args) {
  const result = await runExcelcli(args, { timeoutMs: 120_000 })
  assert.equal(result.ok, true, `command failed: ${args.join(' ')}\n${result.stderr}\n${result.stdout}`)
  const envelope = JSON.parse(result.stdout)
  assert.equal(envelope.success, true, `command was not successful: ${args.join(' ')}\n${result.stdout}`)
  return envelope.data
}

test('real Excel opens a copied workbook, recalculates an edit, saves, and reads it back', { skip: !enabled }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-excelcli-smoke-'))
  const workbook = join(dir, 'smoke.xlsx')
  copyFileSync(example, workbook)
  let sessionId
  try {
    const opened = await cli(['-q', 'session', 'open', workbook])
    sessionId = opened.sessionId
    assert.ok(sessionId, 'session open returns a sessionId')

    const info = await cli(['-q', 'workbook', 'get-info', '--session', sessionId])
    assert.equal(info.readOnly, false)

    const before = await cli([
      '-q', 'range', 'get-values', '--session', sessionId,
      '--sheet-name', 'Sales', '--range-address', 'E2:F2',
    ])
    assert.deepEqual(before.values, [[88, 1056]])

    await cli([
      '-q', 'range', 'set-values', '--session', sessionId,
      '--sheet-name', 'Sales', '--range-address', 'E2',
      '--values', '[[92]]', '--overwrite-policy', 'allow',
    ])
    const after = await cli([
      '-q', 'range', 'get-values', '--session', sessionId,
      '--sheet-name', 'Sales', '--range-address', 'E2:F2',
    ])
    assert.deepEqual(after.values, [[92, 1104]], 'Excel recalculated the dependent formula')

    const saved = await cli(['-q', 'session', 'save', '--session', sessionId])
    assert.equal(saved.saved, true)
    await cli(['-q', 'session', 'close', '--session', sessionId, '--save'])
    sessionId = undefined

    const reopened = await cli(['-q', 'session', 'open', workbook])
    sessionId = reopened.sessionId
    const persisted = await cli([
      '-q', 'range', 'get-values', '--session', sessionId,
      '--sheet-name', 'Sales', '--range-address', 'E2:F2',
    ])
    assert.deepEqual(persisted.values, [[92, 1104]], 'saved workbook contains the recalculated values')
    const formulas = await cli([
      '-q', 'range', 'get-formulas', '--session', sessionId,
      '--sheet-name', 'Sales', '--range-address', 'F2',
    ])
    assert.deepEqual(formulas.formulas, [['=D2*E2']])
    await cli(['-q', 'session', 'close', '--session', sessionId, '--save'])
    sessionId = undefined
  } finally {
    if (sessionId !== undefined) {
      await runExcelcli(['-q', 'session', 'close', '--session', sessionId], { timeoutMs: 30_000 }).catch(() => {})
    }
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        rmSync(dir, { recursive: true, force: true })
        break
      } catch {
        await new Promise(resolve => setTimeout(resolve, 250))
      }
    }
  }
})
