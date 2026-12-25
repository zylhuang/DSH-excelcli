import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  MAX_BATCH_COMMANDS,
  MAX_BATCH_TEXT_BYTES,
  buildBatchArgv,
  formatBatchReport,
  formatBatchText,
  runBatch,
  validateBatchArgs,
} from '../src/batch.js'

const okResult = (stdout, overrides = {}) => ({ ok: true, exitCode: 0, stdout, stderr: '', truncated: false, timedOut: false, ...overrides })

test('batch validation normalizes safe defaults and rejects malformed entries', () => {
  const args = validateBatchArgs({
    commands: [
      { command: 'range.set-values', args: { sheetName: 'Sheet1', rangeAddress: 'A1:B1', values: [[1, 2]] } },
      { command: 'range.get-values', args: { sheetName: 'Sheet1', rangeAddress: 'A1:B1' } },
    ],
    sessionId: 'session-1',
  })
  assert.equal(args.stopOnError, true)
  assert.equal(args.timeoutMs, 300_000)
  assert.equal(args.sessionId, 'session-1')
  assert.equal(args.commands.length, 2)
  assert.equal(validateBatchArgs({ commands: [{ command: 'diag.ping' }], stopOnError: false, timeoutMs: 2_000 }).stopOnError, false)
  assert.throws(() => validateBatchArgs({}), /commands/u)
  assert.throws(() => validateBatchArgs({ commands: [] }), /1–500/u)
  assert.throws(() => validateBatchArgs({ commands: Array.from({ length: MAX_BATCH_COMMANDS + 1 }, () => ({ command: 'diag.ping' })) }), /1–500/u)
  assert.throws(() => validateBatchArgs({ commands: [{}] }), /command must/u)
  assert.throws(() => validateBatchArgs({ commands: [{ command: 'diag.ping', rangeAdress: 'A1' }] }), /unknown field/u)
  assert.throws(() => validateBatchArgs({ commands: [{ command: 'range.get-values', args: [] }] }), /args must be an object/u)
  assert.throws(() => validateBatchArgs({ commands: [{ command: 'diag.ping' }], stopOnError: 'yes' }), /stopOnError/u)
  assert.throws(() => validateBatchArgs({ commands: [{ command: 'diag.ping' }], timeoutMs: 999 }), /timeoutMs/u)
  assert.throws(() => validateBatchArgs({ commands: [{ command: 'diag.ping' }], sessionId: ' ' }), /sessionId/u)
})

test('batch argv uses stdin-equivalent input file, session default and stop-on-error flag', () => {
  assert.deepEqual(buildBatchArgv('C:\\Temp\\batch.json', { sessionId: 'session-7', stopOnError: true }), [
    '-q', 'batch', '--input', 'C:\\Temp\\batch.json', '--session', 'session-7', '--stop-on-error',
  ])
  assert.deepEqual(buildBatchArgv('C:\\Temp\\batch.json', { stopOnError: false }), [
    '-q', 'batch', '--input', 'C:\\Temp\\batch.json',
  ])
})

test('batch report preserves concise successes and hides upstream progress noise', () => {
  const stdout = [
    '{"command":"range.set-values","success":true,"durationMs":35,"index":0}',
    '{"command":"range.get-values","success":true,"durationMs":20,"index":1,"data":{"values":[[1,2]]}}',
    '{"command":"session.save","success":true,"durationMs":10,"index":2,"data":{"saved":true}}',
  ].join('\n')
  const report = formatBatchReport(okResult(stdout, { stderr: 'Batch 1/3: range.set-values started.\n' }), 3)
  assert.equal(report.ok, true)
  assert.equal(report.total, 3)
  assert.equal(report.succeeded, 3)
  assert.equal(report.failed, 0)
  assert.equal(report.missing, 0)
  assert.deepEqual(report.results[1].data, { values: [[1, 2]] })
  assert.equal(report.stderr, undefined, 'progress stderr is not repeated in a successful summary')
  const text = formatBatchText(okResult(stdout), 3)
  assert.match(text, /Batch succeeded: 3\/3 commands in one excelcli call/u)
  assert.doesNotMatch(text, /started\./u)
})

