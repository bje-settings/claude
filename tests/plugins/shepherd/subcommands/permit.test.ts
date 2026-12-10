// The shepherd plugin's `PreToolUse` hook, in process. `../permit.test.ts`
// runs the process boundary. The hook is a grant, so most cases here prove
// that a call which is not a clear match gets no decision.
import { expect, it } from 'vitest'
import { captureOutput } from '#harness/output.ts'
import {
  allowance,
  BOUND_AGENT,
  permitted,
  REASON,
  runPermit,
} from '#shepherd/subcommands/permit.ts'

const ROOT = '/cache/bje/shepherd/0.17.0'
const SCRIPT = `node "${ROOT}/scripts/shepherd.ts"`

const payload = (command: unknown, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    agent_id: 'agent_01',
    agent_type: BOUND_AGENT,
    tool_input: { command },
    ...extra,
  })

it('allows each shepherd-pr action of the shepherd-prs agent', () => {
  for (const action of ['state', 'rebase', 'wait', 'settle', 'merged']) {
    expect(permitted(payload(`${SCRIPT} shepherd-pr /work/repo 401 ${action}`), ROOT)).toBe(
      allowance(),
    )
  }
})

it('allows a shepherd-stack call, a queue call and a trimmed command', () => {
  expect(permitted(payload(`${SCRIPT} shepherd-stack /work/repo 12 merge`), ROOT)).toBe(allowance())
  expect(
    permitted(payload(`${SCRIPT} shepherd-pr /work/repo 4 queue-wait 2026-12-09T10:00:00Z`), ROOT),
  ).toBe(allowance())
  expect(permitted(payload(`  ${SCRIPT} shepherd-pr /work/repo 4 state\n`), ROOT)).toBe(allowance())
  expect(permitted(payload(`${SCRIPT} shepherd-pr /work/repo 4 state \n `), ROOT)).toBe(allowance())
})

it('allows a quoted repository path that holds a space', () => {
  expect(permitted(payload(`${SCRIPT} shepherd-pr "/work/my repo" 4 state`), ROOT)).toBe(
    allowance(),
  )
})

it('allows each character of a bare word, and an empty quoted word', () => {
  for (const word of ['a_b', 'a.b', 'a:b', 'a@b', 'a%b', 'a+b', 'a=b', 'a,b', 'a/b', 'a-b']) {
    expect({
      word,
      got: permitted(payload(`${SCRIPT} shepherd-pr ${word} 1 state`), ROOT),
    }).toEqual({
      word,
      got: allowance(),
    })
  }
  expect(
    permitted(
      payload(`${SCRIPT} shepherd-pr /Users/me/Code/@bje/@org/my_repo/.claude/wt 4 state`),
      ROOT,
    ),
  ).toBe(allowance())
  expect(permitted(payload(`${SCRIPT} shepherd-pr "" 1 state`), ROOT)).toBe(allowance())
})

it('allows each character of a quoted word, and two quoted words', () => {
  for (const word of ['a_b', 'a.b', 'a:b', 'a@b', 'a%b', 'a+b', 'a=b', 'a,b', 'a/b', 'a-b']) {
    expect({
      word,
      got: permitted(payload(`${SCRIPT} shepherd-pr "${word} x" 1 state`), ROOT),
    }).toEqual({
      word,
      got: allowance(),
    })
  }
  expect(permitted(payload(`${SCRIPT} shepherd-pr "a" "b" state`), ROOT)).toBe(allowance())
  expect(permitted(payload(`${SCRIPT} shepherd-pr "/w/My repo 2" 1 state`), ROOT)).toBe(allowance())
})

it('is silent for a session that starts with --agent, which has no agent_id', () => {
  const command = `${SCRIPT} shepherd-pr /work/repo 401 rebase`
  const noId = JSON.stringify({
    tool_name: 'Bash',
    agent_type: BOUND_AGENT,
    tool_input: { command },
  })
  expect(permitted(noId, ROOT)).toBeNull()
  expect(permitted(payload(command, { agent_id: '' }), ROOT)).toBeNull()
  expect(permitted(payload(command, { agent_id: 7 }), ROOT)).toBeNull()
})

