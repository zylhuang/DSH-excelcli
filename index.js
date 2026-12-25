/**
 * DSH Host adapter for the pinned ExcelMcp CLI.
 *
 * Only the documented tool-registry and skill-registry extension points are
 * used. Everything Excel-specific lives in src/excelcli.js, the bundled skill,
 * and the pinned @sbroenne/excelcli dependency.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'
import {
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  resolveExecutable,
} from './src/excelcli.js'
import {
  inspectService,
  recoverService,
  runWithRecovery,
  serviceStatusSummary,
  stopService,
} from './src/service-manager.js'
import { MAX_BATCH_COMMANDS, runBatch, validateBatchArgs } from './src/batch.js'
import { serialQueue } from './src/tool-queue.js'

export const name = 'dsh-excelcli'
export const inject = ['tools', 'skills']

/**
 * Optional advanced override. Without it the pinned @sbroenne/excelcli
 * dependency installed beside this package is used.
 */
export const Config = z.object({
  cliPath: z.string().min(1).description('Absolute path to a different local excelcli.exe. Leave unset to use the pinned dependency.'),
  autoRecover: z.boolean().default(true).description('After an excelcli timeout or cancellation, try once to reclaim an unresponsive ExcelMcp service/worker. Never retries the timed-out operation.'),
})

const TOOL_NAME = 'excelcli'
const BATCH_TOOL_NAME = 'excelcli_batch'
const SERVICE_TOOL_NAME = 'excelcli_service'
const SKILL_NAME = 'excelcli-live'
const SKILL_FILE = fileURLToPath(new URL('./skills/excelcli-live/SKILL.md', import.meta.url))
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u

const TOOL_DESCRIPTION =
  'Run the Windows ExcelMcp excelcli executable against live desktop Microsoft Excel. ' +
  'Pass an argv array, not a shell string. Use the excelcli-live skill for workbook work; start with ["--help"] ' +
  'or a command help action to discover current syntax. Returns exitCode, bounded stdout/stderr, and timeout status. ' +
  'After a timeout or cancellation it attempts one bounded recovery of ExcelMcp’s background service and never replays the operation. ' +
  'For multiple independent operations, prefer excelcli_batch to pay CLI startup once. ' +
  'Use excelcli_service for explicit status, recover, or stop of the ExcelMcp background service. ' +
  'Requires desktop Excel 2016 or later in this Windows desktop session. Changes are applied by Excel and have no tool-level undo.'

const ARGS_DESCRIPTION =
  'Argument vector passed unchanged to excelcli, for example ["--help"], ["-q","session","discover"], or ' +
  '["-q","workbook","get-info","--session","<id>"]. Never pass one command string. Use absolute workbook paths.'

const TIMEOUT_DESCRIPTION =
  `Timeout in milliseconds (integer ${MIN_TIMEOUT_MS}–${MAX_TIMEOUT_MS}; default ${DEFAULT_TIMEOUT_MS}). ` +
  'On timeout the foreground CLI process is stopped and the result has exitCode 124 and timedOut true. With autoRecover enabled (default), the plugin then checks for and reclaims an unresponsive ExcelMcp worker/service, without closing Excel or replaying the command.'

const SERVICE_TOOL_DESCRIPTION =
  'Inspect or manage the ExcelMcp background service behind the excelcli tool. ' +
  'action=status samples the service/worker processes on demand (no background polling) and reports their PIDs, controller liveness, CPU usage, and health verdict. ' +
  'action=recover safely reclaims an orphaned, unresponsive, or high-CPU suspected-stuck ExcelMcp service/worker and starts a fresh controller via read-only workbook discovery; it never closes Excel or replays a prior command. ' +
  'action=stop asks ExcelMcp to stop normally and falls back to force-stopping only ExcelMcp processes if needed; Excel stays open. ' +
  'force=true on recover restarts even a seemingly healthy ExcelMcp service.'

const BATCH_TOOL_DESCRIPTION =
  `Use excelcli_batch to run several independent ExcelMcp commands in ONE excelcli process (1–${MAX_BATCH_COMMANDS} commands). ` +
  'Prefer excelcli_batch over repeated excelcli calls for batches of known range writes/formulas/formatting and a final readback: one tool round trip, one CLI startup, and the plugin rejects concurrent Excel work. ' +
  'Input commands are upstream batch objects {"command":"group.action","args":{...}}, with camelCase batch argument names. Supply sessionId once at top level unless individual commands override it. ' +
  'stopOnError defaults true. A batch is not transactional: a failed or timed-out batch may have partially changed the workbook; results explicitly report every returned command and errors. ' +
  'Successful command data is preserved; response is bounded (large data is omitted with a notice) so read only the ranges you need. ' +
  'Do not use a batch for exploratory steps whose later commands depend on an earlier read result; use separate excelcli calls for those. Automatic recovery on timeout never replays the batch.'

