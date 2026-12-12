---
title: "Redis Lua Scripting: Atomic Workflows and Sharded Lists"
category: "Database"
description: "Move check-and-update logic server-side, deploy scripts safely, and understand Cluster, retry, and blocking limits."
updated: 2026-10-27
translationKey: "database/redis-lua-scripting-patterns"
---

Lua moves a read-check-update operation close to the data. A script can reduce round trips and remove races between clients, but it must stay short, validate before writing, and follow Cluster key/slot rules.

## Chapter 11: move a multi-step operation into Lua

Lua helps when a decision depends on current Redis state and several related keys must be updated together. Instead of having the client read, compute, and send several network commands, a script receives keys in `KEYS` and parameters in `ARGV`, reads state, checks conditions, and writes the result. For example, creating a status can read the login, allocate an ID, write the status Hash, and increment the post counter in one call.

### What atomicity gives you, and what it does not

Redis does not run another command between the start and end of a script. Two clients therefore cannot both read an old value and decide to buy the last item. But Lua is not a transaction with rollback: if a script writes one key and a later command errors, the earlier write is not automatically undone. Validate input, key existence and types, permissions, and business conditions before risky writes; keep scripts short, bound collection sizes, and order work so failures are recoverable.

Scripts also run serially on the server. An unbounded loop or a very large `ZRANGE` blocks other clients for the entire execution. Atomicity means no interleaving; it does not mean parallel execution or low latency. Measure script duration and p95/p99 load, and cap batches.

If a script runs too long, Redis does not immediately interrupt it at the threshold because it may already have written part of the state. Once it reaches `busy-reply-threshold`, ordinary commands receive `BUSY`. `SCRIPT KILL` can stop a script only if it has not written data; Redis cannot interrupt it after a write without risking an inconsistent state. Bound the work and monitor execution time instead of relying on a timeout to rescue the script.

### Example: create a status in one call

The book's client implementation needs two exchanges: first it reads the login and allocates an ID, then it writes the status Hash and increments the user's post counter. The script moves the Redis-dependent work to the server: read the login from the user key, stop if the user does not exist, increment the ID key, create the status key, write the status fields, then increment the user's counter. The client passes the user key and ID counter through `KEYS`, while the post content goes through `ARGV`.

This reduces round trips and prevents another client from interleaving between the user check, ID allocation, and related writes. However, the script constructs `status:<id>` inside the script; in Cluster, design the accessed keys up front so they can all be declared and colocated in one slot. If IDs must be allocated inside Redis, consider storing statuses as fields under a predeclared per-user key, or use a client-generated unique ID whose key can be passed in `KEYS`. If a write fails after earlier commands ran, Redis does not roll them back, so validate key types, arguments, and failure conditions before the first write.

### KEYS, ARGV, and the script cache

Declare every key a script accesses in `KEYS`; non-key input belongs in `ARGV`. This lets Redis Cluster validate slots and clients understand which keys the script touches. Multi-key operations in Cluster generally need keys in the same hash slot; a `{...}` hash tag can colocate related keys but can also create a hot slot.

`EVAL` sends source each time; `SCRIPT LOAD` and `EVALSHA` call a cached script by hash. The cache is not durable data: restart, failover, or `SCRIPT FLUSH` can remove a script, so handle `NOSCRIPT` by loading it and retrying safely. Redis Functions, available since Redis 7, suit named server-side logic; they still need versioning, rollout, and permission controls. Avoid generating different source for every request because it grows the cache and complicates operations.

### Locks and semaphores

Acquiring a lock needs one atomic operation that sets a token only if the key is absent and attaches a lease; release deletes only if the stored token still belongs to the caller. `SET key token NX PX ttl` prevents a crashed client from leaving a permanent lock. A compare-token-then-delete script combines release validation and deletion. The token prevents an old client from deleting a newer lock, but lease expiry does not stop the old process from writing to another system; when protecting an external resource, a monotonically increasing fencing token checked by that resource is needed to reject stale owners.

A semaphore can represent holders and lease expiration times in a ZSET. One script can remove expired leases, count occupied slots, and add a new holder in one atomic operation on Redis. This prevents two requests from both reading “one slot left” and claiming it, but it does not guarantee fairness, synchronize clocks across clients, or stop an expired holder from writing to another service. Define renewal, worker-crash behavior, idempotency, and fencing tokens if an external resource must reject a stale owner.

### Choose queue structures from their semantics

For a simple FIFO on one key, Redis Lists provide blocking push/pop commands so producers and consumers can coordinate without polling. If consumers need groups, acknowledgments, pending-message recovery, and resuming after worker failures, Redis Streams provide those concepts directly. Shard a queue only when throughput or capacity requires it; then define ordering across shards, routing, retries, and how to recover unacknowledged work.

Do not use a script as a wait loop. A script executes serially and occupies the server's command-processing time; waiting inside it blocks other clients. Scripts fit bounded operations with limited input and short execution time. Chapter 11 of *Redis in Action* is connected to the current Redis documentation on [Lua scripting](https://redis.io/docs/latest/develop/programmability/eval-intro/), [script cache and EVALSHA](https://redis.io/docs/latest/develop/programmability/eval-intro/#evalsha), [Redis Functions](https://redis.io/docs/latest/develop/programmability/functions-intro/), [Streams](https://redis.io/docs/latest/develop/data-types/streams/), and [Cluster multi-key rules](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

## More checks

**Does atomic scripting mean every write is rolled back if the last command errors?** No. Atomicity prevents interleaving; completed writes are not automatically undone.

**Why declare keys in `KEYS`?** So Redis and Cluster know which keys are accessed, can validate slots, and route correctly.

**How does a Lua semaphore resolve two clients racing for the last slot?** Expiration cleanup, counting, and insertion run serially in one script, so the second client sees the first client's result.

**When should you use Redis Streams instead of composing several Lists?** When you need consumer groups, acknowledgments, pending recovery, or message replay after a worker failure.

## Check your understanding

**Does Lua atomicity roll back writes when a script errors?** No; other commands do not interleave, but earlier writes are not automatically undone.

**Does a client timeout mean the server stopped the script?** No; the outcome may be uncertain, so use deduplication/idempotency.

**Can a script wait for a message while Redis serves other clients?** No. Scripts execute serially; use blocking commands or a Streams consumer instead of a wait loop in a script.
