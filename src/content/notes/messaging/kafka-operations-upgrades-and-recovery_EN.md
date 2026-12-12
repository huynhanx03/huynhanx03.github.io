---
title: "Operating Kafka: Changes, Upgrades, and Recovery"
category: "Messaging"
tags: ["kafka", "operations", "reassignment", "upgrades", "recovery", "runbooks"]
description: "Follow a Kafka change from safety checks to verification and rollback; understand reassignment, rolling upgrades, metadata, and recovery."
updated: 2026-11-26
translationKey: "messaging/kafka-operations-upgrades-and-recovery"
draft: false
---

A broker needs replacing. If we add a new broker and immediately stop the old one, partitions may still depend on the machine that is leaving. If we upgrade software and then immediately try to downgrade the metadata version after a failure, Kafka may not support that recovery path.

Operating Kafka means managing state transitions that can affect data, leaders, replicas, clients, and metadata at the same time. A sound procedure records the initial state, the conditions for moving forward, the signals to watch, when to stop, and how to recover. Basic Admin API operations are covered in [Admin API and topic lifecycle](/en/notes/messaging/kafka-admin-apis-and-topic-lifecycle/); this note focuses on changing the cluster safely.

## 1. Start with the change you want

Before running a command, say what you want to achieve: move replicas off a failing broker, balance load, replace a disk, change configuration, or upgrade Kafka. Similar goals can require different operations. Moving leadership changes where requests go; reassignment moves replica storage; a software upgrade changes how processes understand protocols and metadata.

If the goal is unclear, it is hard to choose the right measurement for completion. “The command returned successfully” proves that one step was accepted. It does not prove that every replica caught up, every partition left the old broker, or the application is healthy.

The chapter opening calls out an easy-to-miss operational fact: an admin tool is a capability to change the cluster. A command does not ensure that its caller was authenticated, granted the right permission, or recorded in an audit log. If listener or authorizer defaults are broad, shell and client-file access may amount to administrative access. Verify identity, ACLs, audit, and operating-system permissions before allowing the tool to run.

## 2. Each operation has a before, during, and after state

A change usually has three phases: prepare, execute, and verify. For reassignment, read the current assignment, create a target assignment, ask the controller to move replicas, watch progress, and inspect the final state. For a rolling upgrade, check compatibility, upgrade brokers one at a time, observe the cluster, and finalize the feature version only when the target release requires it.

Record the input state and observable exit condition for every phase. If we cannot say what the exit condition looks like, we do not yet have a way to tell whether the operation finished or simply stopped halfway.

## 3. A runbook starts before an incident

A useful runbook states the goal, scope, owner, Kafka version, checked command or API, preconditions, success signal, stop condition, and recovery path. It also identifies which operations can raise load or reduce data redundancy.

Do not copy a command from a tutorial and treat it as your cluster’s procedure. Option names, defaults, controller topology, and rollback support depend on the release and configuration in use.

For Kafka CLI use, record the verified binary and version, the broker it connects to, the principal making the request, the required permissions, and the source of client configuration. The book uses `--bootstrap-server`; commands from another release may have different options or effects, especially commands from the ZooKeeper era. Do not take an old command and run it against KRaft: check the installed binary’s help and documentation for the exact release before adding it to a runbook.

## 4. Record the starting point

Before changing anything, record brokers, partitions, leaders, replicas, ISR, effective configuration, disk capacity, lag, and existing alerts. For reassignment, save the current assignment to a separate file so a reverse move can be planned if necessary. For configuration, record both static values and dynamic overrides.

A snapshot does not restore the cluster by itself. It lets us compare before and after and plan a compensating operation if the target state is not acceptable.

## 5. Set stop conditions first

A procedure should stop if the cluster has offline partitions, ISR keeps shrinking, a controller quorum loses its majority, the target broker lacks disk, or replication lag is not falling. When an underlying incident is unresolved, adding a large change makes causes harder to distinguish and may lose another replica.

Stop thresholds must reflect the cluster’s actual redundancy. RF=3 with min ISR=2 has a different failure boundary from RF=2; one universal number for every topic can create false confidence.

## 6. A planned broker stop differs from a broker failure