it('is silent for a call that asks to run outside the sandbox', () => {
  const command = `${SCRIPT} shepherd-pr /work/repo 401 rebase`
  const call = (sandbox: unknown) =>
    payload(command, { tool_input: { command, dangerouslyDisableSandbox: sandbox } })
  expect(permitted(call(true), ROOT)).toBeNull()
  expect(permitted(call('true'), ROOT)).toBeNull()
  expect(permitted(call(false), ROOT)).toBe(allowance())
})

it('is silent for whitespace at the ends that the hook does not remove', () => {
  for (const command of [
    ` ${SCRIPT} shepherd-pr /r 1 state`,
    `﻿${SCRIPT} shepherd-pr /r 1 state`,
    `\f${SCRIPT} shepherd-pr /r 1 state`,
    ` ${SCRIPT} shepherd-pr /r 1 state`,
    `\t${SCRIPT} shepherd-pr /r 1 state`,
    `\n${SCRIPT} shepherd-pr /r 1 state`,
    `${SCRIPT} shepherd-pr /r 1 state\r`,
    `${SCRIPT} shepherd-pr /r 1 state\t`,
    `${SCRIPT} shepherd-pr /r 1 state `,
  ]) {
    expect({ command, got: permitted(payload(command), ROOT) }).toEqual({ command, got: null })
  }
})

it('writes an allow document that names shepherd and the action', () => {
  expect(JSON.parse(allowance())).toEqual({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: REASON,
    },
  })
  expect(REASON).toBe("shepherd: the shepherd-prs agent's own shepherd.ts call")
})

it('allows a root with a space, or any character of the safe list', () => {
  for (const root of ['/Users/some one/cache/shepherd', '/Users/jane-doe_1/@a/b%c+d=e,f:g']) {
    expect({
      root,
      got: permitted(payload(`node "${root}/scripts/shepherd.ts" shepherd-pr /r 1 state`), root),
    }).toEqual({ root, got: allowance() })
  }
})

it('is silent for the main conversation and for other agents', () => {
  const command = `${SCRIPT} shepherd-pr /work/repo 401 rebase`
  const main = JSON.stringify({ tool_name: 'Bash', tool_input: { command } })
  expect(permitted(main, ROOT)).toBeNull()
  for (const agent of [
    'workstreams:stream',
    'general-purpose',
    'shepherd-prs',
    'shepherd:merge',
    'shepherd:shepherd-prs-x',
    'other:shepherd:shepherd-prs',
    'Shepherd:Shepherd-Prs',
    'shepherd:shepherd-prs ',
  ]) {
    expect({ agent, got: permitted(payload(command, { agent_type: agent }), ROOT) }).toEqual({
      agent,
      got: null,
    })
  }
  expect(permitted(payload(command, { agent_type: 7 }), ROOT)).toBeNull()
})

it('is silent for a different script, and for the right script under another root', () => {
  expect(permitted(payload(`node "${ROOT}/scripts/gh.ts" shepherd-pr /r 1 state`), ROOT)).toBeNull()
  expect(
    permitted(payload(`node "/other/root/scripts/shepherd.ts" shepherd-pr /r 1 state`), ROOT),
  ).toBeNull()
  expect(
    permitted(payload(`node "${ROOT}x/scripts/shepherd.ts" shepherd-pr /r 1 state`), ROOT),
  ).toBeNull()
  expect(
    permitted(payload(`bash "${ROOT}/scripts/shepherd.ts" shepherd-pr /r 1 state`), ROOT),
  ).toBeNull()
  expect(permitted(payload(`${SCRIPT}x shepherd-pr /r 1 state`), ROOT)).toBeNull()
  expect(permitted(payload(`${SCRIPT}`), ROOT)).toBeNull()
  expect(permitted(payload(`${SCRIPT}   `), ROOT)).toBeNull()
  expect(permitted(payload(`${SCRIPT}  shepherd-pr /r 1 state`), ROOT)).toBeNull()
  expect(permitted(payload(`echo hi; ${SCRIPT} shepherd-pr /r 1 state`), ROOT)).toBeNull()
})