function abortedError() {
  const error = new Error('excelcli call was aborted')
  error.name = 'AbortError'
  return error
}

function readSkill() {
  const raw = readFileSync(SKILL_FILE, 'utf8')
  const match = FRONTMATTER.exec(raw)
  if (match === null) throw new Error(`${SKILL_NAME}: ${SKILL_FILE} has no YAML frontmatter`)
  const block = match[1]
  const description = /^description:\s*(.+)$/mu.exec(block)?.[1]?.trim().replace(/^(['"])(.*)\1$/u, '$2')
  if (!description) throw new Error(`${SKILL_NAME}: ${SKILL_FILE} needs a one-line description in its frontmatter`)
  return { description, content: raw.slice(match[0].length).trim() }
}

function validateToolArgs(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('excelcli expects an object with an "args" array')
  }
  const record = /** @type {{ args?: unknown, timeoutMs?: unknown }} */ (value)
  if (!Array.isArray(record.args) || record.args.some(argument => typeof argument !== 'string')) {
    throw new Error('excelcli "args" must be an array of strings')
  }
  if (record.timeoutMs !== undefined) {
    if (!Number.isInteger(record.timeoutMs) || record.timeoutMs < MIN_TIMEOUT_MS || record.timeoutMs > MAX_TIMEOUT_MS) {
      throw new Error(`excelcli "timeoutMs" must be an integer from ${MIN_TIMEOUT_MS} to ${MAX_TIMEOUT_MS}`)
    }
  }
  return {
    args: record.args,
    timeoutMs: record.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  }
}

function renderResult(_args, value) {
  const parts = []
  if (value.stdout !== '') parts.push(value.stdout.replace(/\r\n/g, '\n').trimEnd())
  if (value.stderr !== '') parts.push(`[stderr]\n${value.stderr.replace(/\r\n/g, '\n').trimEnd()}`)
  if (parts.length === 0) parts.push('(no output)')
  if (value.truncated) parts.push('[Output truncated by the excelcli plugin. Narrow the query or read a smaller range.]')
  // Native DSH models read this rendered text, not only the canonical JSON
  // value returned to programmatic callers. Keep the status visible on every
  // outcome so the skill can truthfully ask the model to check exitCode.
  parts.push(value.timedOut
    ? `[excelcli timedOut=true exitCode=${value.exitCode}]`
    : `[excelcli exitCode=${value.exitCode}]`)
  return [{ type: 'text', text: parts.join('\n').trim() }]
}

export const TOOL_DEFINITION = {
  name: TOOL_NAME,
  description: TOOL_DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      args: {
        type: 'array',
        items: { type: 'string' },
        description: ARGS_DESCRIPTION,
      },
      timeoutMs: {
        type: 'integer',
        description: TIMEOUT_DESCRIPTION,
      },
    },
    required: ['args'],
    additionalProperties: false,
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        exitCode: { type: 'integer' },
        stdout: { type: 'string' },
        stderr: { type: 'string' },
        truncated: { type: 'boolean' },
        timedOut: { type: 'boolean' },
      },
      required: ['ok', 'exitCode', 'stdout', 'stderr', 'truncated', 'timedOut'],
      additionalProperties: false,
    },
    render: renderResult,
  },
  async execute(rawArgs, exec) {
    const args = validateToolArgs(rawArgs)
    const config = this ?? {}
    return serialQueue(async () => {
      if (exec?.signal?.aborted) throw abortedError()
      return runWithRecovery(args.args, {
        timeoutMs: args.timeoutMs,
        signal: exec.signal,
        autoRecover: config.autoRecover !== false,
        ...(config.cliPath === undefined ? {} : { cliPath: config.cliPath }),
      })
    })
  },
}

export const BATCH_TOOL_DEFINITION = {
  name: BATCH_TOOL_NAME,
  description: BATCH_TOOL_DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      commands: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_BATCH_COMMANDS,
        description: 'Upstream excelcli batch entries, for example {"command":"range.set-values","args":{"sheetName":"Sheet1","rangeAddress":"A1:B2","values":[[1,2],[3,4]]}}. Batch arg names are camelCase (sheetName, rangeAddress, values).',
        items: {
          type: 'object',
          properties: {
            command: { type: 'string' },
            args: { type: 'object' },
            sessionId: { type: 'string' },
          },
          required: ['command'],
        },
      },
      sessionId: {
        type: 'string',
        description: 'Optional default sessionId for every command, passed once as batch --session. Individual entries may override it.',
      },
      stopOnError: {
        type: 'boolean',
        description: 'Stop after the first failing command. Default true. When false, later commands still run; the batch is never a transaction.',
      },
      timeoutMs: {
        type: 'integer',
        description: `Timeout for the whole batch in milliseconds (${MIN_TIMEOUT_MS}–${MAX_TIMEOUT_MS}; default ${DEFAULT_TIMEOUT_MS}). On timeout the original batch is never replayed; affected ranges may be partially changed.`,
      },
    },
    required: ['commands'],
    additionalProperties: false,
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        text: { type: 'string' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    render: (_args, value) => [{ type: 'text', text: String(value.text ?? '') }],
  },
  async execute(rawArgs, exec) {
    const args = validateBatchArgs(rawArgs)
    const config = this ?? {}
    return serialQueue(async () => {
      if (exec?.signal?.aborted) throw abortedError()
      const text = await runBatch(args, {
        timeoutMs: args.timeoutMs,
        signal: exec?.signal,
        autoRecover: config.autoRecover !== false,
        ...(config.cliPath === undefined ? {} : { cliPath: config.cliPath }),
      })
      return { text }
    })
  },
}

