---
type: Reference
description: What the /workstreams:start skill does on each call and each wake, and every way it stops.
stale_after: 2027-03-27
generated:
  by: claude-opus-5-5
  at: 2026-12-08
---

# /workstreams:start skill flow

What `/workstreams:start` does to a round or to one pull request, and every way it stops.

```mermaid
flowchart TD
    A0[Read the argument: milestone, issues, pr, free words, or none;<br/>judge other words and a bare number that names no milestone;<br/>ask if two readings stay] --> A
    A{argument?} -->|free words| FW[Resolve them to the full issue list with gh issue list:<br/>key words, label or issue type]
    FW --> FW1{set empty?}
    FW1 -->|Yes| FW2([Stop: no issue matches]):::stop
    FW1 -->|No| FW3[Rank the set by the person's criterion; show it.<br/>Target: 30;<br/>the number the person gave replaces it]
    FW3 --> B
    A -->|pr n| P1[That pull request is the whole round]
    P1 --> P0{its state: merged or closed?}
    P0 -->|Yes| P0a([Stop: report the state]):::stop
    P0 -->|No| PL{layerReturned?}
    PL -->|Yes| W
    PL -->|No| PQ([Ask one question: mark it returned<br/>and review it now, or wait]):::pause
    PQ -->|mark| PM{a layer status written<br/>on its head?}
    PM -->|No| PM1([Stop: name it]):::stop
    PM -->|Yes| W
    PQ -->|wait: no round 1 until it is true| W
    A -->|milestone, issue numbers, or none| B[rounds: the person's rounds in flight that hold the scope,<br/>every person's with --all; others names the rest]
    B --> B0{a fact unread?}
    B0 -->|Yes| B0a([Stop: name it]):::stop
    B0 -->|No| B1{how many rounds?}
    B1 -->|None, and no held issue in scope| C[Free words: say so first when the remainder is larger than the target:<br/>its size, the target, issues past it, narrower scopes; do not wait.<br/>Invoke /workstreams:sweep: for issues or free words, the outside numbers<br/>as the scope, ranked, with the target size for free words;<br/>for a milestone or no scope, the scope and leave out the issues<br/>of each round in rounds and others; with no scope, name each round in others]
    B1 -->|issues or free words, outside not empty,<br/>and a round in rounds or others, #580| B1d[Drop the held issues; report each dropped round:<br/>plan line, author, issues; ask nothing; the round in flight is not ticked]
    B1d --> C
    B1 -->|A milestone with none of the person's rounds,<br/>and a round in others, #580| B1e[Drop the issues of those rounds; report each dropped round]
    B1e --> C
    B1 -->|issues or free words, outside empty,<br/>and two or more rounds, or a round in others| B1b([Stop: name each round,<br/>its plan line and author]):::stop
    B1 -->|Two or more of the person's rounds, with a milestone| B1a([Stop: name each round and its issues]):::stop
    B1 -->|None, and a closed issue whose round did not end| B1c{Read that round's plan and its author:<br/>another person's round?}
    B1c -->|No, or --all and a yes to one question| B1f([Do the round end for it, then stop]):::stop
    B1c -->|Yes, without --all| B1g([Stop: name the issue and the author]):::stop
    B1 -->|One or more, with no scope| B3([Ask one question: which of the person's rounds,<br/>or a new round; name each round in others]):::pause
    B3 -->|a new round| C
    B3 -->|a round| E0
    C --> C1{sweep stopped?}
    C1 -->|Yes| C2([Stop: report what sweep returned]):::stop
    C1 -->|No| D[In the same turn, with no confirmation, invoke /workstreams:question with the scope the sweep took;<br/>after a walk to a target, with the issues the sweep kept;<br/>it checks the issues once more before it posts]
    D --> D1{plan approved in plan mode?}
    D1 -->|No| D2([Stop: no approved plan]):::stop
    D1 -->|Yes| E
    B1 -->|One of the person's, with a milestone, others empty or not;<br/>or issues all in it, outside and others empty: the round is in flight| E0{the plan read?}
    E0 -->|No| E0a([Stop: name the issue]):::stop
    E0 -->|Yes| AO{--all, and the round's author<br/>is not the person?}
    AO -->|Yes| AQ([Ask one question before the first tick: name the author<br/>and plannedAt; another session may run it]):::pause
    AQ -->|go on| E
    AQ -->|no| AQ1([Stop: the round is not adopted]):::stop
    AO -->|No| E[Derive the round: plan, pull requests and stack order;<br/>pr-state reads the review statuses;<br/>a merged pull request is final]
    E --> R
    F{a layer to write, and no layer below,<br/>or pr-state gives done or merged for it?}
    F -->|Yes| G[Detach each clean kept worktree that holds a branch of the stack;<br/>invoke /workstreams:stream for the next layer]
    F -->|No, the layer below closed with no merge| NC
    F -->|No, another state: its tick row acts| W
    G --> W{a wake can come?<br/>an agent at work, or the watch can run}
    W -->|No| W1([Stop: report where the round stands]):::stop
    W -->|Yes, no watch armed yet| W2[Arm the watch with the Monitor tool,<br/>with --heads for each branch the plan names<br/>and each head found; for pr n, its own head,<br/>none from a fork]
    W2 --> X[End the turn and wait for a wake:<br/>a watch line, an agent's return, or expiry]
    W -->|Yes, a watch already runs,<br/>or it cannot run and an agent works| X

    X -->|expiry| X1[Arm the watch again, with --since-head<br/>and --concluded for every known head] --> X
    X -->|the watch exits| XE{its last line names a cause that can clear,<br/>and no re-arm yet for it?}
    XE -->|Yes: correct the cause| X1
    XE -->|No: the watch cannot run| W
    X -->|a watch line or an agent's return| T[Tick: read each pull request's state, and intersect]
    T --> T1{a fact unread?}
    T1 -->|Yes| T2[Name it; act on nothing that needs it]
    T1 -->|No| T3{new head?}
    T2 --> T3
    T3 -->|Yes| T4{files in the allowed set, lower heads unchanged,<br/>a run for the head, checkouts clean?}
    T4 -->|A lower head moved, or a checkout is dirty| S1([Stop: name it]):::stop
    T4 -->|The head is not in the watch's --heads| T6[Stop the watch; arm it again<br/>with the head added] --> K
    T4 -->|An undeclared file| T5[Send it back to the layer] --> K
    T4 -->|Yes, or no run: its state acts| K
    T3 -->|No| K{a conflict between two streams?}
    K -->|Yes| K1([Hold that stream; ask one question<br/>with a recommended redirect]):::pause
    K1 --> K2[Record the ruling on this round's issues;<br/>name another round's pull request] --> KR{the ruling restacks one stream<br/>onto the other?}
    KR -->|No| N
    KR -->|Yes, in a gap| KR1[Rebase the upper branch, push it, set its base, link the two pull requests;<br/>that worktree then pushes with git push --force-with-lease only] --> N
    K -->|No| Q{a decision the plan does not answer?}
    Q -->|No| N{state of each pull request}
    Q -->|a recommended option, cheap to reverse,<br/>no issue, layer or acceptance line added or dropped,<br/>behaviour changed only where a round issue names it| Q1[Ruling: apply it; record it on each issue;<br/>name it in this tick's report] --> N
    Q -->|any other| Q2([Ask one question]):::pause
    Q2 --> Q3[Record the answer on each issue] --> N

    N -->|no-run| N1{second no-run on this head?}
    N1 -->|No| N2[review: close and reopen] --> X
    N1 -->|Yes| S2([Stop]):::stop
    N -->|fixing| NF{a round agent at work on it?}
    NF -->|Yes| X
    NF -->|No, CI green, a thread open<br/>from a person or a bot| NB{a comment pass already<br/>on this head?}
    NB -->|No| NB1[Detach the kept worktree that holds the branch;<br/>invoke /workstreams:review once for this head:<br/>it dispatches one comment pass] --> X
    NB -->|Yes| NB2([Stop: name each thread for the person]):::stop
    NF -->|No, CI pending| N3{ten wakes on this state?<br/>a check report does not count}
    N3 -->|No| X
    N3 -->|Yes| S3([Stop: name the contexts not reported]):::stop
    NF -->|No, CI red| N4{an agent pushed the head?}
    N4 -->|Yes| NR{red on a file the agent did not touch,<br/>and no re-run yet?}
    NR -->|Yes| NR1[Re-run the failed jobs once] --> X
    NR -->|No| N5[Resume it with SendMessage] --> X
    N4 -->|No agent: a person's pull request| S4([Stop: report red CI]):::stop
    N -->|review-1 with any CI verdict,<br/>review-2, rot-check| N7{an agent at work on it,<br/>the layer agent or a round agent?}
    N7 -->|Yes| X
    N7 -->|No| NL{review-1, and layerReturned false?}
    NL -->|No| N6[Detach the clean kept worktree that holds the layer's branch,<br/>so the round agent can take it in its own worktree;<br/>invoke /workstreams:review] --> X
    NL -->|Yes, in a planned round: no layer agent from this<br/>conversation, and the plan names no branch for it| NLM{a layer status written<br/>on its head?}
    NLM -->|Yes| N6
    NLM -->|No| NLS([Stop: name it]):::stop
    NL -->|Yes, any other case: dispatch no round| NLP([Report it once for each head: a lost return<br/>holds round 1; mark layer releases it]):::pause
    NLP --> X
    N -->|merged| NM[Report it; never a review] --> R
    N -->|closed| NC{a Mid-round ruling on the layer's issues<br/>that answers for it?}
    NC -->|No| NC1([Report it; ask once: drop the layer and those above,<br/>reopen it, or replan]):::pause
    NC1 --> NC2[Record the answer on each issue] --> NC
    NC -->|drop| R
    NC -->|reopen: the person reopens it| X
    NC -->|replan| S5([Stop: the plan changes first]):::stop
    N -->|done| R{every layer done, merged or dropped,<br/>and no layer left?}
    R -->|No| F
    R -->|Yes: report before any question| Z[Round end: stop the watch if one runs; report state and merge sequence,<br/>decisions, old defects, scope changes, other items, cost]
    Z --> Z1{items with an action?}
    Z1 -->|No| Z3
    Z1 -->|Yes| Z2([After the written report, in the same turn, ask one question: which parts' actions to accept;<br/>the question text gives the state and the merge sequence;<br/>each option gives each item in full: the choice, why, the argument against, the reversal]):::pause
    Z2 --> Z4[Do each accepted action Claude owns;<br/>give the steps for each the person owns]
    Z4 --> Z3([Post the round-end record on each issue,<br/>with what was done; nothing merges])

    X -->|a return that says it still waits| SS[Stopped short: SendMessage it back] --> X
    X -->|the person explicitly asks to skip<br/>the review of a layer in review-1| SK[Ruling comment on the pull request that quotes it;<br/>round 1 and rot check statuses that cite it] --> X
    X -->|any other message from the person in chat| X

    classDef stop fill:#fff3e0,stroke:#e65100,color:#000
    classDef pause fill:#e3f2fd,stroke:#0d47a1,color:#000
```

