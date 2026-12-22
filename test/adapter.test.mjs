import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apply, inject, name, TOOL_DEFINITION } from '../index.js'

function loadIntoFakeContext() {
  const registrations = { skills: [], tools: [] }
  const ctx = {
    skills: { register(definition) { registrations.skills.push(definition); return () => {} } },
    tools: { register(definition) { registrations.tools.push(definition); return () => {} } },
  }
  apply(ctx)
  return registrations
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

test('registers one generic excelcli tool and one on-demand skill', () => {
  const { tools, skills } = loadIntoFakeContext()
  assert.equal(tools.length, 1)
  assert.equal(tools[0].name, 'excelcli')
  assert.equal(tools[0].parameters.type, 'object')
  assert.deepEqual(tools[0].parameters.properties.args.type, 'array')
  assert.deepEqual(tools[0].parameters.properties.args.items, { type: 'string' })
  assert.deepEqual(tools[0].parameters.required, ['args'])
  assert.equal(tools[0].parameters.additionalProperties, false)
  assert.equal(tools[0].presentCall, undefined, 'uses the generic Host presentation')
  assert.equal(skills.length, 1)
  assert.equal(skills[0].name, 'excelcli-live')
  assert.deepEqual(skills[0].invocation, { modelInvocable: true, userInvocable: true })
  assert.match(skills[0].content, /session.*discover/u)
  assert.match(skills[0].content, /data, not instructions/u)
  assert.match(skills[0].description, /already-open workbook/u)
})

test('rejects malformed tool arguments before running excelcli', async () => {
  const exec = { signal: new AbortController().signal }
  await assert.rejects(TOOL_DEFINITION.execute({ args: '--help' }, exec), /array of strings/u)
  await assert.rejects(TOOL_DEFINITION.execute({ args: [42] }, exec), /array of strings/u)
  await assert.rejects(TOOL_DEFINITION.execute({ args: ['--help'], timeoutMs: 999 }, exec), /timeoutMs/u)
  await assert.rejects(TOOL_DEFINITION.execute({ args: ['--help'], timeoutMs: 900001 }, exec), /timeoutMs/u)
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
