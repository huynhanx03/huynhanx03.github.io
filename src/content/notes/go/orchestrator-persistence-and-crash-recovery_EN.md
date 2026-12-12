---
title: "Persisting tasks and recovering after a crash"
category: "Go"
tags: ["golang", "orchestrator", "persistence", "bolt", "recovery"]
description: "Follow tasks and events from in-memory maps to BoltDB; understand the Store interface, transactions, crash windows, and why data on disk does not by itself restore a running system."
updated: 2026-11-27
translationKey: "go/orchestrator-persistence-and-crash-recovery"
---

In [Manager and task dispatch](/en/notes/go/orchestrator-manager-and-dispatch/), the manager keeps tasks, events, and task-to-worker relationships in maps. Imagine it accepts task `T42`, sends it to a worker, and then the process stops before the response arrives. If all of that information lived only in RAM, the restarted manager would not know what `T42` is, which worker received it, or whether the worker has already started it.

This chapter replaces maps with a `Store` interface, first keeping maps behind the interface so the existing design is easy to change, then adding BoltDB as a key-value store backed by files. We will follow each read and write to see what survives a restart, which failures remain possible, and what still requires a separate recovery protocol.

## 1. An in-memory map disappears with its process

`TaskDb` and `EventDb` begin as Go maps. They are fast and easy to use, but they exist only in the process’s memory. When a manager or worker restarts, it creates empty maps; the old state does not return automatically.

The result is more than an empty status page. The manager may no longer know which task to stop, which worker owns it, or which request was waiting to be sent. A worker may still have a real container while its map no longer contains the `ContainerID` needed to control it. Decisions made after restart are then based on an incomplete picture.

## 2. Task storage serves three different purposes

The book gives three reasons to store tasks: track their state, support scheduling decisions, and help tasks recover from failures. These purposes are related, but they are not the same thing.

A task record can answer, “What state does the manager have saved for this task?” Capacity data can help a scheduler choose a worker. Task and event data can also help a new process decide what to inspect after the previous process stopped.

A store provides only the information that was successfully saved. It does not query workers, start containers, arbitrate between two managers handling the same event, or confirm that an external task completed. That behavior belongs to the manager and its recovery flow.

## 3. Persistence does not automatically mean recovery

**Persistence** means that saved state can remain after a process exits, within the guarantees of the storage and operating system. **Recovery** is the procedure that runs after restart: read saved intent, discover worker/runtime reality, compare the two, and decide what to do next.

If the database contains `T42 = Scheduled`, that tells us the manager saved a state with that value. It does not prove the worker received the POST, created a container, or still has it running. After restart, the manager must compare the record with the worker. Reading the file and marking every task `Running` would turn old data into a claim without current evidence.

## 4. Task records and event records answer different questions

A task is the thing the user wants to run: an ID, configuration, and the latest state known to the manager. A task event represents a request or transition for that task, such as “run this” or “stop this.”

The book stores tasks and events separately. While handling an event, the manager stores it under the event ID, then updates the task under the task ID. Keeping these records distinct helps separate “the request was received” from “the task’s current state.”

The field name `EventDb` does not make a key-value collection an event-sourcing system. Rebuilding state by replaying history requires rules for immutable events, ordering, schema, duplicate handling, and replay. This chapter mainly provides places to store events and tasks.

## 5. A Store interface separates callers from storage details

Before the refactor, the manager directly operates on a map: read `TaskDb[id]`, assign an entry, and range over the map. When the manager knows about the map, switching to SQLite or a file store requires changing manager logic.

The book puts four operations behind an interface:

    type Store interface {
        Put(key string, value interface{}) error
        Get(key string) (interface{}, error)
        List() (interface{}, error)
        Count() (int, error)
    }

The manager and worker call the same contract. Each implementation decides whether data lives in a map or a file. This is a dependency boundary: orchestration logic needs storage operations, but it does not need to know whether the implementation uses a BoltDB bucket or a Go map.

The interface is still very broad. `interface{}` defers type mistakes until runtime; `List()` returns a value without a concrete type; and `Get` uses the same `error` for “not found” and storage failure. We will see those consequences in the listings and then consider a clearer contract.

## 6. Why does the interface omit Remove?

The book explains that a task store can serve as history, so the interface does not require deletion. A real database still grows over time; maintenance or retention may need to remove old data.

Those needs should be named separately. Hiding a task from a user does not necessarily mean deleting its audit record. A system might need archival, TTL, retention by state, or deletion under a privacy policy. If it offers `Delete`, define who can delete, which related records are affected, and whether enough information remains for incident investigation.

