/**
 * On-demand lifecycle management for ExcelMcp's persistent CLI daemon and
 * private worker processes.
 *
 * There is deliberately no background timer and no periodic health polling.
 * State is sampled only when a caller asks for status/recovery, or immediately
 * after one of our own CLI calls times out or is cancelled. Recovery reclaims
 * only ExcelMcp processes: it never terminates EXCEL.EXE and never replays the
 * operation whose outcome is uncertain.
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { resolveExecutable, runExcelcli, runProcess } from './excelcli.js'

export const STUCK_CPU_PERCENT = 70
export const DEFAULT_STATUS_SAMPLE_MS = 750
export const DEFAULT_RECOVERY_DISCOVERY_TIMEOUT_MS = 20_000
export const DEFAULT_EXIT_WAIT_MS = 3_000

const WORKER_MARKER = '--excelmcp-private-worker'
const SERVICE_RUN = /\bservice\s+run\b/iu

const ROUND = (value, digits = 1) => {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function windowsPath(value) {
  return String(value ?? '').replaceAll('/', '\\').replace(/^\\\\\?\\/u, '').toLowerCase()
}

/** Return the executable path at the start of a Win32 process command line. */
export function commandLineExecutable(commandLine) {
  const text = String(commandLine ?? '').trimStart()
  if (text.startsWith('"')) {
    const end = text.indexOf('"', 1)
    return end === -1 ? '' : text.slice(1, end)
  }
  const match = /^(.*?\.exe)(?:\s|$)/iu.exec(text)
  return match?.[1] ?? ''
}

function cpuPercentOf(entry, fallbackSampleMs) {
  const elapsedMs = Number(entry.sampleMs ?? fallbackSampleMs)
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return null
  const delta = Number(entry.cpuEndSeconds) - Number(entry.cpuStartSeconds)
  if (!Number.isFinite(delta)) return null
  return ROUND((Math.max(0, delta) / (elapsedMs / 1000)) * 100)
}

/**
 * Pure classifier for a Win32 process snapshot.
 * Only the given executable's service/worker processes are returned.
 */
export function classifyExcelcliProcesses(processes, executable, fallbackSampleMs = DEFAULT_STATUS_SAMPLE_MS) {
  const expected = windowsPath(executable)
  const own = []
  for (const raw of processes ?? []) {
    const commandLine = String(raw.commandLine ?? '')
    const executablePath = commandLineExecutable(commandLine)
    if (executablePath === '' || windowsPath(executablePath) !== expected) continue
    const role = commandLine.includes(WORKER_MARKER) ? 'worker' : SERVICE_RUN.test(commandLine) ? 'service' : undefined
    if (role === undefined) continue
    own.push({
      pid: Number(raw.processId),
      parentPid: Number(raw.parentProcessId),
      role,
      name: basename(executablePath),
      cpuPercent: cpuPercentOf(raw, fallbackSampleMs),
      workingSetMb: Number(raw.workingSetBytes) > 0 ? ROUND(Number(raw.workingSetBytes) / 1_048_576) : null,
      startedAtUtc: raw.startedAtUtc ?? null,
    })
  }
  const servicePids = new Set(own.filter(process => process.role === 'service').map(process => process.pid))
  return own.map(process => process.role === 'worker'
    ? { ...process, controllerAlive: servicePids.has(process.parentPid) }
    : process)
}

/**
 * Turn observed ExcelMcp processes into an explicit, reviewable state.
 * "suspected-stuck" means only that the sampled worker CPU was high; an
 * explicit recovery may be justified, but the status tool never claims it as
 * a proven internal deadlock.
 */
export function classifyServiceHealth(processes, responsiveness) {
  const serviceProcesses = processes.filter(process => process.role === 'service')
  const workers = processes.filter(process => process.role === 'worker')
  if (serviceProcesses.length === 0 && workers.length === 0) return 'stopped'
  if (workers.some(worker => worker.controllerAlive === false)) return 'orphaned'
  if (responsiveness?.responsive === false) return 'unresponsive'
  if (workers.some(worker => typeof worker.cpuPercent === 'number' && worker.cpuPercent >= STUCK_CPU_PERCENT)) {
    return 'suspected-stuck'
  }
  if (workers.length > 0) return 'healthy'
  return serviceProcesses.length > 0 ? 'idle' : 'unknown'
}

