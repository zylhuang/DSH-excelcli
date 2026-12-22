import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import {
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  decodeOutput,
  fallbackOutputEncoding,
  resolveExcelcli,
  runExcelcli,
  runProcess,
} from '../src/excelcli.js'

const node = process.execPath

test('captures stdout, stderr, and a successful exit code', async () => {
  const result = await runProcess(node, ['-e', 'process.stdout.write("hello"); process.stderr.write("note")'], { timeoutMs: 5_000 })
  assert.deepEqual(result, {
    ok: true,
    exitCode: 0,
    stdout: 'hello',
    stderr: 'note',
    truncated: false,
    timedOut: false,
  })
})

test('returns a non-zero exit as a structured result', async () => {
  const result = await runProcess(node, ['-e', 'process.stderr.write("bad input"); process.exit(3)'], { timeoutMs: 5_000 })
  assert.equal(result.ok, false)
  assert.equal(result.exitCode, 3)
  assert.equal(result.stderr, 'bad input')
  assert.equal(result.timedOut, false)
})

test('bounds captured output while draining the stream', async () => {
  const result = await runProcess(
    node,
    ['-e', 'process.stdout.write("x".repeat(100000)); process.stderr.write("e".repeat(50));'],
    { timeoutMs: 5_000, stdoutLimitBytes: 64, stderrLimitBytes: 10 },
  )
  assert.equal(result.ok, true)
  assert.equal(result.truncated, true)
  assert.equal(result.stdout.length, 64)
  assert.equal(result.stderr.length, 10)
})

test('times out a long foreground process and returns exit code 124', async () => {
  const started = Date.now()
  const result = await runProcess(node, ['-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 1_000 })
  const elapsed = Date.now() - started
  assert.equal(result.ok, false)
  assert.equal(result.exitCode, 124)
  assert.equal(result.timedOut, true)
  assert.match(result.stderr, /timed out after 1000 ms/u)
  assert.ok(elapsed < 6_000, `timeout took too long: ${elapsed} ms`)
})

test('rejects with AbortError after a caller cancellation settles the child', async () => {
  const controller = new AbortController()
  const pending = runProcess(node, ['-e', 'setTimeout(() => {}, 10000)'], {
    timeoutMs: 8_000,
    signal: controller.signal,
  })
  setTimeout(() => controller.abort(), 120)
  await assert.rejects(pending, error => error.name === 'AbortError')
})

test('validates argv and timeout before spawning', async () => {
  await assert.rejects(runProcess(node, 'not-an-array', {}), /array of strings/u)
  await assert.rejects(runProcess(node, ['--version'], { timeoutMs: 10 }), /timeoutMs/u)
  await assert.rejects(runProcess(node, ['--version'], { timeoutMs: MAX_TIMEOUT_MS + 1 }), /timeoutMs/u)
})

test('decodes UTF-8 output, including a capture cut inside a trailing character', () => {
  const utf8 = Buffer.from('用法 excelcli', 'utf8')
  assert.equal(decodeOutput(utf8, 'gb18030'), '用法 excelcli')
  const cutChineseCharacter = Buffer.from('用法', 'utf8').subarray(0, 5)
  assert.equal(decodeOutput(cutChineseCharacter, 'gb18030'), '用')
})

test('decodes legacy Windows console output with the OEM code page', () => {
  // "用法" in GBK: D3 C3 B7 A8. It is not valid UTF-8.
  const gbk = Buffer.from('d3c3b7a8', 'hex')
  assert.equal(decodeOutput(gbk, 'gb18030'), '用法')
  assert.ok(['gb18030', 'big5', 'shift_jis', 'euc-kr', 'windows-1252'].includes(fallbackOutputEncoding()))
})

test('resolves the pinned native Excel CLI dependency', { skip: process.platform !== 'win32' }, () => {
  const runtime = resolveExcelcli()
  assert.equal(runtime.packageName, '@sbroenne/excelcli')
  assert.equal(runtime.version, '2.6.13')
  assert.match(runtime.executable, /excelcli\.exe$/iu)
  assert.equal(existsSync(runtime.executable), true)
})

test('supports an explicit absolute cliPath override and rejects a relative one', { skip: process.platform !== 'win32' }, async () => {
  const runtime = resolveExcelcli()
  await assert.rejects(runExcelcli(['--version'], { cliPath: 'excelcli.exe', timeoutMs: 30_000 }), /absolute path/u)
  const result = await runExcelcli(['--version'], { cliPath: runtime.executable, timeoutMs: 30_000 })
  assert.equal(result.ok, true)
  assert.match(result.stdout, /2\.6\.13/u)
})
