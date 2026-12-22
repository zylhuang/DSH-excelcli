/**
 * Record the README demo from a completely blank, already-open Excel workbook.
 *
 * Usage:
 *   node scripts/record_video_demo.mjs --session=<id> --ffmpeg=<ffmpeg.exe>
 *   node scripts/record_video_demo.mjs --session=<id> --check
 *
 * The screen recording captures the full desktop. DSH is expected at the right
 * screen edge, topmost but inactive; Excel must be foreground so its rendering
 * keeps up with COM edits. All mutations use the pinned excelcli binary:
 * layout/formulas once, conditional-format rules once, then plain value writes
 * only. The visible colour changes are produced by Excel's conditional formats.
 */

import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runExcelcli } from '../src/excelcli.js'
import {
  LAYOUT_COMMANDS,
  RENAME,
  ROWS,
  RULE_COMMANDS,
  SHEET,
  completeStatusCommand,
  readSummaryCommand,
  reviseDecemberCommand,
  targetCommand,
} from './demo_recipe.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argv = Object.fromEntries(process.argv.slice(2).map(arg => {
  const index = arg.indexOf('=')
  return index === -1 ? [arg.replace(/^--/u, ''), 'true'] : [arg.slice(2, index), arg.slice(index + 1)]
}))
const session = argv.session
const ffmpeg = argv.ffmpeg
const checkOnly = argv.check === 'true'
if (!session || (!checkOnly && !ffmpeg)) {
  console.error('Usage: node scripts/record_video_demo.mjs --session=<id> --ffmpeg=<ffmpeg.exe>')
  process.exit(2)
}

const recordingDir = join(root, '.test-output', 'recording')
mkdirSync(recordingDir, { recursive: true })
const rawVideo = join(recordingDir, 'raw.mp4')
const eventsFile = join(recordingDir, 'events.json')
const sleep = ms => new Promise(done => setTimeout(done, ms))

async function invoke(args, label, timeoutMs = 30_000) {
  const result = await runExcelcli(args, { timeoutMs })
  if (!result.ok) throw new Error(`${label}: exit ${result.exitCode}\n${result.stderr}\n${result.stdout}`)
  let envelope
  try { envelope = JSON.parse(result.stdout.trim()) } catch {
    throw new Error(`${label}: expected one JSON envelope, got:\n${result.stdout.slice(0, 1200)}`)
  }
  if (envelope.success !== true) {
    throw new Error(`${label}: command reported failure:\n${result.stdout.slice(0, 2400)}`)
  }
  return envelope.data
}

async function batch(commands, label) {
  const inputFile = join(recordingDir, 'build-commands.json')
  writeFileSync(inputFile, JSON.stringify(commands))
  const result = await runExcelcli(['-q', 'batch', '--session', session, '--input', inputFile, '--stop-on-error'], { timeoutMs: 120_000 })
  if (!result.ok) throw new Error(`${label}: batch exit ${result.exitCode}\n${result.stderr}\n${result.stdout.slice(0, 4000)}`)
  const results = result.stdout.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).map(line => JSON.parse(line))
  if (results.length !== commands.length) throw new Error(`${label}: expected ${commands.length} results, got ${results.length}`)
  results.forEach((entry, index) => {
    if (entry.success !== true) throw new Error(`${label}: command ${index} failed: ${JSON.stringify(entry)}`)
  })
}