it('allows one SHEPHERD_CI_SECONDS variable of digits before node', () => {
  for (const command of [
    `SHEPHERD_CI_SECONDS=900 ${SCRIPT} shepherd-pr /r 1 wait`,
    `SHEPHERD_CI_SECONDS=900 ${SCRIPT} shepherd-pr /r 1 settle`,
    `SHEPHERD_CI_SECONDS=0123456789 ${SCRIPT} shepherd-stack /r 12 wait`,
    `  SHEPHERD_CI_SECONDS=7 ${SCRIPT} shepherd-pr /r 1 wait\n`,
  ]) {
    expect({ command, got: permitted(payload(command), ROOT) }).toEqual({
      command,
      got: allowance(),
    })
  }
})

it('is silent for any other variable or text before node', () => {
  const tail = `${SCRIPT} shepherd-pr /r 1 wait`
  for (const command of [
    `SHEPHERD_CI_SECONDS= ${tail}`,
    `SHEPHERD_CI_SECONDS=9a ${tail}`,
    `SHEPHERD_CI_SECONDS=-1 ${tail}`,
    `SHEPHERD_CI_SECONDS=$X ${tail}`,
    `SHEPHERD_CI_SECONDS="900" ${tail}`,
    `SHEPHERD_WAIT_BOUND=900 ${tail}`,
    `shepherd_ci_seconds=900 ${tail}`,
    `XSHEPHERD_CI_SECONDS=900 ${tail}`,
    `SHEPHERD_CI_SECONDS=900 SHEPHERD_CI_SECONDS=900 ${tail}`,
    `SHEPHERD_CI_SECONDS=900 SHEPHERD_LOG_LINES=9 ${tail}`,
    `SHEPHERD_CI_SECONDS=900${tail}`,
    `SHEPHERD_CI_SECONDS=900  ${tail}`,
    `SHEPHERD_CI_SECONDS=900\t${tail}`,
    'SHEPHERD_CI_SECONDS=900',
    'SHEPHERD_CI_SECONDS=900 ',
    `export SHEPHERD_CI_SECONDS=900; ${tail}`,
    `export SHEPHERD_CI_SECONDS=900 && ${tail}`,
    `SHEPHERD_CI_SECONDS=900 ${tail} && id`,
    `SHEPHERD_CI_SECONDS=900 ${tail}; id`,
    `SHEPHERD_CI_SECONDS=900 ${tail} | cat`,
    `SHEPHERD_CI_SECONDS=900 ${tail} $(id)`,
    `SHEPHERD_CI_SECONDS=900 ${tail}\nid`,
  ]) {
    expect({ command, got: permitted(payload(command), ROOT) }).toEqual({ command, got: null })
  }
})

it('finds the variable at the start only, and the prefix at the start only', () => {
  // Text as long as the prefix itself. A check that finds the prefix
  // anywhere in the command would then read the right arguments after it.
  const before = `${'x'.repeat(`${SCRIPT} `.length - 1)} `
  expect(permitted(payload(`${before}${SCRIPT} shepherd-pr /r 1 state`), ROOT)).toBeNull()
  // Text as long as the variable, with the variable later in the arguments.
  // A search for the variable anywhere would cut this text from the start.
  const variable = 'SHEPHERD_CI_SECONDS=900 '
  const junk = 'touch /tmp/x; true '.padEnd(variable.length, 'z')
  expect(junk).toHaveLength(variable.length)
  expect(permitted(payload(`${junk}${SCRIPT} shepherd-pr /r 1 ${variable}wait`), ROOT)).toBeNull()
})