/**
 * Recovery is intentionally broad only when explicitly requested or after a
 * timed-out/cancelled call. A plain "recover" acts only on evidence.
 */
export function chooseRecoveryTargets(processes, { force = false, verdict } = {}) {
  const actionable = force || verdict === 'orphaned' || verdict === 'unresponsive' || verdict === 'suspected-stuck'
  if (!actionable) return []
  return [...processes.filter(process => process.role === 'worker'), ...processes.filter(process => process.role === 'service')]
}

function parseJsonFile(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Read ExcelMcp's own PID metadata, if present. Never creates anything. */
export function readExcelMcpMetadata(env = process.env) {
  const localAppData = env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const temp = env.TEMP ?? env.TMP ?? tmpdir()
  const workers = []
  const daemons = []
  const workerDir = join(localAppData, 'excelmcp', 'workers')
  if (existsSync(workerDir)) {
    for (const name of readdirSync(workerDir)) {
      if (!name.toLowerCase().endsWith('.json')) continue
      const record = parseJsonFile(join(workerDir, name))
      if (record !== null) workers.push(record)
    }
  }
  const daemonDir = join(temp, 'ExcelMcp', 'cli-daemon')
  if (existsSync(daemonDir)) {
    for (const name of readdirSync(daemonDir)) {
      if (!name.toLowerCase().endsWith('.json')) continue
      const record = parseJsonFile(join(daemonDir, name))
      if (record !== null) daemons.push(record)
    }
  }
  return { workers, daemons }
}

function psSingleQuoted(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

/** Snapshot same-named processes plus a short CPU sample. On-demand only. */
export async function listExcelcliProcesses({ executable, sampleMs = DEFAULT_STATUS_SAMPLE_MS, env = process.env, deps = {} } = {}) {
  const run = deps.runProcess ?? runProcess
  const exeName = basename(executable)
  const ps = env.SystemRoot
    ? join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    : 'powershell.exe'
  const script = [
    "$ErrorActionPreference='Stop'",
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false',
    `$sampleMs = ${Math.max(0, Math.trunc(sampleMs))}`,
    `$items = @(Get-CimInstance Win32_Process -Filter ${psSingleQuoted(`Name='${exeName.replaceAll("'", "''")}'`)})`,
    '$before = @{}',
    'foreach ($p in $items) { $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($gp) { $before[[int]$p.ProcessId] = $gp.TotalProcessorTime.TotalSeconds } }',
    'if ($sampleMs -gt 0) { Start-Sleep -Milliseconds $sampleMs }',
    '$out = @()',
    'foreach ($p in $items) {',
    '  $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue',
    '  if (-not $gp) { continue }',
    '  $end = $gp.TotalProcessorTime.TotalSeconds',
    '  $start = if ($before.ContainsKey([int]$p.ProcessId)) { $before[[int]$p.ProcessId] } else { $end }',
    '  $out += [pscustomobject]@{ processId = [int]$p.ProcessId; parentProcessId = [int]$p.ParentProcessId; commandLine = [string]$p.CommandLine; cpuStartSeconds = [double]$start; cpuEndSeconds = [double]$end; sampleMs = $sampleMs; workingSetBytes = [long]$gp.WorkingSet64; startedAtUtc = $gp.StartTime.ToUniversalTime().ToString("o") }',
    '}',
    'ConvertTo-Json -InputObject @($out) -Depth 4 -Compress',
  ].join('\n')
  const result = await run(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    env, timeoutMs: Math.max(8_000, sampleMs + 6_000), stdoutLimitBytes: 256 * 1024, stderrLimitBytes: 16 * 1024,
  })
  if (!result.ok) throw new Error(`could not inspect ExcelMcp processes: ${result.stderr || result.stdout || `exit ${result.exitCode}`}`)
  const trimmed = result.stdout.trim()
  if (trimmed === '') return []
  const parsed = JSON.parse(trimmed)
  return (Array.isArray(parsed) ? parsed : [parsed]).filter(item => item && typeof item === 'object')
}

async function probeDaemonResponsiveness(executable, { env, timeoutMs = 2_500, run = runProcess } = {}) {
  try {
    const result = await run(executable, ['-q', 'service', 'status'], { env, timeoutMs, stdoutLimitBytes: 8 * 1024, stderrLimitBytes: 8 * 1024 })
    let envelope
    try { envelope = JSON.parse(result.stdout.trim()) } catch { envelope = undefined }
    if (result.timedOut) return { responsive: false, timedOut: true, error: 'service status timed out' }
    return {
      responsive: result.exitCode === 0 && envelope?.success === true,
      exitCode: result.exitCode,
      daemonState: envelope?.data?.daemonState ?? null,
      ...(result.exitCode === 0 && envelope?.success === true ? {} : { error: result.stderr.trim() || result.stdout.trim().slice(0, 300) || 'service status failed' }),
    }
  } catch (error) {
    return { responsive: false, error: String(error?.message ?? error) }
  }
}

/**
 * Inspect ExcelMcp service/worker state without mutating it.
 * This is the only function that samples CPU usage; nothing schedules it.
 */
export async function inspectService({
  executable, env = process.env, sampleMs = DEFAULT_STATUS_SAMPLE_MS, probe = true, deps = {},
} = {}) {
  let raw
  try {
    raw = await (deps.listProcesses ?? listExcelcliProcesses)({ executable, env, sampleMs, deps })
  } catch (error) {
    return { ok: false, verdict: 'unknown', error: String(error?.message ?? error), processes: [], services: [], workers: [], sampleMs }
  }
  const metadata = (deps.readMetadata ?? readExcelMcpMetadata)(env)
  const processes = classifyExcelcliProcesses(raw, executable, sampleMs)
  const workerMeta = new Map(metadata.workers.map(record => [Number(record?.worker?.processId), record]))
  for (const process of processes) {
    if (process.role !== 'worker') continue
    const record = workerMeta.get(process.pid)
    if (record) process.excelPid = Number(record?.excel?.processId) || null
  }
  const services = processes.filter(process => process.role === 'service')
  const workers = processes.filter(process => process.role === 'worker')
  const responsiveness = probe && services.length > 0
    ? await (deps.probeDaemon ?? probeDaemonResponsiveness)(executable, { env, run: deps.runProcess })
    : null
  const verdict = classifyServiceHealth(processes, responsiveness)
  return {
    ok: true,
    verdict,
    sampleMs,
    services,
    workers,
    processes,
    responsiveness,
    metadata: { workerRecordCount: metadata.workers.length, daemonRecordCount: metadata.daemons.length },
  }
}

/** One human-readable sentence for the status verdict; details stay in JSON. */
export function serviceStatusSummary(state) {
  if (!state || state.ok === false) return `ExcelMcp status unavailable: ${state?.error ?? 'inspection failed'}`
  const services = (state.services ?? []).map(process => `PID ${process.pid}`).join(', ')
  const workers = (state.workers ?? []).map(process => `PID ${process.pid}${typeof process.cpuPercent === 'number' ? ` (${process.cpuPercent}% CPU)` : ''}`).join(', ')
  switch (state.verdict) {
    case 'healthy':
      return `ExcelMcp is healthy: service ${services}; worker ${workers}; controller alive.`
    case 'idle':
      return `ExcelMcp service ${services} is running with no active worker.`
    case 'stopped':
      return 'ExcelMcp is not running.'
    case 'orphaned':
      return `ExcelMcp worker ${workers} has no live controller. Run excelcli_service with action=recover.`
    case 'suspected-stuck':
      return `ExcelMcp worker ${workers} is busy at or above ${STUCK_CPU_PERCENT}% of one CPU core. If commands are timing out, run excelcli_service with action=recover.`
    case 'unresponsive':
      return `ExcelMcp service ${services} did not answer its status probe. Run excelcli_service with action=recover.`
    default:
      return `ExcelMcp state is unknown.`
  }
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function terminatePid(pid) {
  try {
    process.kill(pid, 'SIGKILL')
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error
  }
}

function writeLifecycleRecord(env, record) {
  try {
    const dir = join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'dsh-excelcli')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'lifecycle-log.jsonl')
    appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8')
    return file
  } catch {
    return null
  }
}

