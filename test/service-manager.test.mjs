import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STUCK_CPU_PERCENT,
  chooseRecoveryTargets,
  classifyExcelcliProcesses,
  classifyServiceHealth,
  inspectService,
  recoverService,
  recoveryNotice,
  runWithRecovery,
  serviceStatusSummary,
  stopService,
} from '../src/service-manager.js'

const EXE = 'C:\\Apps\\excelcli\\excelcli.exe'
const OTHER_EXE = 'C:\\Other Tools\\excelcli.exe'
const sampleMs = 750

function raw(processId, parentProcessId, commandLine, startCpu = 0, endCpu = 0) {
  return {
    processId,
    parentProcessId,
    commandLine,
    cpuStartSeconds: startCpu,
    cpuEndSeconds: endCpu,
    sampleMs,
    workingSetBytes: 100 * 1024 * 1024,
    startedAtUtc: '2026-12-25T06:00:00.0000000Z',
  }
}

const RAW_SERVICE = raw(10, 1, `"${EXE}" service run --pipe-name "pipe-a"`, 100, 100.15)
const RAW_WORKER = raw(11, 10, `"${EXE}" --excelmcp-private-worker excelmcp-worker-a 10 99 pipe`, 5, 5.03)
const RAW_OTHER = raw(12, 1, `"${OTHER_EXE}" service run --pipe-name "pipe-b"`, 0, 10)
const RAW_CLI_LIST = raw(13, 1, `"${EXE}" -q session list`, 0, 1)

const classified = () => classifyExcelcliProcesses([RAW_SERVICE, RAW_WORKER, RAW_OTHER, RAW_CLI_LIST], EXE, sampleMs)

function state(verdict, { servicePid = 10, workerPid = 11, controllerAlive = true, workerCpu = 4.2 } = {}) {
  const services = servicePid === null ? [] : [{ pid: servicePid, parentPid: 1, role: 'service', cpuPercent: 2.1 }]
  const workers = workerPid === null ? [] : [{ pid: workerPid, parentPid: controllerAlive ? servicePid : 9999, role: 'worker', cpuPercent: workerCpu, controllerAlive, excelPid: 8432 }]
  return {
    ok: true,
    verdict,
    sampleMs: 750,
    services,
    workers,
    processes: [...services, ...workers],
    ...(verdict === 'unresponsive' ? { responsiveness: { responsive: false } } : {}),
  }
}

test('classifies only the selected executable service and worker, with CPU sampling', () => {
  const processes = classified()
  assert.deepEqual(processes.map(process => [process.pid, process.role]), [[10, 'service'], [11, 'worker']])
  const worker = processes.find(process => process.pid === 11)
  assert.equal(worker.controllerAlive, true)
  assert.equal(worker.excelPid, undefined, 'metadata correlation belongs to inspectService')
  assert.equal(processes.find(process => process.pid === 10).cpuPercent, 20)
  assert.equal(worker.cpuPercent, 4)
  assert.equal(worker.workingSetMb, 100)
})

test('marks a worker as orphaned when its controller is absent', () => {
  const processes = classifyExcelcliProcesses([RAW_WORKER], EXE, sampleMs)
  assert.equal(processes.length, 1)
  assert.equal(processes[0].controllerAlive, false)
  assert.equal(classifyServiceHealth(processes), 'orphaned')
})

test('classifies service states without polling or mutating anything', async () => {
  assert.equal(classifyServiceHealth([]), 'stopped')
  assert.equal(classifyServiceHealth([classified()[0]]), 'idle')
  assert.equal(classifyServiceHealth(classified(), { responsive: true }), 'healthy')
  assert.equal(classifyServiceHealth(classified().map(process => process.role === 'worker' ? { ...process, cpuPercent: STUCK_CPU_PERCENT } : process)), 'suspected-stuck')
  assert.equal(classifyServiceHealth(classified(), { responsive: false }), 'unresponsive')
  const orphan = classified().map(process => process.role === 'worker' ? { ...process, controllerAlive: false } : process)
  assert.equal(classifyServiceHealth(orphan, { responsive: false }), 'orphaned')
})

