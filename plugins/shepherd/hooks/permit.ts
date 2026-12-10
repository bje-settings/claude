// The entry point for the shepherd plugin's `PreToolUse` hook. `hooks.json`
// runs it directly on every Bash and PowerShell tool call. The command
// function allows Bash only. It holds no decisions:
// `src/subcommands/permit.ts` is the hook, and it takes the process's own
// edges as arguments. The tests call it there, with no process.
//
// **One static import, and it is the floor guard.** Node evaluates every
// `import` declaration before any statement here runs. A second static
// import would load its whole module graph on the runtime that this guard
// must refuse. This file calls `meetsNodeFloor`, not `assertNodeFloor`.
// `assertNodeFloor` throws, and this hook runs on each tool call. So under
// the floor this exits 0 in silence.
//
// **Nothing in here may allow a tool call by accident.** An `allow` is a
// JSON document on stdout, and nothing else writes there. Any failure
// leaves stdout empty, and the call goes on to the permission rules. An
// error inside the `try` writes to stderr, where Claude Code keeps its
// debug log, and the status stays 0. A failure in an `await import` exits
// non-zero from node itself. `hooks.json`'s `; exit 0` absorbs that, and
// stdout stays empty.
import { meetsNodeFloor } from '../src/lib/node-floor.ts'

if (meetsNodeFloor(process.version)) {
  const { createOutput, readStdinText } = await import('../src/lib/streams.ts')
  const { runPermit } = await import('../src/subcommands/permit.ts')

  // Both streams are guarded here, not at each write (`lib/streams.ts`).
  const output = createOutput(process.stdout, process.stderr)

  try {
    process.exitCode = await runPermit({
      stdin: () => readStdinText(process.stdin),
      env: process.env,
      output,
    })
  } catch (error) {
    output.err.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
    process.exitCode = 0
  }
}
