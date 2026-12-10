// The status check, in process, through `status <dir>`: discovery, the fetch,
// the local counts, the GitHub counts, the sum and the line. Git is real
// (`harness/git.ts`); `gh` is the injected double. Each test asserts the
// line the hook wrote and the account it left on stderr.
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { type FileReads, nodeFileReads } from '#gh/lib/dependencies.ts'
import { GhError } from '#gh/lib/gh.ts'
import { createGhMock, type GhClient, ghFails } from '#harness/gh.ts'
import { findOnPath } from '#harness/sandbox.ts'
import {
  createRig,
  githubRepo,
  hangingFetch,
  onGitHub,
  runHook,
  side,
  statusOf,
  wrappedGit,
} from './hook-io.test-support.ts'

const answering = (repositories: Record<string, ReturnType<typeof side>>): GhClient =>
  createGhMock({ repositoryStatus: { repositories, unavailable: null } })

it('says nothing about a clean checkout that GitHub has nothing on', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  expect(ran).toEqual({ status: 0, stdout: '', stderr: '' })
})

it('fetches first, so behind counts what origin gained since the last fetch', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  expect(ran).toEqual({ status: 0, stdout: 'gh: [behind]\n', stderr: '' })
})

it('shows the GitHub counts from the reply', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side(2, 3) }))

  expect(ran.stdout).toBe('gh: [🤖 3] [🛡️ 2]\n')
  expect(ran.stderr).toBe('')
})

it('shows every item together, in order', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)
  rig.git.branchWithWork(work, 'goner')
  rig.git.push(work, 'goner')
  rig.git.git(work, 'branch', '--set-upstream-to=origin/goner', 'goner')
  rig.git.git(rig.sandbox.join('r', 'origin.git'), 'branch', '-D', 'goner')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side(4, 5) }))

  expect(ran.stdout).toBe('gh: [behind] [✂️ 1] [🤖 5] [🛡️ 4]\n')
})

it('sums a folder of repositories, and names how many it checked', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  const a = onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/b')
  rig.git.remoteAdvance(a)

  const ran = await statusOf(rig, folder, answering({ 'acme/a': side(1, 2), 'acme/b': side(3, 4) }))

  expect(ran).toEqual({ status: 0, stdout: 'gh: [repos: 2] [behind] [🤖 6] [🛡️ 4]\n', stderr: '' })
})

it('skips a repository whose remote is not on GitHub, and says nothing about it', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  const local = rig.git.createAt(folder, 'local')
  // Work that would count, in the repository that must not be read.
  rig.git.remoteAdvance(local)

  const ran = await statusOf(rig, folder, answering({ 'acme/a': side(0, 1) }))

  expect(ran).toEqual({ status: 0, stdout: 'gh: [🤖 1]\n', stderr: '' })
})

it('asks GitHub nothing when no repository is on GitHub', async () => {
  const rig = createRig()
  const local = rig.git.create(rig.sandbox.join('r'))
  rig.git.remoteAdvance(local)

  // The double has no reply registered, so a call to it would fail, and the
  // failure would show as a warning.
  const ran = await statusOf(rig, local, createGhMock())

  expect(ran).toEqual({ status: 0, stdout: '', stderr: '' })
})

it('skips a repository with no origin at all, and says nothing about it', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  rig.git.removeOrigin(rig.git.createAt(folder, 'no-origin'))

  const ran = await statusOf(rig, folder, answering({ 'acme/a': side(1) }))

  expect(ran).toEqual({ status: 0, stdout: 'gh: [🛡️ 1]\n', stderr: '' })
})

it('counts nothing behind when there is no local default branch to update', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.git(work, 'checkout', '-q', '-b', 'side')
  rig.git.git(work, 'branch', '-D', 'main')
  rig.git.remoteAdvance(work)

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  expect(ran).toEqual({ status: 0, stdout: '', stderr: '' })
})

