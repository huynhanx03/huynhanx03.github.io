---
title: "AFS: Callback Caching and a Distributed Namespace"
category: "Network"
tags: ["network", "afs", "distributed filesystem", "cache"]
description: "Explore AFS architecture, its volume and location services, and callback-based cache consistency."
updated: 2026-10-29
translationKey: "network/afs-callback-cache"
---

The Andrew File System (AFS) was designed to share files over a network among many clients. It reduces server load and latency with strong client-side caching, and uses callbacks to notify clients when cached data is no longer valid.

## From AFSv1 to AFSv2

AFSv1 downloaded an entire file to the client's disk cache when it was opened. Later reads and writes used the local filesystem, and modified files were sent back when closed. However, the client still had to ask the server with `TestAuth` whether its cached copy was current. `Fetch` and `Store` also sent pathnames for the server to traverse the directory tree. Both repeated validation and path traversal made server CPU and network capacity bottlenecks.

AFSv2 uses callbacks and file identifiers (FIDs). The client fetches directories component by component, caches them locally, and receives callbacks for each object. Later opens can check the local callback instead of polling the server. An FID lets a request identify a volume, file, and uniquifier without sending the full pathname again. In return, the server must track callback state and recover when a client or server loses contact.

## Namespace and volumes

AFS provides a global namespace so the same pathname means the same thing on each client. A volume is the unit for administering and moving data; a location service helps a client find the server that currently holds it, allowing administrators to rebalance load without renaming every file. AFS uses user authentication and ACLs so owners can control who reads or modifies a file tree. This differs from the limited security in early NFS implementations discussed in the book; it does not claim that modern NFS lacks authentication. Clients cache files on local disks as well as keeping recently used blocks in RAM.

## Callback consistency

The server grants callbacks to clients caching an object. When the object changes, the server sends a callback break so clients can invalidate or update their caches. If a client or server loses connectivity, the client may miss a callback break. After reconnecting or rebooting, the cache must be treated as unvalidated and checked with the server before use; that is the recovery cost of callback state.

Consider the two restart cases separately. If client C1 reboots just as the server sends a callback recall because C2 changed file F, C1 may miss the message. The next time C1 accesses F, it sends a `TestAuth` request: it can keep using the local copy if it is still valid, or fetch the newer version otherwise. If the server reboots, its in-memory callback table disappears, so it no longer knows which clients cached which files. Clients must learn that the server restarted — for example, from a notification after it comes back or through a heartbeat — then treat caches from that server as suspect and revalidate them before use. A client that has not learned that callback state was lost could serve stale data.

This model suits workloads with many reads and fewer writes. Conflicting writes from multiple clients and network failures make consistency complex; callback caching is not transparent shared memory.

AFS was designed with the assumption that many files are accessed sequentially or in full and are not concurrently shared by many writers. Downloading an entire file works well when reopening a large file, but is inefficient for access to a few blocks or a small append to a large log: the client may have to download and later upload the whole file. Callback and cache consistency also provide neither transactions nor application-level locks; workflows such as multiple clients editing source code need a separate locking or coordination protocol.

### Trace one write across two clients

Assume the server stores `F = A`, while C1 and C2 both cache `A` and hold valid callbacks. P1 on C1 opens the file and changes it to `B`, but has not closed it yet. The table tracks both caches and the server copy. “Broken” means the local bytes remain present, but the client can no longer treat them as a valid current copy.

| Event | C1 cache | C2 cache | F on server | What a read can see |
| --- | --- | --- | --- | --- |
| Initial state | `A`, valid | `A`, valid | `A` | Both clients have the same version |
| P1 writes `B`, before close | `B`, not yet sent | `A`, valid | `A` | Another process on C1 sees `B`; C2 still sees `A` |
| P1 closes | `B`, stored | `A`, callback broken | `B` | The server has the whole file; C2's cached copy is invalidated |
| C2 opens again after the callback break | `B` | `B`, valid | `B` | The callback was broken, so C2 must fetch the new version |

So “close-to-open” describes opens after the server has been updated and the old callback has been broken. It does not change an earlier read retroactively: C2 could have read `A` before P1 closed.