function compactState(state) {
  return {
    verdict: state.verdict,
    services: state.services.map(process => ({ pid: process.pid, cpuPercent: process.cpuPercent })),
    workers: state.workers.map(process => ({ pid: process.pid, parentPid: process.parentPid, controllerAlive: process.controllerAlive, cpuPercent: process.cpuPercent, excelPid: process.excelPid ?? null })),
    ...(state.responsiveness ? { responsiveness: state.responsiveness } : {}),
  }
}

function parseDiscovery(result) {
  let envelope
  try { envelope = JSON.parse(result.stdout.trim()) } catch { envelope = undefined }
  return {
    attempted: true,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    success: envelope?.success === true,
    workbookCount: Array.isArray(envelope?.data?.workbooks) ? envelope.data.workbooks.length : null,
    complete: envelope?.data?.complete ?? null,
    warnings: Array.isArray(envelope?.data?.errors) ? envelope.data.errors.map(item => String(item?.message ?? item)).slice(0, 8) : [],
    ...(envelope?.success === true ? {} : { error: result.stderr.trim() || result.stdout.trim().slice(0, 500) || 'discovery returned no successful envelope' }),
  }
}

/**
 * Reclaim ExcelMcp service/worker processes and, when anything was reclaimed,
 * start a fresh controller with a read-only workbook discovery. There is no
 * automatic retry of the caller's original command.
 */
