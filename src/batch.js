/**
 * One-call batch runner for excelcli. It owns only the temporary NDJSON input
 * file and a compact view of the CLI's per-command JSON results.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS, MIN_TIMEOUT_MS } from './excelcli.js'
import { runWithRecovery } from './service-manager.js'

export const MAX_BATCH_COMMANDS = 500
export const MAX_BATCH_TEXT_BYTES = 96 * 1024

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Validate the agent-facing arguments before creating any temporary file. */
export function validateBatchArgs(value) {
  if (!isObject(value)) throw new Error('excelcli_batch expects an object with a "commands" array')
  const record = /** @type {{ commands?: unknown, sessionId?: unknown, stopOnError?: unknown, timeoutMs?: unknown }} */ (value)
  if (!Array.isArray(record.commands) || record.commands.length === 0 || record.commands.length > MAX_BATCH_COMMANDS) {
    throw new Error(`excelcli_batch "commands" must be an array containing 1–${MAX_BATCH_COMMANDS} command objects`)
  }
  for (let index = 0; index < record.commands.length; index += 1) {
    const entry = record.commands[index]
    const label = `excelcli_batch commands[${index}]`
    if (!isObject(entry)) throw new Error(`${label} must be an object like {"command":"range.get-values","args":{...}}`)
    const keys = Object.keys(entry)
    const unknown = keys.filter(key => !['command', 'args', 'sessionId'].includes(key))
    if (unknown.length > 0) throw new Error(`${label} has unknown field(s): ${unknown.join(', ')}. Batch fields are command, args, sessionId.`)
    if (typeof entry.command !== 'string' || entry.command.trim() === '') throw new Error(`${label}.command must be a non-empty "group.action" string`)
    if (entry.args !== undefined && !isObject(entry.args)) throw new Error(`${label}.args must be an object when present`)
    if (entry.sessionId !== undefined && (typeof entry.sessionId !== 'string' || entry.sessionId.trim() === '')) throw new Error(`${label}.sessionId must be a non-empty string when present`)
  }
  if (record.sessionId !== undefined && (typeof record.sessionId !== 'string' || record.sessionId.trim() === '')) {
    throw new Error('excelcli_batch "sessionId" must be a non-empty string when present')
  }
  if (record.stopOnError !== undefined && typeof record.stopOnError !== 'boolean') throw new Error('excelcli_batch "stopOnError" must be a boolean')
  if (record.timeoutMs !== undefined && (!Number.isInteger(record.timeoutMs) || record.timeoutMs < MIN_TIMEOUT_MS || record.timeoutMs > MAX_TIMEOUT_MS)) {
    throw new Error(`excelcli_batch "timeoutMs" must be an integer from ${MIN_TIMEOUT_MS} to ${MAX_TIMEOUT_MS}`)
  }
  return {
    commands: record.commands,
    ...(record.sessionId === undefined ? {} : { sessionId: record.sessionId }),
    stopOnError: record.stopOnError !== false,
    timeoutMs: record.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  }
}

/** Build the argv for the upstream batch command; the file name is plugin-owned. */
export function buildBatchArgv(inputFile, { sessionId, stopOnError = true }) {
  return [
    '-q', 'batch', '--input', inputFile,
    ...(sessionId === undefined ? [] : ['--session', sessionId]),
    ...(stopOnError ? ['--stop-on-error'] : []),
  ]
}

function compactEnvelope(item, fallbackIndex) {
  const result = {
    index: Number.isInteger(item.index) ? item.index : fallbackIndex,
    command: typeof item.command === 'string' ? item.command : null,
    success: item.success === true,
  }
  if (typeof item.durationMs === 'number') result.durationMs = item.durationMs
  for (const key of ['data', 'error', 'warnings', 'warning']) {
    if (item[key] !== undefined) result[key] = item[key]
  }
  return result
}