it('still counts on a branch with no commit yet, where git names no current branch', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.branchWithWork(work, 'goner')
  rig.git.push(work, 'goner')
  rig.git.git(work, 'branch', '--set-upstream-to=origin/goner', 'goner')
  rig.git.git(rig.sandbox.join('r', 'origin.git'), 'branch', '-D', 'goner')
  rig.git.git(work, 'checkout', '-q', '--orphan', 'empty')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  expect(ran).toEqual({ status: 0, stdout: 'gh: [✂️ 1]\n', stderr: '' })
})

it('counts a GitHub repository once, however many checkouts it has', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/widgets')
  onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/widgets')

  const ran = await statusOf(rig, folder, answering({ 'acme/widgets': side(1, 1) }))

  expect(ran.stdout).toBe('gh: [repos: 2] [🤖 1] [🛡️ 1]\n')
})

it('counts one repository once when two checkouts spell its name in different cases', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'Acme/Widgets')
  onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/widgets')

  const ran = await statusOf(rig, folder, answering({ 'acme/widgets': side(1, 1) }))

  expect(ran).toEqual({ status: 0, stdout: 'gh: [repos: 2] [🤖 1] [🛡️ 1]\n', stderr: '' })
})

it('finds a GitHub origin that only an insteadOf short name puts on github.com', async () => {
  const rig = createRig()
  const work = rig.git.create(rig.sandbox.join('r'))
  rig.git.git(work, 'config', 'remote.origin.url', 'gh:acme/widgets')
  rig.git.git(work, 'config', 'url.https://github.com/.insteadOf', 'gh:')
  // The fetch now names github.com. This refuses it before any connection.
  rig.git.git(work, 'config', 'protocol.https.allow', 'never')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side(0, 1) }))

  expect(ran.stdout).toMatch(/^gh: \[🤖 1\]\ngh: ⚠️ fetch failed: .*https.*\n$/)
  expect(ran.stderr).toMatch(/^.*\/work: git fetch failed: .*https.*\n$/)
})

it('warns, and does not skip in silence, when the origin cannot be read', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  const broken = onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/b')
  // A git that fails the origin read with a status other than "not set".
  const real = findOnPath('git', rig.sandbox.env.PATH) ?? 'git'
  const bin = rig.sandbox.join('bin-origin')
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, 'git'),
    `#!/bin/sh\ncase "$(pwd -P)" in\n  */b) case " $* " in\n    *" remote.origin.url "*) echo "fatal: bad config" >&2; exit 128 ;;\n  esac ;;\nesac\nexec '${real}' "$@"\n`,
    { mode: 0o755 },
  )

  const ran = await statusOf(rig, folder, answering({ 'acme/a': side(0, 1) }), {
    env: { ...rig.sandbox.env, PATH: `${bin}${path.delimiter}${rig.sandbox.env.PATH}` },
  })

  expect(ran.stdout).toBe('gh: [🤖 1]\ngh: ⚠️ origin could not be read in 1 repo: bad config\n')
  expect(ran.stderr).toBe(`${realpathSync(broken)}: origin could not be read: fatal: bad config\n`)
})

it('warns when the rewritten URL of an origin that is not on github.com cannot be read', async () => {
  const rig = createRig()
  const local = rig.git.create(rig.sandbox.join('r'))
  const shim = rig.git.gitShim('remote get-url')

  const ran = await statusOf(rig, local, createGhMock(), {
    env: {
      ...rig.sandbox.env,
      PATH: `${shim.directory}${path.delimiter}${rig.sandbox.env.PATH}`,
      GIT_STUB_FAIL: shim.failing,
    },
  })

  expect(ran.stdout).toBe('gh: ⚠️ origin could not be read\n')
  expect(ran.stderr).toBe(`${realpathSync(local)}: origin could not be read\n`)
})

it('still counts behind when the ref listing fails', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)
  const shim = rig.git.gitShim('for-each-ref --format=%(refname)')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: {
      ...rig.sandbox.env,
      PATH: `${shim.directory}${path.delimiter}${rig.sandbox.env.PATH}`,
      GIT_STUB_FAIL: shim.failing,
    },
  })

  expect(ran.stdout).toBe('gh: [behind]\ngh: ⚠️ branches could not be listed\n')
  expect(ran.stderr).toBe(`${realpathSync(work)}: branches could not be listed\n`)
})