it('is silent for a chained, substituted, redirected or expanded command', () => {
  for (const tail of [
    'shepherd-pr /r 1 state && rm -rf /',
    'shepherd-pr /r 1 state; rm -rf /',
    'shepherd-pr /r 1 state | cat',
    'shepherd-pr /r 1 state || true',
    'shepherd-pr /r 1 state & true',
    'shepherd-pr /r 1 state\nrm -rf /',
    'shepherd-pr /r 1 state\rrm x',
    'shepherd-pr /r 1 $(id)',
    'shepherd-pr /r 1 `id`',
    'shepherd-pr /r 1 state > /tmp/x',
    'shepherd-pr /r 1 state < /tmp/x',
    'shepherd-pr /r 1 state 2>&1',
    'shepherd-pr "$HOME" 1 state',
    'shepherd-pr $HOME 1 state',
    'shepherd-pr "/r/$(id)" 1 state',
    'shepherd-pr "/r/`id`" 1 state',
    'shepherd-pr "/r\\" 1 state',
    'shepherd-pr /r/* 1 state',
    'shepherd-pr ~ 1 state',
    "shepherd-pr '/r' 1 state",
    'shepherd-pr /r 1 (state)',
    'shepherd-pr "/r"1 state',
    'shepherd-pr "/r 1 state',
    'shepherd-pr /r  1 state',
    'shepherd-pr /r 1 state!',
    'shepherd-pr /r 1 state\ttab',
    'shepherd-pr /r/{a,b} 1 state',
    'shepherd-pr /r/? 1 state',
    'shepherd-pr /r/[ab] 1 state',
    'shepherd-pr /r\\x 1 state',
    'shepherd-pr /r 1 state #x',
    'shepherd-pr "/r"x" 1 state',
    'shepherd-pr "a""b" 1 state',
    'shepherd-pr /r/{a 1 state',
    'shepherd-pr /r/[a 1 state',
    'shepherd-pr /r/(a 1 state',
    'shepherd-pr /r} 1 state',
    'shepherd-pr /r] 1 state',
    'shepherd-pr /r) 1 state',
    'shepherd-pr /r^ 1 state',
    'shepherd-pr /r/é 1 state',
  ]) {
    expect({ tail, got: permitted(payload(`${SCRIPT} ${tail}`), ROOT) }).toEqual({
      tail,
      got: null,
    })
  }
})

it('is silent for any other character inside a quoted word', () => {
  for (const c of "!*~;\n\t\r()&|<>{}#'?[]^ ") {
    const tail = `shepherd-pr "/r${c}x" 1 state`
    expect({ tail, got: permitted(payload(`${SCRIPT} ${tail}`), ROOT) }).toEqual({
      tail,
      got: null,
    })
  }
})

it('is silent for a tool that is not Bash', () => {
  const command = `${SCRIPT} shepherd-pr /r 1 state`
  for (const tool of ['Write', 'PowerShell', 'bash', 'BashOutput', undefined]) {
    expect({ tool, got: permitted(payload(command, { tool_name: tool }), ROOT) }).toEqual({
      tool,
      got: null,
    })
  }
})

it('is silent for a payload that is not a clear match', () => {
  expect(permitted('not json', ROOT)).toBeNull()
  expect(permitted('', ROOT)).toBeNull()
  expect(permitted('null', ROOT)).toBeNull()
  expect(permitted('"text"', ROOT)).toBeNull()
  const bound = { tool_name: 'Bash', agent_id: 'agent_01', agent_type: BOUND_AGENT }
  expect(permitted(JSON.stringify(bound), ROOT)).toBeNull()
  expect(permitted(JSON.stringify({ ...bound, tool_input: 'x' }), ROOT)).toBeNull()
  expect(permitted(payload(7), ROOT)).toBeNull()
  expect(permitted(payload(null), ROOT)).toBeNull()
})

