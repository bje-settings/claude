# lib

This directory holds the code shared between plugins. It is the one place to edit that code.
Each plugin holds copies of the files it imports, and of the files that those import, in
`plugins/<plugin>/src/lib/` (ADR 006). After an edit here, run `node scripts/sync-lib.ts` to
write the copies. `node scripts/sync-lib.ts --check` fails when a copy is missing, extra or
different, and `tests/repo/sync-lib.test.ts` runs it. Never edit a copy.

Each copy is a real file, not a link. So an installed plugin needs nothing at run time that the
plugin did not ship, whatever the install method.

**The Python code this directory ports was deleted at #127.** `plugins/gh/scripts/*.py`, its
`lib/`, and `plugins/gh/hooks/hook-io.py` are gone from the tree. The file and line references
below point to what they held at `cd0d515`. Each reference stays because it says where a rule came
from. Nothing here changed with the deletion.

Everything here **ships**. Each file takes no dependency. Each file imports nothing outside this
directory except node's own built-in modules. Today that means `node:util` in `args.ts`,
`node:child_process` in `process.ts`, `node:fs/promises` and `node:path` in `dependencies.ts`, and
`node:fs` and `node:path` in `discover.ts`.
`node-floor.ts`, `hook-output.ts`, `envelope.ts`, and `streams.ts` import nothing at all. `git.ts`
and `gh.ts` reach node only through `process.ts`.

Each file stays inside the erasable subset that node's type stripping handles: no `enum`, no
parameter properties, and no namespaces. The tests live in `tests/lib/`, not here, because each
plugin ships copies of these files (ADR 004). `lib/**/*.ts` is measured at 100 percent on lines,
branches, functions, and statements. The copies are not measured: in a test run,
`vitest.config.ts` sends each import of a copy here.

`tests/lib/fixtures/` holds the tiny programs that `tests/lib/process.test.ts` runs as real child
processes. One child sleeps. One child starts a child process of its own. One child exits before
it reads its stdin. Vitest and the coverage report skip these programs. Biome and `tsc` still
check them.