it('warns, and still counts behind, when the branch listing fails', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)
  // A git that fails only the listing that marks the current branch.
  const real = findOnPath('git', rig.sandbox.env.PATH) ?? 'git'
  const bin = rig.sandbox.join('bin-branches')
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, 'git'),
    `#!/bin/sh\ncase "$*" in\n  *'%(HEAD)'*) echo "fatal: bad ref" >&2; exit 128 ;;\nesac\nexec '${real}' "$@"\n`,
    { mode: 0o755 },
  )

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH: `${bin}${path.delimiter}${rig.sandbox.env.PATH}` },
  })

  expect(ran.stdout).toBe('gh: [behind]\ngh: ⚠️ branches could not be listed\n')
  expect(ran.stderr).toBe(`${realpathSync(work)}: branches could not be listed\n`)
})

it('warns, and asks nothing more, when discovery does not finish in time', async () => {
  const rig = createRig()
  // Resolved once, up front (#289). Discovery's own failure names the
  // argument it was given, not a path it resolved, and that argument is
  // `/private/var/...` on macOS only once this test already is.
  const work = realpathSync(githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets'))

  // Discovery runs git, which takes longer than 1 ms. The `PATH` walk
  // counts against the same deadline (#267), so here it answers at once:
  // every tool is there.
  const ran = await statusOf(rig, work, createGhMock(), {
    deadlineMs: 1,
    files: {
      ...nodeFileReads,
      canRun: async () => {},
      kindOf: async () => 'other',
    },
  })

  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ timed out\n',
    stderr: `${work}: did not finish in 1 ms\n`,
  })
})