When a broker fails abruptly, the cluster detects the lost connection and elects a leader from eligible remaining replicas. During planned maintenance, we can stop the broker in an orderly way so it syncs logs and transfers leadership before the process exits.

Both paths may reach the same final state if all goes well, but interruption time and restart work can differ. There is no reason to deliberately simulate a hard failure while performing a planned change.

## 7. Graceful shutdown transfers leadership in an orderly way

Kafka’s operations documentation describes graceful shutdown as syncing logs and transferring the broker’s partition leadership to other replicas before the broker stops. When it returns, log recovery may be shorter and clients may wait less for a new leader.

In Kafka 4.4, <code>controlled.shutdown.enable</code> is enabled by default and requires a restart if changed. Check the documentation for the exact version instead of copying a default from an older book.

## 8. Check the conditions for controlled shutdown

Controlled shutdown can transfer leadership only when every partition on the broker has at least one other live replica. RF greater than one is not enough if the other replicas are also offline or cannot take leadership.

Before stopping a node, check partition assignments and ISR. If the condition fails, stop the plan and restore a replica first; do not force the broker down and hope the cluster repairs everything automatically.

## 9. A restarted broker may still be a follower

After a broker stops or crashes, its partitions may elect leaders elsewhere. When the node starts again, it is often a follower and does not immediately regain all client traffic.

The cluster may therefore have enough replicas while leadership is still imbalanced. Distinguish “the broker is online” from “its planned replicas are present” and “leadership is balanced.”

## 10. Preferred leader election restores leader placement, not replicas

In a replica list such as [1, 5, 9], broker 1 is the preferred replica. If broker 1 is unavailable, broker 5 may lead; when broker 1 returns, a preferred election can move leadership back if that replica has caught up.

Kafka can rebalance leaders automatically through configuration, or an operator can trigger a preferred leader election for a suitable scope. An election changes the leader; it does not copy a replica to a new broker or change the replica list.

In Kafka 4.4, `auto.leader.rebalance.enable` is enabled by default; the controller checks for imbalance according to `leader.imbalance.check.interval.seconds`, whose default is 300 seconds. That value is a configured check interval, not a deadline for completing an election: the preferred replica must still be eligible, and metadata needs time to converge. When using the Admin command directly, inspect the result for each partition and verify the leader again, as explained in the [Admin API note](/en/notes/messaging/kafka-admin-apis-and-topic-lifecycle/).


With the Kafka 4.4 CLI, an operator can request a preferred election for every partition:

~~~bash
bin/kafka-leader-election.sh --bootstrap-server broker:9092 \
  --election-type preferred --all-topic-partitions
~~~

This request has a broad scope: Kafka tries to return each partition to its preferred replica when that replica is eligible. After submitting it, inspect the result and read the leader metadata again; clients need the updated metadata to continue sending requests. An election does not copy logs to another broker or change the replica list. Choose the scope and timing with the cluster load in mind.

The whole cluster is not the only available scope. The book also shows selecting one partition with `--topic` and `--partition`, or listing several partitions in a JSON file passed with `--path-to-json-file`. For example: `{"partitions":[{"topic":"orders","partition":0},{"topic":"payments","partition":2}]}`. Each invocation selects one scope: one topic, one JSON file, or `--all-topic-partitions`. Option names and behavior can vary by release, so check `--help` for the exact binary before operating.

Election type matters too. `preferred` returns leadership to the preferred replica when it is eligible. `unclean` is a different path: when no leader is available, Kafka may elect a replica outside the ISR if configuration allows it. That replica may be missing records acknowledged by the former leader, so data can be lost. Do not use an unclean election just to make a partition appear available; see the [Admin API note](/en/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) for its conditions and consequences.

## 11. Leader election and reassignment solve different problems

An election chooses which replica serves reads and writes. Reassignment changes which brokers store a partition’s replicas. A maintenance task may need both, but their order and completion signals differ.

If a broker has restarted and leadership is imbalanced, a preferred election can restore placement. If a broker must leave the cluster, reassignment must move its data first; an election alone does not do that.

An Admin API election request can succeed for some partitions and fail for others; brokers may also take time to observe the new leader after the request completes. Confirm each partition’s result and read the metadata again before declaring maintenance complete. The [Admin API note](/en/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) distinguishes the request response from cluster state.

