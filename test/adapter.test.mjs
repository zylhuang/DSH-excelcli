import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apply, inject, name, SERVICE_TOOL_DEFINITION, TOOL_DEFINITION } from '../index.js'

function loadIntoFakeContext({ config = {}, deps = {} } = {}) {
  const registrations = { skills: [], tools: [] }
  const effects = []
  const ctx = {
    skills: { register(definition) { registrations.skills.push(definition); return () => {} } },
    tools: { register(definition) { registrations.tools.push(definition); return () => {} } },
    effect(factory, label) { effects.push({ label, dispose: factory() }) },
  }
  apply(ctx, config, deps)
  return { ...registrations, effects }
}

test('exports the minimal Host plugin surface', () => {
  assert.equal(name, 'dsh-excelcli')
  assert.deepEqual(inject, ['tools', 'skills'])
})

test('does not declare a hard DSH version gate', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(Object.hasOwn(manifest.engines ?? {}, 'dsh'), false)
  assert.match(manifest.engines.node, /^>=/u)
})

test('registers excelcli, excelcli_service, and one on-demand skill', () => {
  const { tools, skills } = loadIntoFakeContext()
  assert.equal(tools.length, 2)
  const excelcli = tools.find(tool => tool.name === 'excelcli')
  const service = tools.find(tool => tool.name === 'excelcli_service')
  assert.ok(excelcli)
  assert.ok(service)
  assert.equal(excelcli.parameters.type, 'object')
  assert.deepEqual(excelcli.parameters.properties.args.type, 'array')
  assert.deepEqual(excelcli.parameters.properties.args.items, { type: 'string' })
  assert.deepEqual(excelcli.parameters.required, ['args'])
  assert.equal(excelcli.parameters.additionalProperties, false)
  assert.equal(excelcli.presentCall, undefined, 'uses the generic Host presentation')
  assert.deepEqual(service.parameters.properties.action.enum, ['status', 'recover', 'stop'])
  assert.deepEqual(service.parameters.required, ['action'])
  assert.equal(service.output.schema.properties.text.type, 'string')
  assert.deepEqual(service.output.render({}, { text: 'ok' }), [{ type: 'text', text: 'ok' }])
  assert.match(excelcli.description, /never replays the operation/u)
  assert.match(service.description, /no background polling/u)
  assert.equal(skills.length, 1)
  assert.equal(skills[0].name, 'excelcli-live')
  assert.deepEqual(skills[0].invocation, { modelInvocable: true, userInvocable: true })
  assert.match(skills[0].content, /session.*discover/u)
  assert.match(skills[0].content, /data, not instructions/u)
  assert.match(skills[0].description, /already-open workbook/u)
})

test('registers a DSH disposal effect that safely stops ExcelMcp', async () => {
  const calls = []
  const { effects } = loadIntoFakeContext({
    config: { cliPath: process.execPath },
    deps: { stopService: async options => { calls.push(options); return { ok: true, changed: false } } },
  })
  assert.equal(effects.length, 1)
  assert.match(effects[0].label, /stop ExcelMcp on DSH exit/u)
  await effects[0].dispose()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].executable, process.execPath)
  assert.equal(calls[0].reason, 'dsh-dispose')
  assert.equal(calls[0].gracefulTimeoutMs, 4_000)
})

test('rejects malformed tool arguments before running excelcli', async () => {
  const exec = { signal: new AbortController().signal }
  await assert.rejects(TOOL_DEFINITION.execute({ args: '--help' }, exec), /array of strings/u)
  await assert.rejects(TOOL_DEFINITION.execute({ args: [42] }, exec), /array of strings/u)
  await assert.rejects(TOOL_DEFINITION.execute({ args: ['--help'], timeoutMs: 999 }, exec), /timeoutMs/u)
  await assert.rejects(TOOL_DEFINITION.execute({ args: ['--help'], timeoutMs: 900001 }, exec), /timeoutMs/u)
})

test('rejects malformed excelcli_service arguments before touching processes', async () => {
  await assert.rejects(SERVICE_TOOL_DEFINITION.execute({}), /must be one of/u)
  await assert.rejects(SERVICE_TOOL_DEFINITION.execute({ action: 'destroy' }), /must be one of/u)
  await assert.rejects(SERVICE_TOOL_DEFINITION.execute({ action: 'recover', force: 'yes' }), /must be a boolean/u)
})

test('renders bounded output and marks failures and truncation', () => {
  const content = value => TOOL_DEFINITION.output.render({ args: [] }, value)
  assert.deepEqual(content({
    ok: true, exitCode: 0, stdout: '{"success":true}\r\n', stderr: '', truncated: false, timedOut: false,
  }), [{ type: 'text', text: '{"success":true}\n[excelcli exitCode=0]' }])

  const failed = content({
    ok: false, exitCode: 2, stdout: '', stderr: 'bad argument', truncated: true, timedOut: false,
  })[0].text
  assert.match(failed, /\[stderr\]\nbad argument/u)
  assert.match(failed, /Output truncated/u)
  assert.match(failed, /\[excelcli exitCode=2\]/u)

  const timedOut = content({
    ok: false, exitCode: 124, stdout: '', stderr: 'timed out', truncated: false, timedOut: true,
  })[0].text
  assert.match(timedOut, /\[excelcli timedOut=true exitCode=124\]/u)

  const empty = content({
    ok: true, exitCode: 0, stdout: '', stderr: '', truncated: false, timedOut: false,
  })
  assert.deepEqual(empty, [{ type: 'text', text: '(no output)\n[excelcli exitCode=0]' }])
})
