---
title: "Consensus Under Failure: Tracing Paxos, Raft, ZAB, and PBFT"
category: "Database"
description: "Follow messages and state when a proposer, leader, replica, or network fails mid-consensus."
updated: 2026-10-28
translationKey: "database/consensus-protocol-failure-traces"
---

The [previous note](/en/notes/database/distributed-consensus-algorithms/) distinguished agreement, integrity, validity, and termination. This note keeps those properties in view while tracing messages at the point of a crash. Record which ballot or term was durably stored, which replicas replied, whether a quorum formed, and what the client actually knows. In an asynchronous network, FLP shows that termination cannot be promised under every delayed-message schedule while preserving safety. A protocol can preserve safety while it waits; progress usually requires a reachable quorum and a period when the network is stable enough. A timeout can trigger a new round, but it cannot prove that the old node has failed.

## Reliable broadcast differs from atomic broadcast

Reliable broadcast protects the set of delivered messages: if one correct process delivers a message, other correct processes eventually deliver it too, while a message that was never broadcast is not delivered. The exact property names depend on the broadcast variant. Even so, two nodes may receive `m1` and `m2` in different orders. **Atomic/total-order broadcast** adds a shared delivery order: correct processes deliver the same messages in the same sequence.

This matters for a replicated log. The same data can produce different results when applying `set x=1` then `set x=2` versus the reverse order. Atomic broadcast agrees on log positions before replicas apply commands. A total order in a log does not itself make several commands one atomic SQL transaction; transaction semantics live at another layer.

## Paxos: a quorum carries previously accepted history

Each acceptor durably stores the highest proposal number it has promised, along with any value/ballot it accepted. A proposer starts phase 1 with `Prepare(n)` and collects `Promise` responses from a quorum. An acceptor rejects ballots below its stored promise; if it accepted a value, it reports the value with the highest ballot. The proposer must select that value if one exists and may use a new client value only if the quorum reports no earlier accepted value. It then sends `Accept(n,v)`; a value is **chosen** once a quorum accepts it.

Consider three acceptors A, B, and C, with quorums of two. The scenarios in the chapter show why “accepted” and “chosen” cannot be treated as synonyms:

| Event sequence | What has happened? | What must a new proposer do? |
| --- | --- | --- |
| P1 receives accepts from B and C for `v1`, then crashes before notifying learners. | `{B,C}` is a quorum, so `v1` is chosen even though the client has not heard the result. | Every Phase 1 quorum for P2 intersects `{B,C}`. P2 will see `v1` and must propose `v1` again. |
| P1 receives an accept for `v1` only from A; A is alive and included in P2's Phase 1 quorum. | `v1` is accepted at one node, but not chosen. | A reports the accepted value; P2 must select the highest-ballot accepted value reported by the quorum, which is `v1` here. |
| P1 receives an accept for `v1` only from A; A is absent from P2's Phase 1 quorum. | `v1` is not chosen, and P2's quorum has not seen evidence of it. | P2 may choose a new value, `v2`. If A later returns, ballots/Promises and quorum intersection protect the chosen decision; A's old state cannot overwrite it. |

The third case is safe only because `v1` was never accepted by a quorum. If A and another acceptor had accepted `v1`, every majority Phase 1 quorum would intersect that quorum and P2 would have to preserve `v1`. Acceptors must retain Promise/accepted state durably across restarts; otherwise the quorum-intersection argument no longer holds.

Two proposers can keep starting higher ballots, causing acceptors to promise a newer ballot before the other proposer gathers its quorum. Ballots and adoption preserve safety, but termination slows. Multi-Paxos uses a stable leader to reuse phase 1 across log slots; leader failure returns to election/phase 1, while durable state and snapshots keep the log from growing forever.

## The same crash: what do Paxos and Raft preserve?

Give both protocols the same symptom: a proposer or leader has received a quorum for command `x`, then crashes before the client gets a response. The client only knows that the request timed out; durable replica state tells us how far the decision progressed.