## 12. Reassignment moves data

When a replica moves from broker A to broker B, the controller adds the destination replica, the new replica copies data from the leader, and Kafka removes the old replica after the destination catches up. The number of replicas present can temporarily exceed the final RF.

Reassignment is therefore more than a metadata edit. It reads and transfers data across disks and networks, changes page-cache behavior, and competes with normal producer, consumer, and replication traffic.

## 13. Build a plan before executing

The reassignment tool can generate a proposal from a topic list and destination brokers, or an operator can write the target assignment when the requirement is known. A proposal is only a plan; it does not begin moving data.

With `Admin.alterPartitionReassignments`, a target request declares the replica list for each partition; replica order also determines the preferred replica. Inspect every target list before submitting it. The per-partition future tells whether the controller accepted or rejected the initiation request, while the data copy must be monitored separately. `listPartitionReassignments` helps identify partitions that are still moving.

For broker removal, Kafka 4.4 documentation says the operator must build an assignment for every replica on that broker. Check each partition and destination before execution; a general proposal cannot replace knowledge of workload and failure domains.


The same sequence can be run through the CLI in three steps. `bin/kafka-reassign-partitions.sh` can generate a candidate assignment from a topic list and destination brokers:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --topics-to-move-json-file topics-to-move.json \
  --broker-list "5,6" --generate
~~~

`--generate` prints the current assignment and a proposal; it does not move data. Save the current assignment as a return plan, then save the proposal separately for review. The tool does not analyze partition size, hot keys, traffic, or capacity to find an optimal distribution. Before applying it, compare every partition against source and destination load, replica count, leader order, and rack or zone placement. When the desired placement is already known, an operator can write the JSON directly and skip generation; the author then owns the checks on every target.

After review, use the same target file to start and verify the move:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --reassignment-json-file move.json --execute

bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --reassignment-json-file move.json --verify
~~~

Verification reports each partition as complete, in progress, or failed. Keep the exact target file for status checks and result comparison; after completion, describe the topic to inspect its replica list, leader, and ISR. These command examples follow Kafka 4.4 documentation; use a tool version matched to the cluster and confirm the target cluster before changing it.

## 14. Inspect the target assignment

For every partition, confirm the replica count, broker existence, available disk, suitable rack or zone, and expected leader placement. Avoid putting replicas of the same partition in one failure domain when the goal is rack-failure tolerance.

An assignment with enough brokers can still be wrong if it concentrates hot replicas on one node or violates rack constraints. Compare load and capacity per broker, not just the number of partitions.

## 15. The new replica must catch up before the old one leaves

When moving [1, 2, 3] to [1, 3, 4], broker 4 must copy the existing log and keep up with new writes. Only when the destination replica is eligible can Kafka finish removing broker 2 from the replica set.

This copy phase preserves redundancy during the change when preconditions hold, but it needs temporary disk space and network capacity. If the destination cannot catch up, do not delete the old replica manually just to “unblock” the operation.

## 16. Changing RF is also a reassignment

Increasing RF adds new replicas and waits for them to catch up. Decreasing RF removes replicas and reduces redundancy; changing a topic’s default does not automatically change RF for existing topics.

Before increasing RF, confirm that destination brokers and racks have enough disk and network capacity. Before decreasing it, recalculate how many failures the topic can tolerate and check min ISR. Changing a number does not create resources.


A broker’s default replication factor applies to topics created later; it does not rewrite the replica lists of existing topics. To raise RF from 2 to 3 for partition `foo1-1`, the target must name all three brokers, for example `[5, 6, 4]`:

~~~json
{"version":1,"partitions":[{"topic":"foo1","partition":1,"replicas":[5,6,4]}]}
~~~

Submit the assignment with `--execute`, wait for the new replica to catch up, then use `--verify` and `kafka-topics.sh --describe` to inspect RF, the replica list, leader, and ISR. RF=3 says that three replicas are assigned; it does not set `min.insync.replicas` or prove that all three are currently in sync. Decreasing RF removes a replica from the stored set and lowers how many broker failures the partition can tolerate.

