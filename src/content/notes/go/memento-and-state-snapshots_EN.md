---
title: "Memento and Bounded Snapshots"
category: "Go"
tags: ["golang", "design-patterns", "memento", "snapshots", "state"]
description: "Follow a configuration save and restore to see how Memento hides state, why copy depth matters, and what a snapshot still cannot undo."
updated: 2026-11-27
translationKey: "go/memento-and-state-snapshots"
---

An administrator edits notification settings, saves them, and then discovers that the new version sent an email to the wrong group. We can restore the previous configuration and try again. But will that operation recall the email that was already sent? The answer depends on the state that was captured: a settings snapshot can restore the settings; it cannot rewind the recipient’s mailbox or the whole system.

**Memento** is a way to save important state from an object so that the object can later return to that state, while keeping its internal state hidden from whoever stores the snapshot. This article starts with the game example in the book, adapts it to a Go `SettingsEditor`, and then separates an in-memory snapshot from durable storage and external side effects.

You should know [structs](/en/notes/go/structs/), [slices](/en/notes/go/slices/), and [error handling](/en/notes/go/errors/). In this example, `Settings` holds data only; validation, saving, and restoration belong to the `SettingsEditor` service.

## What problem does restoring state solve?

On page 648, the book describes a player who has made substantial progress in a role-playing game. If the character reaches a game-ending situation, the player wants a “save progress” command that returns to the last level completed successfully. The saved state is useful because it preserves the important parts of the character at an earlier point in time.

A configuration can also need a recovery point. Suppose the system has valid settings and an operator saves a snapshot before making changes. A wrong but still valid edit might replace the notification address. If we keep the earlier state, a service can restore the configuration without making every caller keep its own copy.

Restoration is meaningful only after we answer two questions: **which object owns the state to restore**, and **exactly what does the snapshot contain**? If the answer is simply “the whole system,” we may accidentally combine in-memory configuration with a database, sent email, written files, and running connections.

## Memento keeps state hidden from the caller holding it

Page 649 gives two goals: save the important state of a key object and preserve that object’s encapsulation. The book suggests separating saved state from the key object so each part can keep a focused responsibility; the separate object is the Memento.

It helps to picture three roles:

| Role | Responsibility |
| --- | --- |
| Originator, the object that owns state | Knows which state to save and how to restore it. |
| Memento, the snapshot | Holds the state from the time it was created. |
| `Client` or caretaker | Requests a save, stores the snapshot, and returns it when restoration is needed. |

In the book’s diagram, the `Client` calls `getCurrentState()` on `MasterGameObject`, keeps the result as an `Object`, and passes it back to `restoreState(savedState)` when needed. The client never reads `savedGameState` inside `GameMemento`. It can store the snapshot without knowing how each character field is represented.

This design stores saved state in a separate object while leaving the owner in charge of what is captured and how it is restored. The owner does not expose mutable fields for the client to edit, and the client does not need to understand the internal layout. The book says keeping the snapshot external to the key object can improve cohesion, preserve encapsulation, and provide an easy-to-implement recovery capability.

The trade-off is that saving and restoring a snapshot can take time. If a snapshot contains a lot of data or we keep many points in time, copying, memory, and storage costs grow. The book mentions Java Serialization for Java systems; when adapting the idea to Go, we still need to choose a concrete storage format and contract. An in-memory Memento value does not automatically become a save that remains usable after the process restarts.

## Make an independent snapshot copy in Go

In Go, assigning a struct that contains a slice or map copies those reference values; it does not automatically copy the data they refer to. If a snapshot and the current settings share a slice’s backing array or the same map, a later edit can damage the saved snapshot. Copy depth therefore needs to match the actual state structure.

The example below stores report notification settings. `Settings` contains plain data. `SettingsEditor` is the service that owns the state and operations. `Snapshot` has unexported fields, so a caller can keep the value and return it but cannot directly inspect or edit the state inside it.

~~~mermaid
sequenceDiagram
    participant Client
    participant Editor as SettingsEditor
    Client->>Editor: Save()
    Editor-->>Client: Snapshot with hidden state
    Note over Client: Keep snapshot before editing
    Client->>Editor: Apply new settings
    Client->>Editor: Restore(snapshot)
    Editor->>Editor: Check version and state
    Editor-->>Client: Restore an independent copy