export async function recoverService({
  executable, env = process.env, force = false, reason = 'manual', timeoutMs = DEFAULT_RECOVERY_DISCOVERY_TIMEOUT_MS, exitWaitMs = DEFAULT_EXIT_WAIT_MS, deps = {},
} = {}) {
  const inspect = deps.inspectService ?? inspectService
  const before = await inspect({ executable, env, deps, probe: true })
  if (!before.ok) {
    return { ok: false, changed: false, action: 'recover', reason, before: compactState(before), error: before.error, summary: `Cannot recover: ${before.error}` }
  }
  const targets = chooseRecoveryTargets(before.processes, { force, verdict: before.verdict })
  if (targets.length === 0) {
    const healthy = ['healthy', 'idle', 'stopped'].includes(before.verdict)
    const summary = healthy
      ? `No recovery needed: ExcelMcp state is ${before.verdict}.`
      : `No safe recovery targets were found for state ${before.verdict}.`
    return { ok: healthy, changed: false, action: 'recover', reason, before: compactState(before), after: compactState(before), targets: [], summary }
  }

  const kill = deps.kill ?? terminatePid
  const alive = deps.isAlive ?? isPidAlive
  const targetsWithOrder = [...targets.filter(item => item.role === 'worker'), ...targets.filter(item => item.role === 'service')]
  const killed = []
  const errors = []
  for (const target of targetsWithOrder) {
    try {
      kill(target.pid)
      killed.push({ pid: target.pid, role: target.role })
    } catch (error) {
      errors.push(`PID ${target.pid}: ${error?.message ?? error}`)
    }
  }
  const waitMs = deps.exitWaitMs ?? exitWaitMs
  const deadline = Date.now() + waitMs
  const wait = deps.sleep ?? sleep
  while (Date.now() < deadline && targetsWithOrder.some(target => alive(target.pid))) await wait(100)
  const surviving = targetsWithOrder.filter(target => alive(target.pid)).map(target => ({ pid: target.pid, role: target.role }))
  if (surviving.length > 0) {
    const summary = `Recovery could not stop ExcelMcp ${surviving.map(item => `${item.role} PID ${item.pid}`).join(', ')}. Excel was not touched; the service was not restarted.`
    return { ok: false, changed: killed.length > 0, action: 'recover', reason, before: compactState(before), killed, surviving, errors, summary }
  }

  let discovery
  if (deps.discover !== undefined) {
    discovery = await deps.discover()
  } else {
    const result = await (deps.runProcess ?? runProcess)(executable, ['-q', 'session', 'discover'], {
      env, timeoutMs, stdoutLimitBytes: 128 * 1024, stderrLimitBytes: 16 * 1024,
    })
    discovery = parseDiscovery(result)
  }
  const afterState = await inspect({ executable, env, deps, probe: false })
  const afterOk = discovery.exitCode === 0 && discovery.timedOut !== true && discovery.success === true && ['healthy', 'idle'].includes(afterState.verdict)
  let report = {
    ok: afterOk,
    changed: killed.length > 0,
    action: 'recover',
    reason,
    before: compactState(before),
    killed,
    discovery,
    after: compactState(afterState),
    ...(errors.length > 0 ? { errors } : {}),
  }
  if (deps.log !== false) {
    report.logFile = writeLifecycleRecord(env, { time: new Date().toISOString(), ...report })
  }
  report.summary = afterOk
    ? `Recovered ExcelMcp: stopped ${killed.map(item => `${item.role} PID ${item.pid}`).join(', ')}; fresh service state is ${afterState.verdict}. Excel was not closed and no command was replayed.`
    : `ExcelMcp was ${killed.length > 0 ? 'partially recycled' : 'unchanged'}, but fresh discovery/health verification failed (state: ${afterState.verdict}). Excel was not closed.`
  return report
}