## 17. Batch reassignment to fit cluster capacity

Moving many partitions at once can shorten the calendar plan but create spikes in disk reads, network writes, and CPU. Batches sized by data volume, source/destination brokers, and application load let us observe impact sooner.

Smaller batches require more operator time and can prolong maintenance. A batch that is too large turns a stoppable change into a difficult wave to control. Choose its size from measured capacity and the cluster’s recovery ability.

## 18. A throttle limits impact and catch-up speed

Kafka can limit replication bandwidth during reassignment. A high throttle moves data faster but consumes more network and disk; a low throttle protects application traffic but may prevent the new replica from catching up with the log.

If the write rate into the broker exceeds the throttle, replication may make no progress. Watch network and I/O together with replica lag; do not assume the operation is healthy because its status still says “in progress.”

## 19. Track progress and remove the throttle

As the new replica catches up, its lag should fall. If it stays flat, compare the throttle with the write rate, network, disk, and follower errors before increasing the limit. Raising the throttle without watching client latency can replace a slow incident with a load incident.

After reassignment completes, run the verification step for the version in use. Kafka 4.4 documentation says the verification command removes the throttle for a completed reassignment; if the throttle is left behind, normal replication can remain limited.

The Admin API also provides `listPartitionReassignments` to query moves in progress. This helps track them, but once the list is empty, describe the final placement as well to verify that replicas are on the intended brokers and in the intended order.


The CLI can apply a replication limit when starting reassignment. `--throttle` is measured in bytes per second between brokers; `--replica-alter-log-dirs-throttle` separately limits movement between log directories on the same broker. The two limits are independent:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --execute --reassignment-json-file move.json \
  --throttle 50000000 --replica-alter-log-dirs-throttle 100000000
~~~

If the limit needs adjustment while the move is in progress, Kafka 4.4 allows resubmitting the same assignment with `--additional`. After all partitions finish, run `--verify` with the same target file; the tool clears the throttles it set for that reassignment. Read the throttle-removal output and inspect any remaining configuration before closing the runbook:

~~~bash
bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --additional --execute --reassignment-json-file move.json \
  --throttle 70000000

bin/kafka-reassign-partitions.sh --bootstrap-server broker:9092 \
  --verify --reassignment-json-file move.json
~~~

## 20. Rollback needs an explicit reverse assignment

Save the original assignment before running. If the new target is unhealthy, plan a reverse reassignment from the current state to the saved assignment, then observe it as another data move.

This is a compensating operation, not an immediate undo button. It also needs capacity and time to copy data; if the original broker is failing, moving replicas back may reintroduce the old fault.

## 21. Canceling an in-progress move depends on version and intent

In Kafka 4.4, `Admin.alterPartitionReassignments` accepts `Optional.empty()` to cancel the reassignment in progress for that partition. This requests cancellation of the current operation; it is not a command for setting any arbitrary new assignment. If no reassignment is active for that partition, its future can report `NoReassignmentInProgressException`.

Before canceling, decide what outcome is needed: stop adding load, let the current target finish, or move the partition to a different placement. Cancellation does not replace a reverse assignment plan when a particular broker must hold the replica. Inspect the target and in-progress state, submit a request for the intended scope, and verify placement after the controller processes it.


The book describes `--cancel` as returning the replica set to its state before reassignment began; the replica order may differ from the original. Check this carefully when the old broker is failing, overloaded, or due to leave the cluster: returning to the old state can put a replica back on the broker being drained. For Kafka 4.4, use the per-partition API cancellation described above, read the assignment again after the controller processes it, and submit a new target if the desired state differs. Canceling the active move and defining a replacement assignment are separate decisions.

## 22. Remove a broker only after every replica has moved

A Kafka 4.4 decommission procedure starts by cordoning the broker, moving every replica on it to other brokers, verifying completion, and only then shutting down and unregistering the broker. If the node is stopped first, partitions may become under-replicated and the move must happen under incident pressure.

Count partitions and inspect every assignment after reassignment. “No clients are connected” does not prove the broker stores no data replicas.