There is a subtler case: if a process on C2 opened F before P1 closed and still has it open when the callback arrives, the callback marks the cache stale but does not replace the data used by that already-open handle. The process may continue reading `A` until all opens of the file are closed. After the last close, the stale cache entry can be discarded; the next open fetches `B`. The AFS simulator represents this with a reference count. Distinguish “the cache is no longer valid for a new use” from “every open handle immediately sees the new version.”

With `-d 7`, the simulator prints state like `[a: 0 (v=1,d=0,r=1)]`: `v` says whether the cache is valid, `d` says the local copy was modified and must be written back, and `r` counts opens that have not yet been closed. A callback changes `v` to 0. If `r` is still greater than 0, an old handle can still read the cached copy; once all opens are closed, the stale entry can be discarded. `-d 7` combines server actions, invalidations, and cache state, making it possible to see why the server contains `B` while a handle opened earlier can still read `A`.

Now change the schedule: C1 and C2 both open version `B` before either closes. C1 edits its copy to `C`; C2 edits its copy to `D`. If C2 closes first, the server temporarily stores all of `D`. When C1 closes later, it sends the entire `C` file, which becomes the final copy. AFS does not merge the versions. With a block-write protocol such as NFS in the book's comparison, blocks from the two updates may be sent in an interleaved order, leaving a mixed file; that is not application-level conflict resolution either. If losing one update is unacceptable, the application needs a lock or its own conflict detection and resolution.

You can use a simulator or make your own trace to vary the order of opens, writes, and closes. Track the server copy, each client cache, whether each callback is valid or broken, and the value returned by every read. One schedule proves only what happens in that schedule; it does not prove that network events always arrive in that order.

### Solving OSTEP's schedule exercise

The homework uses the workload `-A oa1:w1:c1,oa1:r1:c1`: client 0 opens file a, writes it, and closes it; client 1 opens file a, reads it, and closes it. The initial file contains 0, and the first write generates 1. Preserving each client's order of three actions gives `C(6,3) = 20` interleavings. Client 1 reads 1 only if all three client-0 actions finish before client 1 opens — there is only one such schedule. In the other 19 schedules, client 1 has opened and cached 0 before client 0 closes. Even if the callback arrives before the read, the already-open handle can still return 0; the callback makes a later open fetch the current data.

| `-S` schedule | Client action order | Value read by client 1 |
| --- | --- | --- |
| `01` | `0, 1, 0, 1, 0, 1` (repeating pattern) | `0` — client 1 opened before client 0 closed |
| `100011` | `1, 0, 0, 0, 1, 1` | `0` — client 1 still holds an open handle when the callback arrives |
| `011100` | `0, 1, 1, 1, 0, 0` | `0` — client 1 reads and closes before client 0 writes |

This counts valid order-preserving schedules; it is not a 19/20 probability for the random scheduler, which chooses a client one step at a time and does not necessarily make all schedule strings equally likely.

With the two-writer workload `-A oa1:w1:c1,oa1:w1:c1`, each write receives the next value from the simulator: after the initial 0, the writes produce 1 and then 2. Under schedule `011100`, client 1 writes 1 and closes first; client 0 then writes 2 and closes, leaving 2 on the server. Under `010011`, client 0 writes 1 and closes first, then client 1 writes 2 using its already-open handle and closes last; the server again ends at 2. The number 2 depends on the simulator's value generator. The general lesson shown by both schedules is that each dirty close sends a whole file, so the last close determines the server copy; a callback does not stop an already-open handle from writing its version back.

This is the solution under OSTEP's simulator, not a benchmark or a description of every detail of a production AFS implementation. The simulator stores one integer per file and schedules one open/read/write/close action at a time; it is useful for reasoning about cache state, callbacks, reference counts, and ordering, not real throughput.

From the official homework directory, you can check the reader schedule with `./afs.py -A oa1:w1:c1,oa1:r1:c1 -S 100011 -c -d 7`; replace `100011` with `01` or `011100` to compare. For two writers, try `./afs.py -A oa1:w1:c1,oa1:w1:c1 -S 011100 -c -d 7` and then change the schedule to `010011`. These commands are included for readers to run; the results above were derived from the action order and simulator source, not captured from a run during this review.