function validateServiceArgs(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('excelcli_service expects an object with an action')
  }
  const record = /** @type {{ action?: unknown, force?: unknown }} */ (value)
  if (!['status', 'recover', 'stop'].includes(record.action)) {
    throw new Error('excelcli_service "action" must be one of: status, recover, stop')
  }
  if (record.force !== undefined && typeof record.force !== 'boolean') {
    throw new Error('excelcli_service "force" must be a boolean')
  }
  return { action: record.action, force: record.force === true }
}

function serviceText(report) {
  const summary = report.summary ?? serviceStatusSummary(report)
  return `${summary}\n\n${JSON.stringify(report, null, 2)}`
}

export const SERVICE_TOOL_DEFINITION = {
  name: SERVICE_TOOL_NAME,
  description: SERVICE_TOOL_DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['status', 'recover', 'stop'],
        description: 'status = read-only on-demand health snapshot; recover = reclaim stuck/orphaned ExcelMcp and restart; stop = exit ExcelMcp while leaving Excel open.',
      },
      force: {
        type: 'boolean',
        description: 'Only for action=recover: reclaim even when status looks healthy. Default false.',
      },
    },
    required: ['action'],
    additionalProperties: false,
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        text: { type: 'string' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    render: (_args, value) => [{ type: 'text', text: String(value.text ?? '') }],
  },
  async execute(rawArgs, exec) {
    const args = validateServiceArgs(rawArgs)
    const config = this ?? {}
    const executable = resolveExecutable(config).executable
    if (args.action === 'status') {
      const state = await inspectService({ executable, env: process.env })
      return { text: serviceText(state) }
    }
    return serialQueue(async () => {
      if (exec?.signal?.aborted) throw abortedError()
      if (args.action === 'stop') {
        const report = await stopService({ executable, env: process.env, reason: 'dsh-command' })
        return { text: serviceText(report) }
      }
      const report = await recoverService({ executable, env: process.env, force: args.force, reason: 'dsh-command' })
      return { text: serviceText(report) }
    })
  },
}

/**
 * @param {any} ctx
 * @param {{ cliPath?: string } | undefined} [config]
 * @param {{ stopService?: typeof stopService, manager?: Record<string, unknown> }} [deps]
 */
export function apply(ctx, config = {}, deps = {}) {
  const skill = readSkill()
  ctx.skills.register({
    name: SKILL_NAME,
    description: skill.description,
    content: skill.content,
    source: 'bundled',
    invocation: { modelInvocable: true, userInvocable: true },
  })

  ctx.tools.register({
    ...TOOL_DEFINITION,
    execute: (rawArgs, exec) => TOOL_DEFINITION.execute.call(config, rawArgs, exec),
    parameters: {
      ...TOOL_DEFINITION.parameters,
      properties: {
        ...TOOL_DEFINITION.parameters.properties,
      },
    },
  })

  ctx.tools.register({
    ...BATCH_TOOL_DEFINITION,
    execute: (rawArgs, exec) => BATCH_TOOL_DEFINITION.execute.call(config, rawArgs, exec),
  })

  ctx.tools.register({
    ...SERVICE_TOOL_DEFINITION,
    execute: (rawArgs, exec) => SERVICE_TOOL_DEFINITION.execute.call(config, rawArgs, exec),
  })

  // A DSH plugin scope's disposer runs on normal host shutdown and plugin
  // unload. ExcelMcp's daemon/worker are separate processes, so DSH must ask
  // them to leave explicitly instead of abandoning them. The fallback in
  // stopService only terminates excelcli.exe; Microsoft Excel stays open.
  ctx.effect(() => async () => {
    try {
      const executable = resolveExecutable(config).executable
      await (deps.stopService ?? stopService)({
        executable,
        env: process.env,
        gracefulTimeoutMs: 4_000,
        exitWaitMs: 2_000,
        reason: 'dsh-dispose',
        ...(deps.manager ?? {}),
      })
    } catch {
      // Shutdown must never be blocked or failed by best-effort process cleanup.
    }
  }, 'dsh-excelcli: stop ExcelMcp on DSH exit')
}