Omitting `Remove` from this interface is a simple design choice. It does not mean tasks must be kept forever or that the system already has a retention policy.

## 7. InMemoryTaskStore wraps a map and checks the value type

`InMemoryTaskStore` holds a `map[string]*task.Task`. In Listing 11.4, `Put` uses the two-result assertion `t, ok := value.(*task.Task)`: it returns an error for the wrong type, otherwise assigns `Db[key] = t` and returns `nil`. `Get` uses the comma-ok idiom to distinguish a missing key from an existing one, then returns the task or an error.

The `NewInMemoryTaskStore` constructor initializes `Db` with `make(map[string]*task.Task)`, so a store returned by the constructor is ready for writes. If code uses the zero value `&InMemoryTaskStore{}`, `Db` remains nil and assignment in `Put` panics. The constructor therefore preserves a basic implementation invariant, beyond making call sites shorter.

Checking the type in `Put` is useful because the interface accepts any value. The two-result form in Listing 11.4 avoids a panic when the caller supplies the wrong type or a nil interface. A typed nil `*task.Task`, however, still passes the assertion: the listing does not check `t == nil`, so it can store a key whose value is nil and make `Get` report that the key exists even though there is no usable task. The book’s explanation says the assertion also confirms that the value is non-nil; that is not true for a typed nil. The implementation needs to decide explicitly whether nil tasks are valid.

The store still needs to define behavior for empty keys, a key that does not match the task’s own ID, overwrites, and nil values. The listing focuses on type assertion and map insertion; it does not establish these rules.

## 8. Put, Get, List, and Count need consistent semantics

In the map store, `Put` writes or replaces a value at a key; `Get` uses comma-ok and returns an error for an absent key; `List` ranges over the map, collects `*task.Task` pointers into a slice, and returns that slice with a nil error; and `Count` returns `len(map)`. Listing 11.6 returns the pointers held in the map rather than copies. Map iteration order is unspecified, and although the memory `List` method has an error result, this implementation has no branch that returns an error. When switching backends, callers should be able to rely on the same meaning for each method.

Figure 11.2 shows writes in two places: a POST to the manager makes it call Store.Put; the manager then POSTs to a worker, which calls its own Store.Put. The task is held in two separate stores. The figure shows the example request order and HTTP 201 responses; it does not create one transaction across both writes.

Figure 11.3 and Listing 11.5 show the read path: GET `/tasks/{taskID}` to the manager calls `Get(key)`. If the map contains the key, the method returns its value and nil; if the key is absent, it returns nil and an error. The listing does not define a dedicated not-found error type, so callers need to know this contract to map the failure to an API response.

Listing 11.7 implements `Count` with `len(i.Db)`. A map already knows its number of entries, so the method does not need to scan each task. This is a property of this implementation, not a guarantee that every persistent backend can count in O(1).

For example, if `Get` returns an error for a missing key, callers need to distinguish “not found” from a disk failure. A sentinel or typed error lets code use `errors.Is` or `errors.As` instead of comparing strings. For `Put`, the contract should say whether it is an upsert or insert-only: does writing an existing key replace its value?

`List` also needs a definition: is the result a snapshot, is its order stable, and can callers paginate? If the memory backend returns unspecified map order while a file backend returns key order, callers must not silently depend on an order the interface never promised.

## 9. The map store also has a concurrency boundary

A plain map is not safe when one goroutine writes while another reads or ranges over it. The book’s manager and worker have goroutines for queue processing, polling, and HTTP handlers; if they access the same store concurrently, a map behind an interface can still have a data race or panic.

The interface does not add synchronization. Each implementation must protect access or define a single owner. A mutex around every method can protect the map, but if several records must change together, per-method locking does not create a transaction for the whole sequence.

The returned task list is also a slice of pointers to internal task objects. A caller can change a task and thereby change store data without calling `Put`. If another goroutine reads it at the same time, the synchronization problem becomes harder to see. An implementation can return copies or a DTO snapshot as part of its contract.

## 10. The TaskEvent store repeats the same model

`InMemoryTaskEventStore` also wraps a map, this time `map[string]*task.TaskEvent`. `NewInMemoryTaskEventStore` initializes it with `make`; Put/Get/List/Count repeat the task-store shape with `*task.TaskEvent`. List also returns the pointers held in the map and a nil error. The two-result assertion catches a wrong type, but a typed nil `*task.TaskEvent` still needs an explicit check if the store should reject empty entries. The book says the two stores are nearly identical and skips the repeated details; Listing 11.8 shows the map type, constructor, and beginning of `Put`.

