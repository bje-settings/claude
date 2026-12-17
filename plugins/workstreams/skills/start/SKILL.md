---
name: start
description: Run a round of issue-tracker work, or continue one, from the sweep to reviewed draft pull requests. A round is a milestone or a set of issues. With `pr <n>`, take one pull request through review to done. The one entry to the workstreams primitives.
argument-hint: "[optional focus, in your own words] [--all]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" *) Bash(gh issue list *) Bash(gh issue view *) Bash(gh issue comment *) Bash(gh issue create *) Bash(gh pr list *) Bash(gh pr view *) Bash(gh pr comment *) Bash(gh stack view *) Bash(git -C * switch *) Bash(git -C * rebase *) Bash(git -C * push *) Bash(gh pr edit *) Bash(gh stack link *) Bash(gh run rerun *) Read Grep Glob Skill SendMessage Monitor TaskStop
---

Scope: $ARGUMENTS.

- `milestone <n>`, or a bare number that names a milestone: that milestone.
- `issues <n> <n>`: those issues.
- `pr <n>`: that one pull request, with no sweep and no plan.
- Nothing: every milestone with open issues.
- `--all`, with a milestone, issues or no scope: other people's rounds too. Pass it to
  `rounds`.
- Free words, such as `any LSP related issue` or `all bugs`: an issue list. Get the full
  set with `gh issue list --limit 1000 --json number,title,labels,issueType` and a filter:
  `--search "<key words>"`, `--label <label>` or `--type <issue type>`. Search with the key
  words only: GitHub matches every word. An empty set is a stop. Rank the set by the
  person's criterion: labels, issue type, or a size or effort field if one exists. Show the
  ranked set. The target is 30. That is the default `--limit` of `gh issue list`
  (gh 2.102.0). It is not the fetch size above. The number the person gave replaces the
  target.

  Run `rounds` on the set first ([Where the round stands](#where-the-round-stands)). The
  target and the note below count only the issues left after it drops the held ones.

  The remainder can hold more issues than the target. Then say so before the sweep. Give the
  size of the remainder, the target, and how many issues are past the target. Say that the walk
  can reach fewer, because it skips blocked issues. Offer a narrower scope: `--label`,
  `--type`, `--search "created:<range>"`, or a milestone. Do not wait for an answer. Then
  run the `issues` scope on its numbers. Give `/workstreams:sweep` the ordered list and the
  target size.

For other words, and a bare number that names no milestone, judge what the person asked.
Check each number with `gh issue view`, `gh pr view` or the milestones that `sweep`
reports. A number that names only an issue gives the `issues` scope. If two readings stay
possible, ask one `AskUserQuestion`.

A round is its issue set. Each issue is in the round of its newest plan comment, and in no
other. Another round in this repository holds other issues. Act and comment only on the
issues and pull requests of this round.

Run this in the main conversation. A subagent has no `AskUserQuestion` and no plan mode,
and nothing wakes it.

## Where the round stands

Derive it on each call. Write nothing to disk.

1. **The round.** Find the rounds in flight that hold the scope:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" rounds [--milestone <n> | --issues <n,n>] [--all] --json
   ```

   A non-empty `unavailable` is a fact nobody could read. Say which, and stop.

   A round belongs to its `author`. `rounds` puts the person's rounds in `rounds`, and
   another person's in `others`. With `--all`, every round is in `rounds`.

   - One round, with issues, and `outside` and `others` empty: it is the round, in flight.
   - One round, with a milestone, and `others` empty: it is the round, in flight. Say that the milestone's
     other open issues are in no round. `outside` is null for a milestone.
   - An `issues` or free-words scope, and a non-empty `outside`: the held issues are every
     issue of each round in `rounds` and `others`. Drop them. Do not tick the round in
     flight. Report each dropped round with its `plan` line, `author` and issues. Go on to
     the sweep on `outside`. Ask nothing, and do not stop.
   - An `issues` or free-words scope, an empty `outside`, and a round in `rounds` or
     `others`: rounds hold every issue. Stop, and name each round, its `plan` line and
     `author`.
   - Two or more of the person's rounds, with a milestone: stop, and name each round and its
     issues.
   - A milestone with one of the person's rounds, and `others` also holds issues of it: it is
     the round, in flight, as above. Leave the other rounds alone.
   - A milestone that holds none of the person's rounds, and `others` holds some of its
     issues: drop the held issues as above, and go on to the sweep with them as leave-outs.
   - One or more, with no scope: ask one `AskUserQuestion`. Give one option for
     each round, by its `plan` line and issues, and one option to start a new round. Name
     each round in `others`, with its `author`.
   - With `--all`, the round to tick has an `author` that is not `viewer`: before the first
     tick, ask one `AskUserQuestion`. Name the `author`, or "an unknown author" for null,
     and `plannedAt`. Say that another session may run the round. A no is a stop. With no
     scope, the question above is that question: its option for the round says all this.
   - None, and an `unended` issue: that round's issues all closed before its round end.
     Read its plan from that issue, as below, and the author of that plan comment:
     `gh issue view <number> --json comments --jq '[.comments[] | select(.body | startswith("<plan>")) | .author.login] | last'`.
     An author that is not `viewer` is another person's round. Without `--all`, stop, and
     name the issue and the author. With `--all`, ask the question above first. Then do
     [round-end.md](round-end.md) for it, and stop.
   - None, with no scope: no round of the person is in flight. Name each round in
     `others`, with its `author`.
   - None: no round is in flight in the scope.

   `rounds` lists the open issues of a round. The plan is the comment whose first line is
   the round's `plan`. It names every issue of the round, the closed ones too, and each
   layer's branch, build model, review model, allowed file set and reviewers. Read it from
   one issue of the round:

   ```bash
   gh issue view <number> --json comments --jq '[.comments[].body | select(startswith("<plan>"))] | last'
   ```

   No output, or `null`: stop, and name the issue.

2. **The pull requests.** `gh pr list --state all --limit 1000 --json number,state,headRefName,baseRefName,closingIssuesReferences`
   names the ones that close a round issue, or whose head is a branch the plan names.
   Without `--limit`, gh gives only 30. When one branch has more than one pull request,
   the newest is its layer's.
   `gh stack view --json` gives the layer order, and names a layer whose body only refers
   to an issue. Take each head from `intersect`, not from `gh stack view`: its local heads
   can be old.

   A merged pull request is final for its layer. It needs no review status. A plan issue still
   open after its pull request merged is an open item for the round end, not a round in
   flight.
3. **The review facts.** `pr-state` reads them from the review statuses on the pull
   request's commits. A `pr-state` flag wins over a status. Give one only when the person
   names it.

## Order

1. A round in flight: go on at step 3. No round, or a new round: invoke
   `/workstreams:sweep` with the scope. For free words, also give it the ordered list and
   the target size. With an `issues` or free-words scope, give it the `outside` numbers, in
   ranked order, as the scope. With a milestone or no scope, give it the issues of each round in `rounds`
   and in `others`, to leave out. Together they are the rounds that `rounds --all` names. If it
   stops, stop: nothing is unblocked, `unavailable` is not empty, or it kept no issue.
   Do not stop at the sweep's report. In the same turn, with no confirmation,
   invoke `/workstreams:question` with the same scope. After a walk to a target, give it
   the issues the sweep kept instead. Its plan mode is the approval.
   With no approved plan, stop.
2. `pr <n>`: that pull request is the whole round. Read its state first. `merged` or
   `closed` is a stop. Report it, and dispatch no round. At `review-1` with
   `layerReturned: false`, no layer agent's return was read. Ask one `AskUserQuestion`,
   once: mark it returned and review it now, or wait. A pull request that a person opened
   has no layer agent. To mark it:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" mark <number> layer
   ```

   A `mark` that failed is a stop. To wait, the tick dispatches no round 1 until
   `layerReturned` is `true`. Then go to step 4.
   `/workstreams:review` chooses the review model when no plan names one.
3. Invoke `/workstreams:stream` with the next layer's issues only when there is no layer
   below, or `pr-state` for the layer below gives `done` or `merged`. Any other state runs
   its row in [tick.md](tick.md) step 4. For a layer below that is `closed`, that row asks
   one question.

   Before you invoke it, [detach](tick.md#detach) each kept worktree that holds a branch
   of the stack. The new layer agent brings each lower branch up to its remote head.

   GitHub is the state of review: only `pr-state` marks a layer done. A person's message
   in chat never changes the state, and never takes the place of a review round. The one
   exception is an explicit request from the person to skip the review of a layer in
   `review-1`. Post one ruling comment on the pull request that quotes the request, in the
   form of [tick.md](tick.md) "A decision mid-round". Then record round 1 and the rot
   check, each with the link to the ruling comment:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" mark <number> review-1 --description "skipped: <ruling comment URL>"
   node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" mark <number> rot-check --description "skipped: <ruling comment URL>"
   ```

   In any other state, a request to skip is a question. There, the two statuses may not
   give `done`: CI that is not green gives `fixing`. A substantial round 1, or logic after
   the round 1 head, gives `review-2`.
4. Wait for a wake. If no watch runs, arm it first ([Wakes](#wakes)). Then run the tick in
   [tick.md](tick.md), and wait again.
5. When every layer is `done`, merged, or dropped, and the plan has no layer left, do
   [round-end.md](round-end.md). A dropped layer is one that the `closed` question in
   [tick.md](tick.md) step 4 removed from the round. Check this on each call, before the
   first wait. Do not ask before the report. Nothing merges. After the report, the round
   end asks one `AskUserQuestion`: which parts of the recommended actions to accept.

## Wakes

Each time the wait loop starts, arm the watch with the Monitor tool, at the longest
timeout it allows:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" watch --heads <branch>,<branch>
```

`--heads` takes each branch the plan names, and the head of each pull request that step 2
found. Then another round's pull requests do not wake this round. For `pr <n>`, give its
`headRefName`. A pull request from a fork has no head to give, so leave out `--heads`:
then every pull request wakes the round. Hold the watch's task id in the conversation. Do
not arm a second watch while this one runs.

Each line the watch writes is a wake. The other wake is an agent's completion
notification.

- On expiry, arm the watch again. Give it `--since-head` and `--concluded`, and build both
  from the full heads you know. A concluded head goes in `--concluded`; every other head
  goes in `--since-head`. Each flag takes one comma-separated list of
  `<number>=<full commit sha (40 or 64 hex characters)>` pairs, for example
  `--concluded 302=<full sha>,303=<full sha>`. The new watch then stays silent about what
  it already said.
- On an exit that is not an expiry, read the watch's last line. If the cause can clear,
  such as a usage error in your arguments, correct it and arm the watch again, once.
  Otherwise the watch cannot run.
- Between wakes, end the turn. Never poll an agent. Never sleep in the foreground.
- A return that says the agent still waits has stopped short. Send it back with
  `SendMessage` and a narrower instruction. Do not dispatch a second agent.
- No agent works, and the watch cannot run: report where the round stands, and stop.
  The person runs `/workstreams:start` again.

## The reads of each tick

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" pr-state <number> --json
node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" intersect --json
```
