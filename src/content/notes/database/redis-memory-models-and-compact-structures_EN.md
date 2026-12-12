---
title: "Redis Memory: Encodings, Shards, and Packed Data"
category: "Database"
description: "Understand why Redis uses more RAM than the payload, how to inspect current encodings, shard data, and use bitmaps or packed Strings."
updated: 2026-10-27
translationKey: "database/redis-memory-models-and-compact-structures"
---

Two keys with the same number of values can still use different amounts of RAM. Redis stores the data itself, plus the structures used to find keys, manage collections, and allocate memory. Understanding those costs helps us organize data more compactly while preserving the operations the application needs.

## A Redis value has several layers

Imagine a Hash that stores user profiles. Its payload may contain only a few short strings, but Redis also manages the key, fields, values, internal metadata or pointers, and allocated memory. With millions of small values, this overhead can exceed the content itself.

Redis uses different internal representations depending on the data type, collection size, and release. A compact representation reduces allocations and metadata; a general-purpose representation is usually more convenient for updating and looking up larger collections. Redis may switch representations when their conditions no longer fit. So “more compact” does not mean “faster” for every operation.

We do not need to guess an encoding from a key's shape. On the server in use, `OBJECT ENCODING key` reports that key's representation, while `MEMORY USAGE key` estimates the RAM it consumes. These measurements help us compare designs; they do not guarantee the same result on another machine. The Redis release, allocator, architecture, and memory state all matter.

## Measure before changing the data layout

Suppose a Hash has a few dozen short fields. Measure it while it is small, then add fields and values that resemble the real data and observe its encoding and memory use. The goal is not to find one “correct” threshold for every machine. We want to know when the representation changes and whether that write causes noticeable latency.

A useful measurement records:

- the Redis release and relevant configuration;
- key count, fields or members per collection, and value-length distribution;
- `OBJECT ENCODING` and `MEMORY USAGE` for representative keys;
- p50, p95, and p99 latency for the commands the application actually uses;
- peak RAM during loading, updates, and expiration work.

Do not choose a setting only because a microbenchmark used less RAM. If the new layout makes the application read more shards, decode more bytes, or run extra loops on a hot key, total cost can rise.

## Split a large Hash into shards

Sharding turns one logical collection into multiple physical keys. The application calculates which key holds a record, so it does not need to scan the entire dataset to find a field.

For dense, nearly sequential IDs, integer division can select a shard. Choose `shard_size = 1,000`. A record with ID `18,437` belongs to shard `18`, at local position `437`:

```text
shard_id    = floor(18,437 / 1,000) = 18
local_index = 18,437 mod 1,000     = 437
```

The key could be `users:18` and the field `437`. The application computes both values to read or write the record directly. Every service that accesses this data must follow the same naming and ID convention.

If IDs are UUIDs or sparse, dividing the ID can create many empty shards and a few oversized ones. In that case, use a stable hash of the ID to choose among a fixed set of shards. The hash function, shard count, and key encoding are part of the data schema: changing them moves many records. Version the layout and plan how to read both layouts, copy data, verify counts, and switch writes when resharding.

In Redis Cluster, keys are assigned to slots. A multi-key operation or script can work only with keys allowed by the cluster's slot rules; if keys must share a slot, use a hash tag deliberately. Do not assume that multiple keys belonging to one application are updated atomically together.

Sharding works best when the application usually accesses one record or a small known group. Global operations must fan out across shards and combine the results. Counting all members, merging Sets, or finding a system-wide top list requires a separate aggregation design. Many shards also change retry behavior, atomicity, and the consistency of an operation.

## A ZSET needs a separate design

A large ZSET might store rankings for every user. After splitting it into shards, `ZRANK` on each shard returns only a local rank. It cannot return the global rank until we calculate or combine scores across the relevant shards.

If the product needs only a few top items, a bounded auxiliary index may answer that query. If it needs an exact arbitrary rank, account for the cost of aggregation or maintaining a global structure. Before sharding, list the queries that must keep their meaning; memory savings may not justify a substantially different API.

## Use a bitmap when the ID domain is dense

A bitmap stores a true-or-false state for each position. Redis provides commands such as `SETBIT`, `GETBIT`, and `BITCOUNT`; the data is stored in a String. If the largest ID is `m`, the bitmap needs bytes for every position from `0` through `m`, including bits that are unset. Its minimum size in bytes is:

```text
floor(m / 8) + 1
```

For example, if the largest ID is `1,048,579`, the bitmap needs `131,073` bytes, about `128 KiB`, before key-management and allocation overhead. This works well when the ID domain is bounded and most positions are meaningful. If only a few IDs are scattered across a very large range, the bitmap still extends to the highest position; a Set or another structure may fit better.

Before using a bitmap, define how IDs map to bits, how bits are cleared, what an unset bit means, and how to stay within the String limit of the deployed release. One bit represents one flag. If each ID needs multiple states or metadata, compare a different schema instead of packing everything into one bit sequence.

## Pack fixed-size records into a String

If each ID has a few small, fixed-size fields, records can be placed consecutively in one String. Suppose each record uses `3` bytes. Local record `i` begins at offset `3 × i`; `SETRANGE` writes bytes at that offset and `GETRANGE` reads them. A shard can hold many consecutive records, avoiding a separate key for every record.

Before writing code, define a layout table: which byte contains each field, byte order, the representation for an unknown value, and the schema version. Check every field's bounds; for example, one byte cannot represent every possible integer. If the schema changes, the reader needs a way to distinguish old and new records.

Packing reduces keys and objects but makes data harder to inspect. Reading many scattered offsets can also cost more than reading one contiguous range. Pipelining sends many commands in fewer network trips, but it does not make them one atomic transaction. If an update must be atomic, design a server-side operation or a more suitable data model, and account for slot rules in Cluster.

## Choose the layout from the queries

Before optimizing, write down the operations the application must support and their acceptable cost. Sharded Hashes or Sets often fit ID lookups; bitmaps fit flags over a dense ID domain; packed Strings fit small, fixed records that can be addressed by offset. Each trades readability, update flexibility, and query cost for RAM.

After choosing, measure on the target Redis release and configuration with production-like data. Compare peak memory, latency percentiles, fan-out cost, resharding time, and recovery complexity. If the benefit appears only in a small benchmark but makes the read or write path harder to understand, keep the simpler schema.

References: *Redis in Action*, chapter 9, for compact representations, Hash/Set sharding, ZSETs, and bit/byte data; current Redis documentation on [memory optimization](https://redis.io/docs/latest/management/optimization/memory-optimization/), [`OBJECT ENCODING`](https://redis.io/docs/latest/commands/object-encoding/), [`MEMORY USAGE`](https://redis.io/docs/latest/commands/memory-usage/), [bitmaps](https://redis.io/docs/latest/develop/data-types/strings/bitmaps/), [Strings](https://redis.io/docs/latest/develop/data-types/strings/), and the [Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/).

## Check your understanding

**Do two Hashes with the same number of fields necessarily use the same RAM?** No. Value lengths, encoding, allocator, and release can all change the result.

**Does sharding make a global `ZRANK` work automatically?** No. A shard returns a local rank; a global rank requires aggregation or a shared index.

**Is a bitmap a good fit for very sparse IDs?** Usually not. Its size grows with the highest position, not with the number of set bits.

**Does pipelining make several commands atomic?** No. Pipelining reduces network trips. Atomicity needs another mechanism and must follow slot rules in Cluster.