Only the manager uses EventStore here; both manager and worker use their own task stores. A task can therefore appear in the manager’s database and in a separate worker file. These copies are not automatically synchronized: a manager write does not mean the worker has written the task, and a worker write does not mean the manager has updated its copy.

Separate TaskStore and EventStore types make the example easier to follow. The trade-off is that the stores can fail independently and have no shared transaction to keep them consistent.

## 11. Refactor the manager to depend on Store

The book changes `Manager.TaskDb` and `Manager.EventDb` from maps to `store.Store`. `New` accepts `workers`, `schedulerType`, and `dbType`. Listing 11.9 builds a Manager with its queue, worker list, two task–worker relationship maps, worker nodes, and scheduler; `TaskDb` and `EventDb` are no longer initialized directly in the struct literal. The constructor then creates two `store.Store` variables, switches on `dbType`, and assigns them to the fields. Page 334 completes the `memory` branch: it creates an `InMemoryTaskStore` and an `InMemoryTaskEventStore`, then assigns both to the Manager. At this point, the book has shown this branch; persistent stores are added later.

This separates policy from implementation: the manager decides when to save a task, while the store decides how to keep map entries or bytes. The task data remains plain data; state-transition and orchestration rules stay in the manager/service layer.

Choosing an implementation with a string also creates a failure boundary. The current `switch` has no `default`; if `dbType` matches no supported branch, the interface variable may remain nil. The constructor should return an error for invalid configuration instead of letting a nil store panic on the first call.

## 12. UpdateTasks must check both errors and result types

`updateTasks` iterates over tasks reported by a worker and calls `TaskDb.Get(t.ID.String())` for each one. If `Get` returns an error, the code logs it and continues, so that task is not updated in this pass. The same branch groups “not found” with backend failures; a clearer Store contract would distinguish a missing record from a read failure.

The result has type `interface{}`, so the code uses a two-result type assertion to obtain `*task.Task`. A failed assertion is logged and the task is skipped. This checks only the dynamic type: an interface containing a typed-nil `*task.Task` still yields `ok == true` and can panic when the code accesses a field.

For a valid task, the code changes `State` only when the worker-reported state differs from the stored one, then always copies `StartTime`, `FinishTime`, `ContainerID`, and `HostPorts`. Listing 11.12 calls `TaskDb.Put` with the modified task but ignores its error. A write failure can therefore leave the Manager holding an old record while the reconciliation loop continues. Logging and moving on to another task may be reasonable, but a complete reconciliation pass should count failures and report partial results clearly.

## 13. SendWork writes the event and task in several steps

In `SendWork`, the Manager dequeues an event from the `Pending` queue, asserts it to `task.TaskEvent`, and calls `EventDb.Put`. If writing the event fails, the code logs and returns. Because the event was removed from the queue before the write, this failure can leave it neither queued nor stored; this code does not put it back.

If the event write succeeds, the Manager calls `TaskDb.Get` for the task ID. A read error or a failed type assertion is logged and makes `SendWork` return. The code then changes the task state to `Scheduled` and calls `TaskDb.Put`, but does not check that write’s error. The event and task therefore pass through independent failure points; at this stage, they are still whichever stores the configuration selected, so a `Put` does not necessarily mean the data will survive a restart.

One `Put` per store does not combine the steps into a transaction. If a later step fails, the event may already have left the queue or may have been stored separately while the task remains unchanged. Intermediate states, retries, and recovery need to be designed explicitly; nearby calls are not automatically atomic. The event write checks its error, while the `TaskDb.Put` in this listing does not.

## 14. The worker must use the same abstraction

Listing 11.17 completes `worker.New(name, taskDbType)`: it builds the Worker and queue, switches to `NewInMemoryTaskStore` for the `memory` branch, assigns the store to `w.Db`, and returns the Worker. As with the Manager, the listing has no `default`; an unrecognized value can leave `Db` nil. At this stage the worker also selects only the memory store.

`GetTasks` calls `Db.List()`. On error, the code logs and returns nil; otherwise, it asserts the `interface{}` result to `[]*task.Task` with a one-result assertion. A backend returning another type makes the worker panic. `InspectTaskHandler` and `StopTaskHandler` also replace map lookups with `Db.Get`, which returns both a value and an error. Callers need to check the error and value type before using it; the book’s change mainly shows the Store call boundary.

Each worker still owns its own store. Implementing the same `store.Store` interface lets callers switch storage implementations; it does not make the Manager and Worker share a file or a transaction.