/** Turn upstream NDJSON into a bounded, readable summary without hiding failures. */
export function formatBatchReport(runResult, expectedCount) {
  const results = []
  const unparsed = []
  for (const rawLine of String(runResult.stdout ?? '').split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line === '') continue
    try {
      const item = JSON.parse(line)
      if (!isObject(item)) throw new Error('not an object')
      results.push(compactEnvelope(item, results.length))
    } catch {
      unparsed.push(line.slice(0, 500))
    }
  }
  const succeeded = results.filter(result => result.success).length
  const failed = results.filter(result => !result.success).length
  const missing = Math.max(0, expectedCount - results.length)
  const ok = runResult.ok === true && runResult.timedOut !== true && failed === 0 && missing === 0 && unparsed.length === 0 && results.length === expectedCount
  const report = {
    ok,
    total: expectedCount,
    returned: results.length,
    succeeded,
    failed,
    missing,
    timedOut: runResult.timedOut === true,
    exitCode: runResult.exitCode,
    results,
  }
  if (unparsed.length > 0) report.unparsedStdout = unparsed.slice(0, 8)
  if (runResult.truncated) report.outputTruncatedByRunner = true
  if (!ok && String(runResult.stderr ?? '').trim() !== '') report.stderr = String(runResult.stderr).trim()
  return report
}

function header(report) {
  if (report.ok) return `Batch succeeded: ${report.succeeded}/${report.total} commands in one excelcli call.`
  if (report.timedOut) return `Batch timed out: ${report.succeeded}/${report.total} succeeded, ${report.failed} failed, ${report.missing} missing. The batch is not transactional; do not blindly replay it.`
  return `Batch finished with issues: ${report.succeeded}/${report.total} succeeded, ${report.failed} failed, ${report.missing} missing. The batch is not transactional; verify affected ranges before retrying or continuing.`
}

function serialize(report, headline) {
  const { results, ...meta } = report
  return [headline, JSON.stringify(meta), ...results.map(result => JSON.stringify(result))].join('\n')
}

/** Final text returned to DSH: compact on success, explicit on failure, hard bounded. */
export function formatBatchText(runResult, expectedCount) {
  const report = formatBatchReport(runResult, expectedCount)
  const headline = header(report)
  let text = serialize(report, headline)
  if (Buffer.byteLength(text, 'utf8') <= MAX_BATCH_TEXT_BYTES) return text

  const compact = {
    ...report,
    outputTruncated: true,
    results: report.results.map(result => {
      const { data, ...rest } = result
      return data === undefined ? rest : { ...rest, dataOmittedBytes: Buffer.byteLength(JSON.stringify(data), 'utf8') }
    }),
  }
  const notice = '[excelcli_batch] Response data was too large and was omitted from this summary. Re-read only the needed ranges in smaller follow-up calls or use a smaller batch.'
  text = `${serialize(compact, headline)}\n${notice}`
  if (Buffer.byteLength(text, 'utf8') > MAX_BATCH_TEXT_BYTES) {
    const marker = '\n...[excelcli_batch summary truncated]'
    const bytes = Buffer.from(text, 'utf8')
    const markerBytes = Buffer.byteLength(marker, 'utf8')
    text = bytes.subarray(0, Math.max(0, MAX_BATCH_TEXT_BYTES - markerBytes)).toString('utf8').replace(/\uFFFD+$/u, '') + marker
  }
  return text
}

/**
 * Write the plugin-owned temp input, run one managed batch, always delete it.
 * The operation is never automatically retried by runWithRecovery.
 */
export async function runBatch(args, options = {}, deps = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-excelcli-batch-'))
  const inputFile = join(dir, 'commands.json')
  try {
    writeFileSync(inputFile, JSON.stringify(args.commands), 'utf8')
    const run = deps.runWithRecovery ?? runWithRecovery
    const result = await run(buildBatchArgv(inputFile, args), options)
    return formatBatchText(result, args.commands.length)
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort temp cleanup */ }
  }
}