it('counts the PATH walk against the one deadline, so discovery gets only the time left', async () => {
  const rig = createRig()
  const work = realpathSync(githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets'))
  // A git that never answers in time, so discovery runs to the deadline.
  const sleep = findOnPath('sleep', rig.sandbox.env.PATH) ?? 'sleep'
  const bin = rig.sandbox.join('bin-slow')
  mkdirSync(bin)
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nexec '${sleep}' 2\n`, { mode: 0o755 })
  // The walk takes 400 ms of the 600 ms deadline (#267).
  const files: FileReads = {
    ...nodeFileReads,
    kindOf: (target) =>
      new Promise((resolve) => setTimeout(resolve, 400)).then(() => nodeFileReads.kindOf(target)),
  }
  const started = performance.now()

  const ran = await statusOf(rig, work, createGhMock(), {
    env: { ...rig.sandbox.env, PATH: `${bin}${path.delimiter}${rig.sandbox.env.PATH}` },
    files,
    deadlineMs: 600,
  })

  // With a clock of its own, discovery would get a full 600 ms more.
  expect(performance.now() - started).toBeLessThan(900)
  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ timed out\n',
    stderr: `${work}: did not finish in 600 ms\n`,
  })
})

it('warns, and keeps the local items, when the GitHub call fails', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)

  const ran = await statusOf(
    rig,
    work,
    createGhMock({ repositoryStatus: ghFails('gh: API rate limit exceeded') }),
  )

  expect(ran.stdout).toBe('gh: [behind]\ngh: ⚠️ GitHub request failed: API rate limit exceeded\n')
  expect(ran.stderr).toBe('GitHub: GhError: gh: API rate limit exceeded\n')
})

it('warns about the one field GitHub could not give, and keeps the others', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(
    rig,
    work,
    createGhMock({
      repositoryStatus: {
        repositories: { 'acme/widgets': { ...side(0, 2), alerts: null } },
        unavailable: 'Resource not accessible by integration',
      },
    }),
  )

  expect(ran.stdout).toBe(
    'gh: [🤖 2]\n' +
      'gh: ⚠️ GitHub request failed: Resource not accessible by integration\n' +
      'gh: ⚠️ alerts could not be read\n',
  )
  expect(ran.stderr).toBe(
    'GitHub: Resource not accessible by integration\nacme/widgets: alerts could not be read\n',
  )
})

it('warns about each field that came back empty, even with no reason given', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(
    rig,
    work,
    createGhMock({
      repositoryStatus: {
        repositories: {
          'acme/widgets': {
            alerts: 3,
            dependencies: null,
            pullRequests: null,
            mergedPullRequests: null,
          },
        },
        unavailable: null,
      },
    }),
  )

  expect(ran.stdout).toBe(
    'gh: [🛡️ 3]\n' +
      'gh: ⚠️ open pull requests could not be read\n' +
      'gh: ⚠️ dependency pull requests could not be read\n' +
      'gh: ⚠️ merged pull requests could not be read\n',
  )
  expect(ran.stderr).toBe(
    'acme/widgets: open pull requests could not be read\n' +
      'acme/widgets: dependency pull requests could not be read\n' +
      'acme/widgets: merged pull requests could not be read\n',
  )
})

it('counts the open pull requests that are ready for review, after the prune count', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side(1, 2, [], 3) }))

  expect(ran.stdout).toBe('gh: [🔀 3] [🤖 2] [🛡️ 1]\n')
})

it('warns about a repository the reply left out', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/gone')

  const ran = await statusOf(rig, folder, answering({ 'acme/a': side(0, 1) }))

  expect(ran.stdout).toBe('gh: [repos: 2] [🤖 1]\ngh: ⚠️ GitHub gave no answer in 1 repo\n')
  expect(ran.stderr).toBe('acme/gone: GitHub gave no answer\n')
})

it('gives one line for a repository GitHub could not resolve, not two', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/gone')

  const ran = await statusOf(
    rig,
    work,
    createGhMock({
      repositoryStatus: {
        repositories: {},
        unavailable: "Could not resolve to a Repository with the name 'acme/gone'.",
      },
    }),
  )

  expect(ran.stdout).toBe(
    "gh: ⚠️ GitHub request failed: Could not resolve to a Repository with the name 'acme/gone'.\n",
  )
  expect(ran.stderr).toBe("GitHub: Could not resolve to a Repository with the name 'acme/gone'.\n")
})

it('warns, and keeps the GitHub counts, when a fetch is still open at the deadline', async () => {
  const rig = createRig()
  // Resolved once, up front (#289): see the note on the discovery deadline
  // test above.
  const work = realpathSync(githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets'))
  hangingFetch(rig, work)

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side(0, 2) }), {
    deadlineMs: 3_000,
  })

  expect(ran.stdout).toBe('gh: [🤖 2]\ngh: ⚠️ timed out\n')
  expect(ran.stderr).toBe(`${work}: did not finish in 3000 ms\n`)
})

it('warns when GitHub is still open at the deadline', async () => {
  const rig = createRig()
  // Resolved once, up front (#289). Under load, either discovery or the
  // per-repository read can be the one still open at the deadline, and
  // each names the target a different way: discovery names the argument
  // it was given, the per-repository read names git's own resolved root.
  // A `work` that is already resolved makes the two spellings the same
  // one, so the line below matches whichever local read is late.
  const work = realpathSync(githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets'))
  const never: GhClient = { ...createGhMock(), repositoryStatus: () => new Promise(() => {}) }

  const ran = await statusOf(rig, work, never, { deadlineMs: 3_000 })

  // Under the load of a whole suite, the local reads can also run past 3 s.
  // That gives a line of its own kind, before the GitHub line.
  expect(ran.stdout).toMatch(/^(?:gh: ⚠️ timed out\n)?gh: ⚠️ GitHub request timed out\n$/)
  const late = `${work}: did not finish in 3000 ms`
  const lines = ran.stderr.split('\n').slice(0, -1)
  expect(lines).toContain('GitHub: did not finish in 3000 ms')
  expect(lines.filter((line) => !line.startsWith('GitHub: '))).toEqual(
    lines.length === 2 ? [late] : [],
  )
})

it('warns, and counts from the cached refs, when the fetch fails', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.branchWithWork(work, 'landed')
  rig.git.push(work, 'landed')
  rig.git.git(work, 'branch', '--set-upstream-to=origin/landed', 'landed')
  rig.git.mergeCommit(work, 'landed')
  // The GitHub URL now maps to a path with no repository behind it.
  rig.git.git(
    work,
    'config',
    `url.${rig.sandbox.join('nowhere.git')}.insteadOf`,
    'https://github.com/acme/widgets.git',
  )
  rig.git.git(work, 'config', '--unset', `url.${rig.sandbox.join('r', 'origin.git')}.insteadOf`)

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  expect(ran.stdout).toMatch(/^gh: \[✂️ 1\]\ngh: ⚠️ fetch failed: [^\n]+\n$/)
  expect(ran.stderr).toMatch(/^.*\/work: git fetch failed: fatal: .+\n$/)
})

it('warns when the default branch cannot be resolved', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.git(work, 'checkout', '-q', '-b', 'side')
  rig.git.git(work, 'branch', '-D', 'main')
  rig.git.forgetOriginHead(work)
  // git 2.48 and later can make `origin/HEAD` again on a fetch. This keeps
  // the state the test is about.
  rig.git.git(work, 'config', 'remote.origin.followRemoteHEAD', 'never')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  expect(ran.stdout).toBe('gh: ⚠️ no default branch\n')
  // Discovery names each root by its real path, the way git reports it.
  expect(ran.stderr).toBe(`${realpathSync(work)}: no default branch\n`)
})

it('warns, and does not fall back to main, when origin/HEAD cannot be read', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)
  // origin/HEAD is set, and a local main exists. A fallback to main would
  // count behind 1 with no warning.
  const PATH = wrappedGit(
    rig,
    'bin-symbolic',
    `  *'symbolic-ref'*) echo "fatal: bad ref" >&2; exit 128 ;;`,
  )

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe('gh: ⚠️ default branch could not be read\n')
  expect(ran.stderr).toBe(`${realpathSync(work)}: default branch could not be read\n`)
})

it('warns when git cannot say whether a local main exists', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)
  rig.git.forgetOriginHead(work)
  rig.git.git(work, 'config', 'remote.origin.followRemoteHEAD', 'never')
  const PATH = wrappedGit(
    rig,
    'bin-show-ref',
    `  *'show-ref --verify --quiet refs/heads/main'*) echo "fatal: bad ref" >&2; exit 128 ;;`,
  )

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe('gh: ⚠️ default branch could not be read\n')
  expect(ran.stderr).toBe(`${realpathSync(work)}: default branch could not be read\n`)
})

it('warns, and does not wait, when an origin read is still open at the deadline', async () => {
  const rig = createRig()
  // Resolved once, up front (#289): see the note on the discovery deadline
  // test above.
  const local = realpathSync(rig.git.create(rig.sandbox.join('r')))
  const sleep = findOnPath('sleep', rig.sandbox.env.PATH) ?? 'sleep'
  // The origin is not on github.com, so the hook asks for the rewritten
  // URL, and that call does not answer.
  const PATH = wrappedGit(rig, 'bin-get-url', `  *'remote get-url'*) exec '${sleep}' 60 ;;`)

  const ran = await statusOf(rig, local, createGhMock(), {
    env: { ...rig.sandbox.env, PATH },
    deadlineMs: 1_000,
  })

  expect(ran.stdout).toBe('gh: ⚠️ timed out\n')
  expect(ran.stderr).toBe(`${local}: did not finish in 1000 ms\n`)
})

it('warns when the local default branch cannot be compared with origin', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.forgetOriginHead(work)
  rig.git.dropRemoteBranches(work)
  // With no fetch refspec, the fetch still succeeds, and brings back no
  // remote-tracking branch.
  rig.git.git(work, 'config', '--unset-all', 'remote.origin.fetch')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }))

  // The local `main` is the fallback default. With no `origin/main`, neither
  // behind nor prune has an answer.
  expect(ran.stdout).toBe('gh: ⚠️ behind could not be counted\ngh: ⚠️ branches could not be listed\n')
  const root = realpathSync(work)
  expect(ran.stderr).toBe(
    `${root}: behind could not be counted\n${root}: branches could not be listed\n`,
  )
})

it('warns about a folder it cannot list', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  rig.git.createAt(folder, 'a')
  chmodSync(folder, 0o300)
  try {
    const ran = await statusOf(rig, folder, createGhMock())

    expect(ran.stdout).toMatch(/^gh: ⚠️ folder could not be read: EACCES: [^\n]+\n$/)
    expect(ran.stderr).toMatch(/^.*folder: EACCES: .+\n$/)
  } finally {
    chmodSync(folder, 0o700)
  }
})

it('warns about a path that is not a directory', async () => {
  const rig = createRig()

  const ran = await statusOf(rig, rig.sandbox.join('missing'), createGhMock())

  expect(ran.stdout).toBe('gh: ⚠️ not a directory\n')
  expect(ran.stderr).toBe(`${rig.sandbox.join('missing')}: not a directory\n`)
})

it('says nothing about a folder that holds no repository', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('empty')
  mkdirSync(path.join(folder, 'plain'), { recursive: true })

  const ran = await statusOf(rig, folder, createGhMock())

  expect(ran).toEqual({ status: 0, stdout: '', stderr: '' })
})

it('asks about the directory it was given, whatever GIT_DIR and GH_REPO name', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const other = rig.git.create(rig.sandbox.join('other'))
  rig.git.remoteAdvance(work)
  const seen: NodeJS.ProcessEnv[] = []
  const gh = answering({ 'acme/widgets': side() })

  const ran = await statusOf(rig, work, gh, {
    env: { ...rig.sandbox.env, GIT_DIR: path.join(other, '.git'), GH_REPO: 'acme/other' },
    createGh: (env) => {
      seen.push(env)
      return gh
    },
  })

  expect(ran.stdout).toBe('gh: [behind]\n')
  expect(seen.map((env) => [env.GIT_DIR, env.GH_REPO])).toEqual([[undefined, undefined]])
})

it('names a missing git in the line, and checks nothing', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)

  const ran = await statusOf(rig, work, createGhMock(), {
    env: { ...rig.sandbox.env, PATH: rig.sandbox.pathWithout('git') },
  })

  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ git not found on PATH\n',
    stderr: 'git not found on PATH\n',
  })
})

it('names a missing GitHub CLI in the line, and checks nothing', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)

  const ran = await statusOf(rig, work, createGhMock(), {
    env: { ...rig.sandbox.env, PATH: rig.sandbox.pathWithout('gh') },
  })

  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ GitHub CLI (gh) not found on PATH\n',
    stderr: 'GitHub CLI (gh) not found on PATH\n',
  })
})

it('names each missing tool on a line of its own, git first', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(rig, work, createGhMock(), {
    env: { ...rig.sandbox.env, PATH: rig.sandbox.join('no-bin') },
  })

  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ git not found on PATH\ngh: ⚠️ GitHub CLI (gh) not found on PATH\n',
    stderr: 'git not found on PATH\nGitHub CLI (gh) not found on PATH\n',
  })
})

it('answers about its own directory when no directory is named', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  rig.git.remoteAdvance(work)

  const ran = await runHook(rig, ['status'], answering({ 'acme/widgets': side() }), {
    cwd: () => work,
  })

  expect(ran).toEqual({ status: 0, stdout: 'gh: [behind]\n', stderr: '' })
})

it('shows the first line of a cause, with no fatal: at its start', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const PATH = wrappedGit(
    rig,
    'bin-fetch',
    "  fetch*) echo 'fatal: could not read from remote' >&2; echo 'second line' >&2; exit 128 ;;",
  )

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe('gh: ⚠️ fetch failed: could not read from remote\n')
  expect(ran.stderr).toBe(
    `${realpathSync(work)}: git fetch failed: fatal: could not read from remote second line\n`,
  )
})

it('drops a CR or spaces at the end of the first line of a cause', async () => {
  for (const line of ['fatal: foo\\r', 'fatal: foo   ']) {
    const rig = createRig()
    const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
    const PATH = wrappedGit(
      rig,
      'bin-fetch',
      `  fetch*) printf '${line}\\nbar\\n' >&2; exit 128 ;;`,
    )

    const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
      env: { ...rig.sandbox.env, PATH },
    })

    expect(ran.stdout).toBe('gh: ⚠️ fetch failed: foo\n')
  }
})

it('keeps a long cause whole', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const long = 'x'.repeat(100)
  const PATH = wrappedGit(rig, 'bin-fetch', `  fetch*) echo '${long}' >&2; exit 128 ;;`)

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe(`gh: ⚠️ fetch failed: ${long}\n`)
  expect(ran.stderr).toBe(`${realpathSync(work)}: git fetch failed: ${long}\n`)
})

it('keeps a cause with sentence ends whole', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const text = 'could not resolve host. try again; or check the network'
  const PATH = wrappedGit(rig, 'bin-fetch', `  fetch*) echo 'fatal: ${text}' >&2; exit 128 ;;`)

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe(`gh: ⚠️ fetch failed: ${text}\n`)
})

it('shows no cause when the failure came with no message', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const PATH = wrappedGit(rig, 'bin-fetch', '  fetch*) exit 1 ;;')

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe('gh: ⚠️ fetch failed\n')
  expect(ran.stderr).toBe(`${realpathSync(work)}: git fetch failed: \n`)
})

it('shows the whole joined GitHub reasons, with no gh: at the start', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')

  const ran = await statusOf(
    rig,
    work,
    createGhMock({
      repositoryStatus: {
        repositories: {},
        unavailable: 'gh: Bad credentials (HTTP 401); gh: Bad credentials (HTTP 401)',
      },
    }),
  )

  expect(ran.stdout).toBe(
    'gh: ⚠️ GitHub request failed: Bad credentials (HTTP 401); gh: Bad credentials (HTTP 401)\n',
  )
})

it('strips a prefix at the start of a cause only', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const PATH = wrappedGit(rig, 'bin-fetch', "  fetch*) echo 'see gh: x' >&2; exit 128 ;;")

  const ran = await statusOf(rig, work, answering({ 'acme/widgets': side() }), {
    env: { ...rig.sandbox.env, PATH },
  })

  expect(ran.stdout).toBe('gh: ⚠️ fetch failed: see gh: x\n')
})

it('shows the message of an error GitHub threw with no account of its own', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  // Only a `GhError` holds gh's own account. A `detail` on any other error
  // is not one.
  const failure = Object.assign(new Error('socket hang up'), { detail: 'not from gh' })
  const throwing: GhClient = {
    ...createGhMock(),
    repositoryStatus: () => Promise.reject(failure),
  }

  const ran = await statusOf(rig, work, throwing)

  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ GitHub request failed: socket hang up\n',
    stderr: 'GitHub: Error: socket hang up\n',
  })
})

it('shows a thrown value that is not an error as it is', async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const throwing: GhClient = {
    ...createGhMock(),
    repositoryStatus: () => Promise.reject('refused'),
  }

  const ran = await statusOf(rig, work, throwing)

  expect(ran.stdout).toBe('gh: ⚠️ GitHub request failed: refused\n')
})

it('shows one line for each kind in a folder, with how many repositories it hit', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  for (const name of ['a', 'b', 'c']) onGitHub(rig, rig.git.createAt(folder, name), `acme/${name}`)
  const PATH = wrappedGit(rig, 'bin-fetch', "  fetch*) echo 'fatal: no route' >&2; exit 128 ;;")

  const ran = await statusOf(
    rig,
    folder,
    createGhMock({
      repositoryStatus: {
        repositories: {
          'acme/a': { ...side(), alerts: null },
          'acme/b': { ...side(), alerts: null },
        },
        unavailable: null,
      },
    }),
    { env: { ...rig.sandbox.env, PATH } },
  )

  expect(ran.stdout).toBe(
    'gh: ⚠️ fetch failed in 3 repos: no route\n' +
      'gh: ⚠️ GitHub gave no answer in 1 repo\n' +
      'gh: ⚠️ alerts could not be read in 2 repos\n',
  )
  expect(ran.stderr.split('\n')).toHaveLength(7)
})

it('keeps the order of the kinds, and counts each one, in a folder', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  // b has no default branch at all.
  const b = onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/b')
  rig.git.git(b, 'checkout', '-q', '-b', 'side')
  rig.git.git(b, 'branch', '-D', 'main')
  rig.git.forgetOriginHead(b)
  rig.git.git(b, 'config', 'remote.origin.followRemoteHEAD', 'never')
  // c has a local main, and no origin/main to compare it with.
  const c = onGitHub(rig, rig.git.createAt(folder, 'c'), 'acme/c')
  rig.git.forgetOriginHead(c)
  rig.git.dropRemoteBranches(c)
  rig.git.git(c, 'config', '--unset-all', 'remote.origin.fetch')
  // In a, git fails the read of origin/HEAD.
  const real = findOnPath('git', rig.sandbox.env.PATH) ?? 'git'
  const bin = rig.sandbox.join('bin-a')
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, 'git'),
    `#!/bin/sh\ncase "$(pwd -P)" in\n  */a) case "$*" in\n    *symbolic-ref*) echo "fatal: bad ref" >&2; exit 128 ;;\n  esac ;;\nesac\nexec '${real}' "$@"\n`,
    { mode: 0o755 },
  )

  const ran = await statusOf(
    rig,
    folder,
    createGhMock({
      repositoryStatus: {
        repositories: {
          'acme/a': { ...side(), dependencies: null },
          'acme/b': { ...side(), mergedPullRequests: null },
          'acme/c': side(),
        },
        unavailable: null,
      },
    }),
    { env: { ...rig.sandbox.env, PATH: `${bin}${path.delimiter}${rig.sandbox.env.PATH}` } },
  )

  expect(ran.stdout).toBe(
    'gh: ⚠️ default branch could not be read in 1 repo\n' +
      'gh: ⚠️ no default branch in 1 repo\n' +
      'gh: ⚠️ behind could not be counted in 1 repo\n' +
      'gh: ⚠️ branches could not be listed in 1 repo\n' +
      'gh: ⚠️ dependency pull requests could not be read in 1 repo\n' +
      'gh: ⚠️ merged pull requests could not be read in 1 repo\n',
  )
})