When many partitions must leave one broker, moving leadership first can spread replication traffic across the remaining brokers. Kafka’s graceful-shutdown path syncs logs and transfers leadership when the broker stops in an orderly way; each hosted partition must have another live replica. This still moves leadership, while reassignment changes where replicas are stored. Restarting the broker does not change its replica assignments, and automatic leader balancing may later return leadership to the preferred replica. If the balancing setting is changed temporarily for the migration, record its previous value and restore it after verifying placement and load.

## 23. Rack awareness is part of the assignment

Rack-aware placement spreads replicas across racks or zones so one infrastructure failure does not take out several replicas of the same partition. Reassignment should respect that constraint unless there is a reviewed reason and an accepted risk to override it.

If racks have different broker counts, replica counts and capacity can become uneven. Capacity planning must include storage and replication traffic, not only the number of brokers.


The book lists `--disable-rack-aware` as a way to make a proposal ignore rack constraints. Kafka 4.4’s current reassignment guide does not list this option, so check `--help` for the exact tool release before using it. If the release still supports it, treat it as an override that can place replicas for one partition in the same failure domain; consider it only after explicitly accepting the risk and reviewing the resulting assignment.

## 24. Separate leader balancing from replica balancing

Replica distribution affects where data is stored. Leader distribution affects which broker receives most requests. An assignment with balanced replicas can still have uneven leaders, especially right after a broker move.

After moving replicas, inspect leaders, bytes in/out, request latency, and per-node load. If needed, run a preferred leader election after the destination replica is healthy; do not use an election before the data catches up.

## 25. Change configuration at the right scope

Chapter 12 divides dynamic changes into four entity types: topics, brokers, users, and clients. Each type has its own settings; a similar key name does not mean the scope or effect is the same. The book uses `kafka-configs.sh` to manage these changes, while the Java Admin API provides a programmatic interface for corresponding operations.

Kafka settings may apply to one broker, a cluster-wide default, a topic, or a client. For broker settings, identify whether a value comes from a static file, a per-broker dynamic override, a dynamic cluster-wide default, or Kafka’s own default. For users and clients, identify the selected identity or quota; for topics, distinguish a per-topic override from the broker default.

The book’s broker examples show why both scope and consequence matter. `min.insync.replicas` sets the ISR threshold for writes with producer `acks=all`: a write is rejected when the in-sync replica count falls below the threshold. `unclean.leader.election.enable` can allow an out-of-ISR replica to become leader and restore availability, at the risk of losing records that were not replicated. `max.connections` and its per-IP limits control how many connections a broker accepts. These choices trade durability, availability, or connection capacity; do not change one merely because its name sounds relevant to an incident.

Changing the wrong scope can create differences across brokers or affect the whole cluster when we intended to test one node. A configuration change should include a read-back step to confirm the effective value. The book mentions a config file for automation; options and file formats can differ by Kafka release, so match the tool version and check its help before adding a command to a runbook.

## 26. Dynamic configuration has precedence

In Kafka 4.4, a dynamic per-broker config takes precedence over the dynamic cluster-wide default; the cluster-wide default takes precedence over the static file; the Kafka default comes last. Removing a dynamic override returns to the next configuration layer, not necessarily the final default.

For every change, record the old value, the layer currently supplying it, and how to return to the earlier layer. If two places define the same key, changing the file may not change the running behavior.

## 27. A cluster-wide default has a broad blast radius

A dynamic cluster-wide default can update configuration across many brokers; a per-broker setting changes one node. Testing a value on one broker can help measure its effect, but it can also leave temporary configuration drift.

Record when and under what condition the test value will be made consistent again. Do not let an experiment become an undocumented permanent state.

## 28. Read-only settings require rolling restarts

Some broker configs have a read-only update mode, which means changing them requires a broker restart. Others can update per broker or cluster-wide. The configuration name alone does not tell us whether a restart is required: check the update mode for the exact version.

When restarts are needed, apply them one broker at a time and verify the cluster after each one. Do not restart more brokers simultaneously than the quorum, ISR, and availability budget allow.

## 29. Confirm that a setting took effect

After a change, read back dynamic configs and compare them with the static file; after a restart, confirm that the broker started with the intended value. An accepted alter request does not prove that the broker can use the value or that every node has the same state.

