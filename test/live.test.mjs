import test from 'node:test'
import assert from 'node:assert/strict'
import { runExcelcli } from '../src/excelcli.js'

const enabled = process.platform === 'win32' && process.env.EXCELCLI_RUN_LIVE === '1'

test('real excelcli reports its pinned version and JSON status', { skip: !enabled }, async () => {
  const version = await runExcelcli(['--version'], { timeoutMs: 30_000 })
  assert.equal(version.ok, true)
  assert.match(version.stdout, /2\.6\.13/u)

  const list = await runExcelcli(['-q', 'session', 'list'], { timeoutMs: 30_000 })
  assert.equal(list.ok, true)
  const envelope = JSON.parse(list.stdout)
  assert.equal(envelope.command, 'session.list')
  assert.equal(envelope.success, true)
  assert.ok(Array.isArray(envelope.data.sessions))
})