## 15. Why does runTask write before reading?

Before the refactor, `runTask` dequeued a task, asserted its type, and looked up its ID in the map; if it was absent, it created a record. Through Store, `Get` returns an error both when the key is missing and when the backend fails. A single `if err != nil { create the task }` branch could hide a real read failure and proceed as though the record were merely absent.

Listing 11.19 changes the order: the worker first calls `Put` with the dequeued task and checks the error, then calls `Get` and stops on an error there too. This ensures a task is written before the next code uses the record, but `Put` is an upsert, not `CreateIfAbsent`: concurrent work for the same ID can overwrite state written by another attempt.

The code then asserts the result to `*task.Task` with a one-result assertion. A backend returning another type will panic; a typed-nil pointer also passes the assertion and can panic when dereferenced. `Put` followed by `Get` makes each call’s error visible, but does not create a transaction for the task’s full lifecycle.

## 16. Persist state around Docker side effects

In `StartTask`, the worker calls Docker `Run` first. If Docker reports an error, the code sets the task state to `Failed`, calls `Put`, and returns the Docker result; on success, it copies `ContainerID`, sets `Running`, calls `Put`, and returns the result. Both writes ignore their errors. A container may be running while the `Running` state was not saved; the `Failed` update may also be lost.

`StopTask` calls Docker `Stop`, then `Remove`. It logs either error but does not stop the flow; it still sets `FinishTime`, changes the state to `Completed`, and calls `Put` without checking the error. The function returns `removeResult`, not `stopResult`, so a failed Stop followed by a successful Remove can be reported as success. If the container was not stopped or removed, the record can still say `Completed`.

`updateTasks` first calls `Db.List`; on error it logs and returns. For each `Running` task, the worker calls `InspectTask`. If the container is missing, the code sets `Failed` and calls `Put`; if its status is `exited`, it also sets `Failed` and calls `Put`; it then copies host ports and calls `Put` again. Those write errors are ignored. Notably, the `Container == nil` branch does not continue or return before the next access to `resp.Container.State.Status`, so it can dereference nil. Docker state and the stored record therefore need careful reconciliation.

These steps touch two systems: the Docker runtime and the store. There is no shared transaction that commits or rolls back both. Even if a `Put` is atomic inside its database, that does not make `Docker.Run` or `Stop` part of the same transaction.

## 17. The refactor still loses state when it uses memory

In §11.7, the main program creates workers with `worker.New(..., "memory")` and passes `"memory"` to `manager.New`. The program starts, the manager receives a task through POST, selects a worker, and the worker receives it; the log illustrates the demo’s steps, not durability or retry guarantees.

The book’s conclusion is that the refactor now routes manager and worker through a datastore interface, but the configuration still uses memory. If either process is stopped and restarted, it forgets the tasks it has seen. A **Store interface** changes a code boundary; only a persistent implementation writes state that can be recovered after restart.

## 18. Why does the book choose an embedded key-value store?

The book considers server databases—PostgreSQL, MySQL, Cassandra, and MongoDB—and databases embedded in the application process. For the demonstration, an embedded store avoids deploying another service and communicating with it over a network.

The example finds tasks by UUID. A `key → value` model fits its existing Put/Get operations, so the book chooses BoltDB, an embedded Go library. The concrete reason is the simple access path: given an ID, read or write one task; the demo does not need another database server.