Distinguish `kafka-configs.sh --describe` from the Java Admin API. The CLI lists explicitly set overrides; it does not combine them with every baseline value to produce a complete effective configuration. Kafka 4.4 Admin API `describeConfigs()` can return defaults and their config sources, while sensitive values remain redacted. Automation should compare overrides with the static configuration and the managed source of defaults; do not treat an override list as a complete copy of configuration state. [Admin API and topic lifecycle](/en/notes/messaging/kafka-admin-apis-and-topic-lifecycle/) explains the two read paths.

If validation fails, keep the workload steady and investigate one cause at a time. Do not continue a rollout when we do not know which nodes received the setting.

## 30. A Kafka upgrade is a compatibility change across components

An upgrade can involve brokers, clients, Connect/Streams if present, the Java runtime, protocol, and metadata format. The new broker software may start while an old client still calls a removed API or the cluster still needs a separate migration step.

Before choosing a target, list the current versions of every component and read the upgrade path for that exact move. Kafka 4.4 documentation lists server upgrades from 3.3.x through 4.3.0; do not infer that every older version has the same path.

## 31. Read the target release notes before installing binaries

Release notes and upgrade guides may identify removed APIs/configs, changed defaults, a required mode, or a storage-format constraint. For example, Kafka 4.0 removed older APIs and supports KRaft only; Kafka 4.4 requires a broker to be the same version as or newer than the tool that formatted its storage directory.

The general lesson is to check the code and the tool that initialized the data. The executable version is not the only compatibility condition.

## 32. A rolling upgrade limits the change to one broker at a time

A rolling upgrade avoids stopping the entire cluster at once: stop one broker, replace its binary, start it, wait for it to rejoin, and verify the cluster before moving to the next node. The order must account for broker/controller roles, RF, ISR, and the number of remaining available nodes.

Rolling does not mean disruption-free. Leadership can move, clients can retry, request latency can rise, and partitions can become under-replicated while a node is away.

## 33. Put a gate between each broker

After each node, confirm that it registered, replicas caught up, ISR is stable, no partitions are offline, the controller/quorum is healthy, and client SLI returned to its baseline. Continue only when these conditions hold for the planned observation window.

If the gate fails, stop at the current node. Do not upgrade the next broker just because “half the work is done”; progress matters less than the data’s safe state.

## 34. Binary and feature versions are separate steps

In some KRaft upgrade paths, we install new broker binaries first, observe the cluster, and then finalize a feature or metadata version. The feature version enables the cluster to write metadata that an older binary may not understand.

Finalize only after all brokers and relevant clients pass the compatibility gates. Follow the upgrade guide for the target release; the finalize command is not a cleanup step to run at any time.

## 35. Downgrading a binary does not downgrade metadata

A binary is the running program; the metadata version describes the capabilities and structures the cluster has written. Installing an older binary does not erase newer metadata or turn cluster records back into their earlier form.

A software rollback is safe only if the target binary can still read the metadata and finalized features. To answer a downgrade question, check both axes: which software is running and which metadata/features have been written.

## 36. Metadata downgrade depends on each release’s changes

Kafka states that metadata downgrade is unsupported for releases with metadata changes; downgrade feasibility depends on the versions between the current and target release. We cannot conclude “the upgrade is reversible” just because the old binary is still available.

Before finalizing a feature version, decide how far the rollback window extends. After crossing a compatibility boundary, recovery may require a forward fix or a separately designed restore/migration path, not a one-step version decrease.

## 37. ZooKeeper-to-KRaft is a separate migration

Kafka 4.0 and later no longer support ZooKeeper mode. A ZooKeeper cluster cannot become KRaft simply by replacing its binary; it needs a separate migration with checks for metadata, controllers, and cluster state.

Keep the architecture migration separate from a normal rolling upgrade. If the supported mode-migration procedure is not complete, stop the version-upgrade plan.

## 38. Storage formatting tools have their own compatibility boundary

Kafka 4.4 states that storage directories formatted by a newer kafka-storage tool are not forward-compatible: a broker must be the same version as or newer than the formatting tool, regardless of the release version selected while formatting. This matters when preparing a new node and when considering a downgrade.

