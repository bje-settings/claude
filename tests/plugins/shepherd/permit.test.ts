// The one spawned contract test for the shepherd plugin's `PreToolUse`
// hook entry point, and the wiring `hooks.json` carries for it.
// `subcommands/permit.test.ts` runs the decisions in process. This file runs
// the process boundary: the floor guard, both streams and the exit status.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { pluginFile } from '#harness/paths.ts'
import { createSandbox } from '#harness/sandbox.ts'
import { runScript } from '#harness/spawn.ts'
import { allowance } from '#shepherd/subcommands/permit.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const HOOK = pluginFile('shepherd', 'hooks', 'permit.ts')
const HOOKS_JSON = pluginFile('shepherd', 'hooks', 'hooks.json')
const OLD_NODE_VERSION = path.join(HERE, '..', 'gh', 'fixtures', 'old-node-version.ts')
const ROOT = pluginFile('shepherd')

const payload = (command: string, agent = 'shepherd:shepherd-prs'): string =>
  JSON.stringify({
    tool_name: 'Bash',
    agent_id: 'agent_01',
    agent_type: agent,
    tool_input: { command },
  })

const withRoot = () => {
  const sandbox = createSandbox()
  return { ...sandbox.env, CLAUDE_PLUGIN_ROOT: ROOT }
}

it('writes the allow, and nothing on stderr, for the agent own call', () => {
  const result = runScript(HOOK, {
    stdin: payload(`node "${ROOT}/scripts/shepherd.ts" shepherd-pr /work/repo 401 rebase`),
    env: withRoot(),
  })

  expect(result.status).toBe(0)
  expect(result.stdout).toBe(`${allowance()}\n`)
  expect(result.stderr).toBe('')
})

it('writes nothing for a chained command, another agent, no agent_id, or a missing root', () => {
  const chained = `node "${ROOT}/scripts/shepherd.ts" shepherd-pr /r 1 state && id`
  const plain = `node "${ROOT}/scripts/shepherd.ts" shepherd-pr /r 1 state`
  // The sandbox copies the test's own env, so the root is removed by name.
  const { CLAUDE_PLUGIN_ROOT: _root, ...noRoot } = createSandbox().env
  const noAgentId = JSON.stringify({
    tool_name: 'Bash',
    agent_type: 'shepherd:shepherd-prs',
    tool_input: { command: plain },
  })
  const cases = [
    { stdin: payload(chained), env: withRoot() },
    { stdin: payload(plain, 'workstreams:stream'), env: withRoot() },
    { stdin: noAgentId, env: withRoot() },
    { stdin: payload(plain), env: noRoot },
    { stdin: 'not json', env: withRoot() },
    { stdin: '', env: withRoot() },
  ]

  for (const one of cases) {
    const result = runScript(HOOK, one)
    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({
      status: 0,
      stdout: '',
      stderr: '',
    })
  }
})

it('writes nothing, and exits 0, when node is below the floor', () => {
  const result = runScript(OLD_NODE_VERSION, { args: [HOOK], env: withRoot() })

  expect(result.status).toBe(0)
  expect(result.stdout).toBe('')
  expect(result.stderr).toBe('')
})

it('wires the hook to shell calls, behind the silent guard', () => {
  const config = JSON.parse(readFileSync(HOOKS_JSON, 'utf8')) as {
    description: string
    hooks: Record<string, { matcher: string; hooks: { command: string; timeout: number }[] }[]>
  }
  const entries = config.hooks.PreToolUse ?? []
  // Spelled in two pieces because biome refuses a `${` inside a plain string.
  const expansion = `$${'{'}CLAUDE_PLUGIN_ROOT}`

  expect(entries).toHaveLength(1)
  // The lint rule asks for both names. The command function still allows Bash only.
  expect(entries[0]?.matcher).toBe('Bash|PowerShell')
  expect(entries[0]?.hooks.map((hook) => hook.command)).toEqual([
    `command -v node >/dev/null 2>&1 && node "${expansion}/hooks/permit.ts"; exit 0`,
  ])
  expect(entries[0]?.hooks.map((hook) => hook.timeout)).toEqual([10])
  expect(config.description).toContain('PreToolUse')
  expect(config.description).toContain('SessionStart')
})