/**
 * Stop ExcelMcp without starting it again: first ask its own CLI for a normal
 * service stop, then (only if processes remain or the request hangs) reclaim
 * the service/worker with a forced stop. Excel itself is never terminated.
 *
 * This is the operation behind excelcli_service action=stop and the DSH
 * plugin disposal hook, so it deliberately does not sample CPU or probe
 * status before acting.
 */
export async function stopService({
  executable, env = process.env, gracefulTimeoutMs = 5_000, exitWaitMs = DEFAULT_EXIT_WAIT_MS, reason = 'manual', deps = {},
} = {}) {
  const inspect = deps.inspectService ?? inspectService
  const before = await inspect({ executable, env, deps, probe: false, sampleMs: 0 })
  if (!before.ok) {
    return { ok: false, changed: false, action: 'stop', reason, error: before.error, summary: `Cannot stop ExcelMcp: ${before.error}` }
  }
  if (before.processes.length === 0) {
    return { ok: true, changed: false, action: 'stop', reason, before: compactState(before), after: compactState(before), graceful: { attempted: false }, forced: [], summary: 'ExcelMcp is not running; nothing to stop. Excel was not touched.' }
  }

  const gracefulStart = await (deps.runProcess ?? runProcess)(executable, ['-q', 'service', 'stop'], {
    env, timeoutMs: gracefulTimeoutMs, stdoutLimitBytes: 16 * 1024, stderrLimitBytes: 16 * 1024,
  })
  let envelope
  try { envelope = JSON.parse(gracefulStart.stdout.trim()) } catch { envelope = undefined }
  const graceful = {
    attempted: true,
    exitCode: gracefulStart.exitCode,
    timedOut: gracefulStart.timedOut,
    success: gracefulStart.exitCode === 0 && envelope?.success === true,
    ...(gracefulStart.exitCode === 0 && envelope?.success === true ? {} : { error: gracefulStart.stderr.trim() || gracefulStart.stdout.trim().slice(0, 500) || 'service stop failed' }),
  }
  const wait = deps.sleep ?? sleep
  const alive = deps.isAlive ?? isPidAlive
  const tracked = before.processes.map(process => process.pid)
  const grantedUntil = Date.now() + (graceful.success ? exitWaitMs : 0)
  while (Date.now() < grantedUntil && tracked.some(pid => alive(pid))) await wait(100)

  const forced = []
  const errors = []
  const remaining = before.processes.filter(process => alive(process.pid))
  for (const target of [...remaining.filter(item => item.role === 'worker'), ...remaining.filter(item => item.role === 'service')]) {
    try {
      (deps.kill ?? terminatePid)(target.pid)
      forced.push({ pid: target.pid, role: target.role })
    } catch (error) {
      errors.push(`PID ${target.pid}: ${error?.message ?? error}`)
    }
  }
  if (forced.length > 0) {
    const deadline = Date.now() + exitWaitMs
    while (Date.now() < deadline && forced.some(item => alive(item.pid))) await wait(100)
  }
  const afterState = await inspect({ executable, env, deps, probe: false, sampleMs: 0 })
  const stillRunning = afterState.processes.map(process => ({ pid: process.pid, role: process.role }))
  const ok = afterState.ok && stillRunning.length === 0
  const report = {
    ok,
    changed: !ok || before.processes.length > 0,
    action: 'stop',
    reason,
    before: compactState(before),
    graceful,
    forced,
    after: compactState(afterState),
    ...(stillRunning.length > 0 ? { stillRunning } : {}),
    ...(errors.length > 0 ? { errors } : {}),
  }
  if (deps.log !== false) report.logFile = writeLifecycleRecord(env, { time: new Date().toISOString(), ...report })
  report.summary = ok
    ? `ExcelMcp stopped (${forced.length > 0 ? 'normal stop was not enough; forced fallback used' : 'normal service stop succeeded'}). Excel was not closed; unsaved workbook contents were not discarded.`
    : `ExcelMcp did not stop completely. Excel was not touched.${stillRunning.length > 0 ? ` Still running: ${stillRunning.map(item => `${item.role} PID ${item.pid}`).join(', ')}.` : ''}`
  return report
}

