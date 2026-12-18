---
type: Reference
description: How `shepherd.ts shepherd-status` reads one repository's open, auto-merge pull requests and its stacks into targets and a not-ready list, one label at most, with the merge queue of each base. It also shows each way it stops.
stale_after: 2027-03-25
generated:
  by: claude-opus
  at: 2026-12-18
---

# shepherd-status flow

`node scripts/shepherd.ts shepherd-status` prints one JSON document about what `/shepherd:merge`
would work on in one repository, and changes nothing. The `/shepherd:merge` skill runs it, then
dispatches
the `shepherd-prs` agent with the targets it names.

```mermaid
flowchart TD
    A[shepherd-status run] --> B{Help in any position?}
    B -->|Yes| H([Print usage, exit 0])
    B -->|No| B1{A flag other than --all?}
    B1 -->|Yes| Z8([Refused: unknown flag, exit 2]):::stop
    B1 -->|No| B2{More than two arguments,<br/>besides --all?}
    B2 -->|Yes| Z0([Refused: one label per run, exit 2]):::stop
    B2 -->|No| C[Target: the first argument, or the working<br/>directory when there is none; label: the<br/>second argument, if any]
    C --> D{Target is a directory<br/>you can enter?}
    D -->|No| Z1([Refused: not a directory,<br/>or cannot enter, exit 2]):::stop
    D -->|Yes| E{Inside a git checkout?}
    E -->|No| Z2([Refused: not a git repository, exit 2]):::stop
    E -->|Yes| F{gh names the repository<br/>and its default branch?}
    F -->|gh not on PATH| Z3([gh is required, exit 1]):::stop
    F -->|No answer, or a name absent| Z4([could not resolve the repository, exit 1]):::stop
    F -->|Yes| G{Open pull requests listed with the cheap fields<br/>only, narrowed to the label when one is given?}
    G -->|No| Z5([could not list pull requests, exit 1]):::stop
    G -->|Yes| G2{Window of 500 full?}
    G2 -->|Yes| Z7([more than 500 open pull requests;<br/>use a label, exit 1]):::stop
    G2 -->|No| I{Recent completed runs on<br/>the default branch readable?}
    I -->|No| J[CI time: 300 s]
    I -->|Yes: the 100 newest| K[CI time: the longest run of each head SHA,<br/>then the median over the SHAs;<br/>300 s when no SHA is usable]
    J --> L[Drop draft pull requests]
    K --> L
    L --> LS{A layer of an open stack?}
    LS -->|Yes| LO([Left out of the pull requests;<br/>its stack decides])
    LS -->|No| M{Auto-merge enabled?}
    M -->|Yes| CR[Read the candidate in full,<br/>one pull request at a time]
    M -->|No| O([Left out; never enabled])
    CR -->|Read| Q[Read the review rules of each base once;<br/>the threads of each PR whose base asks]
    CR -->|Read fails| CF[stderr names the PR; not_ready, reason<br/>"could not be read", with or without --all]
    CF --> S1
    Q -->|A read fails| QF[stderr names the branch or the PR;<br/>with no rules, the approval rests on reviewDecision]
    QF --> R
    Q -->|Read| R{Without --all: needs an approval,<br/>has unresolved review threads,<br/>or has a pending team review request and the rules<br/>ask for a code owner, or could not be read?}
    R -->|Yes| NR[not_ready, with its reasons]
    R -->|No, or --all| N[targets: merge-risk low, then no label,<br/>then medium, then high, then a band<br/>it does not know; oldest first in a band]
    N --> S1[Read the open stacks, each open layer in full; with a label,<br/>only a stack with an open layer that carries it]
    NR --> S1
    S1 -->|A stack or a layer cannot be read| S2[stderr names it; that stack is left out,<br/>never not ready]
    S1 -->|Read| S3{An open layer is a draft, or a closed entry,<br/>or a required check of the stack base failed,<br/>or without --all a layer needs an approval,<br/>has unresolved threads by the rules of the stack base,<br/>or has a pending team review request and those rules<br/>ask for a code owner, or could not be read?}
    S3 -->|Yes| S4[not_ready: the stack, each layer, each reason]
    S3 -->|No| S5[targets: the stack, after the pull requests]
    S2 --> Q1
    S4 --> Q1
    S5 --> Q1
    Q1{For each base the targets use:<br/>a merge queue rule applies?}
    Q1 -->|Rules cannot be read| Q2[queue: present null, serial;<br/>stderr says why]
    Q1 -->|No| Q3[queue: present false, serial;<br/>no workflow read]
    Q1 -->|Yes| Q4{Each required check maps, through the run<br/>in its link on a target head, to a workflow<br/>with a merge_group trigger at the base?}
    Q4 -->|No, or a read fails| Q5[queue: serial, each blocking check<br/>with its reason and workflow]
    Q4 -->|Yes| Q6[queue: mode queue;<br/>read the changed files of each target]
    Q6 -->|A read fails| Q7[files: null; stderr says why]
    Q6 --> Q8[overlaps: for each target on that base,<br/>the targets on that base that share a file;<br/>null files share with each of them]
    Q7 --> Q8
    Q2 --> P([Print one JSON document, exit 0])
    Q3 --> P
    Q5 --> P
    Q8 --> P
    X[Any error it did not expect] --> Z6([internal error on stderr, exit 3]):::stop

    classDef stop fill:#fff3e0,stroke:#e65100,color:#000
```

The listing holds no costly field. GitHub stops a request that works out `mergeStateStatus` for
many pull requests (#552). The command reads each candidate by itself. A candidate that gh cannot
read is no verdict about review, so it is not_ready and never a target. The run goes on, and the
exit stays 0. The diagram draws the stacks after the candidates, but the command reads them
first. A layer of a stack that was read is then no candidate. A layer of a stack that was left
out is a candidate, as it was a target before, so the command reads it again.

A run list that gh cannot read is not a failure: the wait bound falls back to 300 seconds. A
pull request list that gh cannot read is exit 1, because it says nothing about how many there
are. A window that fills the limit is a window, not an answer. This command refuses instead; it
does not report a truncated list. Exit 3 is outside the documented set, so a caller cannot read a
crash as an answer.

A stack is judged by the rules of its base, for every layer, as GitHub merges it (ruling 4 on
#469). A required check that is still pending, or has not reported, is no reason: the stack goes
to the loop, and `shepherd-stack wait` waits for it.

The queue report is for the loop to read (#503). This command enqueues nothing. A base in serial
mode reads no changed files, so `files` is null on each of its targets, and its report has no
`overlaps`. Only a target of a base in queue mode goes into the overlap of that base. The queue
check reads required status checks only: a required workflow of a ruleset is not read (#514).