test('inspectService enriches a healthy snapshot with Excel metadata', async () => {
  const result = await inspectService({
    executable: EXE,
    sampleMs,
    deps: {
      listProcesses: async () => [RAW_SERVICE, RAW_WORKER, RAW_OTHER, RAW_CLI_LIST],
      readMetadata: () => ({
        workers: [{ worker: { processId: 11 }, excel: { processId: 8432 } }],
        daemons: [{ processId: 10 }],
      }),
      probeDaemon: async () => ({ responsive: true, daemonState: 'running' }),
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.verdict, 'healthy')
  assert.equal(result.workers[0].excelPid, 8432)
  assert.equal(result.metadata.workerRecordCount, 1)
  assert.match(serviceStatusSummary(result), /service PID 10; worker PID 11 \(4% CPU\)/u)
  assert.match(serviceStatusSummary(state('suspected-stuck', { workerCpu: 91 })), /action=recover/u)
})

test('inspection failure is an unknown state, not a reason to kill processes', async () => {
  const result = await inspectService({
    executable: EXE,
    deps: { listProcesses: async () => { throw new Error('PowerShell unavailable') } },
  })
  assert.equal(result.ok, false)
  assert.equal(result.verdict, 'unknown')
  assert.match(result.error, /PowerShell unavailable/u)
})

test('chooses workers before services and only acts on evidence unless forced', () => {
  const processes = classified()
  assert.deepEqual(chooseRecoveryTargets(processes, { verdict: 'healthy' }), [])
  assert.deepEqual(chooseRecoveryTargets(processes, { verdict: 'healthy', force: true }).map(process => process.pid), [11, 10])
  assert.deepEqual(chooseRecoveryTargets(processes, { verdict: 'orphaned' }).map(process => process.pid), [11, 10])
  assert.deepEqual(chooseRecoveryTargets(processes, { verdict: 'stopped' }).map(process => process.pid), [])
})

test('recoverService is a no-op for a healthy service unless forced', async () => {
  let kills = 0
  let recoverInspect = 0
  const report = await recoverService({
    executable: EXE,
    deps: {
      inspectService: async () => { recoverInspect += 1; return state('healthy') },
      kill: () => { kills += 1 },
      log: false,
    },
  })
  assert.equal(report.ok, true)
  assert.equal(report.changed, false)
  assert.equal(kills, 0)
  assert.equal(recoverInspect, 1, 'no extra health sample after a no-op')
  assert.match(report.summary, /No recovery needed/u)
})

test('forced recovery stops only ExcelMcp PIDs, then performs read-only discovery', async () => {
  let inspectCall = 0
  const alive = new Set([10, 11])
  const killed = []
  const discoverCalls = []
  const report = await recoverService({
    executable: EXE,
    force: true,
    reason: 'timeout',
    deps: {
      inspectService: async () => {
        inspectCall += 1
        return inspectCall === 1 ? state('healthy') : state('healthy', { servicePid: 20, workerPid: 21 })
      },
      kill: pid => { killed.push(pid); alive.delete(pid) },
      isAlive: pid => alive.has(pid),
      discover: async () => {
        discoverCalls.push('discover')
        return { attempted: true, exitCode: 0, timedOut: false, success: true, workbookCount: 2, warnings: [] }
      },
      log: false,
    },
  })
  assert.deepEqual(killed, [11, 10], 'worker is reclaimed before its controller')
  assert.deepEqual(discoverCalls, ['discover'])
  assert.equal(report.ok, true)
  assert.equal(report.changed, true)
  assert.equal(report.action, 'recover')
  assert.equal(report.reason, 'timeout')
  assert.equal(report.after.workers[0].pid, 21)
  assert.match(report.summary, /no command was replayed/u)
})

test('recovery reports surviving processes and does not start a new service', async () => {
  let discoverCalls = 0
  const report = await recoverService({
    executable: EXE,
    force: true,
    exitWaitMs: 5,
    deps: {
      inspectService: async () => state('orphaned', { servicePid: null, controllerAlive: false }),
      kill: () => {},
      isAlive: () => true,
      discover: async () => { discoverCalls += 1; return { exitCode: 0, success: true, timedOut: false } },
      sleep: async () => {},
      log: false,
    },
  })
  assert.equal(report.ok, false)
  assert.deepEqual(report.surviving.map(item => item.pid), [11])
  assert.equal(discoverCalls, 0)
  assert.match(report.summary, /could not stop ExcelMcp worker PID 11/u)
})

test('stopService is a no-op when ExcelMcp is already off', async () => {
  let runs = 0
  const report = await stopService({
    executable: EXE,
    deps: {
      inspectService: async () => state('stopped', { servicePid: null, workerPid: null }),
      runProcess: async () => { runs += 1; throw new Error('must not launch a service') },
      log: false,
    },
  })
  assert.equal(report.ok, true)
  assert.equal(report.changed, false)
  assert.equal(report.graceful.attempted, false)
  assert.equal(runs, 0)
})

test('stopService uses official graceful stop and leaves Excel alone', async () => {
  let inspectCall = 0
  const alive = new Set([10, 11])
  const commands = []
  const report = await stopService({
    executable: EXE,
    deps: {
      inspectService: async () => {
        inspectCall += 1
        return inspectCall === 1 ? state('healthy') : state('stopped', { servicePid: null, workerPid: null })
      },
      runProcess: async (executable, args) => {
        commands.push([executable, ...args])
        alive.clear()
        return { ok: true, exitCode: 0, stdout: '{"command":"service.stop","success":true,"data":{"message":"Service stopped."}}\n', stderr: '', truncated: false, timedOut: false }
      },
      isAlive: pid => alive.has(pid),
      kill: () => { throw new Error('force fallback must not run after a successful graceful stop') },
      log: false,
    },
  })
  assert.deepEqual(commands, [[EXE, '-q', 'service', 'stop']])
  assert.equal(report.ok, true)
  assert.equal(report.graceful.success, true)
  assert.deepEqual(report.forced, [])
  assert.match(report.summary, /normal service stop succeeded/u)
  assert.match(report.summary, /Excel was not closed/u)
})

test('stopService falls back to forcing only stuck ExcelMcp processes', async () => {
  let inspectCall = 0
  const alive = new Set([10, 11])
  const killed = []
  const report = await stopService({
    executable: EXE,
    gracefulTimeoutMs: 10,
    exitWaitMs: 20,
    deps: {
      inspectService: async () => {
        inspectCall += 1
        return inspectCall === 1 ? state('healthy') : state('stopped', { servicePid: null, workerPid: null })
      },
      runProcess: async () => ({ ok: false, exitCode: 124, stdout: '', stderr: 'service stop timed out', truncated: false, timedOut: true }),
      isAlive: pid => alive.has(pid),
      kill: pid => { killed.push(pid); alive.delete(pid) },
      sleep: async () => {},
      log: false,
    },
  })
  assert.deepEqual(killed, [11, 10])
  assert.equal(report.ok, true)
  assert.equal(report.graceful.timedOut, true)
  assert.equal(report.forced.length, 2)
  assert.match(report.summary, /forced fallback used/u)
})

function timeoutResult() {
  return { ok: false, exitCode: 124, stdout: '', stderr: 'timed out after 1000 ms', truncated: false, timedOut: true }
}

test('runWithRecovery recovers after one timeout but never retries the command', async () => {
  let runs = 0
  const recoveries = []
  const result = await runWithRecovery(['-q', 'range', 'set-values', '--values', '[[1]]'], {
    cliPath: process.execPath,
    timeoutMs: 1_000,
    autoRecover: true,
  }, {
    runExcelcli: async (args, options) => { runs += 1; assert.deepEqual(args, ['-q', 'range', 'set-values', '--values', '[[1]]']); assert.equal(options.timeoutMs, 1_000); return timeoutResult() },
    recoverService: async options => {
      recoveries.push(options)
      return { ok: true, changed: true, killed: [{ pid: 11, role: 'worker' }, { pid: 10, role: 'service' }], after: { verdict: 'healthy', services: [{ pid: 20 }], workers: [{ pid: 21 }] }, before: { verdict: 'healthy' }, summary: 'recovered' }
    },
  })
  assert.equal(runs, 1, 'the original operation must not be replayed')
  assert.equal(recoveries.length, 1)
  assert.equal(recoveries[0].reason, 'timeout')
  assert.equal(recoveries[0].force, true)
  assert.equal(result.exitCode, 124)
  assert.equal(result.timedOut, true)
  assert.match(result.stderr, /automatic recovery reclaimed worker PID 11, service PID 10/u)
  assert.match(result.stderr, /was NOT replayed/u)
  assert.match(result.stderr, /re-read the workbook/u)
})

test('successful calls and autoRecover=false do not trigger recovery', async () => {
  let recoveries = 0
  const success = { ok: true, exitCode: 0, stdout: 'ok', stderr: '', truncated: false, timedOut: false }
  const first = await runWithRecovery(['-q', 'session', 'list'], { cliPath: process.execPath, autoRecover: true }, {
    runExcelcli: async () => success,
    recoverService: async () => { recoveries += 1 },
  })
  assert.equal(first, success)
  assert.equal(recoveries, 0)
  const disabled = await runWithRecovery(['-q', 'session', 'list'], { cliPath: process.execPath, timeoutMs: 1_000, autoRecover: false }, {
    runExcelcli: async () => timeoutResult(),
    recoverService: async () => { recoveries += 1 },
  })
  assert.equal(disabled.timedOut, true)
  assert.equal(recoveries, 0)
  assert.match(disabled.stderr, /automatic recovery is disabled/u)
  assert.match(disabled.stderr, /NOT replayed/u)
})

test('cancellation also reclaims the background operation, then rethrows AbortError', async () => {
  const recoveries = []
  const aborted = Object.assign(new Error('excelcli call was aborted'), { name: 'AbortError' })
  await assert.rejects(runWithRecovery(['-q', 'session', 'list'], { cliPath: process.execPath, autoRecover: true }, {
    runExcelcli: async () => { throw aborted },
    recoverService: async options => { recoveries.push(options); return { ok: true, changed: false } },
  }), error => error === aborted)
  assert.equal(recoveries.length, 1)
  assert.equal(recoveries[0].reason, 'cancelled')
  assert.equal(recoveries[0].force, true)
})

test('a failing recovery still returns the original timeout with a clear notice', () => {
  const notice = recoveryNotice({ ok: false, summary: 'fresh discovery failed' }, 'timeout')
  assert.match(notice, /automatic recovery failed: fresh discovery failed/u)
  assert.match(notice, /NOT replayed/u)
  assert.match(recoveryNotice({ ok: true, changed: false, before: { verdict: 'stopped' } }), /no ExcelMcp service\/worker to recycle/u)
})
