# The tick

Do these steps on each wake, in this order. The reads are in `SKILL.md`.

## 1. Read

Run `pr-state` for each pull request of the round, and `intersect` once. A non-empty
`unavailable`, or a `state` of `null`, is a fact nobody could read. Name it, and do no
action that depends on it.

## 2. Check each new head

A head is new when the watch names it in an `open` or `new head` line, or an agent
returns. For each new head, check what its agent cannot be the only witness to:

- **Files.** Its `ownFiles` against the layer's allowed set in the plan. A file outside the
  set that the layer did not declare under `outside_set` goes back to the layer.
- **Lower layers.** Each lower layer's `headSha` is the same as at the last tick. A lower
  head moved, and no step of this round moved it: stop.
- **The run.** `pullRequestRun` is `true`. `pr-state` names the remedy (`no-run`).
- **The watch.** Its `--heads` holds this pull request's head, unless the watch runs with
  no `--heads`. If not, stop the watch with `TaskStop`, and arm it again with the head
  added ([Wakes](SKILL.md#wakes)).
- **The checkouts.** `checkout.clean` is `true`. When no agent writes to a worktree, its
  `worktree.clean` is `true` too. A dirty checkout is a stop. Name it.

An agent works when this conversation dispatched it and its return has not come. A new
conversation has no agent at work.

## 3. Look for a collision

A collision is a pair in `intersect` whose `merge.result` is `conflict`, from two streams.
Two pull requests are one stream when a chain of `stackedOn` joins them. A pull request
that no round opened is a stream of its own.

On a collision:

1. Stop the next action of the stream whose layer is not yet under review.
2. Ask the person one `AskUserQuestion`: the redirect you recommend first, and the argument
   against it in its description. Examples of a redirect: rebase one stream onto the
   other, or hold one until the other merges.
3. Record the ruling as one comment on the issue of each stream of this round. A pull
   request of another round, or one that no round opened, gets no comment: name it in the
   ruling. End it with the ``_Recorded by `workstreams:start` <date>._`` line.

To rebase one stream onto the other, in a gap (no agent writes to either stream):

1. [Detach](#detach) each other kept worktree that holds a branch of either stream. Then
   `git -C <upper worktree> rebase <lower branch> <upper branch>`, then
   `git -C <upper worktree> push --force-with-lease`. `<upper worktree>` is the kept
   worktree of the upper stream's last agent.
2. `gh pr edit <upper PR> --base <lower branch>`, then
   `(cd <upper worktree> && gh stack link <lower PR> <upper PR>)`. The link puts both pull
   requests in one stack.
3. The upper worktree's local `gh stack` tracking still names its old base. From then on,
   push from that worktree with `git -C <upper worktree> push --force-with-lease` only,
   and add a layer to it with `gh stack link` ([the stream brief](../stream/brief.md),
   "Your pull request"). Never run `gh stack submit`, `push` or `rebase` there.

## 4. Do the next action for each pull request

| State | Next action |
| --- | --- |
| `awaiting-pr` | Stop. GitHub said this number does not exist. |
| `merged` | Stop for this pull request. Report it. A layer that merges mid-round gets a report only, never a review. A merged layer is finished: step 3 of `SKILL.md` writes the next layer. |
| `closed` | Closed with no merge. Report it, never a review. Read the `Mid-round ruling` comments on the layer's issues: `gh issue view <number> --json comments`. One about this layer is the answer: do not ask again. With no answer, ask one [question](#a-decision-mid-round), once: drop this layer and each layer above it from the round, reopen it, or replan. Record the answer on each of the layer's issues. Drop: the round can end, and the round end lists the dropped layers. Reopen: the person reopens it, and its state acts on the next wake. Replan: stop. |
| `no-run` | Invoke `/workstreams:review`. It closes and reopens the pull request. A second `no-run` on the same head is a stop. |
| `review-1`, `review-2`, `rot-check` | Nothing while an agent works on this pull request, the layer agent or a round agent. At `review-1` with `layerReturned: false`, dispatch no round, also in a new conversation: no layer agent's return was read. `/workstreams:stream` marks each return it reads. One exception is a pull request that no layer of the plan builds, such as a person's pull request. When this conversation dispatched no layer agent for it, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/workstreams.ts" mark <number> layer` first. A `mark` that failed is a stop. For `pr <n>`, which has no plan, the question of `SKILL.md` Order step 2 decides, asked once. In any other case, report the pull request and its head once for each head. A status write wakes no watch. Tell the person that a lost return holds round 1, and that `mark <number> layer` releases it. CI can still run, or be red: the round reads it. Otherwise, [detach](#detach) the kept worktree that holds this layer's branch, because the round agent takes the branch in a worktree of its own. Then invoke `/workstreams:review` with the number. For `review-2`, also give it round 1's return. |
| `fixing` | Nothing while a round agent works on this pull request: its return is the next wake. A person who resolves a thread is a wake too. With no agent at work and a `red` `verdict`, the agent that pushed the head fixes it. If it returned with red on a file it did not touch, run `gh run rerun <its run id> --failed`, once. Otherwise resume it with `SendMessage`, by the rule for a resumed agent in [Detach](#detach). A pull request from a person, with no agent: report it, and stop. With a `pending` `verdict`, the watch names each check as it reports. With no agent at work, a `green` `verdict`, and `unresolvedThreads` or `botThreads` above 0, [detach](#detach) the kept worktree that holds this layer's branch. Then invoke `/workstreams:review` once for this head. It settles each mermaid preview thread, and dispatches one comment pass for all the other threads, from a person or a bot. The pass's return is the next wake (step 5). A second such wake on the same head, with a thread still unresolved, is a stop: name each thread for the person. |
| `done` | This layer is finished. Step 3 of `SKILL.md` writes the next layer. |

Ten wakes on one state, with no agent at work on that pull request, is a stop. A watch
line about a check of its head that reports is not one of the ten. CI can still run in
`fixing`. Name the contexts whose `reported` is `false`.

## 5. Read an agent's return

- **A layer agent.** Invoke `/workstreams:stream` to read it. An `outside_set` file or a
  `brief_vs_code` entry that the plan does not answer is a [decision](#a-decision-mid-round).
- **A round agent.** Invoke `/workstreams:review` with the number and the return. It
  records the round's status with `mark`.
- **`lower_layer`, from either.** To apply it is a [decision](#a-decision-mid-round).
  Apply it to its layer only in a gap: no agent writes to that layer or to one above it.
  First [detach](#detach) every kept worktree that holds a branch of the stack: a rebase
  refuses a branch that another worktree holds. Then resume that layer's agent with
  `SendMessage`, in its own worktree. Tell it to run `git -C <worktree> switch <its
  branch>` and commit there. Then `(cd <worktree> && gh stack unstack --local)` and
  `(cd <worktree> && gh stack init <every layer branch, bottom first>)`, because its local
  record holds no layer above it. Then `(cd <worktree> && gh stack rebase --upstack)`, a
  full type check, and `(cd <worktree> && gh stack push)`. `gh stack` acts on the current
  directory, so the subshell is the only safe form (the stream brief, rule 12). In
  `(cd <worktree> && gh stack view)`, the branch below each pull request must be its
  `baseRefName` in `gh pr view <n> --json baseRefName`. When one differs, as after a
  restack (step 3), rebase each branch above, from the lowest up, with
  `git -C <worktree> rebase <branch below> <branch>`, and push it with
  `git -C <worktree> push --force-with-lease`. Then check each head of the stack again.
  Outside a gap, keep the finding for the round-end report.

## 6. End the turn

Write one line for each pull request whose state changed, and the action you took. Name
each ruling of this tick.

## Detach

Each agent works in a worktree of its own (`.claude/worktrees/agent-<id>`, on a
`worktree-agent-<id>` branch). An agent with commits keeps its worktree, and that worktree
holds the branch it built or reviewed. A branch can be checked out in one worktree only.
So `git switch`, `git rebase` and `gh stack rebase` refuse a branch that a kept worktree
holds. `intersect` names the worktree that holds each pull request's head branch. For each
kept worktree that holds a branch to free:

```bash
git -C <worktree> switch --detach
```

Detach only an agent's worktree, under `.claude/worktrees/agent-`, when no agent works in
it and its `clean` is `true`. A dirty one is a stop: name it. Any other worktree that holds
the branch, such as a person's, is a stop too.

A resumed agent whose worktree is now detached takes its branch back before it commits.
Detach any other worktree that holds the branch. Then tell the agent to run
`git -C <worktree> switch <its branch>` first.

## A decision mid-round

A decision that the plan does not answer is a ruling when all three are true:

- It has a recommended option.
- A reversal costs about one commit or one comment.
- It adds or drops no issue, layer or acceptance line. It changes only behaviour that an
  issue of the round names.

For a ruling, apply the recommended option, and go on. Post one comment on each issue it
touches. Its first line is `Mid-round ruling <n> (<round>, cheap to reverse):`, with `<n>`
after the round's last ruling number. Give what you chose, the argument for, the argument
against, and how to reverse it. End it with the ``_Recorded by `workstreams:start` <date>._``
line.

Any other decision is a question: one `AskUserQuestion`, with a recommended option first if
there is one. Record the answer in the same form, with `answered by the person` in place
of `cheap to reverse`. A collision is a question, in step 3. A runner with no
`AskUserQuestion` does not ask. It stops only the actions that the decision holds. It puts
the question in its return: the options, the recommended one first, and the argument
against each.

Examples from real rounds:

- A one-clause fix to a false claim, in a file the layer already edits: a ruling.
- A `lower_layer` finding that corrects a field, applied in a gap: a ruling.
- A code defect that no issue of the round names: keep it for the round-end open items, a
  ruling. To fix it in this round changes behaviour that no issue names, so that is a
  question.
- To drop an issue from the round: a question.
- A layer that closed with no merge: a question, in step 4.