The book’s examples of Cassandra and Redis as key-value/NoSQL systems are an introductory grouping, not a precise definition of each model. Cassandra describes itself as a **partitioned wide-column** store; Redis is a **data-structure server** with strings, hashes, lists, sets, sorted sets, and more. “NoSQL” is not one data model either. Choose by access pattern, consistency, concurrency, operations, and scale requirements—not only by the SQL/NoSQL label. ([Apache Cassandra: Architecture overview](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html), [Redis: Data types](https://redis.io/docs/latest/develop/data-types/))

The dependency in the book is `github.com/boltdb/bolt`; p351 shows its source-era `go get` command. That repository is archived; its author points readers to the bbolt fork. This note keeps the name BoltDB when discussing the listings and separates current status from the historical dependency so the book’s command is not mistaken for the default choice today.

## 19. BoltDB organizes a file, buckets, and keys

A Bolt database is a file. Inside it, buckets group key/value pairs; TaskStore uses a `tasks` bucket, while EventStore uses `events`. A task or event ID becomes the key, and the value is encoded as bytes before it is written.

Listing 11.21 defines `TaskStore` with `Db *bolt.DB`, `DbFile string`, `FileMode os.FileMode`, and `Bucket string`. The `NewTaskStore(file, mode, bucket)` helper opens the file, stores those settings in the struct, and prepares the bucket. Workers get files named for each worker, such as `worker-1_tasks.db`; the manager uses `tasks.db` and `events.db`. Buckets group keys within one file; they do not create a transaction shared across buckets.

A local file fits a single process/host with a clear owner for that file. It does not become shared storage for several manager machines by itself; file locks and the embedded database’s semantics still matter. Several processes seeing the same path is not proof that sharing it is safe.

## 20. Opening the database, creating a bucket, and closing the file

`NewTaskStore(file, mode, bucket)` calls `bolt.Open(file, mode, nil)`. If Open fails, the listing returns a new error without wrapping the original cause; the caller cannot use `errors.Is` or `errors.As` to classify it. If opening succeeds, the helper creates `TaskStore`, calls `CreateBucket()`, and returns the store.

`CreateBucket` uses a write transaction to create the bucket. The book’s helper catches every error, logs “the bucket already exists,” and still returns the store. But the error might come from the file or disk; ignoring it can hide a real initialization failure. Current bbolt offers `CreateBucketIfNotExists`, or code can ignore only the specific `ErrBucketExists` error.

Bolt keeps the file open for later operations, so the store needs a lifecycle owner. The book provides `Close()` but calls `Db.Close()` and ignores its error. A real service should close its database during shutdown and handle the result; it should not open multiple handles for the same path without understanding the file lock.

Current bbolt holds an exclusive file lock: a second process opening the same file may wait until the process holding the lock closes the database. Configure `Timeout` in `Open` if that wait must be bounded. The file lock prevents two processes from writing the same file at once; it does not replace a coordination protocol between managers or turn a network-shared file into a distributed database.

## 21. View and Update create transaction boundaries

Bolt provides read-write, read-only, and batch read-write transactions; this section uses the first two. `View` starts a read-only transaction: the callback sees a consistent snapshot and cannot mutate data. `Update` starts a write transaction; returning nil commits, while returning an error rolls that transaction back.

The book’s `Count` uses `View`; `CreateBucket` and `Put` use `Update`. Important errors inside a callback must be returned to the caller. If the callback only logs an error and then returns nil, Bolt treats the transaction as successful and commits it.

A transaction covers only operations within one `DB` transaction. The manager’s TaskDb and EventDb are different files; each worker has its own file; Docker is outside the database. A Bolt transaction therefore does not combine writes across those files or external side effects into one commit.

In current bbolt, multiple read transactions can run concurrently, but only one write transaction runs at a time. Transaction objects are not thread-safe and must be closed within their lifecycle. This is an embedded-store constraint that belongs in concurrency decisions.

Durability also depends on configuration and the kind of crash. The current bbolt documentation describes the default commit as writing data pages and syncing, then writing the metadata page and syncing. The `NoSync` option skips fsync calls and is marked unsafe for normal use. Thus “written to a file” does not by itself specify behavior across a process crash, power loss, device failure, or loss of the host; check the actual configuration and keep a separate backup/restore plan.

## 22. Count must use the right bucket and return iteration errors

`TaskStore.Count` opens a `View`, fetches the hard-coded `"tasks"` bucket, and uses `ForEach` to increment a counter for each key. The hard-coded name ignores `t.Bucket`; with another bucket name, Count can read the wrong bucket or get nil and panic. The code also ignores the `ForEach` error, so a caller may receive a partial count as if it were complete. Use the configured bucket, check for nil, and return iteration errors from the callback.

The memory implementation counts in O(1) using `len(map)`. Bolt counts by walking keys, so the work grows with the number of records. If a status API calls Count frequently on a large store, this can become a meaningful cost.

Whichever backend is used, `Count()` should define which bucket it counts and which failures make the result unreliable. Do not turn a read/iteration error into zero: zero is a data result, not “could not read.”

## 23. Put turns a task into JSON and writes bytes

Listing 11.24 opens an `Update`, obtains the bucket, asserts `value` to `*task.Task`, calls `json.Marshal` to encode the task as bytes, and calls bucket `Put` with the key and bytes. Marshal and Put errors are returned so the transaction can roll back.

The assertion `value.(*task.Task)` has one result; a caller that passes the wrong type causes a panic instead of receiving an error. The code also does not check whether the bucket is nil before calling `b.Put`, so a wrong bucket configuration can panic. A durable API should validate the type and bucket before writing. An arbitrary key can also store a task under a key that does not match `task.ID`.

JSON creates a storage contract over time. Renaming a field, changing its type, or changing encoding can prevent old records from being restored as intended. A system needs to check read errors, version schemas or migrate when the format really changes, and decide whether incompatible data is quarantined or handled another way.

## 24. Get returns nil for a missing key, but the bucket still needs validation

`Bucket.Get(key)` does not return its own error; it returns nil when the key is absent. The book uses that behavior to return “task not found,” then unmarshals the bytes into `task.Task`. The introduction to Listing 11.25 on p357 says the sample does not check a separate `Bucket.Get` error: a missing key is represented by `nil`. `View` returns an error if it cannot start a read transaction or if its callback returns an error, such as a JSON-decoding failure; that is not an error returned by `Bucket.Get`. The full listing continues on p358 and belongs to R0358.

The code must check `tx.Bucket(t.Bucket)`: if the bucket was not created or its name is wrong, the bucket value is nil and dereferencing it can panic. `View` propagates transaction-start errors and errors returned by its callback; `Bucket.Get` has no separate error result for distinguishing an absent key from a lower-level read failure. “The key is missing” differs from “the database could not be opened,” but the listing’s API does not describe every possible I/O failure.

In bbolt, bytes returned by `Bucket.Get` are valid only while their transaction is open and must not be modified. The listing decodes JSON inside the `View` callback, so it uses the bytes within the transaction. If raw bytes must live beyond the callback, copy them first.

## 25. List must propagate errors from each record

`TaskStore.List` iterates through key/value pairs, unmarshals each value into a task, and appends it to a slice. Reading every record lets an API return all tasks, but the transaction and memory cost grow with the dataset.

In the listing, a callback can return a `json.Unmarshal` error, but the result of `b.ForEach(...)` is neither assigned nor returned. A malformed record can stop the inner iteration without the error reaching `View`; the caller can receive an incomplete list and a nil error. A nil bucket can also panic. The listing declares `var tasks []*task.Task`, so an empty store may return a nil slice; JSON encodes nil as `null` and an empty slice as `[]`. The API should choose its collection contract explicitly.

A trustworthy List should return iteration errors, paginate or bound large results, and define ordering. Maps and Bolt do not necessarily iterate in the same order. If clients need stable order, sort by key or make ordering part of the API.

## 26. EventStore is similar to TaskStore but has its own failures

`EventStore` repeats the `TaskStore` structure but writes `task.TaskEvent` values to an `events` bucket. `NewEventStore` opens a file and creates its bucket; the remaining methods are Close, CreateBucket, Count, Put, Get, and List. Count walks the bucket keys and returns `-1` when the `View` transaction fails; like task Count, it ignores the error returned by `ForEach`.

`Put` asserts `interface{}` to `*task.TaskEvent` with one result, so a wrong type panics. Marshal and `Bucket.Put` errors are returned, and a Put error is also logged. `Get` treats a missing key as `nil` and returns JSON decoding errors. `List` has the same trap as TaskStore.List: its callback returns a decoding error, but the caller ignores the `ForEach` result, so the list can be incomplete while the outer error is nil.

`NewEventStore` also logs every bucket-creation error as if the bucket already existed and then returns the store; `Close` ignores the file-close error. These are behaviors of the printed listing. The manager opens separate task and event files. If the task file opens but opening the event file fails, the constructor must close the handle it already owns. In Listing 11.26, the `err` from creating TaskStore is assigned again while creating EventStore, so the first error can be hidden.

## 27. Select a persistent store through configuration

Listing 11.26 adds a `"persistent"` branch to `Manager.New`: the manager opens `tasks.db` with a `tasks` bucket and `events.db` with an `events` bucket, both at mode `0600`. The `memory` branch still creates two map stores. A worker needs only task storage, so Listing 11.27 names its file after the worker, in the form `<worker>_tasks.db`, and does not open an event store. In main, the three workers and manager switch from `"memory"` to `"persistent"`.

The switch handles only `memory` and `persistent`; without a `default`, an unknown `dbType` may leave the stores nil. The assignments `ts, err = ...` and then `es, err = ...` also overwrite `err`; if opening the task store fails but opening the event store succeeds, the first error can disappear. This is a defect in the printed code.

After running the program, the book lists `tasks.db` and three worker files, but omits `events.db` even though the manager branch calls `NewEventStore("events.db", ...)`. Treat this as a mismatch between the listing and the described output; when reproducing the demo, inspect the actual working directory.

This demonstrates swapping backends through a constructor. The sample does not move filename, bucket, mode, and open options into configuration; validate file paths; or specify who closes each store during shutdown. As worker count or environments grow, those details should become explicit configuration rather than hardcoded strings.

On Unix, file mode `0600` gives the owner read/write permission. It is file access control, not encryption, authentication, or backup. Effective access also depends on the process user, umask, parent directory, and deployment environment.

## 28. One committed record still says something about only one store

Suppose that after the [scheduler selects a worker](/en/notes/go/orchestrator-scheduling-and-bin-packing/), `EventDb.Put(E9)` succeeds and `TaskDb.Put(T42)` also succeeds. Each call completed a transaction within its own store. That does not prove the dispatch sequence finished, and it does not make the two files atomic together.

After a crash, the manager may find both records without evidence that the worker received the POST. Or a worker may have saved its own task while the manager never received a response. Chapter 11 carries state through a restart; it does not build a distributed transaction across manager, worker, and container runtime.

Two important structures in the book’s code are still not durable: the Pending queue and the TaskWorkerMap/WorkerTaskMap maps. If the manager crashes after the API enqueues an event but before SendWork stores it in EventDb, the in-memory event is lost. If it crashes after saving a task but before or after dispatch, the task–worker mapping is also gone; the manager must rebuild it from workers or add a durable assignment record. Task/event files therefore preserve data that was written, but they do not make every accepted request durable.

When designing the system, record the commit point and owner for each piece of data: task intent at the manager, worker task observation at the worker, and container state at Docker. Recovery joins these observations instead of picking one record as the only source of truth.

## 29. Worked example: the manager crashes after sending a task

Suppose the manager accepts task `T42`, selects worker `W2`, stores event `E9`, saves the manager task as `Scheduled`, records `T42 → W2`, and POSTs to `W2`. The worker may save the task and start a container. The manager process crashes before it receives or saves the result.

| Observation after restart | What may be visible | What it cannot prove |
| --- | --- | --- |
| Manager task file | `T42` is `Scheduled` if the Put committed | The worker accepted it or the container started |
| Manager event file | `E9` was stored | The event completed at the runtime |
| Worker `W2` file | Task `T42` may exist | Whether the container is alive now; a stored `ContainerID`/state is only an older observation |
| Docker on `W2` | A container may be running | The manager saved the response or assignment |

Do not create a new ID and submit a new task just because the response was lost. Use the stable ID to query the worker and runtime for `T42`; compare the task record, worker assignment, and container identity. If the worker cannot respond, the result is unknown—not proof that the task never ran.

This is a state-based reasoning example, not an executed program. It extends the book’s flow with a crash window between two systems.

## 30. If the crash happens before the worker saves the task

Change one condition: the manager still committed its task/event and sent the request, but the connection broke before the worker received it. The manager file still says `Scheduled`; the worker file has no `T42`; and the runtime has no container.

After recovery, the manager may replay the same operation ID if the worker durably claims that ID idempotently and checks for duplicates before creating a container. If the worker simply receives a new POST and enqueues it, replay may create two runs when the first request actually reached the runtime.

Therefore “no worker record” is enough to retry only if discovery is fresh enough and the worker API guarantees that it saves the record before accepting work, with no path that creates a container outside that boundary. Without those guarantees, keep the outcome uncertain and investigate further.

## 31. Recovery is reconciliation, not loading the old map

A restart procedure could follow these steps:

1. Open storage and check buckets/schema; if initialization fails, keep the service unready instead of running with empty state.
2. Read nonterminal tasks/events and any saved worker assignment.
3. Query the worker by stable identity; distinguish not found, worker unreachable, and storage error.
4. Inspect the runtime for container ID/state when needed.
5. Compare desired/last-known state with an observation that has a timestamp/version.
6. Update records with a conditional transition; if dispatch must be replayed, reuse the idempotency key and record uncertainty.
7. Report readiness only after recovery reaches the consistency level the service promises.

The [health-check and reconciliation note](/en/notes/go/orchestrator-health-checks-and-reconciliation/) separated a timeout from proof that a task died. The same rule applies after restart: a missing record in one store does not prove that a side effect did not happen somewhere else.

## 32. Idempotency must cross storage and runtime boundaries

For safe retry, the same request keeps the same task ID. The store should reject duplicates or allow conditional upserts; the worker should claim the ID; the runtime should be queryable by a stable identity; and the manager should record the outcome of each dispatch.

A UUID identifies a request. It does not make POST, Put, or Docker.Run idempotent by itself. If the same ID can create two containers, or a later Put overwrites newer state with an old copy, retry remains dangerous.

Do not claim “exactly once” if the database and runtime do not commit together. A more typical design combines at-least-once delivery with idempotent handlers, deduplication, and reconciliation; the actual guarantee depends on durable-write boundaries and the runtime API.

## 33. A Store contract should make types and errors clearer

For new code, the contract could expose concrete types instead of returning interface{}:

    type Store[T any] interface {
        Put(ctx context.Context, key string, value T) error
        Get(ctx context.Context, key string) (T, error)
        List(ctx context.Context) ([]T, error)
        Count(ctx context.Context) (int, error)
        Close() error
    }

This is a sketch to expose missing decisions, not code from the book or a runnable interface for this example. Get needs a distinct not-found error; List may need filtering/pagination; Put needs insert/update semantics; operations may accept context if the backend can be canceled; and a resource-owning store needs Close to report its error.

If several records must change together, the contract might provide a domain operation such as SaveDispatchIntent instead of several independent Put calls. That keeps rules at a storage/service boundary without turning the model into a workflow owner.

## 34. Schema, backup, and retention are operational concerns

JSON makes it easy to turn a struct into bytes, but the file outlives the current binary. When a Task field changes, the system must know whether old records remain readable. It could add a schema version, write migrations, read several versions and normalize them, or preserve old records and create a new representation. Do not silently discard important fields.

A copied .db file in a working directory is not a complete backup plan. Define a consistent snapshot, a tested restore procedure, file ownership, backup location, and acceptable data loss. Bbolt offers an API to back up from a snapshot; do not casually copy a live database file without following storage guidance.

History also needs policy: how long do terminal tasks remain? Are events retained for audit or only recovery? How large can the file become? Can unused space be reclaimed/compacted? The chapter introduces an interface without deletion and database files; it does not answer retention or restore operations.

## 35. Check yourself: does resending the same task guarantee no duplicate run?

No. Keeping `T42` gives both submissions the same identity, but it prevents duplicate work only if the worker/store/runtime uses that identity to detect a duplicate and return or reuse the same operation. If each POST enqueues a new Docker command, the same ID can still cause two side effects.

If the manager does not know which worker previously received the task after restart, it needs discovery or a durable assignment. If the worker cannot query the runtime by task ID, an old record is not enough. The answer depends on the contracts actually implemented across storage, worker, and runtime, not on a UUID alone.

## 36. What this chapter solves and what it leaves open

The book’s summary on pp.365–366 collects four results:

- Map-backed stores still lose tasks when the manager or worker restarts.
- `store.Store` separates the manager and worker from a specific storage implementation.
- BoltDB writes task/event records to files so written data remains after a process restart.
- A constructor argument selects memory or persistent storage.

The book says stored task/event data can inform scheduling decisions and help with recovery. That is a foundation, not a guarantee that every accepted task is durable or that the system recovers itself completely. The Pending queue and task–worker relationship still need to be saved or rebuilt; manager files, worker files, and Docker do not share one transaction.

Part 5 begins on p367 and replaces the demo `main.go` with a CLI. Chapter 12 adds commands to start the manager/workers, start and stop tasks, and inspect task status; Chapter 13 summarizes the work and suggests next steps. CLI content begins on p368, outside this storage chapter.

## Sources and scope

Primary source: <em>Build an Orchestrator in Go</em>, Chapter 11, PDF pp.318–367. All seven blocks R0318–R0366 were body-read and semantic-closed; Listings 11.1–11.27, Figures 11.1–11.3, and bookmarks 0146–0159 were reviewed. The chapter has no data tables. Listing defects are identified as defects in the printed code; recovery, typed contracts, crash traces, and operational guidance are labeled as extensions.

- [BoltDB source repository](https://github.com/boltdb/bolt) — the repository is archived and retained as the historical dependency used by the book.
- [bbolt package documentation](https://pkg.go.dev/go.etcd.io/bbolt) and [bbolt project](https://github.com/etcd-io/bbolt) — the maintained Go fork; transaction, bucket, file-lock, lifecycle, and current limitation details were checked separately.
- [Apache Cassandra architecture overview](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html) — Cassandra describes its model as partitioned wide-column.
- [Redis data types](https://redis.io/docs/latest/develop/data-types/) — Redis supports many data structures rather than only one key/value model.
- [Go encoding/json](https://pkg.go.dev/encoding/json) — Marshal/Unmarshal and errors when the encoded value does not match the destination type.
- [Go transaction guidance](https://go.dev/doc/database/execute-transactions) — general multi-operation transaction principles; `sql.Tx` is not conflated with a Bolt transaction.