it("shows gh's own account of a thrown GhError, not the command line", async () => {
  const rig = createRig()
  const work = githubRepo(rig, rig.sandbox.join('r'), 'acme/widgets')
  const failure = new GhError('gh api graphql failed: gh: Bad credentials (HTTP 401)', 1, {
    cause: null,
    detail: 'gh: Bad credentials (HTTP 401)',
  })
  const throwing: GhClient = {
    ...createGhMock(),
    repositoryStatus: () => Promise.reject(failure),
  }

  const ran = await statusOf(rig, work, throwing)

  expect(ran).toEqual({
    status: 0,
    stdout: 'gh: ⚠️ GitHub request failed: Bad credentials (HTTP 401)\n',
    stderr: 'GitHub: GhError: gh api graphql failed: gh: Bad credentials (HTTP 401)\n',
  })
})

it('gives no count to a GitHub request that failed for a whole folder', async () => {
  const rig = createRig()
  const folder = rig.sandbox.join('folder')
  onGitHub(rig, rig.git.createAt(folder, 'a'), 'acme/a')
  onGitHub(rig, rig.git.createAt(folder, 'b'), 'acme/b')

  const ran = await statusOf(
    rig,
    folder,
    createGhMock({ repositoryStatus: { repositories: {}, unavailable: 'gh: Bad credentials' } }),
  )

  expect(ran.stdout).toBe('gh: ⚠️ GitHub request failed: Bad credentials\n')
})
