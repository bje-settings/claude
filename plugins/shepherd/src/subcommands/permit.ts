// The command function behind the shepherd plugin's `PreToolUse` hook.
// `hooks/permit.ts` calls it with the process's own edges, so a test calls
// it with no process (ADR 001, `.claude/rules/type-ts.md`).
//
// The `shepherd-prs` agent runs `shepherd.ts` through Bash. The `allowed-tools`
// of the merge skill reaches the skill's session only, so the agent's first
// write (`rebase`) can meet a refusal in auto mode (#487). This hook allows
// that one call at the hook layer.
//
// **A grant is a security boundary.** This is the reverse of the workstreams
// guard, which never allows. Here a document on stdout is an `allow`, and
// nothing else writes there. So every path that is not a clear match ends in
// silence: no output, status 0. A silent hook leaves the call to the permission
// rules and the classifier, as before. The deny and ask rules of the person
// still apply to an `allow` (hooks.md, "PreToolUse decision control").
//
// An `allow` needs all five:
// 1. the tool is `Bash`. The matcher in `hooks.json` also names
//    `PowerShell`, because the `claude/hooks-matcher-bash-without-powershell`
//    lint rule asks for both. A PowerShell call gets silence here;
// 2. the call does not ask to run outside the sandbox. An `allow` can skip
//    the prompt for that request (permission-modes.md, "Actions no mode
//    auto-approves", lists it only for one setting). So
//    `dangerouslyDisableSandbox` must be absent or `false`;
// 3. `agent_type` is `shepherd:shepherd-prs`, and `agent_id` is a string
//    that is not empty. A session that starts with `--agent` has an
//    `agent_type` and no `agent_id` (hooks.md, "Common input fields"). So
//    only the subagent gets the `allow`, as in the workstreams guard;
// 4. the command starts with `node "<root>/scripts/shepherd.ts" `, where
//    `<root>` is `CLAUDE_PLUGIN_ROOT` of this hook. Before this check, the
//    hook removes spaces at the start, and spaces and newlines at the end.
//    It removes no other character, because the shell keeps them in a word.
//    One variable can come before `node`: `SHEPHERD_CI_SECONDS=`, one or
//    more ASCII digits, and one space. Each call runs in a new shell, so
//    `wait` and `settle` send it this way (ruling 9 on #487). Any other
//    text before `node` gets silence;
// 5. the rest is a list of plain words or quoted words, split by single
//    spaces. It is an allow-list of characters, not a list of operators to
//    refuse, so a shell feature that nobody thought of is refused too. A
//    word has ASCII letters, digits and `_ . : @ % + = , / -`. A quoted word has
//    the same characters and spaces, inside double quotes: a repository path
//    with a space is such a word. No quoted word has a quote, a backslash,
//    `$` or a backtick. Glob characters, `~` and `!` are outside both lists.
//    This refuses a legitimate call that holds any other character. That call
//    goes to the classifier, as it does today.
//
// The hook does not read the subcommand. Every `shepherd.ts` subcommand and
// action gets the `allow`, `merge` and `enqueue` too (ruling 3 on #487). A
// new subcommand gets it with no change here.
import type { Output } from '../lib/streams.ts'

/** The agent this hook binds, in the plugin-scoped `agent_type` form. */
export const BOUND_AGENT = 'shepherd:shepherd-prs'

/** What the hook says about the call. A person reads it. */
export const REASON = "shepherd: the shepherd-prs agent's own shepherd.ts call"

/** A bare word of an argument. */
const WORD = '[A-Za-z0-9_.:@%+=,/-]+'

/** A double-quoted word. It holds spaces, and no quote, backslash, `$` or
 *  backtick. */
const QUOTED = '"[A-Za-z0-9_.:@%+=,/ -]*"'

/** The whole argument list: one or more words, split by single spaces. */
const ARGUMENTS = new RegExp(`^(?:${WORD}|${QUOTED})(?: (?:${WORD}|${QUOTED}))*$`)

/** The one variable that can come before `node`: the agent's CI time, in
 *  ASCII digits, then one space (ruling 9 on #487). */
const CI_SECONDS = /^SHEPHERD_CI_SECONDS=[0-9]+ /

/** The root is a path that this hook can write inside double quotes. */
const SAFE_ROOT = /^\/[A-Za-z0-9_.:@%+=,/ -]*$/

/** The one text this hook answers `allow` with. */
export const allowance = (): string =>
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: REASON,
    },
  })

/** A value as a string, or `null` for any other type. */
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/**
 * The `allow` document for this payload, or `null` for silence. It never
 * throws: a payload that is not an object, or not JSON, is silence.
 */
export const permitted = (payload: string, root: string | undefined): string | null => {
  if (root === undefined || !SAFE_ROOT.test(root)) return null
  let document: unknown
  try {
    document = JSON.parse(payload)
  } catch {
    return null
  }
  if (typeof document !== 'object' || document === null) return null
  const call = document as Record<string, unknown>
  if (call.tool_name !== 'Bash' || call.agent_type !== BOUND_AGENT) return null
  if (typeof call.agent_id !== 'string' || call.agent_id === '') return null
  const input = call.tool_input
  if (typeof input !== 'object' || input === null) return null
  const fields = input as Record<string, unknown>
  const sandbox = fields.dangerouslyDisableSandbox
  if (sandbox !== undefined && sandbox !== false) return null
  const command = text(fields.command)
  if (command === null) return null
  const start = `node "${root}/scripts/shepherd.ts" `
  const trimmed = command.replace(/^ +|[ \n]+$/g, '')
  const variable = CI_SECONDS.exec(trimmed)
  const rest = variable === null ? trimmed : trimmed.slice(variable[0].length)
  if (!rest.startsWith(start)) return null
  return ARGUMENTS.test(rest.slice(start.length)) ? allowance() : null
}

/** The edges this command reads. */
export interface PermitEdges {
  readonly stdin: () => Promise<string>
  readonly env: NodeJS.ProcessEnv
  readonly output: Output
}

/**
 * Read the payload, decide, and write the decision. Always 0. A failure
 * leaves stdout empty, and its account goes to stderr.
 */
export const runPermit = async (edges: PermitEdges): Promise<number> => {
  try {
    const allow = permitted(await edges.stdin(), edges.env.CLAUDE_PLUGIN_ROOT)
    if (allow !== null) edges.output.out.write(`${allow}\n`)
  } catch (error) {
    edges.output.err.write(
      `shepherd permit: ${error instanceof Error ? error.message : String(error)}; no decision.\n`,
    )
  }
  return 0
}