~~~

`Save` makes a copy; `Restore` copies the snapshot back into the active state. These two copies are deliberate: after saving, a change to the current settings does not alter the snapshot; after restoring, new edits do not change the snapshot the client still holds.

~~~go
package settings

import (
	"errors"
	"fmt"
	"time"
)

const snapshotFormatVersion uint16 = 1

// Settings contains the values used to configure report notifications.
type Settings struct {
	Timeout    time.Duration
	Recipients []string
	Labels     map[string]string
}

// Snapshot is an opaque saved state that callers can keep and return.
type Snapshot struct {
	formatVersion uint16
	state         Settings
}

// SettingsEditor owns editable settings and their save/restore behavior.
type SettingsEditor struct {
	current Settings
}

// NewSettingsEditor validates and copies the initial settings.
func NewSettingsEditor(initial Settings) (*SettingsEditor, error) {
	if err := validateSettings(initial); err != nil {
		return nil, err
	}
	return &SettingsEditor{current: cloneSettings(initial)}, nil
}

// Apply validates a candidate and stores an independent copy.
func (e *SettingsEditor) Apply(next Settings) error {
	if err := validateSettings(next); err != nil {
		return err
	}
	e.current = cloneSettings(next)
	return nil
}

// Save captures the settings without exposing their mutable collections.
func (e *SettingsEditor) Save() Snapshot {
	return Snapshot{
		formatVersion: snapshotFormatVersion,
		state:         cloneSettings(e.current),
	}
}

// Restore validates and copies a snapshot into the current settings.
func (e *SettingsEditor) Restore(saved Snapshot) error {
	if saved.formatVersion != snapshotFormatVersion {
		return fmt.Errorf("unsupported settings snapshot version %d", saved.formatVersion)
	}
	if err := validateSettings(saved.state); err != nil {
		return fmt.Errorf("restore settings snapshot: %w", err)
	}
	e.current = cloneSettings(saved.state)
	return nil
}

// Current returns a copy so callers cannot mutate the editor through a slice or map.
func (e *SettingsEditor) Current() Settings {
	return cloneSettings(e.current)
}

func validateSettings(s Settings) error {
	if s.Timeout <= 0 {
		return errors.New("timeout must be positive")
	}
	if len(s.Recipients) == 0 {
		return errors.New("at least one recipient is required")
	}
	return nil
}

func cloneSettings(s Settings) Settings {
	if s.Recipients != nil {
		recipients := make([]string, len(s.Recipients))
		copy(recipients, s.Recipients)
		s.Recipients = recipients
	}
	if s.Labels != nil {
		labels := make(map[string]string, len(s.Labels))
		for key, value := range s.Labels {
			labels[key] = value
		}
		s.Labels = labels
	}
	return s
}
~~~

`cloneSettings` copies both the `Recipients` slice and the `Labels` map; assigning a `Settings` struct alone would not separate either collection. If a field later contains pointers, nested maps, or nested slices, the copy must continue through the mutable data that needs to be independent. There is no automatic “deep copy” that is correct for every type: we have to define which state the snapshot should contain and how far to clone it.

The unexported fields in `Snapshot` keep the data hidden from packages that import this package; they do not make the snapshot a security boundary. Code inside the package can still read or change those fields, and anyone holding the snapshot may ask the service to restore it. Authorization must therefore be checked by the use case; if snapshots belong to individual tenants, the service must verify the owner.

## Follow a bad settings change through restoration

Suppose the original configuration sends reports to `ops@example.test`, waits up to five seconds, and has the environment label `prod`. The operator saves a snapshot and updates the settings. A UI bug causes the application to accept a value that is valid in format but points to the wrong recipient. The system sends a report email before the operator notices the mistake.

| Time | Recipient in `Settings` | Timeout | Side effect |
| --- | --- | --- | --- |
| Before saving | `ops@example.test` | 5 seconds | No email from this edit has been sent. |
| `Snapshot` created | `ops@example.test` | 5 seconds | The snapshot holds a copy of the settings. |
| After the buggy edit | `billing@example.test` | 45 seconds | An email has been sent to the wrong address. |
| After `Restore` | `ops@example.test` | 5 seconds | The old settings return; the email was still sent. |