Do not run a formatting tool on existing data to “repair” a node without knowing its effect. A new-node procedure must preserve the correct cluster ID, role, directory, and version.

## 39. Controller quorum maintenance needs its own plan

In KRaft, controllers maintain the metadata log and need a majority for some administrative operations. Changing a broker does not automatically change controller membership; adding or removing a controller requires separate steps and a valid quorum state.

Watch controller leader, majority, metadata lag, and membership before touching controllers. A maintenance schedule must account for quorum failure budget independently from data-partition RF.

## 40. Recovery begins by identifying which failure occurred

A broker that will not start, an offline partition, a lagging replica, a stuck topic deletion, and an unreadable record are different symptoms. Each has different state; a correct action for one case can damage another.

Collect broker logs, controller/quorum state, assignment, ISR, disk condition, and incident timing before intervening. If redundancy is already reduced, preserve healthy replicas and avoid destructive operations.

## 41. Log segments can help investigate data on disk

The book describes a log-segment dump tool that can read record metadata, offsets, checksums, and optionally payloads. This can help investigate a poison record or unusual log/index data that a consumer cannot decode.

Use a matching tool and format version, and prefer a data copy when the procedure allows it. This is a diagnostic tool; do not manually delete a record or segment just because a suspicious value was found.


The book’s tool reads segment files for a partition. Metadata-only output helps trace offsets, record sizes, compression, and checksums; `--print-data-log` also prints key/value contents. The `--value-decoder-class` option accepts a decoder for serialized messages. It must match the application’s encoding, and the producer’s schema and conventions are still needed to explain the value’s business meaning.

## 42. Printing payloads can expose data

A command that prints the data log can send keys and values to a terminal or log file. Payloads may contain personal information, secrets, or business data; limit, protect, and delete output according to data policy.

Before dumping, identify the partition, segment, offset, and question being investigated. If we only need to know whether a record is structurally valid, do not print the entire payload.


Print data only when the investigation needs the payload. Limit the segments and offsets under inspection, avoid writing output where too many people can read it, and redact sensitive values before sharing logs. Kafka’s record format identifies the key and value bytes; it does not prove that the application interpreted those bytes correctly.

## 43. Index checks do not replace broker recovery

Indexes help find records inside a segment. The book distinguishes a quick check that an index is usable from a detailed mismatch check; a broker also validates indexes when starting after an unclean stop.

An index error is evidence to investigate, not an instruction to delete the index immediately. Compare healthy replicas, backups, logs, and version-matched tools before choosing a repair.


The book distinguishes `--index-sanity-check`, which checks whether an index is usable, from `--verify-index-only`, which looks for mismatches without printing every index entry. The result narrows the investigation to an index file; it does not rebuild the index, repair a segment, or prove that replicas match. Check a copy of the file and use the tool from the matching release before choosing a recovery procedure.

## 44. Replica verification can create a large read workload

The book’s replica-verification tool reads logs on partition replicas, compares records in the retained data range, and reports maximum lag. It loops until stopped, can begin at an old offset, and reads several replicas in parallel. This scan can consume substantial disk and network resources, closer to reassignment than to a lightweight health check.

Limit the brokers, topics, and run time; watch I/O alongside application latency. The comparison detects divergence but does not repair a replica. A follower resumes from its checkpoint, so ordinary replication does not fill a gap when an older segment has already been deleted on that broker. In Kafka 4.4, the book’s `--topic-white-list` flag was replaced by `--topics-include`. Check the release’s syntax before running it. [Kafka 4.4 Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/)


## 45. The book’s ZooKeeper repairs are historical examples

The book describes forcing a controller move by deleting the `/admin/controller` znode; a ZooKeeper-era cluster then elects another controller without a preselected destination. This directly changes metadata and is not a routine operations procedure.

For a stuck topic deletion, the book also describes removing the pending request under `/admin/delete_topic/<topic>`; if the controller has cached the request, it suggests moving the controller so it rereads state. Its manual topic-removal example requires stopping every broker, editing metadata under `/brokers/topics/<topic>`, and cleaning partition directories before restart. These examples belong to the ZooKeeper architecture described by the book; they are not recovery steps to carry forward unchanged.