test('batch report exposes partial failures, unparsed output and is not called ok', () => {
  const stdout = [
    '{"command":"diag.echo","success":true,"durationMs":12,"index":0,"data":{"message":"before"}}',
    '{"command":"no.such-command","success":false,"durationMs":0,"index":1,"error":{"message":"Unknown command group"}}',
    'not-json-at-all',
  ].join('\n')
  const report = formatBatchReport({ ok: false, exitCode: 1, stdout, stderr: 'batch progress\n', truncated: false, timedOut: false }, 3)
  assert.equal(report.ok, false)
  assert.equal(report.succeeded, 1)
  assert.equal(report.failed, 1)
  assert.equal(report.missing, 1)
  assert.match(report.results[1].error.message, /Unknown command group/u)
  assert.deepEqual(report.unparsedStdout, ['not-json-at-all'])
  assert.match(report.stderr, /batch progress/u)
  const text = formatBatchText({ ok: false, exitCode: 1, stdout, stderr: 'batch progress\n', truncated: false, timedOut: false }, 3)
  assert.match(text, /Batch finished with issues: 1\/3 succeeded, 1 failed, 1 missing/u)
  assert.match(text, /not transactional/u)
})

test('batch timeout keeps auto-recovery notice and warns against blind replay', () => {
  const result = {
    ok: false,
    exitCode: 124,
    stdout: '{"command":"range.set-values","success":true,"durationMs":35,"index":0}\n',
    stderr: '[excelcli plugin] automatic recovery reclaimed worker PID 2 and restarted ExcelMcp.\nThe timed-out command was NOT replayed; its outcome is unknown.',
    truncated: false,
    timedOut: true,
  }
  const report = formatBatchReport(result, 2)
  assert.equal(report.ok, false)
  assert.equal(report.timedOut, true)
  assert.equal(report.succeeded, 1)
  assert.equal(report.missing, 1)
  assert.match(report.stderr, /automatic recovery reclaimed/u)
  const text = formatBatchText(result, 2)
  assert.match(text, /Batch timed out/u)
  assert.match(text, /not transactional/u)
})

test('oversized batch response data is omitted with a clear notice and byte bound', () => {
  const huge = 'x'.repeat(MAX_BATCH_TEXT_BYTES)
  const stdout = JSON.stringify({ command: 'range.get-values', success: true, durationMs: 5, index: 0, data: { values: [[huge]] } })
  const text = formatBatchText(okResult(stdout), 1)
  assert.ok(Buffer.byteLength(text, 'utf8') <= MAX_BATCH_TEXT_BYTES)
  assert.match(text, /outputTruncated/u)
  assert.match(text, /dataOmittedBytes/u)
  assert.match(text, /Response data was too large/u)
})

test('runBatch writes the commands file, passes one argv, and always cleans its temp directory', async () => {
  let inputFile
  let receivedOptions
  const text = await runBatch({
    commands: [{ command: 'diag.ping' }],
    sessionId: 'session-a',
    stopOnError: true,
    timeoutMs: 1_000,
  }, {
    timeoutMs: 1_000,
    autoRecover: true,
    cliPath: 'C:\\fake\\excelcli.exe',
  }, {
    runWithRecovery: async (argv, options) => {
      assert.deepEqual(argv.slice(0, 3), ['-q', 'batch', '--input'])
      inputFile = argv[3]
      assert.equal(existsSync(inputFile), true)
      assert.deepEqual(JSON.parse(readFileSync(inputFile, 'utf8')), [{ command: 'diag.ping' }])
      assert.deepEqual(argv.slice(4), ['--session', 'session-a', '--stop-on-error'])
      receivedOptions = options
      return okResult('{"command":"diag.ping","success":true,"durationMs":3,"index":0,"data":{"message":"pong"}}\n')
    },
  })
  assert.match(text, /Batch succeeded: 1\/1/u)
  assert.equal(receivedOptions.timeoutMs, 1_000)
  assert.equal(receivedOptions.autoRecover, true)
  assert.equal(receivedOptions.cliPath, 'C:\\fake\\excelcli.exe')
  assert.equal(existsSync(dirname(inputFile)), false)
})

test('runBatch removes its temp directory even when the managed runner rejects', async () => {
  let inputFile
  await assert.rejects(runBatch({ commands: [{ command: 'diag.ping' }], stopOnError: true, timeoutMs: 1_000 }, {}, {
    runWithRecovery: async argv => { inputFile = argv[3]; throw Object.assign(new Error('cancelled'), { name: 'AbortError' }) },
  }), /cancelled/u)
  assert.equal(existsSync(dirname(inputFile)), false)
})
