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
  runExcelcli,
} from './src/excelcli.js'

export const name = 'dsh-excelcli'
export const inject = ['tools', 'skills']

/**
 * Optional advanced override. Without it the pinned @sbroenne/excelcli
 * dependency installed beside this package is used.
 */
export const Config = z.object({
  cliPath: z.string().min(1).description('Absolute path to a different local excelcli.exe. Leave unset to use the pinned dependency.'),
})

const TOOL_NAME = 'excelcli'
const SKILL_NAME = 'excelcli-live'
const SKILL_FILE = fileURLToPath(new URL('./skills/excelcli-live/SKILL.md', import.meta.url))
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u

const TOOL_DESCRIPTION =
  'Run the Windows ExcelMcp excelcli executable against live desktop Microsoft Excel. ' +
  'Pass an argv array, not a shell string. Use the excelcli-live skill for workbook work; start with ["--help"] ' +
  'or a command help action to discover current syntax. Returns exitCode, bounded stdout/stderr, and timeout status. ' +
  'Requires desktop Excel 2016 or later in this Windows desktop session. Changes are applied by Excel and have no tool-level undo.'

const ARGS_DESCRIPTION =
  'Argument vector passed unchanged to excelcli, for example ["--help"], ["-q","session","discover"], or ' +
  '["-q","workbook","get-info","--session","<id>"]. Never pass one command string. Use absolute workbook paths.'

const TIMEOUT_DESCRIPTION =
  `Timeout in milliseconds (integer ${MIN_TIMEOUT_MS}–${MAX_TIMEOUT_MS}; default ${DEFAULT_TIMEOUT_MS}). ` +
  'On timeout the foreground CLI process is stopped and the result has exitCode 124 and timedOut true.'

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
    return runExcelcli(args.args, {
      timeoutMs: args.timeoutMs,
      signal: exec.signal,
      ...(this?.cliPath === undefined ? {} : { cliPath: this.cliPath }),
    })
  },
}

/**
 * @param {any} ctx
 * @param {{ cliPath?: string } | undefined} [config]
 */
export function apply(ctx, config = {}) {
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
}