### A callback and cache trace, one operation at a time

The official README uses workload `-A oa1:r1:c1,oa1:w1:c1` with schedule `-S 011100`. In the simulator, client 0 reads and client 1 writes; each character in the schedule chooses which client performs exactly one small operation:

| Operation | Server | C0 cache | C1 cache |
| --- | --- | --- | --- |
| Initial | `a=0` | Empty | Empty |
| C0 `open` | `a=0` | `0, v=1, d=0, r=1` | Empty |
| C1 `open` | `a=0` | `0, v=1, d=0, r=1` | `0, v=1, d=0, r=1` |
| C1 `write` | `a=0` | `0, v=1, d=0, r=1` | `1, v=1, d=1, r=1` |
| C1 `close` | `a=1` | `0, v=0, d=0, r=1` | `1, v=1, d=0, r=0` |
| C0 `read` | `a=1` | Returns `0`; still open | `1, v=1, d=0, r=0` |
| C0 `close` | `a=1` | Handle closed; invalid cache entry can be removed | `1, v=1, d=0, r=0` |

The trace answers two easy-to-confuse questions: the server already stores `1`, but a read through C0's handle opened before the callback still returns `0`; the callback does not replace the bytes in an already-open handle. After the final close, the invalid entry can be discarded; the next `open` must fetch the current value from the server.

The exact callback condition **in the `afs.py` simulator** is: whenever a client closes a dirty file, it puts the whole value on the server; the server then invalidates every other client whose name for that file is present in the server's cache-tracking list. A client's file is added to that list on its first `get`, and the code does not remove it after a callback; the source even marks removal of the entry as a “not right” area. The model can therefore send another callback to a client that once fetched the file, regardless of its current reference count or whether its cache is currently valid. This is the simulator's condition; do not turn its bookkeeping detail into a universal AFS protocol rule.

### One random trace with a concrete seed

The README demonstrates `./afs.py -C 2 -n 1 -s 12 -c`: file `a` starts at `0`; C0 opens and fetches `0`, writes `1`, and closes, so the server receives `1`; C1 then opens and fetches `1`, reads `1`, and closes; the server still holds `a=1` at the end. In compact form:

```text
server a=0
C0: open → cache 0; write 0→1; close → put 1
C1: open → fetch 1; read 1; close
server a=1
```

Keeping the seed and all other flags fixed reproduces the same random action-generation sequence. The seed does not choose an independent random write value: the simulator assigns increasing numbers to writes. Changing `-C` changes how many clients participate in the schedule, `-f` changes the number of files and their initial values, `-r` changes the generated read/write ratio, and `-n` changes the number of file actions per client. To understand causality, keep the other flags fixed and vary one at a time; write down a prediction before comparing it with `-c -d 7`.

### Generate your own simulator trace

In the official homework's `dist-afs` directory, `./afs.py` generates a random trace. These options let you vary one condition at a time:

| Flag | Meaning |
| --- | --- |
| `-s` | Seed used to reproduce the same random trace |
| `-C` | Number of clients |
| `-n` | Number of file actions per client; each action is open/read/close or open/write/close |
| `-f` | Number of files initially on the server |
| `-r` | Read-action ratio; 0 means writes only, 1 means reads only |
| `-A` | Specify each client's action sequence, separated by commas |
| `-S` | Choose the client for the next step; the schedule string repeats as needed |
| `-c` | Let the simulator fill in read results and final server values |
| `-d` | Show detail: 1 for server get/put, 2 for callback invalidation, 4 for cache state; levels can be added |

For example, `./afs.py -C 2 -n 2 -f 1 -r 0.75 -s 12` creates two clients, two file actions per client, one file, and a 0.75 read ratio. First predict each read and the final file; then rerun with the same arguments plus `-c -d 7` to compare your answer and inspect state transitions. Keep the seed, workload, and schedule fixed while comparing a prediction with the output; change one condition at a time to see which one changes the result.