const summaryRows = data => data.values
function assertInitialSummary(data) {
  const rows = summaryRows(data)
  const total = rows[0]
  if (total[1] !== 326 || total[2] !== 383 || total[3] !== 439 || total[5] !== 460 || total[6] !== '0 / 6') {
    throw new Error(`Unexpected initial totals: ${JSON.stringify(total)}`)
  }
  const cards = rows[3]
  if (cards[0] !== 439 || cards[2] !== '华东' || cards[4] !== 460 || cards[6] !== '0 / 6') {
    throw new Error(`Unexpected initial cards: ${JSON.stringify(cards)}`)
  }
}
function assertRevisedSummary(data) {
  const rows = summaryRows(data)
  const total = rows[0]
  if (total[1] !== 326 || total[2] !== 383 || total[3] !== 497 || total[5] !== 460 || total[6] !== '0 / 6') {
    throw new Error(`Unexpected revised totals: ${JSON.stringify(total)}`)
  }
  const cards = rows[3]
  if (cards[0] !== 497 || cards[2] !== '华南' || cards[4] !== 460 || cards[6] !== '0 / 6') {
    throw new Error(`Unexpected revised cards: ${JSON.stringify(cards)}`)
  }
}
function assertCompleteSummary(data) {
  const rows = summaryRows(data)
  const total = rows[0]
  if (total[3] !== 497 || total[6] !== '6 / 6' || rows[3][6] !== '6 / 6') {
    throw new Error(`Unexpected completed totals: ${JSON.stringify(total)} / ${JSON.stringify(rows[3])}`)
  }
}

// Preflight only; this is read-only.
const inspected = await invoke(['-q', 'workbook', 'inspect', '--session', session, '--include-sheets', 'true'], 'preflight')
const sheetNames = inspected.sheets.items.map(item => item.name)
if (!sheetNames.includes('Sheet')) throw new Error(`Expected the blank workbook sheet named Sheet, got ${JSON.stringify(sheetNames)}`)

const events = []
let origin = 0
const elapsed = () => Math.round(performance.now() - origin)
const event = (caption, kind = 'command', phase) => {
  const entry = { tMs: elapsed(), kind, caption }
  if (phase !== undefined) entry.phase = phase
  events.push(entry)
  console.log(`${String(elapsed()).padStart(5)} ms  ${caption}`)
}

let ff
let ffDone
let ffStderr = ''
if (!checkOnly) {
  origin = performance.now()
  ff = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '0',
    '-offset_x', '0', '-offset_y', '0', '-video_size', '3840x2295', '-i', 'desktop',
    '-vf', 'scale=1600:-2:flags=lanczos',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-an', rawVideo,
  ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true })
  ff.stderr.on('data', chunk => { ffStderr += chunk.toString() })
  ffDone = new Promise((resolveDone, rejectDone) => {
    ff.once('error', rejectDone)
    ff.once('close', code => code === 0 ? resolveDone() : rejectDone(new Error(`ffmpeg exited ${code}\n${ffStderr}`)))
  })
  await sleep(1050)
}

event('user prompt  ›  根据第四季度上报的数据，汇总数据', 'intro',
  'Prompt received — build the summary from a completely blank workbook')
await sleep(420)

event('sheet rename  ›  Sheet → Q4 Sales', 'command',
  'Build the summary model — formulas and number formats first')
await invoke(['-q', ...RENAME, '--session', session], 'rename sheet')
await sleep(110)

event('batch  ›  headers · regions · formulas · layout · number formats')
await batch(LAYOUT_COMMANDS, 'layout batch')
await sleep(160)

event('window set-zoom  ›  Q4 Sales  →  84%')
await invoke(['-q', 'window', 'set-zoom', '--session', session, '--sheet-name', SHEET, '--zoom', '84'], 'zoom')
await sleep(100)

const ruleCaptions = [
  'conditionalformat add-rule  ›  B6:D11 revenue heatmap',
  'conditionalformat add-rule  ›  H6:H11 vs-target scale',
  'conditionalformat add-rule  ›  STATUS = PENDING  →  amber',
  'conditionalformat add-rule  ›  STATUS = DONE  →  green',
]
for (let index = 0; index < RULE_COMMANDS.length; index += 1) {
  event(ruleCaptions[index])
  // Individual calls keep the timeline observable and verified one rule at a time.
  const rule = RULE_COMMANDS[index]
  const args = ['-q', 'conditionalformat', 'add-rule', '--session', session]
  for (const [key, value] of Object.entries(rule.args)) {
    const flag = '--' + key.replace(/[A-Z]/gu, letter => '-' + letter.toLowerCase())
    if (typeof value === 'number' || typeof value === 'boolean') args.push(flag, String(value))
    else args.push(flag, String(value))
  }
  await invoke(args, ruleCaptions[index])
  await sleep(55)
}
await sleep(100)