| Module | What it gives a plugin |
| --- | --- |
| `node-floor.ts` | The Node 22.18 floor. `assertNodeFloor` checks it for an entry point. `meetsNodeFloor` checks it for a hook that must stay silent. `belowFloorMessage` is the line a `SessionStart` hook writes instead, since it runs once. Imports nothing. |
| `dependencies.ts` | `absentDependencies` is a pure function over a plugin's declared table and a lookup. `which` is the lookup: an async `PATH` walk that gives a path or `null`. So no plugin keeps its own copy of the check (`.claude/rules/_design-principles.md`). `FileReads` is every filesystem read a `SessionStart` hook makes, async, so a test can give one that never answers. `withinDeadline`, `onPath` and `deadlineClock` keep each read inside the hook's one deadline (#267). A read that is late answers "could not be checked", never "absent". A row with `via: 'gh-extension'` names a gh extension, which is not on `PATH`. `isPresent` picks the lookup for a row. `hasGhExtension` reads `extensions/gh-<name>` under `ghDataDirectory`, the order gh itself uses (#469). |
| `hook-output.ts` | `emit` and `colour`, for a `SessionStart` hook's `systemMessage` and, when given one, `hookSpecificOutput.additionalContext`. The plugin prefix is a parameter, so more than one hook uses it. |
| `args.ts` | `parseArguments`, built on `node:util`'s `parseArgs`. It takes a declared option set. It returns an envelope. |
| `envelope.ts` | The answer a command gives back. Two renderers turn that answer into stdout, stderr, and an exit code. `failedOnThrow` turns a throw at an entry point into one stderr line and exit 1. |
| `process.ts` | `run`. It starts one child process, with no shell, with a cwd, an env, stdin, and a time bound. Its answer tells apart "could not start" from "ran and failed". `endOnceWritten` ends a hook process that a hung read still holds, after its output has left (#267). |
| `git.ts` | The git calls the ported scripts make more than once, built on `process.ts`. Not a full git SDK. |
| `discover.ts` | `discoverRepos`: the checkout roots in scope for a directory. `gitUnavailable` says why git cannot run at all. Built on `git.ts`. See "Repository discovery", below. |
| `streams.ts` | Writers that go quiet only on a broken pipe. Also UTF-8 stdin. |
| `gh.ts` | `GhClient` and `createGhClient`. One method exists per operation. `gh` is the transport. A failure throws a `GhError`. |
| `typesafe.ts` | `createJev`. The generic ask/usage transport for TypeSafe's System One endpoint. It retries, backs off, and redacts. A failure throws a `JevError`. |
| `jev.ts` | `JevClient` and `createJevClient`. The audit's five judgment questions, built on `typesafe.ts`. Includes request batches and answer parsers. |

## The floor guard is the one static import

```ts
// plugins/<plugin>/scripts/<plugin>.ts
import { assertNodeFloor } from '../src/lib/node-floor.ts'

assertNodeFloor(process.version)

const { run } = await import('../src/run.ts')
process.exitCode = run(process.argv.slice(2))
```

`import` declarations are hoisted. Node evaluates them before any statement in the file runs. A
second static import would load its whole module graph on the runtime the guard exists to refuse.
The user would then see a syntax error from inside a dependency, not the refusal sentence they
should read. `node-floor.ts` imports nothing. Everything else loads through `await import`, after
the check runs.

A hook takes the other half of this rule. It runs on every tool call in a session. It asks
`meetsNodeFloor` instead, and exits quietly. It does not write a refusal into someone's transcript
(ADR 001).

## Arguments and the envelope

```ts
const parsed = parseArguments(argv, {
  route: { type: 'string', default: 'view', choices: ['edit', 'view'] },
  theme: { type: 'string', default: 'default' },
})
if (parsed.outcome !== 'ok') return parsed // exit 2, the reason on stderr
```

`parseArguments` refuses a positional argument by design. No command today takes one. A stray word
on the command line is far more often a mistake in quoting than a real request.

`parseCommandLine(argv, spec)` is the same core, but with `allowPositionals: true`. It exists for
the one command that widens itself on purpose. That command is `plugins/audit`'s `/audit:context`
(#172, RFC 001), which takes the root it audits as a positional argument rather than inherit an
untested path. `parseCommandLine` answers with `Envelope<{ options; positionals: readonly
string[] }>`. `parseArguments` stays the no-positionals wrapper, so every other caller, including
`plugins/mermaid/src/subcommands/url.ts`, stays untouched.

Every declared option carries a default. So a parsed command line is never partial, and no command
needs a fallback branch for a flag nobody passed. A bad flag, a missing value, a stray positional
argument, or a value outside `choices`, all come back as `refused`. That is exit 2, the same status
Python's `argparse` already uses. A caller already set up to branch on that status needs no change.

An option that declares `choices` parses to those choices as a type, not to a bare `string`. A
command reads `parsed.value.route` without a proof of what the parser already refused.

Write a spec inline, or with `as const`. A spec annotated `: ArgSpec`, or written with `satisfies
ArgSpec`, widens the literal choices away and throws that narrowing out. Written the wrong way,
`tsc` refuses the spec at the call site itself. It does not silently answer with a plain index
signature instead.

A default outside its own option's choices is `failed`, not `refused`. That default is this code's
own mistake. A `refused` default would refuse every command line that left the flag off, even one
that named no bad flag at all. The defaults are checked before the command line is parsed, so a
broken spec is reported whatever the caller typed.

Three outcomes, because the scripts this file ports have three:

| Outcome | Status | Means |
| --- | --- | --- |
| `ok` | 0 | The payload is the answer. |
| `failed` | 1 | This code went wrong. |
| `refused` | 2 | The request cannot be carried out as asked. The reason says why. |

`renderJson` writes the payload as one line of JSON. `renderText` writes a payload that is already
the text to print. On a failure, both write **nothing** to stdout, and write the reason to stderr.
A caller that parses stdout can never read a refusal as a result. Neither renderer adds the
trailing newline. The entry point adds it.

## Running a child

```ts
const result = await run('pnpm', ['install', '--frozen-lockfile'], { cwd: root })
result.status // 0, or the package manager's own status, or 127 and 126 (below)
result.combined // both streams in arrival order, for a caller that wants one transcript
```

`run` starts one child process, with no shell, and gives back an answer, not an exception. Every
ported call site already has a branch for a child that failed. None of them wants a `try` block
around the call. Three properties are why this exists instead of `execFile`:

- **A bound that stays.** `{ timeoutMs }` starts the child detached. When the bound fires, `run`
  kills the whole process group, not just the one child this process holds. A `gh` call can
  poll in a loop, and the sync fan-out starts one child per repository. A kill of only the parent
  would leave those children active on the network long after the caller gave up. `timedOut`
  says whether the bound fired. `elapsedMs` says how long the child actually took, because a
  child that ended early did not wait for the full bound.
- **"Could not start" apart from "ran and failed."** `startFailure` carries node's own error code.
  `status` carries the shell's convention for the same fact: 127 for a command that is not there,
  126 for one that is there but will not run. That mapping comes from `lib/install.py`, kept so a
  caller's one-line reason reads the way it always did. It is also how a preflight check tells
  "git is not on PATH" apart from "git is on PATH and still will not run".
- **No output ceiling.** `spawn` reads a pipe until it ends. There is no `maxBuffer` to size, and
  no truncated answer to mistake for a complete one.
- **A pipe that failed is reported, never swallowed.** All three of the child's pipes carry the
  same listener. `streamErrors` holds every error that was not a broken pipe. A broken pipe means
  only that the reader left. Any other error means the bytes in hand may be fewer than the bytes
  the child wrote, and a child handed half its stdin still exits 0. `gh.ts` turns a non-empty
  `streamErrors` list into a `GhError`. `git.ts` folds it into `null`, like every other failure,
  and reports it that way: `git.ts` calls `run` directly, and this repository does not write a
  branch that no test can reach.

`git.ts` sits on top of `run` with the git calls the ported scripts make more than once: `gitOut`
(stdout without its trailing newlines, or `null` when git failed), `gitOk`, `gitLines`, `toplevel`,
`currentBranch`, `defaultBranch`, and `hasRef`. It also has `runGit`, for the one preflight check
that needs git's own words. `null` and `""` are different answers here, and both occur:
`show-ref --quiet` succeeds with no output at all, and a `git status` that could not run is not the
same as a clean tree.

Three helpers answer with a NAME: `toplevel`, `currentBranch`, and `defaultBranch`. Each folds `""`
into `null`, because a checkout root, the branch HEAD sits on, and the ref `origin/HEAD` points at,
are each either a name or nothing. The Python reads all three that way. A real git does not exit 0
and print nothing for these questions, but a git the caller put on PATH might, and that is the only
git these helpers have. `gitOut`, `gitOk`, `gitLines`, `hasRef`, and `runGit` do not fold their
answers, for the reason given above.

Four helpers ask about one repository: `toplevel`, `currentBranch`, `defaultBranch`, and `hasRef`.
Each takes a required `cwd` **and** a required `env`. `GIT_DIR` outranks both `cwd` and `git -C`
for everything the git directory holds. With `GIT_DIR` set, git reads that repository's HEAD, its
`origin/HEAD`, and its refs, whatever directory the call named. `toplevel` is the exception:
`GIT_DIR` with no `GIT_WORK_TREE` makes the current directory the top of the work tree, so
`--show-toplevel` still answers about `cwd`. `GIT_WORK_TREE` is the variable that displaces
`toplevel`'s answer instead.

git exports `GIT_DIR` and `GIT_INDEX_FILE` into every child of a hook. A pre-commit hook is one of
the places this suite runs. So the environment is named at each call, rather than left to whatever
the process inherited.

A required `env` buys only the naming, not the scrubbing. `env: process.env` satisfies the type, and
inside a hook it still carries `GIT_DIR` at full strength. Nothing in `git.ts` strips anything. It
cannot: `git.ts` calls `run` directly and has no seam for that.

Pass `process.env` when there is nothing to pin, which is what every ported call site does today.
A caller that must be insulated builds an environment with the `GIT_*` keys removed, the way
`harness/sandbox.ts` does for the suite. The section "Decisions not taken", below, covers the
scrubbing helper.

## Writing to a reader that may have gone

```ts
const output = createOutput(process.stdout, process.stderr)
output.out.write(line) // silently dropped once the reader has gone away
```

`cmd | head` closes the pipe partway through a report. In node, the failed write arrives as an
`error` event, not as an exception at the call site. There is nothing to wrap in a `try` block, and
with no listener node crashes with an internal stack trace. A writer here goes quiet on EPIPE, and
the run finishes normally. By then the jobs have already run, and to stop the loop would only lose
the account of them. stdout and stderr are guarded independently, so a lost reader on one does not
block the channel a real failure still needs to reach.

**Only EPIPE is swallowed.** A listener registered at all silences node's default crash for every
code on that stream, so this file re-throws `ENOSPC` and `EIO`. `streamFailures` holds that rule as
one exported pure function, so the writer here and the three child pipes in `process.ts` decide it
the same way. It answers with the account of the error: zero entries for a broken pipe, one entry
for everything else. That is what lets `process.ts` attach the same function with no arm a real
child cannot reach.

Two of `streams.py`'s three duties have no counterpart here. `tests/lib/streams.test.ts` pins each against a
real child, rather than assert it in prose: node writes strings as UTF-8 whatever the locale
says, and node opens `/dev/null` over a stdio descriptor that was closed before the process
started. `readStdinText` is the third duty, on the way in.

## Repository discovery

```ts
const found = await discoverRepos(target, env)
if (found.outcome === 'ok') for (const root of found.roots) syncOne(root)
```

Scope comes from the target, so no caller has to classify it. Inside a git repository, the answer
is that repository's checkout root. Outside one, it is each immediate subdirectory that is the
root of a checkout. Paths are symlink-resolved, because git reports resolved paths.

A target that is not a directory, and a target that cannot be read, are outcomes, not throws.
Each caller says a different sentence, with a different status, for each one. A missing git is
no root, the same answer as a directory with no checkouts in it. So a caller that must tell the
two apart asks `gitUnavailable` after discovery.

The gh plugin's `sync` and `hook-io.ts`, and the shepherd plugin's `discover` command, import
this file. So `/gh:sync` and `/shepherd:merge` resolve their scope by one rule.

## The `gh` client

```ts
const gh = createGhClient({ repository: 'acme/widgets' }) // or { cwd } for a checkout
const merged = await gh.listMergedPullRequests({ limit: 200 }) // every base; `base` is optional
```

The endpoints are named after the operation, not after gh's own argv, so the interface still works
when gh changes a flag. A command takes a `GhClient` as an argument, rather than build one itself. That is
what makes `createGhMock`, in the harness, swappable in for it (ADR 001, RFC 001 decision 3).

`repository` names the repository on every call, for commands that run from wherever the agent
started. `cwd` is for commands that have already changed into the checkout. `env` is for a caller
with an environment to pin, because `GH_REPO` displaces `cwd` the way `GIT_DIR` does. Left out, the
child inherits this process's own environment, which is what every ported call site gets today.

`boundMs` bounds every call the client makes that carries no bound of its own. Left out, a call
waits for gh as long as it takes. That was every endpoint's mode before this option existed, and
the `gh` plugin still uses it. `watch` is the one caller that sets it, fit to its own poll
interval (ruling 4, #295).

`createGhClient` reaches gh as `--repo` everywhere except `gh repo view`. That command has no
`--repo` flag, and takes the repository as its positional argument instead. That is why the two
`repo view` calls in the Python code are the only two of the ten that pass no `--repo`.

Failure is a thrown `GhError` that carries gh's own words. It is never a result envelope, and never
an empty list: "nothing matched" and "the answer could not be read" are different facts. The error
carries `status` (gh's exit status, or 127 and 126 when gh could not start), `cause` (the whole
run), and `detail`. A caller branches on one of these values, not on prose.

`detail` is gh's own account, WITHOUT the `gh <argv> failed: ` prefix the full message carries. A
command quotes `detail`, not `message`, in a one-line reason. The ordinary refusal is a single line
of stderr ("gh: API rate limit exceeded"), so tailing `message` would put the whole argv inside the
report.

Every member of `GhError` is public. `tsc` sees each file here under two paths: its own, and the
copy in `plugins/<p>/src/lib/`. A `private` or `protected` member would make the class nominal
per declaration, and the two identities would no longer be assignable to each other.

Two pull request inputs are required, where an optional one would let back in a defect this layer exists to
close. `listMergedPullRequests`'s `limit` is one: left out, gh substitutes 30, and the caller has
no number to judge saturation against, so a truncated window reads as a complete answer.
`updateBranch`'s `rebase` is the other: left out, gh writes a merge commit onto someone's head
branch. Every ported call site already passes both, so nothing here asks a caller for something
it does not have. The two remaining `limit` filters stay optional, because neither consumer
measures its own window.

`createGhClient` takes the process runner as an option. That option is the seam this directory's
own test suite substitutes. Through it, the suite exercises every endpoint, and every arm of every
failure, in-process, with nothing spawned and no `gh` on the machine.

### `issueStates`

```ts
const { states, unavailable } = await gh.issueStates({ numbers: [138, 164] })
// states: { '138': 'OPEN', '164': 'not_found' }
```

This is tier 0 of the context audit (#164/#170): every number's state, resolved through one or more
`gh api graphql` calls, in place of a `gh issue view` or `gh pr view` call per number. Owner and
name come from `viewRepository()`, not from a second `gh repo view --json owner,name` call.
`issueStates` splits `viewRepository()`'s `nameWithOwner` field on `/`; `REPOSITORY_FIELDS` already
carries that field. Numbers are batched at 100 per call (`ISSUE_BATCH`), each batch with its own
aliases, which start again from `i0`. GitHub rejects a GraphQL query by node count and complexity, not
by a fixed alias count, and 100 `state` fields sit far below either limit.

**Never throws.** A failure to resolve the repository, to reach `gh` at all, or to read what gh
printed, goes into `unavailable`, and never rejects the call. The one consumer reports on many
numbers at once, and a single bad chunk must not cost every other answer. `gh api graphql` exits 1
on a partial body that is still an answer, because one bad alias fails the whole call. So this
endpoint reads the body through `invoke`, never `succeeded`, whatever the exit status. A body with
no `data.repository` to align aliases against is `unavailable`, with `accountOf(result)` as the
reason, the same account every other failure in this file reads.

**One rule took two review rounds on the spike (#164) to get right, and this port's suite pins it
first:** an alias is `not_found` only when `errors` carries an entry of type `NOT_FOUND` whose
`path` ends in that alias.

Any other null or missing alias with an error beside it, such as a `FORBIDDEN`, a rate limit, or a
timeout, is left out of `states` entirely. A timeout carries no `path` at all. Each such error's
message folds into `unavailable` instead. `issueStates` never reports these as "this issue does not
exist": that report would be a finding invented out of a failure to ask.

A `NOT_FOUND` error on a named alias is a complete answer about that number. So it does not also
count toward `unavailable`.

A number's alias can also resolve to neither a recognised state nor a `NOT_FOUND` error. That
happens when the reply answers with something this endpoint does not read as a state, or leaves the
alias out with no error alongside it. Such a number is left out of `states` too, and, with no error
to fold in, out of `unavailable` as well. The caller reads a number missing from both sets the same
way the spike's own suite pins it (`refs.test.ts`, "leaves an unrecognised state out"): as
unresolved, not as a third, distinct outcome.

This endpoint ports the spike's `buildIssueQuery`, `parseIssueResponse`, and `parseIssueChunkBody`
as private helpers, adapted rather than copied. The spike's own endpoint never threw either, but it
called `execFileSync` directly and parsed what THAT call threw (`parseIssueChunkFailure`). Here,
the endpoint takes the argv through the injected `Runner` seam every other endpoint uses. That seam
answers, rather than rejects, so there is no caught error to parse a second way.

### `repositoryStatus`

```ts
const { repositories, unavailable } = await gh.repositoryStatus(['acme/widgets'], { boundMs: 4_000 })
// repositories['acme/widgets'] -> { alerts: 1, dependencies: 2, mergedPullRequests: [...] }
```

This is the GitHub half of the gh plugin's SessionStart status line (#230). It reads three
fields for each `owner/name`: the open Dependabot alerts, and the open pull requests that
Dependabot opened. The third field is the heads of the last 100 merged pull requests. Like
`issueStates`, it sends one aliased `gh api graphql` query. `issueStates` has one alias per
number. This endpoint has one alias per repository (`r0`, `r1`, and so on).

`Repository.pullRequests` cannot filter by author. So the Dependabot count reads the authors of
the first 100 open pull requests, and it is `null` when there are more. A search can filter by
author, but it gives 0 for a renamed or transferred repository. One failed search also makes
the whole reply's `data` null.

One query names five repositories at most (`STATUS_BATCH`). Each repository asks for 100 pull
request rows, so a small batch stays far below GitHub's node limit. The batches go at the same
time, so the small batch costs no time. Each call stops at `boundMs`, through the runner's
`timeoutMs`, which kills the whole process group.

**Never throws.** A failure costs only what it touches:

- Some failures cost all the repositories of a batch. These are a body that cannot be read, a gh
  that did not start, a pipe that failed, and a call past its bound. The reason goes into
  `unavailable`. The other batches keep their answers.
- A repository that GitHub could not resolve is left out of `repositories`. Its error message goes
  into `unavailable`.
- A field that is not the shape the query asked for is `null`, and the other fields stay. A token
  that cannot read Dependabot alerts gets `null` there, and an entry in `errors`. gh then exits 1,
  and the body is still an answer. So this endpoint reads the body whatever the exit status, the
  same as `issueStates`.
- One merged pull request row that is not the shape asked for makes the whole list `null`. A list
  one row short could hide the row that proves a squash merge.

Owner and name go into the query as text. `JSON.stringify` writes each one as a GraphQL string. The hook's URL parser lets only letters, digits, `-`, `_` and `.` into a name, so no
name can end the quoted string.

### `listMilestones`, `listIssues` and `listOpenPullRequests`

```ts
const milestones = await gh.listMilestones()
const issues = await gh.listIssues({ milestone: '4' })
// issues.rows[0].blockedBy -> [{ number: 127, state: 'CLOSED' }]
```

These are the sweep's three reads (#130). `listMilestones` reads the open milestones, with their
open and closed issue counts. `listIssues` reads open issues, with their labels, their `blockedBy`
and `blocking` relationships, and the pull requests that would close them. `listOpenPullRequests`
reads every open pull request, with its head and base. It also reads `files`, the first 100
paths the pull request changes, and `filesComplete`. That flag is false when more exist, or when
GitHub gives no list. A `files` connection of the wrong shape makes the row unreadable.
Each answers `{ rows, unavailable }`, the {@link PagedResult} shape `issueStates`
established, and none of them throws. A sweep asks about
several milestones at once, and one page that could not be read must not cost every other answer.

These three endpoints use GraphQL, not REST, because `blockedBy` and `blocking` are issue
dependencies, and they exist in GraphQL alone. Owner, name, cursor, and milestone arrive as GraphQL
VARIABLES, not as text spliced into the query, unlike the aliases `issueStates` builds. An alias
has to be text, because a variable cannot name a field. A cursor is an opaque server string that
has no business inside a query body. One query string per endpoint also means the argv gh receives
is the same bytes on every page, which lets a captured reply be replayed against the argv that
asked for it.

`listOpenPullRequests` is its own endpoint, not a wider `listPullRequests`. That other endpoint's
field list carries neither `headRefName` nor `baseRefName`. A wider list would change what every
consumer that already uses it receives, for a question none of them asked.

An answer can be short in three ways. Each way is reported through `unavailable`, never by a thrown
error and never by silence.

- **A row that is not the shape the query asked for** is counted, never dropped in silence. A
  `blockedBy` or `blocking` connection with one unreadable entry makes the WHOLE issue unreadable.
  A blocker list that is one entry short would report a blocked issue as unblocked. That is the one
  mistake a sweep must not make.

  A `blockedBy` or `blocking` connection answered at exactly the 100 the query asks for is also
  unreadable, on the same grounds. Those connections carry no page signal, so a complete list and
  the first page of a longer one look the same, and the conservative reading is the only safe one.
  `blocking` is in this rule because a caller reads it to find which issues a round unlocks, so a
  short list here would under-claim, not misclassify. `labels` and the closing pull requests are
  reported with nothing concluded from their length, so they stay as read.

  The refused rows are one count with one reason: that they could not be read. The reason does not
  name which of the two causes refused each row. Both are rows this read will not report, and a
  reason that claimed the shape was wrong would send a reader after a parser that is not broken.
- **A page that wants a successor but names no cursor** ends the read, and says so. A second ask
  with the same cursor would ask the same question forever. A truncated set handed over with no
  reason would read as a complete one.
- **More than 20 pages** ends the read, and says so. That is 2,000 rows in one repository, far past
  anything a round sweeps. A `hasNextPage` field that never turns false is a loop this process must
  not stay in.

`milestoneNumber: "none"` is NOT the query for issues on no milestone. Verified against the API on
2026-09-21: that filter matches nothing, not the unassigned issues. A caller reads that set from an
unfiltered `listIssues()` call, and a filter on `milestone === null`.

### `searchPlanIssues` and `readPlanIssues`

```ts
const plans = await gh.searchPlanIssues()
const named = await gh.readPlanIssues([12, 13])
// plans.rows[0] -> { number, state, milestone, comments: [{ createdAt, firstLine }], truncated }
```

The reads behind `workstreams.ts rounds` (#376). Each row gives the first line of each of the
issue's newest 100 comments, oldest first. `truncated` is true for an issue with more comments
than were read.

- `searchPlanIssues` finds the open issues with a `plan, approved` comment. No repository
  connection filters issues by comment text, so this is a GitHub search, newest update first. `$q`
  carries `repo:<owner>/<name>`, and the connection is `data.search`, not
  `data.repository.<field>`. The search index can take a minute to see a new comment. Past 500
  issues, the read stops and says so.
- `readPlanIssues` reads named issues directly, open or closed, one alias per number. It sees a
  new comment at once. A number that is not a positive whole number, or not an issue, is named
  under `unavailable`. An empty list reads nothing.

A row that is not the shape asked for is counted under `unavailable`, as for the sweep's reads.

### `listOpenPullRequestHeads`

```ts
const heads = await gh.listOpenPullRequestHeads()
// heads.rows[0] -> { number, title, head, headSha, base, draft, crossRepository, checks }
```

Every open pull request, with the full oid of its head commit and the checks on that commit. One
paginated GraphQL read answers it all. The `watch` subcommand makes this read once for each poll,
and `intersect` makes it once for each run. So one poll is one view of every head at one time. It
is not one read for each pull request.

`crossRepository` says whether the head branch is in a fork. A fork's branch can have the name of
a branch in this repository. The name alone does not say which branch it is.

It is its own endpoint, not a wider `listOpenPullRequests` (round 10 ruling P8). The sweep's
acceptance test replays that endpoint by its exact argv, the query text included. A wider query
would break the replay. It would also change what the sweep gets, for a question the sweep does
not ask.

A check list longer than the 100 the query asks for makes its row unreadable. `unavailable` counts
it with the other rows that could not be read. A check list cut short could leave out the one
required context that failed. A watch would then conclude a head that did not pass.

### `listOpenPullRequestLinks`

```ts
const links = await gh.listOpenPullRequestLinks()
// links.rows[0] -> { number, head, base, crossRepository }
```

Every open pull request as a link of a stack: its head, its base, and whether the head is in a
fork. `pr-state` walks these links down to the stack bottom (#398). The read has no checks. So
another pull request's long check list cannot make this read short. Only a row of the wrong shape
does.

### `requiredContexts`, `viewPullRequestDetail` and `listWorkflowRuns`

```ts
const { contexts } = await gh.requiredContexts({ branch: 'main' })
const { pullRequest } = await gh.viewPullRequestDetail({ pullRequest: 178 })
const runs = await gh.listWorkflowRuns({ branch: 'wktr-133-ws-review' })
```

These are the review loop's three reads (#133). Each answers with its rows or its record beside an
`unavailable` sentence, and none of them throws, for the same reason as the sweep reads. The loop
reads all three on every tick. One that could not be read must cost only its own fact, and nothing
else.

`requiredContexts` uses REST (`repos/{owner}/{name}/rules/branches/{branch}`), because GraphQL
exposes no equivalent. It asks PER BRANCH, not per repository, which is the whole point of it.
Verified against this repository on 2026-09-22: `main` must pass nine contexts, while
`wktr-130-ws-sweep`, a topic branch of the kind every stack layer is based on, must pass none. A
caller that read the default branch's list would report the wrong answer for exactly the pull
requests a stack is made of. An EMPTY list is therefore an answer, not a failure.

`requiredContexts` reads a 403 that names the plan limit as a branch with no rulesets: no
contexts and no `unavailable` (#414). The message is "Upgrade to GitHub Pro or make this
repository public to enable this feature." A private repository of a free organization gets
it, and a plan that lacks rulesets has none that require a check. The match needs those
words and a status of 403. Any other answer that is not a list stays
`unavailable`, with the body's status and message in the sentence, such as
`(403: Resource not accessible by personal access token)`. `gh api` prints that body to
stdout and exits non-zero, which `restJson` reads on purpose.

`requiredContexts`, `requiredReviews`, `mergeMethods` and `mergeQueue` read every page of that
endpoint (#513), with `per_page=100&page={n}`. A page of fewer than 100 rules ends the read. The
plan-limit body means "no rules" on page 1 only. A later page that fails, is not a list, or is the
plan-limit body makes the whole answer `unavailable`. It is never a short list. The read stops at
20 pages, and says so in `unavailable`.

`requiredContexts` unions the contexts of every `required_status_checks` rule. One rule that could
not be read costs the whole answer, not just its own context, because a required context dropped in
silence is a pull request reported green that the ruleset would in fact refuse.

```ts
const { reviews } = await gh.requiredReviews({ branch: 'main' })
// reviews -> { approvals: 1, codeOwner: true, threadResolution: true, lastPush: false }
```

`requiredReviews` reads the same endpoint for the `pull_request` rules (#465). It answers the
highest `required_approving_review_count`. Each flag is true when any rule sets it:
`require_code_owner_review`, `required_review_thread_resolution` and
`require_last_push_approval`. No `pull_request` rule, and the plan-limit 403, are a count of 0
with three false flags. Every other refusal is null `reviews`, with the `unavailable` sentence
of `requiredContexts`. One rule with a field of the wrong type costs the whole read, and its
sentence names the pull-request rule. It is a second method, so the contract of
`requiredContexts` and its caller `pr-state` does not change.

`viewPullRequestDetail` makes one GraphQL round trip for the refs, the head commit and its check
rollup, the unresolved review threads, and the comments. It is not `viewPullRequest`: that
endpoint's `--json` field list carries neither ref name, and cannot carry review threads at all,
since thread resolution exists in GraphQL alone. A check run and a commit status are read into one
`CheckContext` shape (`name`/`status`/`conclusion` against `context`/`state`), told apart by which
fields answered, not by `__typename`. A commit status has no status of its own, and its `PENDING`
and `EXPECTED` states are carried as NO conclusion, because both mean the check has not concluded,
and `CheckContext` promises null for that case. A reader that matched conclusions against the set
that satisfies a required check would otherwise call a preview deployment that is still in
progress a failure.

`CheckContext` also carries `startedAt`: a check run's own `startedAt`, or a commit status's
`createdAt`, or null when GitHub answers neither. A re-run adds a second check under the same
name, and the rollup lists both. `plugins/workstreams/src/required-contexts.ts` `reportedAs` reads
`startedAt` to pick the later run, so a `gh stack push` that cancels a run in flight and starts a
new one never leaves the cancelled run as the answer.

A check run can also carry an optional `run`: the workflow run behind it. Both the detail and the
heads queries read it through the check suite. It holds the run's `id` (`databaseId`), the
workflow's `workflowId` (`databaseId`) and `workflow` name, the run's `createdAt`, and the
suite's `conclusion`. GraphQL's `WorkflowRun` has no conclusion field of its own. A commit status
has no `run`. A check run that no workflow made has none either: its suite answers a null
`workflowRun`. A run that lacks a field is read as no `run`. `required-contexts.ts`
`currentChecks` reads `run` to drop a cancelled run's checks once a newer run of the same
workflow exists on the head (#364, #370). Two workflow files can have one name, so it compares
`workflowId`.

The threads and the comments are separate fields, because they are separate facts: the enterprise
coverage bot posts a COMMENT on every pull request here. All three connections ask for `pageInfo`,
unlike the dependency connections in the sweep query. A list at the page ceiling here says so
through `unavailable`, rather than refused outright, because here there is a real page signal
to read.

`unresolvedThreads` carries one `{ author, bot }` row per unresolved thread. `bot` says
whether that thread's first comment came from a bot account, read straight from
`__typename`. This is not like a check run and a commit status, told apart by which fields
answered. GraphQL names the type here, so the parse reads it directly. An author GitHub no
longer names gives `bot: false`, the safe side. `workstreams pr-state` then holds the loop
at `fixing` only for a thread from a person, and names a bot's apart.

`viewPullRequestDetail` also answers `missing`. This is true only when GraphQL names the pull
request field itself NOT_FOUND. The check reads the error's own `path`, the same way
`notFoundAlias` reads it for `issueStates`, over many numbers at once. Verified live against this
repository on 2026-09-25. `gh api graphql` for pull request 99999 answers a null node beside a
NOT_FOUND error whose path ends at `pullRequest`. gh then exits 1.

Every other reason leaves `missing` false. A NOT_FOUND for a field nested under the pull request
is one such reason. A null node with no error, a malformed reply, an unresolved repository, and a
refused read are four more. A caller must not read a failed read, or an unrelated nested one, as
proof the number is gone.

`listWorkflowRuns` uses REST (`actions/runs`), because `listRuns` asks `gh run list` for a field
list that carries no `event`. So a caller cannot tell a `pull_request` run from a `push` run.
`listRuns` carries `headSha`, so `shepherd-status` can keep the longest run of each head (#463).
`listWorkflowRuns` filters with `?branch=`, never `?head_sha=`: that filter once answered nothing
for a head whose runs did exist, and cost a close-and-reopen and a whole CI run.

A row carries the run's `id`, `workflowId` and `createdAt` too. `required-contexts.ts`
`currentChecks` reads them to find a newer run that has made no check yet (#370). A row that
lacks one of them is unreadable.

A row that is not the shape REST promises is counted into `unavailable`, never dropped. A caller
that asserts a run exists for a head would otherwise read a dropped row as "no run".
`listWorkflowRuns` reads ONE page, newest first, bounded by `perPage`, and does not claim to be the
whole list. This repository held 1,733 runs when that was measured, and every caller wants the
recent ones, not all of them. Ask this endpoint only what the newest page can answer.

### `compareCommits`

```ts
const { comparison } = await gh.compareCommits({ base: 'dda20bc', head: 'a51ef71' })
```

`compareCommits` reads `repos/{owner}/{name}/compare/{base}...{head}?per_page=1` through REST.
It answers `{ comparison, unavailable }` and never throws. `comparison` holds GitHub's `status`
(`ahead`, `behind`, `diverged` or `identical`), the changed file names, and `filesAtLimit`.
`ahead` and `identical` mean the base is an ancestor of the head.

The file list comes on the first page only, so `per_page=1` reads one commit and the file list.
Verified live on 2026-10-03. GitHub lists 300 files at most. A list of that length sets
`filesAtLimit`, because it can be short. A renamed file gives its old name too, so a move out of
a directory is seen.

A reply with no documented `status`, no `files` list, or a file with no `filename` costs the
whole read. A changed file dropped in silence is a change a caller reads as absent. A compare
GitHub refused, such as one for an unknown commit, quotes GitHub's `message`.

`workstreams pr-state` reads it for the commits after the round 1 head (#356).

### `branchRef`

```ts
const { sha } = await gh.branchRef({ branch: 'dependabot/npm/dep-1' })
```

`branchRef` reads `repos/{owner}/{name}/git/ref/heads/{branch}` through REST. It answers
`{ sha, unavailable }` and never throws. `sha` is the ref's `object.sha`, the commit that the
branch points at. The name is percent-encoded whole: `%2F` reaches the branch `a/b` (verified
live on 2026-10-20). The endpoint answers an exact name only, so a prefix of a branch name is a
404.

A 404 still answers JSON. So a reply with no `object.sha` costs the read, and the reason quotes
GitHub's `status` and `message`. `shepherd-pr state` compares it with a pull request's
`headRefOid` (#467).

### `listRunJobs` and `commitDate`

```ts
const { rows } = await gh.listRunJobs({ run: '39508680057' })
// rows[0] -> { id, startedAt, completedAt, steps: [{ startedAt, completedAt }] }
const { date } = await gh.commitDate({ sha: 'eb0ee17' })
```

`listRunJobs` reads `repos/{owner}/{name}/actions/runs/{run}/jobs?per_page=100&page={n}` through
REST, from page 1 (#476). A short page, or `total_count` jobs, ends the read. It reads 20 pages
at most, the rule of `SWEEP_PAGES`. It answers `{ rows, unavailable }` and never throws. Each row
is a job with its `started_at` and `completed_at`, and the same two stamps for each step. GitHub
answers null for a stamp it has not set, and so does a row here. A job with no numeric `id` or no
`steps` list is left out and counted in `unavailable`. A page that fails, and the jobs past the
20th page, are in `unavailable` too. The rows of the pages read stay. A run that does not exist
is a 404 body, which `unavailable` quotes.

`commitDate` reads `repos/{owner}/{name}/commits/{sha}` and answers `{ date, unavailable }`, with
the committer date. `shepherd-pr wait` reads a step that starts or finishes as progress, and
measures a rollup with no stamp from the newer of that date and the pull request's `updatedAt`
(#466).

### `listOpenStacks`, `mergeMethods` and `mergeStack`

```ts
const { rows } = await gh.listOpenStacks()
// rows[0] -> { number: 472, base: 'main', layers: [{ number: 470, state: 'OPEN' }, ...] }
const { methods } = await gh.mergeMethods({ branch: 'main' }) // ['merge', 'squash']
const { accepted, output } = await gh.mergeStack({ stack: 472, method: 'squash' })
```

`listOpenStacks` reads the `stack` field of each open pull request through GraphQL, and answers
each stack once. GraphQL has no field that names a stack by its number. The layers come bottom
first, with each state. A merged entry stays in the stack (the probe on #469). A stack with more
entries than one page, or an entry with no pull request, costs its row, which `unavailable`
counts. It never throws.

`mergeMethods` reads the merge settings of the repository through GraphQL, and the
`allowed_merge_methods` of each `pull_request` rule of the branch through REST. It answers the
methods both allow, in GitHub's order, or a null `methods` with the reason. It never throws.

`mergeStack` runs `gh stack merge <stack> --yes --<method>`. The `gh stack` extension has no
`--repo` flag, so the client must have a `cwd` in the repository. `accepted` is true on exit 0.
When that output could not be read, `output` says so. A status other than 0 is
`accepted: false`, with gh's own words in `output`, or why gh could not run or was killed. It
never throws.
`shepherd-stack merge` is the one caller.

### `listPullRequestStatuses` and `createCommitStatus`

```ts
const { rows } = await gh.listPullRequestStatuses({ pullRequest: 178, prefix: 'workstreams/' })
// rows[0] -> { commit, context: 'workstreams/review-1', state: 'success', description: 'minor', createdAt }
await gh.createCommitStatus({ sha, context: 'workstreams/review-1', state: 'success' })
```

These are the review statuses of #377. `workstreams mark` writes one, and `workstreams pr-state`
reads them.

`listPullRequestStatuses` is a GraphQL read of the first 100 commits of one pull request. Each
row carries the commit, the context, the state in lower case, the description and `createdAt`,
and nothing else. It is its own query. A wider detail query would add a read to
each tick of `watch` and `pr-state`, for a question that only `pr-state` asks.

- `Status.contexts` gives only the newest status of each context on one commit. Measured on
  2026-10-13: the REST list of one commit gave two statuses of one context, and GraphQL gave one.
- A pull request with more than 100 commits keeps the rows read. `unavailable` says that a
  status on a later commit is not read, so a caller does not read the rows as the whole answer.
- A status of another prefix is not read past its context. So the shape of another system's
  status cannot cost the read.
- A commit whose status is not the shape asked for is counted in `unavailable`, never dropped.
  A review status dropped in silence reads as a round that did not run.
- A force-push takes its commits out of the pull request's commits. The read also reads the head
  that each of the first 100 force-pushes replaced (`HeadRefForcePushedEvent.beforeCommit`).
  A commit below that head is not read. A replaced head that GitHub no longer gives is counted
  in `unavailable`. The rows come in read order: the replaced heads by force-push, then the
  commits, oldest first. So a replaced head can come before an older commit.

`createCommitStatus` is a REST write (`POST repos/{owner}/{name}/statuses/{sha}`). It throws a
`GhError`, as the other writes do. A status cannot be deleted, and GitHub keeps 1000 at most for
one sha and context.

### The merge queue reads

```ts
const { queue } = await gh.mergeQueue({ branch: 'main' }) // null: no queue
const { path } = await gh.workflowRunPath({ run: '43462283009' }) // '.github/workflows/ci.yml'
const { text } = await gh.fileText({ path: '.github/workflows/ci.yml', ref: 'main' })
const { files } = await gh.pullRequestFiles({ pullRequest: 510 })
const { entry } = await gh.mergeQueueEntry({ pullRequest: 510 }) // null: not in a queue
const { rows } = await gh.mergeQueueRemovals({ pullRequest: 510 }) // [{ reason, createdAt }]
```

These are the reads of #503. `shepherd-status` reads the first four. None of them throws. A
read that failed is null, with the reason in `unavailable`.

- `mergeQueue` reads the endpoint of `requiredContexts`, and answers the first `merge_queue`
  rule with its seven parameters in camel case. No such rule, and the plan-limit 403, are a null
  `queue` with no reason. A rule with a parameter of the wrong type costs the read. It is a
  second method, for the reason `requiredReviews` gives, so it is one more read.
- `workflowRunPath` reads `actions/runs/{run}` for the workflow file of one run. A check name is
  not a workflow name: a matrix leg is named by its matrix value. So a caller maps a check to
  its workflow through the run in the check's link.
- `fileText` reads `contents/{path}?ref={ref}`, with each path segment encoded, and decodes the
  base64. A directory, a file of more than 1 MB (REST gives it with the encoding `none` and no
  content), and a 404 are a null `text`. An empty text is only an empty file.
- `pullRequestFiles` reads REST `pulls/{number}/files`, 100 a page, with the old path of a
  renamed file. It is not `gh pr diff --name-only`, which fetches the whole diff and gives no
  sign of a cut. REST lists 3000 files at most. A list at that size, and a page that fails, are a
  null `files`: a short list cannot prove that two pull requests share no file.
- `mergeQueueEntry` reads `PullRequest.mergeQueueEntry { enqueuedAt state position }`. A null
  entry on a pull request that GraphQL gives is an answer. A pull request it does not give is not.
- `mergeQueueRemovals` reads the newest 100 `RemovedFromMergeQueueEvent` items, oldest first.
  `reason` is a free `String` in the schema, and can be null, so a caller matches it as text.
  When older removals were not read, `unavailable` says so.

### `enqueuePullRequest`

```ts
const { entry, unavailable, failure } = await gh.enqueuePullRequest({ pullRequest: 512, expectedHeadOid })
// entry -> { enqueuedAt, state: 'QUEUED', position: 2 }, or null with why
// failure -> null with an entry, else 'refused', 'unsent' or 'unknown'
```

The one write of #503 (answer 2). It reads the node id of the pull request, then sends the
GraphQL `enqueuePullRequest` mutation with `expectedHeadOid`. GitHub then refuses a head that
moved after the caller read it. The mutation never sets `jump`, so the entry goes to the back of
the queue. It can only add to a queue. It never merges, so it is not `gh pr merge`, which merges
at once when the queue rule goes away.

It never throws, as `mergeStack` does not. A null `entry` has a reason in `unavailable`, and
`failure` says what the reason proves:

- `refused`: the reply has GitHub's `errors` messages, and no entry.
- `unsent`: the node id could not be read, so no mutation went out.
- `unknown`: the mutation timed out, its reply is not JSON, or the reply has no entry and no
  error. The write can have landed.

A reply with an entry and errors gives both, with a null `failure`. The entry is the answer.
`shepherd-pr enqueue` is the one caller.

## The TypeSafe transport and the Jev client

```ts
const jev = createJevClient({ apiKey: process.env.TYPESAFE_API_KEY ?? '' })
const { classifications, failures } = await jev.classify(units, 'per_unit')
```

Two files port the context-audit spike (#164, `spike/context-audit/jev.ts` and `questions.ts`).
They split the way `lib/process.ts` and `lib/gh.ts` split. `typesafe.ts` is the generic
`POST /v1/systemone` transport: `ask(state, questions)` and `usage()`, retried and redacted, with
no idea what a question is *about*. `jev.ts` is the audit's own client, built on `typesafe.ts`,
that knows the five judgment questions and their answers.

Nothing outside these two files needs to know the split exists. `jev.ts` re-exports `AnswerBag`,
`Entry`, and `TypeSafeOptions` from `typesafe.ts`, so a caller reaches both files through one
import.

**`typesafe.ts`.** `createJev(options)` takes `apiKey`, and, for a test, every other knob that
could otherwise sit in a branch nothing could steer: `fetch`, `sleep`, `random`, and `timeoutMs`.

A 429, a 529, or one of the proxy-layer 5xx codes (500, 502, 503, 504), is retried with full-jitter
backoff (`backoffMs`), capped at 30 seconds before jitter. A server-stated `Retry-After` header,
given in seconds or as an HTTP date (`retryAfterMs`), wins over the computed backoff. That header
value is itself capped at 120 seconds, since that number is the server's own choice, not this
code's. A timeout abort (`AbortSignal.timeout`) is a transport failure, and is retried the same way
a network error is.

A malformed 2xx body, and a 2xx body that fails to read, are each a non-retryable `JevError` that
carries the real status. In both cases, the request was already billed and answered, just not the
way the contract promises, so a resend of it would only bill it again.

`requests` counts logical calls, one per `ask`. `attempts` counts every HTTP attempt, including
retries. The two counts stay separate, because a call retried twice is one request and three
attempts.

`typesafe.ts` redacts the API key, both bare and as `Bearer <key>`, from every string it attaches
to a thrown `JevError`. That covers a server's error body, a foreign `Error#message` that happens
to echo a request header, and a malformed body that happens to contain the key. `JevError` carries
`status` (0 for a transport failure that never got a response) and `body`. Like `GhError`, it has no
private member: `tsc` sees a class exported from `lib/` under two identities, its real path and
the copy at `plugins/<p>/src/lib/typesafe.ts`, and a `private` or `protected` field would make
the two identities no longer assignable to each other.

**`jev.ts`.** `JevClient` wraps `typesafe.ts`'s `ask` with the five per-unit judgments (`kind`,
`volatile`, `self_contained`, `evidence`, `multi_assertion`), the pair check, and the evidence
check. It sends these in either of two request shapes: `per_unit` sends one request per unit;
`per_section` sends one request per heading path, batched against a token budget
(`batchSections`).

The instructions and criteria for all seven questions are copied VERBATIM from the spike's
`questions.ts`. They were tuned against the live model. Every measurement the spike made depends on
the wording, which must stay exactly as it is. That includes the measurement that Jev has no
question-count limit of its own, and refuses first on the 64k token budget, with HTTP 400
`max_tokens_exceeded`. A
pull request that touches this prose is reviewed as a rubric change, not as a refactor.

`lib/` cannot import a plugin, so the `Unit` type these methods take is not
`plugins/audit/src/types.ts`'s `Unit`. `JevUnit` is the minimal structural shape the client actually
reads off a unit: `id`, `file`, `headingPath`, `leadIn`, `prev`, `next`, `text`, and
`refs: { value: string }[]`. The plugin's richer `Unit` satisfies `JevUnit` structurally, with no
import in either direction.

`judgePair` and `judgeEvidence` answer with the bare `ChoiceAnswer`, not the spike's `PairJudgment`
or `EvidenceJudgment`. Those wrapper types carry a candidate's ids and similarity, or a unit's
source and excerpt: facts the plugin already has. The plugin attaches the verdict to that context
itself; that step is its own job.

`classify`'s failure rule ports the spike's `cli.ts` `classifyUnits`. Every request is settled on
its own (`Promise.allSettled`), so one bad request never costs the others. A **rejected request**
loses only the units it covered; those units are simply absent from `classifications`. `classify`
records one failure for that request, naming the request and not each unit, because the request is
what actually failed. A unit whose answer DID arrive but does not parse, such as an unknown option,
an out-of-range probability, or a NaN confidence, gets its own failure instead, named by the unit,
since that unit alone is what is wrong.

Every parser, `readChoice` and `readNoul`, refuses rather than defaults. A Noul or a probability
outside `[0, 1]`, a non-finite value, an array where an object is expected, or a chosen option with
no probability of its own: each of these throws an `Error`. None of them is clamped or filled in
with zero in silence.

An option that Jev omits from `probabilities`, because it scored zero, DOES read as `0`. That is
the one omission the API's own contract promises. The chosen option's own probability is the one
field that is never defaulted, because an answer that names its choice but carries no confidence in
it is not an answer this code can trust.

## Decisions not taken

Each decision below is recorded, not fixed, with the condition that reopens it. `lib/` gets only
what has a user now (round 5 ruling 2, round 6 ruling 4). A fix written before anything calls it is
the argument RFC 001 decision 3 records against this whole directory.

- **No helper builds an environment with the `GIT_*` and `GH_*` keys removed.** `RepoOptions`
  requires an `env`, and `GhClientOptions` accepts one. Both document that naming an environment is
  not the same as scrubbing it. The only worked scrub in the tree is `harness/sandbox.ts`, which is
  test code and does not ship. No Python call site scrubs anything: every one of them inherits its
  environment. A helper written here now would be a typed function with no caller.

  **Reopens at** the `hook-io.py` port (#127 layer 4). That is the first consumer that genuinely
  must not answer about the hook's own `GIT_DIR`. It is therefore where such a helper earns its
  place, and its tests.
- **`OptionSpec` admits `choices` on a boolean, and admits an empty `choices` list.** The union's
  boolean arm does not declare `choices`. But TypeScript's excess property check accepts a property
  that any member of the union declares, so `{ type: 'boolean', choices: [...] }` still
  type-checks, and the parser then ignores it. `choices: []` infers `never` and refuses every value
  instead. Neither case is reachable from a spec any command writes today.

  **Reopens when** a command declares a boolean option with `choices`, or builds a `choices` list
  from a value instead of a literal written by hand. At that point the spec must refuse both cases at
  the call site, not only at the first command line that hits them.
- **The floor comparison's patch term is unpinned.** `compareTriples` compares the patch number, and
  `NODE_FLOOR` is 22.18.**0**. So every candidate patch compares greater than or equal, and no test
  can tell a correct patch comparison from one that ignores patch entirely.

  **Reopens when** the floor moves to a release with a non-zero patch, such as a 22.18.1 that fixes
  type stripping. That is the first time the patch term decides an answer, so the comparison then
  needs its own test example either way.

## Running

```bash
pnpm test                                        # the whole TypeScript suite, with coverage
pnpm exec vitest run tests/lib                   # this directory's tests alone
pnpm exec tsc -p tsconfig.json                   # types
pnpm exec biome ci . --error-on-warnings         # lint and format
```