## A high-level comparison with NFS

NFS is commonly associated with per-operation file requests and timeout-based attribute or data caching. AFS emphasizes client caching, callback invalidation, and namespace and volume management. Both must handle authentication, partitions, retries, and cache freshness. Modern versions and configurations may differ from historical descriptions.

## Performance Depends on the Workload

AFS fetches an entire file to the client's disk cache when it is opened. NFS in this chapter's comparison transfers requested blocks and keeps its cache in client memory. The result depends on whether the file fits in the cache and whether the application uses most of the file or touches only one block.

The table in §49.7 is a rough analytical model, not a benchmark. Let `N_s`, `N_m`, and `N_L` be the numbers of blocks in a small, medium, and large file. The model assumes small and medium files fit in client memory; a large file fits in AFS's disk cache but not in client RAM; the first access misses in the caches; and rereads hit only when the relevant cache has room. `Lnet` is the time to fetch one block from the server, `Ldisk` is the time to read one block from the client disk, and `Lmem` is the time to read one block from RAM, with `Lnet > Ldisk > Lmem`.

| Workload | NFS in the book's model | AFS in the book's model | AFS / NFS |
| --- | --- | --- | --- |
| First sequential read of a small file | `N_s × Lnet` | `N_s × Lnet` | `1` |
| Sequential reread of a small file | `N_s × Lmem` | `N_s × Lmem` | `1` |
| First sequential read of a medium file | `N_m × Lnet` | `N_m × Lnet` | `1` |
| Sequential reread of a medium file | `N_m × Lmem` | `N_m × Lmem` | `1` |
| First sequential read of a large file | `N_L × Lnet` | `N_L × Lnet` | `1` |
| Sequential reread of a large file | `N_L × Lnet` | `N_L × Ldisk` | `Ldisk / Lnet` |
| Read one block from a large file | `Lnet` | `N_L × Lnet` | `N_L` |
| Sequentially write a new small file | `N_s × Lnet` | `N_s × Lnet` | `1` |
| Sequentially write a new large file | `N_L × Lnet` | `N_L × Lnet` | `1` |
| Sequentially overwrite an existing large file | `N_L × Lnet` | `2 × N_L × Lnet` | `2` |
| Change one block in an existing large file | `Lnet` | `2 × N_L × Lnet` | `2 × N_L` |

For a first read, fetching blocks over the network dominates both systems. AFS also writes its local cache, but the operating system can keep those writes in its page cache, so the model does not add another disk-read cost at this step. When a small or medium file remains in RAM, both systems reread it at about `Lmem` per block. For a file larger than RAM but still in AFS's disk cache, NFS must fetch the blocks again in the book's model, while AFS reads them from local disk. The two new-file write workloads separate small and large files but have the same modeled cost: both systems transfer the data to the server.

The larger difference appears when an application needs only part of a large file: NFS fetches the requested block, while AFS fetches the entire file. To change one block in an existing large file, AFS may pay `N_L × Lnet` to fetch it on open and another `N_L × Lnet` to send the whole file on close; NFS writes only that block. The comparison assumes NFS writes are block-sized and aligned. The sequential-overwrite comparison also assumes the file is not opened with `O_TRUNC`; if AFS knows at open that all old contents will be discarded, it need not fetch them. When creating a new file and writing sequentially, both transfer about the whole contents; NFS may flush earlier under memory pressure and still must preserve flush-on-close behavior.

So “AFS is faster” or “NFS is faster” has no meaning without the workload and assumptions. Measure file sizes, the fraction of each file used, reopen frequency, access pattern, cache capacity, and the number of clients sharing data. A large log with tiny appends and a database with random updates can make whole-file caching transfer substantial amounts of unused data.

## Why Callbacks Help AFSv2 Scale

AFSv1 used `TestAuth` to ask the server whether a cached file was still valid. Each validation consumed CPU and network capacity even though the usual answer was “the file has not changed.” `Fetch` and `Store` also sent a full pathname for the server to walk directory by directory. Measurements by the AFS team identified these two costs as major bottlenecks; the first version supported about 20 clients per server before overload in the measured workload.