A layer's return goes to `/workstreams:stream` to read. A round agent's return goes to
`/workstreams:review`, which records the round's status with `mark`. A `lower_layer` finding goes into its layer only in a gap. In a gap, no agent writes to that
layer or above it. Otherwise the finding waits for the round-end report.

Each agent works in a worktree of its own. A branch can be checked out in one worktree only.
So `start` detaches each agent's kept worktree that holds a branch before another agent needs
it. It does this before a review round, before the next layer, and before a stack rebase. A
dirty kept worktree is a stop, and so is a holder that is no agent's. A resumed agent takes
its branch back first. The round end lists each `agent-*` worktree and `worktree-agent-*`
branch for removal.

A layer agent returns after its push and the run check, with CI still able to run. `pr-state`
gives `review-1` while CI runs. `/workstreams:stream` marks the return with a `layer` status,
and round 1 starts only when `pr-state` gives `layerReturned: true` (#396). So a new
conversation does not review a layer that its agent still builds.

Only `pr-state` marks a layer done. A message from the person in chat changes no state. An
explicit request to skip the review of a layer in `review-1` becomes a ruling comment and
two review statuses on GitHub. In another state, a request to skip is a question.

A layer that closed with no merge is one question, asked once and recorded on its issues.
A dropped layer lets the round end, as an open item. The round end reports first, then
asks one question, one option for each part of the report that has an action. Its record
on each issue the plan names starts with `<round> end,`. `rounds` leaves out a round with
that record after its plan, and a round with no open issue.

A round is its issue set. Each issue is in the round of its newest plan comment. So two
rounds in one repository, on two issue sets, never act or comment on each other's issues
and pull requests.

A round belongs to the person who approved its plan (#484). `start` adopts another person's
round only with `--all`, and only after one question. A second plan over that round's issues
would move them out of it. So `start` drops the issues that another person's round holds, and
sweeps the rest (#580). A scope that rounds hold in full is a stop.