Kafka 4.4 uses KRaft. Follow the matching controller-quorum guide instead of translating znode deletion into an invented command. If no supported operation clearly addresses an incident, collect state and use a reviewed procedure.


## 46. Do not manually edit internal topics or cluster metadata

Kafka 4.4 warns against manually increasing partitions for internal state topics such as <code>__consumer_offsets</code>, <code>__transaction_state</code>, <code>__share_group_state</code>, and <code>__cluster_metadata</code>. These topics are tied to coordinator and metadata partitioning; manual edits can create inconsistent state or corrupt data.

File access or API access does not make an operation safe. Let Kafka manage internal topics unless the official guide for the specific feature explicitly says otherwise.

## 47. Example: replace broker 2 with broker 4

A cluster has brokers 1–4. An orders topic has RF=3; one partition has replicas [1, 2, 3]. We want to replace broker 2 with broker 4 while brokers 1 and 3 keep their data. The target assignment is [1, 3, 4], provided broker 4 has suitable rack placement and capacity.

Suppose the data to copy totals 1 TiB and reassignment can use a steady 40 MiB/s. Under ideal conditions, the initial copy takes about 7.3 hours; actual time is longer with new writes, retries, disk wait, or many partitions competing for resources. Keep broker 2 until every partition completes, then verify replica lists, ISR, leaders, lag, and client health before decommissioning the node.

## 48. Change only the throttle to test a hypothesis

Suppose a hot partition receives about 30 MiB/s of writes while the reassignment throttle is only 20 MiB/s. The new replica may never catch up because new data arrives faster than it can copy.

Change one condition: raise the limit to 40 MiB/s if network and disk still have capacity. Replication can then exceed incoming writes and lag may fall; cluster load also rises, so watch producer latency, disk wait, and ISR. If lag still does not move, investigate another bottleneck instead of continually increasing the throttle.

## 49. Check yourself: can the old binary alone roll back the upgrade?

We upgraded broker binaries and finalized a new metadata feature. Then an old client starts failing. Can we just install the previous binary to recover?

**Answer:** We cannot assume that. The old binary may not read the new metadata/feature; installing a binary does not reverse metadata writes. Check the release notes and downgrade conditions for every version between the two endpoints. If the metadata has crossed an unsupported boundary, choose a forward fix or another recovery plan that was proven before the change.

## 50. Summary

Operate Kafka by following state: record the baseline, set safety conditions, change a limited part, verify it, and continue only when the gates pass. Graceful shutdown reduces planned disruption; preferred election balances leaders; reassignment moves data and needs capacity, throttling, verification, and a reverse plan.

A rolling upgrade must also consider clients, brokers, protocol, feature/metadata, and storage tools. A binary downgrade does not automatically downgrade metadata; ZooKeeper-to-KRaft is a separate migration. Direct metadata and internal-topic operations from the book’s older section are historical warnings, not current recovery instructions.

As a cluster grows, the chapter’s manual operations become harder to manage. Automation can reduce repetition, but it cannot replace monitoring: observe brokers, the cluster, and clients to tell whether the system is healthy and whether a change reached its intended result.

Sources: *Kafka: The Definitive Guide*, second edition, Chapter 5, Leader Election and Reassigning Replicas, PDF pp.213–216; Chapter 12 configuration and partition-operations sections, PDF pp.497–504 and 514–532. Topic/Admin API foundations are in [Admin API and topic lifecycle](/en/notes/messaging/kafka-admin-apis-and-topic-lifecycle/); installation and appendix tooling are classified in [Kafka installation and configuration](/en/notes/messaging/kafka-installation-configuration-and-capacity/). Compared with the [Kafka 4.4 Admin API](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/admin/Admin.html), [Upgrade Guide](https://kafka.apache.org/44/getting-started/upgrade/), [Basic Operations](https://kafka.apache.org/44/operations/basic-kafka-operations/), [Broker Configs](https://kafka.apache.org/44/configuration/broker-configs/), [KRaft Operations](https://kafka.apache.org/44/operations/kraft/), [ZooKeeper-to-KRaft migration](https://kafka.apache.org/44/getting-started/zk2kraft/), and [Monitoring](https://kafka.apache.org/44/operations/monitoring/).