/** Short, model-visible notice appended to the original timeout result. */
export function recoveryNotice(report, reason = 'timeout') {
  const operation = reason === 'cancelled' ? 'cancelled command' : 'timed-out command'
  if (report === undefined) {
    return `[excelcli plugin] automatic recovery was skipped because it raised an error. Excel was not closed. The ${operation} was NOT replayed; re-read the workbook before retrying any write.`
  }
  if (!report.ok) {
    return `[excelcli plugin] automatic recovery failed: ${report.summary ?? report.error ?? 'unknown error'} The ${operation} was NOT replayed; re-read the workbook before retrying any write.`
  }
  if (!report.changed) {
    return `[excelcli plugin] automatic recovery found no ExcelMcp service/worker to recycle (${report.before?.verdict ?? 'unknown'}). Excel was not closed. The ${operation} was NOT replayed; re-read the workbook before retrying any write.`
  }
  const reclaimed = (report.killed ?? []).map(item => `${item.role} PID ${item.pid}`).join(', ')
  const worker = report.after?.workers?.[0]?.pid
  const service = report.after?.services?.[0]?.pid
  const fresh = worker !== undefined ? `fresh service PID ${service}, worker PID ${worker}` : report.after?.verdict
  return `[excelcli plugin] automatic recovery reclaimed ${reclaimed} and restarted ExcelMcp (${fresh}). Excel was not closed. The ${operation} was NOT replayed; its outcome is unknown — re-read the workbook before retrying any write.`
}

function appendNotice(stderr, notice) {
  return `${stderr}${stderr === '' ? '' : '\n'}${notice}`.trim()
}

/**
 * The single entry point behind the excelcli tool. On timeout/cancellation it
 * performs one bounded recovery attempt, then returns the original failure
 * (never retries the operation). There are no timers or background workers.
 */
export async function runWithRecovery(args, options = {}, deps = {}) {
  const run = deps.runExcelcli ?? runExcelcli
  const recover = deps.recoverService ?? recoverService
  const autoRecover = options.autoRecover !== false
  const resolved = resolveExecutable(options)
  const executable = resolved.executable
  const common = { executable, env: options.env ?? process.env, force: true, deps: { ...(deps.manager ?? {}), ...(options.managerDeps ?? {}) } }
  let result
  try {
    result = await run(args, { timeoutMs: options.timeoutMs, signal: options.signal, cliPath: options.cliPath, env: options.env })
  } catch (error) {
    if (autoRecover && error?.name === 'AbortError') {
      try {
        await recover({ ...common, reason: 'cancelled' })
      } catch { /* the original cancellation remains authoritative */ }
    }
    throw error
  }
  if (!result.timedOut) return result
  if (!autoRecover) {
    return { ...result, stderr: appendNotice(result.stderr, '[excelcli plugin] automatic recovery is disabled (autoRecover=false). The timed-out command was NOT replayed; the ExcelMcp worker may still be busy. Use excelcli_service status/recover before retrying.') }
  }
  let notice
  try {
    const report = await recover({ ...common, reason: 'timeout' })
    notice = recoveryNotice(report, 'timeout')
  } catch (error) {
    notice = recoveryNotice(undefined, 'timeout') + ` (${error?.message ?? error})`
  }
  return { ...result, stderr: appendNotice(result.stderr, notice) }
}