With **Paxos**, there are three acceptors, `A`, `B`, and `C`, and a majority is two. `P1` sends `Accept(10, x)` to `A` and `B`; both persist it and reply. Value `x` is now **chosen**, even though a learner or client may not know yet. `P1` crashes. Proposer `P2` runs Phase 1 with quorum `{B,C}`. Since `B` belongs to the old quorum, it reports ballot 10 and accepted value `x`; `P2` must carry `x` into a higher-ballot proposal. It cannot replace it with a new command `y`.

With **Raft**, the three nodes are leader `L` and followers `F1` and `F2`. In term 4, `L` writes `x` to its log and sends it to `F1`. Once `L` and `F1` have stored the entry, they form a majority, so `x` is committed. If `L` crashes before sending a commit notification or replying to the client, the entry must still be preserved. Candidate `F2` has a stale log, so `F1` rejects its vote; the election does not have a majority. After another timeout, `F1` starts a new term, gets `F2`'s vote because its log is more up to date, and replicates `x` to `F2`.

| Time | Paxos | Raft |
| --- | --- | --- |
| Before the crash | `A` and `B` accepted `x`; a majority formed, so `x` is chosen. | `L` and `F1` stored `x`; a majority formed, so `x` is committed. |
| Client loses the response | The client does not know the outcome, although the decision is protected. | The client does not know the outcome, although the entry is protected. |
| A new node seeks leadership | `P2`'s Phase 1 quorum intersects the old quorum at `B`, reads `x`, and must preserve it. | `F2` cannot get `F1`'s vote while its log is stale; then `F1` can win an election and retain `x`. |
| After the system stabilizes | Value `x` is eventually reported to a learner. | Entry `x` is replicated to the follower and applied in log order. |

```mermaid
sequenceDiagram
  participant C as Client
  participant L as Raft leader L term 4
  participant F1 as Follower F1
  participant F2 as Follower F2
  C->>L: write x
  L->>F1: AppendEntries(term 4, x)
  F1-->>L: x stored durably
  Note over L,F1: L + F1 form a majority; x is committed
  L--xC: response is lost when L crashes
  F2->>F1: RequestVote(term 5), log is stale
  F1-->>F2: reject vote
  Note over F1,F2: No majority yet; safety holds while progress waits
  F1->>F2: RequestVote(term 6), log includes x
  F2-->>F1: vote for up-to-date candidate
  F1->>F2: AppendEntries(x)
  F2-->>F1: x stored
  Note over F1,F2: F2 can now apply x in log order
```

The protocols have different states and vocabulary; this comparison uses only the same crash schedule. In both, a client timeout is not proof that the command aborted. If the client retries, it needs a request ID or idempotent operation to avoid applying the business effect twice. That belongs to [transaction retries and idempotency](/en/notes/database/transaction-retries-and-idempotency/), not to consensus itself.

## ZAB: establish an epoch, synchronize history, then broadcast

ZAB uses a temporary leader and increasing epochs to distinguish history before and after an election. A client may connect to a follower; the follower forwards requests that need global ordering to the leader. A new round has three broad activities:

1. **Discovery:** a candidate collects follower history and determines the new epoch/transaction ID.
2. **Synchronization:** the new leader brings followers to a common history, completing proposals committed in earlier epochs before sending new proposals.
3. **Broadcast:** the leader assigns zxids, sends proposals in order, and waits for followers to acknowledge the current proposal before sending the next. After quorum acknowledgment, proposals are committed/delivered in the same order. The broadcast path takes two message rounds: proposal, then acknowledgment; a commit notification follows.