AFSv2 grants a callback as a promise: the client may use its cached copy until the server reports that the object changed. When a client traverses a pathname, it fetches and caches each directory component; a FID (volume ID, file ID, uniquifier) lets later requests name the object without resending the full path. The server keeps callback state, while clients avoid repeated polling.

That state has a cost. A server restart loses its in-memory callback table; reconnecting clients must treat cached data as unvalidated and ask again. A disconnected client may miss a callback break; recovery must recheck server and cache state. AFS balances workload with volumes that can move between servers; its server also uses threads instead of one process per client. In the book's historical measurement, the newer version supported about 50 clients per server versus about 20 before. These figures describe that system and workload, not a modern server capacity guarantee.

## The limit with concurrent writers

The trace above shows the classic AFS choice: when a modified file closes, the client sends the whole version to the server; if multiple clients edit it, the version from the client that closes last wins. A callback only tells a cache that its copy is stale — it does not merge content, lock the file, or resolve a conflict. An application that must preserve both edits needs its own coordination or conflict detection.

## Classic AFS and Modern NFS

The book compares AFSv2 with NFSv2: whole-file caching plus server callbacks on one side, file-handle requests plus attribute checks on the other. Do not apply that historical contrast unchanged to every modern version. NFSv4.1 has client state, leases, and recallable delegations; when a conflict appears, the server can recall delegated rights through a callback. The RFC also says NFSv4.1 does not provide general distributed cache coherence; it defines limited guarantees so caching can work with locks and share reservations ([RFC 8881 §10](https://www.rfc-editor.org/rfc/rfc8881.html#section-10)).

The lesson from AFS is not “AFS is always more consistent than NFS.” Ask instead: who holds the cache, who learns that it is stale, what message reports a change, how state is recovered after a server restart, and which workload makes the caching cost worthwhile?

## Summary

- AFS organizes files in a namespace and volumes that can be located on servers.
- Clients cache aggressively to reduce network round trips.
- Callbacks tell clients that cached data is no longer valid after a change.
- Callback or lease failures require revalidation and recovery.
- Whole-file caching speeds repeated reads but can waste bandwidth for partial access to large files.
- Close-to-open is a consistency model; it does not replace locks or transactions for concurrent writes.
- Choose AFS-style whole-file caching or NFS-style block I/O based on the workload; measure real access patterns first.
- Network filesystems have different consistency and failure semantics from local filesystems.
- To analyze AFS, trace each client's cache, callbacks, closes, and schedule order separately.

## Check your understanding

**Does callback caching mean a client always sees updates immediately?** No; missed messages, network partitions, and protocol recovery must be considered.

**Does stronger AFS caching mean the server no longer needs access control?** No. Authentication and authorization remain essential.

**Do NFS and AFS behave like shared RAM?** No. Latency, caching, and network failures create different semantics.

**C2 opened file `A`; C1 closes version `B` while C2's handle is still open. What can the next read through that handle return?** Under the chapter's model and simulator, it can still return `A`: the callback marks the cache stale but does not replace data held by the open handle. After all old handles close, the next open must fetch `B`. In `-d 7`, the relevant state is `v=0` and `r>0`.

**In the §49.7 model, why can changing one block in a large file cost more than writing the whole file sequentially?** For one aligned block, NFS transfers about one block. AFS fetches the whole file on open and sends it all back on close, about `2 × N_L × Lnet`. The result changes if the file is opened with `O_TRUNC`, the cache is warm, or the workload or implementation differs from the model's assumptions.

## Source notes and further reading

- OSTEP v0.90, chapter 49 §§49.5–49.9, Figures 49.3–49.4, and Homework (PDF pages 596–604 in the supplied copy).
- [AFS homework README](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/dist-afs/README.md) — workload and schedule syntax, and cache/reference-count output.
- [AFS simulator source](https://github.com/remzi-arpacidusseau/ostep-homework/blob/master/dist-afs/afs.py) — valid, dirty, and reference-count state transitions; this is a teaching model.
- Container networking creates its own interfaces, bridges, and NAT. See that topic to connect namespaces with service connectivity.