Restoration returns the configuration in `SettingsEditor` to the snapshot; it does not return the whole system to an earlier point in time. The email has left the service for the receiving mail system; changing a map or slice in the process cannot recall it. If the business needs to correct the consequence, the application must take a new action, such as sending a correction email. If the side effect is a payment, a compensating action might be a refund; that is a new transaction, not deletion of the payment that already happened.

This is also why the example separates `SettingsEditor` from the email-sending component. The snapshot contains only the state declared in `Settings`. To undo a side effect, the system must know which side effect occurred, what compensating action is possible, and how to proceed if the external outcome is uncertain.

## Format version and snapshot age are different problems

The `formatVersion` field in this example describes the **snapshot structure**, not the number of times a user edited the settings. In this version, it lets `Restore` reject a zero-value `Snapshot` the code has no migrator and does not handle snapshots that survive across program versions. If snapshots must survive deployments, decide explicitly whether to migrate an older version to the new schema or reject restoration with a recoverable error.

The `Snapshot` above deliberately has unexported fields to keep state hidden inside the package. It is therefore an in-memory contract, not a wire format. If snapshots must be written to disk or sent over an API, define a storage structure with a version, validate data when reading it, and convert it into `Settings`. Do not rename or add fields and assume old saves still mean the same thing.

`formatVersion` also does not tell us whether a snapshot is still current. If someone else saves newer settings after the snapshot was created, restoring the old snapshot can overwrite a valid change. With multiple editors or concurrent updates, add a revision or expected version to detect conflicts and protect the read-and-restore operation with suitable synchronization. This example describes one editor used sequentially; it is not automatically safe for concurrent goroutines.

Copying all settings takes time proportional to the fields and elements that must be copied; keeping many snapshots increases memory use accordingly. For a small settings object, that cost may be acceptable. For large state, we could limit the number of retained points, store deltas, or use a dedicated version store, but each choice needs clear restore and retention rules. An in-memory snapshot also disappears when the process stops; it does not replace durable backup or recovery.

## Choose the right scope for Memento

Memento fits when a user needs to return to some earlier state and the object that owns that state can create, validate, and restore a snapshot without exposing mutable fields. The caretaker keeps the snapshot; it does not need to rewrite each field of the object itself.

Before adding `Save`/`Restore`, decide which state is captured, which collections need deep copying, who may request restoration, whether an old snapshot still satisfies current rules, and which side effects are outside the boundary. Recovery after process loss or disk failure needs durable storage with a schema and a read/restore procedure. Undoing a payment or email needs a compensating action or another business process; Memento alone cannot reverse it.

In this article, `Settings` contains data only; validation and state transitions stay in the service. That boundary also keeps business logic out of the snapshot. Compared with [Prototype](/en/notes/go/builder-and-prototype-data-construction/), both create a value from existing state, but Prototype uses a copy to initialize a new object, while Memento keeps a point in time that can return its owning object to a saved state.

The next Appendix article is [Visitor and Adding Operations](/en/notes/go/visitor-and-operation-extensibility/), where we will compare adding a node type with adding another operation.

### Check your understanding

A configuration snapshot is created before the service emails an invoice. The application then restores the snapshot. Does the email disappear from the recipient’s inbox? If the invoice was a payment accepted by a payment provider, what action could compensate for it?

**Answer:** No. The snapshot contains only the saved configuration state; it cannot recall an email. Restoring the settings changes state only within the object or service that owns them. For a payment, the system may need a compensating action such as a refund if business rules allow it; that is a new transaction that must be recorded, not a restoration of in-memory state.

## Sources

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns,” Memento, PDF pp.648–649 (printed pp.610–611): goals, game scenario, `Client`/Memento/object diagram, benefits, and limits.
- [Go language specification, Go 1.27 — [assignment](https://go.dev/ref/spec#Assignment_statements) and [slice types](https://go.dev/ref/spec#Slice_types) — assignment copies values; a slice still refers to its underlying array.
- [Go Code Review Comments — Copying](https://go.dev/wiki/CodeReviewComments#copying) — warns about aliasing when copying structs that contain slices.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — favors clarity, simplicity, and maintainability in code.
- [encoding/json](https://pkg.go.dev/encoding/json#Marshal) — JSON encodes exported struct fields; because Snapshot state is unexported, define a separately versioned wire DTO if it must survive process restarts.