An acknowledgment means a follower durably recorded the proposal; a proposal commits when a quorum records it. A new leader must see every committed proposal because the election selects history with the highest zxid held by a quorum. An uncommitted proposal from an old epoch has two possible outcomes: if it is absent from the new leader's selected history, it can be discarded; if the new leader sees it, ZAB requires that it be committed before the leader becomes active. Therefore, “no quorum when the old leader crashed” does not mean “definitely aborted.” Discovery and synchronization bring replicas to a common prefix before broadcast in the new epoch. A follower that loses its leader starts an election; a leader that loses its quorum steps down. Epochs prevent an old leader's proposal from being processed as a current-epoch proposal. See [ZooKeeper internals](https://zookeeper.apache.org/doc/current/zookeeperInternals.html) for the activation and recovery rules.

Trace one failure: the epoch-`e` leader sends `(e,42)` to followers. A quorum durably records the proposal and sends acknowledgments, but the leader crashes before every follower receives COMMIT or the client receives a response. The proposal crossed the commit threshold; the next election's history must preserve it and synchronize replicas before accepting later writes. In another branch, the leader crashes after only some followers have stored `(e,43)`, before a quorum. The command is not committed at that moment, but if the new leader inherits it in the selected history, it must commit it before becoming active; if it is outside that history, it can be discarded. A client timeout cannot distinguish these branches. A retry needs a request ID to avoid duplicating side effects outside the log.

## Raft: elect a candidate with an up-to-date log

At most one valid leader exists per term. A follower starts an election after a randomized timeout, increments its term, votes for itself, and sends `RequestVote`. A candidate needs a majority; a follower votes only once per term and rejects candidates with a less up-to-date log (compare the last entry’s term first, then index). Randomized timeouts reduce simultaneous split votes.

The leader sends `AppendEntries` with `prevLogIndex` and `prevLogTerm`. A follower accepts the suffix only if the preceding entry matches; otherwise, the leader adjusts the starting point and retries. A follower may delete and replace a conflicting, uncommitted suffix with the new leader’s log; a leader never edits or deletes its own log entries.

The leader commits an entry when a majority has stored it, but Raft’s rule lets the leader directly conclude only for entries from its current term; older entries become committed indirectly when a later current-term entry commits. This rule works with the election restriction to preserve committed entries across terms. A minority partition cannot commit. When the network heals, nodes with stale logs converge under a valid leader.

## Fast/Flexible Paxos and EPaxos change the path

Fast Paxos lets a client send directly to acceptors in a fast round to skip one leader hop. In exchange, the fast quorum is larger; if two values compete, acceptors may see a collision and the coordinator must run a recovery round.

Flexible Paxos does not require every quorum in every phase to intersect. Safety requires a phase-1 quorum to intersect phase-2 quorums that could have chosen a value. With N=5, phase 2 can require 2 acceptors if phase 1 is raised to 4, because `Q1 + Q2 > N`. A smaller commit quorum trades off against more expensive election/failover.

EPaxos replaces a stable leader with a **command leader** for each operation: the client can submit to a nearby replica, distributing load and avoiding one node on every request path. Two commands *interfere* only if running them in different orders could change the state or a read result. For example, writes to separate counters are usually independent; a write and a read of the same balance are not.

When it receives a command, the command leader creates a `PreAccept` containing two pieces of information: dependencies on potentially interfering commands, including commands not yet committed; and a sequence number greater than the sequence of every known dependency. Replicas compare the proposal with their local logs, add dependencies or raise the sequence if they see a conflict the leader missed, then report their view. If a fast quorum agrees with the leader on the same `(dependencies, sequence)` pair, the command takes the fast path. If replies in the fast quorum disagree, the leader merges the dependencies, takes the highest sequence, and runs a Paxos-Accept slow path using a slow quorum. If no fast quorum is available but enough replies form a slow quorum, it can also use the slow path; without a slow quorum, the command cannot commit.

Commit and execution are separate. Replicas keep a dependency graph and execute a command only after its dependencies have committed/executed, in a compatible topological order. Independent commands can therefore commit in different orders at different replicas while producing equivalent state; interfering commands must preserve the same ordering relation. Ballots include a configuration epoch, a replica-local counter, and the replica ID to avoid collisions; a stale proposal is rejected with the highest sequence/dependency state known by that replica.

Read EPaxos quorum counts against the algorithm version. With `N = 2F + 1` replicas and up to `F` failures, the original paper describes basic EPaxos with a fast quorum of `2F` and a slow quorum of `F + 1`; the optimized version reduces the fast quorum to `F + floor((F + 1) / 2)`. For `F = 2`, or five replicas, the basic fast quorum is 4, the slow quorum is 3, and the optimized fast quorum is 3. The book prints `ceil(3f/4)` for the fast quorum in this section; that formula is an error. Check the [EPaxos paper](https://istc-cc.cmu.edu/publications/papers/2013/epaxos-sosp2013.pdf) and [book errata](https://www.databass.dev/errata) for the corrected counts. The fast path still requires the selected quorum to agree on dependencies and sequence; otherwise the protocol uses the slow path.

## PBFT: replicas cross-check one another

A crash-fault protocol assumes a node stops but does not lie. PBFT tolerates up to `f` Byzantine replicas with `n = 3f + 1` nodes; for example, tolerating `f = 1` requires at least four replicas. This reasoning assumes fixed membership and authenticated messages; replicas beyond the `f` faulty nodes let correct participants cross-check messages even when additional nodes do not respond.

Within a view, the primary is selected by `view mod n`. It attaches a sequence number and digest to a request and sends `PRE-PREPARE`. Each backup checks the view, sequence, and digest before accepting it. Replicas then broadcast `PREPARE` messages with the same view, sequence, and digest, without retransmitting the payload. A replica advances past prepare after receiving `2f` matching prepares from other backups; this makes correct replicas agree on the request at that position. A prepared replica broadcasts `COMMIT` and waits for `2f + 1` matching commits, possibly counting its own. Once that threshold is met, the replica executes the request in order and replies.

A client normally needs `f + 1` matching replies from distinct replicas. At least one must come from a correct replica, so a Byzantine primary cannot make the client trust a false result by itself. The chapter distinguishes a **tentative** path that reduces messages from the normal completed path: replicas may tentatively execute after becoming prepared, and the client waits for `2f + 1` matching results; if it cannot collect them, it retries and waits for `f + 1` completed replies. A read-only operation can take one round trip, but replicas respond only after ongoing changes that could affect the read have committed; the client must also collect `2f + 1` matching values from distinct replicas.

When the primary is suspected of failing, replicas stop processing ordinary requests, while continuing to handle checkpoints and view changes. Each replica broadcasts a view-change message and waits for confirmations. The next view's primary starts the view after receiving `2f` view-change messages, carrying information about requests that reached a safe state so the new primary cannot begin from an arbitrary history.

Replicas keep messages in a stable log at least until a request has executed on `f + 1` replicas. Every `N` requests, where `N` is configurable, the primary creates a stable checkpoint containing the latest sequence number reflected in state and a digest of that state. A proof from `2f + 1` replicas lets them safely discard older log messages. A recovering replica compares checkpoint digests and validates messages after the checkpoint; trusting a snapshot from one node would let recovery introduce fabricated state.

These thresholds protect safety with at most `f` Byzantine replicas and fixed membership; they do not, by themselves, guarantee liveness. If the network never becomes stable, a new primary cannot collect enough view-change messages, or a communicating correct quorum is unavailable, requests may stop progressing. A timeout starts a view change; it does not prove the old primary failed or let a new primary discard a request that reached a safe state.

## When reading a protocol or choosing a library

Write down the message schedule at the failure point: who persisted a ballot/term, who voted, which quorum replied, and which operation was acknowledged to the client. Then check safety under delayed, duplicated, or reordered messages and liveness when the leader or majority is unavailable. Understand snapshots, log truncation, membership changes, disk full, upgrades, and client retries too. The name “Paxos” or “Raft” does not prove that an implementation meets those conditions.

## Check your understanding

**Does one acceptor accepting a value mean it is chosen?** No. A quorum must accept it; but an accepted value reported by a phase-1 quorum may force a new proposer to preserve it.

**Can a Raft leader commit an old entry only because a majority contains it?** The current-term rule requires directly committing an entry from the current term; older entries commit indirectly through a newer entry.

**Why does PBFT require more replicas than Raft?** A Byzantine node can lie or send conflicting messages, so the quorum must be large enough for correct nodes to outweigh faulty ones.

*Database Internals*, chapter 14. See the [Raft paper](https://raft.github.io/raft.pdf), [Paxos Made Simple](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf), [ZooKeeper paper](https://zookeeper.apache.org/doc/current/zookeeperInternals), [EPaxos paper](https://istc-cc.cmu.edu/publications/papers/2013/epaxos-sosp2013.pdf), and [book errata](https://www.databass.dev/errata) for protocol details and the corrected EPaxos quorum formula.