let firstValueEvent = true
for (const row of ROWS) {
  event(`range set-values  ›  ${row.region}  B${row.row}:D${row.row}  ←  ${row.values.join('  ·  ')}`, 'command',
    firstValueEvent ? 'Fill reported Q4 figures — conditional fills appear as values land' : undefined)
  firstValueEvent = false
  await invoke([
    '-q', 'range', 'set-values', '--session', session, '--sheet-name', SHEET,
    '--range-address', `B${row.row}:D${row.row}`, '--values', JSON.stringify([row.values]),
  ], `${row.region} values`)
  await sleep(35)
}

event('range set-values  ›  targets + PENDING  F6:G11')
await invoke([
  '-q', 'range', 'set-values', '--session', session, '--sheet-name', SHEET,
  '--range-address', 'F6:G11', '--values', JSON.stringify([[90, 'PENDING'], [75, 'PENDING'], [100, 'PENDING'], [70, 'PENDING'], [60, 'PENDING'], [65, 'PENDING']]),
], 'targets and pending status')
let summary = await invoke(['-q', 'range', 'get-values', '--session', session, '--sheet-name', SHEET, '--range-address', 'A13:H16'], 'initial summary')
assertInitialSummary(summary)
event('Initial summary  →  TOTAL 439  ·  TOP REGION 华东  ·  DONE 0 / 6', 'result')
await sleep(520)

event('range set-values  ›  revise DEC: 华南 88→124  ·  西南 64→86', 'command',
  'Revise reported figures — the values change, colours and formulas follow')
await invoke([
  '-q', 'range', 'set-values', '--session', session, '--sheet-name', SHEET,
  '--range-address', 'D8:D9', '--values', '[[124],[86]]', '--overwrite-policy', 'allow',
], 'revise December values')
summary = await invoke(['-q', 'range', 'get-values', '--session', session, '--sheet-name', SHEET, '--range-address', 'A13:H16'], 'revised summary')
assertRevisedSummary(summary)
event('Excel recalculates  →  TOTAL 497  ·  TOP REGION 华南  ·  GROWTH 52%  ·  VS TARGET 108%', 'result')
await sleep(560)

event('range set-values  ›  mark all six regions  →  DONE', 'command',
  'Mark regions DONE — conditional formatting turns statuses green')
await invoke([
  '-q', 'range', 'set-values', '--session', session, '--sheet-name', SHEET,
  '--range-address', 'G6:G11', '--values', JSON.stringify(ROWS.map(() => ['DONE'])), '--overwrite-policy', 'allow',
], 'status DONE')
summary = await invoke(['-q', 'range', 'get-values', '--session', session, '--sheet-name', SHEET, '--range-address', 'A13:H16'], 'completed summary')
assertCompleteSummary(summary)
event('Conditional formatting  →  six green DONE cells  ·  DONE 6 / 6', 'result')
await sleep(420)

event('Real Excel.  Real formulas.  Conditional formatting.  Values only.', 'final',
  'Real Excel.  Real formulas.  Conditional formatting.')
if (!checkOnly) {
  await sleep(1600)
  ff.stdin.write('q')
  const hardStop = setTimeout(() => { try { ff.kill() } catch {} }, 5000)
  await ffDone
  clearTimeout(hardStop)
  writeFileSync(eventsFile, JSON.stringify({ rawVideo, events }, null, 2))
  console.log(`recording complete: ${rawVideo}`)
  console.log(`events: ${eventsFile}`)
} else {
  console.log('recipe check complete')
}