it('is silent when the plugin root is missing, empty, relative or unsafe', () => {
  const command = `${SCRIPT} shepherd-pr /r 1 state`
  expect(permitted(payload(command), undefined)).toBeNull()
  expect(permitted(payload(command), '')).toBeNull()
  expect(permitted(payload(`node "rel/scripts/shepherd.ts" a`), 'rel')).toBeNull()
  expect(permitted(payload(`node "rel/dir/scripts/shepherd.ts" a`), 'rel/dir')).toBeNull()
  expect(permitted(payload('node "/r`id`/scripts/shepherd.ts" a'), '/r`id`')).toBeNull()
  const unsafe = '/x" ; evil ; echo "'
  expect(permitted(payload(`node "${unsafe}/scripts/shepherd.ts" a`), unsafe)).toBeNull()
  expect(permitted(payload('node "/$HOME/scripts/shepherd.ts" a'), '/$HOME')).toBeNull()
  for (const root of ['/r\\x', '/r\nx', '/r*', '/x"y', '/ré']) {
    expect({
      root,
      got: permitted(payload(`node "${root}/scripts/shepherd.ts" a`), root),
    }).toEqual({ root, got: null })
  }
})

it('writes the allow on one line, and nothing else, through runPermit', async () => {
  const output = captureOutput()

  const status = await runPermit({
    stdin: async () => payload(`${SCRIPT} shepherd-pr /r 1 state`),
    env: { CLAUDE_PLUGIN_ROOT: ROOT },
    output,
  })

  expect(status).toBe(0)
  expect(output.stdout()).toBe(`${allowance()}\n`)
  expect(output.stderr()).toBe('')
})

it('writes nothing, and exits 0, when the call is no match or the root is missing', async () => {
  const none = captureOutput()
  expect(
    await runPermit({
      stdin: async () => payload('ls'),
      env: { CLAUDE_PLUGIN_ROOT: ROOT },
      output: none,
    }),
  ).toBe(0)
  expect([none.stdout(), none.stderr()]).toEqual(['', ''])

  const noRoot = captureOutput()
  expect(
    await runPermit({
      stdin: async () => payload(`${SCRIPT} shepherd-pr /r 1 state`),
      env: {},
      output: noRoot,
    }),
  ).toBe(0)
  expect([noRoot.stdout(), noRoot.stderr()]).toEqual(['', ''])
})

it('writes nothing to stdout, and the reason to stderr, when the read fails', async () => {
  const error = captureOutput()
  expect(
    await runPermit({
      stdin: () => Promise.reject(new Error('stdin broke')),
      env: { CLAUDE_PLUGIN_ROOT: ROOT },
      output: error,
    }),
  ).toBe(0)
  expect(error.stdout()).toBe('')
  expect(error.stderr()).toBe('shepherd permit: stdin broke; no decision.\n')

  const other = captureOutput()
  expect(
    await runPermit({
      stdin: () => Promise.reject('plain'),
      env: { CLAUDE_PLUGIN_ROOT: ROOT },
      output: other,
    }),
  ).toBe(0)
  expect(other.stdout()).toBe('')
  expect(other.stderr()).toBe('shepherd permit: plain; no decision.\n')
})

it('exits 0, with the reason on stderr, when the stdout write throws', async () => {
  const captured = captureOutput()
  const status = await runPermit({
    stdin: async () => payload(`${SCRIPT} shepherd-pr /r 1 state`),
    env: { CLAUDE_PLUGIN_ROOT: ROOT },
    output: {
      ...captured,
      out: {
        ...captured.out,
        write: () => {
          throw new Error('stdout closed')
        },
      },
    },
  })

  expect(status).toBe(0)
  expect(captured.stdout()).toBe('')
  expect(captured.stderr()).toBe('shepherd permit: stdout closed; no decision.\n')
})
