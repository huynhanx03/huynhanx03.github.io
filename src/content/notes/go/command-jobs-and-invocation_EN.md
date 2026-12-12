---
title: "Commands, Jobs, and Invocation"
category: "Go"
tags: ["golang", "command-pattern", "jobs", "queues", "idempotency", "backend"]
description: "Learn how to separate a request from its executor, then apply Command to jobs, workers, undo, and retries in Go services."
updated: 2026-11-28
translationKey: "go/command-jobs-and-invocation"
---

An admin page has a “Resend notification” button. If the button must know every email provider, how each one authenticates, how retries work, and how to record logs, the interface will quickly collect too many details. We want the interface to state only the intent: send a notification for this order. Another component receives that request and decides how to carry it out.

That is the starting point of **Command**: represent a request as an object that can be passed, stored, delayed, or invoked later. In *Head First Design Patterns*, a command encapsulates a method call and the receiver it needs. The caller activates the assigned object without needing to know the computation’s internal steps. Encapsulated invocations can be kept for logging, reused, or used as a basis for undo; an undo operation still needs enough information to restore the prior state. In a Go backend, we also need to distinguish a command that lives in memory from a **job**, which is data that can be stored or sent through a queue. Redelivery does not make a job safe by itself; retries, undo, and external side effects each need their own contract.

The examples are reasoned design explanations and have not been run. If you need the prerequisites, review [functions](/en/notes/go/functions/), [errors](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/).

## When the caller knows too much

In the book’s problem, a remote has **seven programmable slots**. Each slot is assigned to a household device and has an **ON/OFF** button pair; the remote also has one **global undo** button for the most recent operation. Its API must control both current devices and devices vendors may add later.

The vendor diagram shows why one `on()`/`off()` interface cannot describe every device. These are the APIs shown in the book:

| Device class | Operations in the diagram |
| --- | --- |
| `OutdoorLight`, `Light`, `ApplianceControl` | `on()`, `off()` |
| `CeilingLight` | `on()`, `off()`, `dim()` |
| `CeilingFan` | `high()`, `medium()`, `low()`, `off()`, `getSpeed()` |
| `GardenLight` | `setDuskTime()`, `setDawnTime()`, `manualOn()`, `manualOff()` |
| `TV` | `on()`, `off()`, `setInputChannel()`, `setVolume()` |
| `Stereo` | `on()`, `off()`, `setCd()`, `setDvd()`, `setRadio()`, `setVolume()` |
| `FaucetControl` | `openValve()`, `closeValve()` |
| `HotTub` | `circulate()`, `jetsOn()`, `jetsOff()`, `setTemperature()` |
| `GarageDoor` | `up()`, `down()`, `stop()`, `lightOn()`, `lightOff()` |
| `Sprinkler` | `waterOn()`, `waterOff()` |
| `Thermostat` | `setTemperature()` |
| `SecurityControl` | `arm()`, `disarm()` |

Some classes only turn on and off, but others have no corresponding operations or require several steps. Vendors may also add new classes with different APIs.

If the remote calls each vendor class directly, it must identify the device assigned to each slot and branch over that device’s API. Every new vendor then forces a change to the remote, even though the remote’s job should be only to activate the request assigned to a button.

The design needs to separate two concerns: the remote understands button presses, while the object assigned to a button understands how to control a particular device. A command encapsulates a request for a specific receiver; when a button is pressed, the remote invokes that command without knowing whether it will turn on a light or open a garage door. The command translates a generic invocation into the operations supported by its receiver. Adding a vendor can then require a corresponding command/configuration, without adding another vendor branch to the remote. A generic invocation does not make vendor APIs semantically identical.

The sample API document in the book describes this as an expected design benefit: keep the remote simple as vendor classes are added, while reducing production and ongoing maintenance costs. Treat that as the goal of separating responsibilities, not as a measured performance result or a guaranteed cost saving.

This does not mean every function call needs a command class. If a function calls a service immediately and there is no need to store, delay, queue, or replace the action, a direct call is usually easier to read. Command helps when we need to separate **who requests an action** from **who performs it**, or when we need to retain the request for later execution.

## A dinner order reveals the four roles

In the restaurant example, the customer chooses a meal and creates an **Order** slip listing the requested items; the illustration uses a cheeseburger and a malt shake. The diagram uses `createOrder()` to make the Order; the waitress receives it with `takeOrder()` and places it on the counter. When the kitchen is ready, she calls `orderUp()` on the Order. The Order contains instructions and calls the short-order cook’s `makeBurger()` or `makeShake()` method as needed. The cook knows how to prepare the meal; the waitress only needs to know that every Order supports `orderUp()`, not who will cook it or how. The Order is the command between requester and performer, not merely a piece of paper the waitress hands directly to the cook.

There are four roles:

| Role | In the example | In a backend |
| --- | --- | --- |
| Client | Customer creates an Order | UI or API handler creates the request |
| Command | Order lists the meal and knows how to call the cook | A value represents intent and the data needed to fulfill it |
| Invoker | Waitress holds the Order and calls `orderUp()` | Queue, scheduler, button, or worker invokes the action |
| Receiver | Cook receives `makeBurger()` or `makeShake()` | Service that owns the rules and side effects |

A command is not a place to put all business logic inside a DTO. The client creates request data; the invoker decides when to call; the receiver or service applies the rules. This separation lets us change the execution time or location without requiring the request source to know internal details.

At the method level, `takeOrder()` corresponds to the invoker assigning a command with `setCommand()`, while `orderUp()` corresponds to `execute()`. The calls `makeBurger()` and `makeShake()` act on the receiver; they are not operations the button presser needs to know.

## Invoking a command inside one process

When we only need to delay a call within the same process, a small interface can be enough. This shape is close to the Command pattern in the book:

~~~go
type Command interface {
    Execute(context.Context) error
}

type CommandFunc func(context.Context) error

func (f CommandFunc) Execute(ctx context.Context) error {
    return f(ctx)
}

type Invoker struct {
    command Command
}

func (i *Invoker) SetCommand(command Command) {
    i.command = command
}

func (i Invoker) Press(ctx context.Context) error {
    return i.command.Execute(ctx)
}

type Light interface {
    On()
}

type LightOnCommand struct {
    light Light
}

func (c LightOnCommand) Execute(context.Context) error {
    c.light.On()
    return nil
}
~~~

This adapts the book’s `LightOnCommand`: the client creates the command with a `Light` receiver, then assigns it to the invoker with `SetCommand`. When the button is pressed, `Press` only calls `Execute`; the command is what calls `On()` on the concrete light. We can replace the light-on command with a garage-door command without changing how the button invokes it. The book shows one slot accepting different commands; a command may be invoked and discarded or kept and invoked many times.

The invoker knows only one thing: it can call Execute. A concrete command holds the receiver or closure it needs, then forwards the call to that receiver. For a remote-control button, the invoker may be a button; for scheduled work, it may be a scheduler. The book’s test creates the remote, a light, and a `LightOnCommand`, assigns the command, and presses the button; the output is `Light is On`. That is the Java example’s output, not the result of running the Go illustration here.

The formal definition near the end of this block calls Command a request encapsulated as an object so other objects can be parameterized with different requests. The same mechanism can queue or log invocations and support undo. Those capabilities do not guarantee a durable queue or a correct undo by themselves. A queue needs its own storage and delivery contract; undo needs enough state to restore.

The book’s class diagram places the responsibilities side by side: the **Client** creates a ConcreteCommand with a Receiver; the **Invoker** holds a Command and calls `execute()` when needed; ConcreteCommand binds actions to the Receiver; and the Receiver knows how to do the work. The full diagram includes both `execute()` and `undo()` in the Command interface because the chapter later adds undo. The Go code above intentionally shows only the minimum invocation contract; not every command can naturally be undone.

A command can group several calls on one receiver. The book’s `StereoOnWithCDCommand`, for example, calls `on()`, `setCD()`, and `setVolume(11)` in sequence. `LightOffCommand` holds a `Light` receiver like `LightOnCommand` but calls `off()`. The remote still calls one `execute()`; the stereo-specific sequence stays inside its concrete command.

The `RemoteLoader` example expands from one button to seven slots, each with an on command and an off command. The loader creates the devices and commands bound to the right receivers, then calls `setCommand(slot, on, off)`. When someone presses a button, the remote only selects a command from the matching array and calls `execute()`; it does not need to know which vendor owns the command. The book’s diagram names one possible layout: living-room light, kitchen light, living-room ceiling fan, garage door, stereo, all lights, and party mode. The test uses a different configuration: it assigns slot 0 to the living-room light, 1 to the kitchen light, 2 to the ceiling fan, and 3 to the stereo; slots 4–6 have no device assigned. The loader also creates garage-door up/down commands but does not assign them to a slot in this run. Thus slot 3 is the garage door in the illustration but the stereo in the test. These are configurable assignments, not device types fixed by slot number. The remote’s `toString()` prints the command class names in each slot so we can inspect the wiring.

| Slot in the test | On command | Off command / result |
| --- | --- | --- |
| 0 | Living-room light | `Living Room light is on`; `Living Room light is off` |
| 1 | Kitchen light | `Kitchen light is on`; `Kitchen light is off` |
| 2 | Ceiling fan at high speed | `Living Room ceiling fan is on high`; `Living Room ceiling fan is off` |
| 3 | Turns on the stereo, selects CD, sets volume to 11 | `Living Room stereo is on`; `Living Room stereo is set for CD input`; `Living Room stereo volume set to 11`; `Living Room stereo is off` |
| 4–6 | `NoCommand` | No device action |

These are the outputs from the book’s Java program. The exact “volume 11” is part of the example; the key point is that one command can turn a button press into a sequence of receiver operations.

On page 254, the book uses a **lambda expression** to replace the `LightOnCommand` and `LightOffCommand` classes that each perform one call. Instead of creating concrete command objects, `RemoteLoader` passes two calls directly for slot 0: `() -> livingRoomLight.on()` and `() -> livingRoomLight.off()`. The lambda is still a function object invoked when a button is pressed; it does not make the remote learn more about a vendor or device.

This shortcut works only when `Command` has exactly **one abstract method** (`execute()`). Java calls such an interface a functional interface. When the chapter adds `undo()` as a second abstract method, one lambda can no longer supply both execution and undo. That is why the Go `CommandFunc` shows only how to wrap an action in the minimal invocation contract; a command that must retain undo state is clearer as a named type, such as `CeilingFanHighCommand`.

In the book’s Java example, replacing additional command classes such as `HottubOnCommand` and `HottubOffCommand` with lambdas reduces the remote application from 22 classes to 9. That count belongs to this particular example; it is not a fixed reduction for every design. The point is that a lambda fits a command with one action and no separate state to retain.

A function or closure also retains its receiver in process memory. That does not make it a durable job that can be stored and restored after the application restarts.

## NoCommand fills an unconfigured slot

The book’s remote has seven command slots. At first, a slot may have no device assigned. If every button checks for nil before acting, that logic spreads across every button. **NoCommand** is an empty command that gives an unconfigured slot valid behavior: invoking it does nothing.

The remote initializes both on/off command arrays with `NoCommand`, so every button can invoke a Command without first checking for `nil`. A minimal Go version of the no-op command looks like this:

~~~go
type NoCommand struct{}

func (NoCommand) Execute(context.Context) error {
    return nil
}
~~~

`NoCommand` is appropriate for an unconfigured slot; it is not a way to handle a job whose `Type` a worker does not support. An unknown job type should be reported or routed through failure handling, not silently turned into a no-op.

This is an application of the **Null Object** pattern. It helps when “no action” is a valid choice and removes repeated branches. But we should not use an empty command to hide a serious configuration error. A worker that does not know how to handle a new job type should report an error, route it to a failure queue, or raise an alert; silently ignoring it turns an error into lost work.

## In-memory behavior differs from job data

An object-oriented command can hold functions, interfaces, and receivers. Those are useful for invoking behavior in a process, but JSON cannot safely restore them. A durable job should be **plain data**: the request type, schema version, stable ID, and values the receiver needs to process it.

~~~go
type SendNoticeJob struct {
    JobID      string
    Version    int
    TenantID   string
    OrderID    string
    Recipient  string
    TemplateID string
}
~~~

This type contains data only; it has no method that performs business behavior. A worker decodes the job, checks its version, and sends it to the appropriate handler:

~~~go
type SendNoticeHandler struct {
    sender NoticeSender
}

func (h SendNoticeHandler) Handle(
    ctx context.Context,
    job SendNoticeJob,
) error {
    return h.sender.Send(ctx, job.TenantID, job.Recipient, job.TemplateID, job.OrderID)
}
~~~

Here the handler and service perform behavior; the job struct only describes the request. If the schema changes, the version helps us choose the decoding or conversion rule. For long-lived payloads, we need to decide how to handle renamed fields, removed fields, or fields whose meaning changes. “It can be marshaled as JSON” does not mean “this format will remain compatible forever.”

## Dispatch must handle unknown types and versions

A worker often receives an envelope containing a type and version, then selects a handler. Each job type needs a clear path: decode, validate, call the handler, classify errors, and acknowledge completion. Corrupt data or an unsupported version should not be forced into a nearly matching handler.

Suppose a new worker handles SendNoticeJob version 2 while version 1 jobs remain in the queue. We could keep a version 1 decoder and convert it to the current internal type, or reject it in a controlled way and send it to a dead-letter queue for investigation. The choice depends on job retention, upgrade policy, and recovery options. Dispatch may look like a switch on a name, but that decision is part of the storage contract.

## Undo needs to remember the state to restore

A command supports Undo when it knows how to restore the state before its action. On page 255, the book adds `undo()` to the `Command` interface. For a two-state light, `LightOnCommand.undo()` calls `light.off()`, while `LightOffCommand.undo()` calls `light.on()`. This inverse works in the example because the on/off operations are opposing states.

The remote must remember which command ran most recently. On page 257, `RemoteControlWithUndo` adds an `undoCommand` field initialized to `NoCommand`. After an ON or OFF button calls `execute()`, its handler assigns that same command to `undoCommand`. The Undo button calls `undo()` on the stored command. Since both ON and OFF replace the field, the remote undoes only the **most recent button press**; this is not yet multi-step history. Before any command runs, `NoCommand.undo()` does nothing.

The test on page 258 makes the order visible. Turning the light on and then off leaves `LightOffCommand` as the command to undo; pressing Undo turns the light back on. Then turning it off and on leaves `LightOnCommand` as the latest command; Undo turns the light off again. The stored object is not a generic “reverse” label: each command knows how to restore its own action.

A light has two states, so an opposing operation can undo it. The ceiling fan on pages 259–260 has more: `HIGH = 3`, `MEDIUM = 2`, `LOW = 1`, and `OFF = 0`; the receiver also exposes `getSpeed()` to read its current setting. Before changing speed, a command must save the old value. For example, `CeilingFanHighCommand.execute()` reads `getSpeed()` into `prevSpeed` and then calls `high()`. Its `undo()` selects `high()`, `medium()`, `low()`, or `off()` based on that saved value. Undo therefore restores the **previous value**, instead of guessing an inverse operation.

The test setup on page 261 assigns the medium command to slot 0 and the high command to slot 1; both OFF buttons use a fan-off command. Turning the fan on at medium, turning it off, and undoing should restore medium. Then changing it to high and undoing should also restore medium. Page 262 confirms the sequence with `Living Room ceiling fan is on medium`, `... is off`, then `... is on medium`; the second undo restores medium after the fan was set to high. The remote listing also shows `CeilingFanOffCommand` as the pending undo before the first undo and `CeilingFanHighCommand` before the next. This works when the snapshot is still the state we intend to restore. If another person or process changes the fan in between, the old `prevSpeed` can overwrite that newer change; a backend needs a version, ownership, or conflict rule instead of assuming the snapshot is always current.

For one-level undo, the invoker can retain the most recent command. To undo several actions, keep a stack in execution order and pop the newest action first; the state needed for restoration travels with each entry. A stack does not resolve branched history or conflicts when someone else has changed the state.

Undo in a backend application is often a compensating action, not time travel. An email cannot be recalled from the recipient’s inbox. A refund is a new transaction with its own ID and controls; it does not erase the original charge from history. We should call this **compensation** when a new action addresses the consequences of an earlier one but cannot remove its side effect.

## A macro runs several commands and may stop midway

A MacroCommand groups commands so the invoker can call them as one action. In the book’s **Party Mode** example (pages 263–265), one button controls a light, stereo, TV, and hot tub; another invokes their matching off commands. `partyOn` contains `LightOnCommand`, `StereoOnCommand`, `TVOnCommand`, and `HottubOnCommand` in that order; `partyOff` contains the off commands. The loader wraps each array in a `MacroCommand` and assigns the pair to slot 0. Its `execute()` walks the array from beginning to end. One button press can therefore control several receivers without adding a separate device branch to the remote.

The solution on page 274 creates `LightOffCommand`, `StereoOffCommand`, `TVOffCommand`, and `HottubOffCommand`, each connected to its matching receiver. The off button is therefore a separate macro with its own order; it does not automatically reverse the on macro.

These are the Java output lines printed in the book, not output from the Go examples:

| Macro | Output in order |
| --- | --- |
| ON | `Light is on` → `Living Room stereo is on` → `Living Room TV is on` → `Living Room TV channel is set for DVD` → `Hottub is heating to a steaming 104 degrees` → `Hottub is bubbling!` |
| OFF | `Light is off` → `Living Room stereo is off` → `Living Room TV is off` → `Hottub is cooling to 98 degrees` |

The next exercise asks readers to add `undo()` to the macro and gives the solution later; for several commands, undo runs in reverse order so the most recently executed action is restored first. The Q&A also compares a dedicated `PartyModeCommand` class with `MacroCommand`: composing existing commands is usually more flexible and needs less code.

The Q&A also notes that a command does not always need a separate receiver. A simple command can perform most of the work itself; split out a receiver when that boundary clarifies responsibilities or lets behavior be reused. In a Go backend, keep this pattern flexibility distinct from a job DTO: the DTO holds request data, while a service/use case owns the business rules.

Still, multiple operations do not automatically become a transaction. If turning on the light and stereo succeeds but the TV fails, the system is in a partial state. We must decide whether to stop at the first failure, attempt independent steps, record each step so work can resume, or run compensating actions. Each choice has consequences; returning “macro failed” without saying which steps succeeded loses important information. We can promise “all or nothing” only when every receiver participates in a transaction whose rollback contract fits the operation; many external services and devices do not share such a transaction.

## A queue and worker extend the execution timeline

An invoker does not have to call a command immediately. It can put a job on a queue for a worker to process later. At that point the sender may have only confirmed that the request was accepted under the API’s contract; that does not necessarily mean the email has arrived.

The page 267 diagram makes the pattern concrete as a job queue: the sender adds command objects to the queue; a group of threads removes one command at a time, calls `execute()`, discards it, and returns for the next one. A command may be created by one thread and invoked by another; the queue need only know that an object follows the Command interface, while the computation belongs to the command/receiver. A fixed number of threads can limit how many jobs run concurrently. The book names schedulers, thread pools, and job queues as useful applications of the same packaging. If a command retains a mutable receiver or state, the application must define ownership and concurrent access; the pattern does not make it thread-safe. This is the chapter’s command-object model; it does not by itself promise a durable queue after restart or any retry/acknowledgement behavior.

A backend worker typically reads a job, calls a handler, and acknowledges the message under the queue’s contract. A worker can run in its own goroutine or in a bounded pool, so the original request does not have to wait for the entire job. If the handler encounters a temporary error, the queue may redeliver it. If the worker dies after the side effect but before acknowledging, the queue may redeliver even though the work already happened. This is an important failure window: the queue and email provider are not part of the same transaction.

Queues, retries, and dead-letter queues have service-specific configurations. Not every system delivers at least once or uses the same visibility constraint. Amazon SQS standard queues guarantee at-least-once delivery, so messages can be duplicated; they may also arrive out of order. If job order matters, rely on an ordering contract that fits the requirement or check sequence yourself. Choosing Command packages an invocation; it does not provide end-to-end ordering or a guarantee for every queue.

## Durable jobs need a stable identity

If a worker may see the same request more than once, the job needs a stable identity for **one business intent**. Do not create a new ID for every retry. The worker or destination service uses that ID to recognize work already done, when the system supports deduplication or an idempotency key.

~~~go
type JobEnvelope struct {
    ID        string
    Type      string
    Version   int
    CreatedAt time.Time
    Payload   json.RawMessage
}
~~~

The envelope contains routing and version metadata; Payload contains data specific to the job type. A stable job ID does not guarantee that a side effect happens only once. The receiver must store a processed marker in the right scope; for an external service, we must check whether it supports an idempotency key or status lookup for reconciliation.

If an email succeeds and the process dies before saving the processed marker, redelivery may send the email again. If we save the marker before sending, the process may die between the two operations and the email may never be sent. No simple ordering turns two independent systems into one atomic transaction. An outbox, provider-side idempotency, a unique constraint, and reconciliation address different parts of the problem; they do not create a universal “exactly once” guarantee.

## Retry is a policy, not an infinite loop

Retries help when an error may be temporary, such as a timeout or rate limit. They hurt when they repeat an unsafe operation, increase load on a failing service, or loop forever over poison data. A worker needs a maximum attempt count, increasing delays, jitter where appropriate, classification of retryable errors, and a final handling path.

RFC 9110 describes idempotency in terms of a request’s intended effect. This helps explain why some operations can be repeated according to protocol semantics; it does not make every payment, email, or custom side effect safe to repeat. For POST or custom side effects, retry is appropriate only when the API provides an idempotency contract or we know the previous attempt was not applied.

Retry identity must follow the intent, not the execution attempt. When the same request is redelivered, the same identity lets a handler detect duplication. If a user creates a new request with the same contents, whether to reuse that identity is a business decision. Deduplicating too broadly can drop a valid action; deduplicating too narrowly fails to prevent duplicates.

## Context controls an execution attempt, not the payload

Context carries a deadline, cancellation, and metadata for the current execution. A worker passes it to a handler so a database query or service call can stop when its deadline expires. But context should not be stored in a job: it belongs to a particular goroutine or request, not to data that must be recovered after a restart.

Canceling a context also does not prove that an external side effect did not happen. A client may time out after the server has written data but before the response arrives. When the result is uncertain, look up the business ID or idempotency key before deciding to retry. Cancellation signals that work which can stop should stop; it is not a cross-service rollback.

## Logging and replay can repeat side effects

On page 268, the book adds `store()` and `load()` to Command to persist and restore the invocation history. It suggests Java serialization as one possible implementation, while warning that the usual caveats of serialization for persistence still apply. In the example, each executed command is written to disk; after a crash, the application loads the commands and calls `execute()` again in order. This replays **execution requests**; it does not guarantee every side effect is safe to run again. This is the book’s Java mechanism; for a Go job, persist a versioned data payload and dispatch it to a handler instead of serializing arbitrary functions and receivers.

For a large data structure such as a spreadsheet, writing the whole structure after every change can be expensive. Another approach is to save a checkpoint of the data and record operations since that checkpoint. After a failure, load the checkpoint and apply those operations in order to restore the state. The book notes that advanced applications may need to group operations transactionally so they all complete or none is considered complete. Adding `store()`/`load()` does not make the steps atomic by itself.

A command log can record requests that were executed for investigation or recovery. During replay, a command is safe only if its handler has suitable semantics: it may be pure computation, write a versioned result, or recognize an already processed ID. Replaying an email command without deduplication may send the email again.

A checkpoint limits how much history needs replay, but we must know which state it covers and how far the log has been committed. If a command writes to the database and the log is written before or after it, a crash can leave a gap. A transactional outbox is one way to write the business change and the event to publish in the same database transaction; the publisher may still send twice, so consumers need to handle that.

A command log does not automatically become event sourcing. An event describes something that happened; a command describes something being requested. This difference matters: a rejected command is not a successful event, and replaying an event usually reconstructs state under a different contract from rerunning a side effect.

## Command and Observer can appear together

The Swing example on pages 269–270 shows one object playing two roles. A `JButton` emits an event; `AngelListener` and `DevilListener` receive it as Observers, then perform their actions as ConcreteCommands. `ActionListener` is the Command interface here, and `actionPerformed()` plays the invocation role of `execute()`.

The solution maps the roles precisely: `SwingObserverExample` is the Client because it creates the button and attaches listeners; `JButton` is the Invoker because a click calls `actionPerformed()`; `ActionListener` is the Command; `AngelListener` and `DevilListener` are ConcreteCommands; and `System` is the Receiver in this simplified example because the commands print messages. A real Swing application would usually act on other UI components instead of only printing to the console. When the button is clicked, the book’s Java output is `Come on, do it!` followed by `Don't do it, you might regret it!`. The lesson is not that Observer and Command are the same: Observer describes receiving a notification; Command describes the action packaged for an invoker to call.

In a Go application, an HTTP handler may receive a request, create a job, and send it through a queue. Depending on the architecture, the handler/API acts as client; the queue or scheduler is the invoker; the job is command data; and the service is the receiver. A component may hold several roles, but naming each role helps reveal where data lives, where timing is chosen, and where rules belong.

## Trace a notification job

Suppose a user confirms an order and the system must send a confirmation email. The API checks authorization and validity, then writes the order and a job with ID **notice-7842**. A worker reads the job and calls SendNoticeHandler; the handler builds the message and sends it to the provider with the corresponding idempotency key, if the provider supports one.

| Time | What happens | What we know |
| --- | --- | --- |
| 1 | The API writes the order and job in one outbox transaction | The order and intent to send the notification are stored together |
| 2 | The publisher sends the job to the queue | Depending on its semantics, the queue may accept the message once or more than once |
| 3 | The worker calls the provider; the provider returns success | The email may have been accepted for delivery |
| 4 | The worker dies before acknowledging the queue | The queue may redeliver; the worker may not have recorded the previous success |
| 5 | The worker processes the same ID again | Provider deduplication or a processed marker may prevent a repeat; without it, the email may be duplicated |

If the provider supports an idempotency key and retains it long enough, the same ID may let the provider return the previous result instead of creating a second send. If it does not, we must choose whether to accept possible duplicates, look up the status, or design reconciliation. The same job ID is a useful condition, not proof that a side effect happens exactly once.

If we change the condition and send email synchronously in the request, a timeout can still happen after the provider accepts it. Removing the queue does not remove ambiguity; it only changes where retries are held and how the result is reported to the user.

## Check your understanding with a new situation

A payment API times out after sending a request to the provider. Before retrying, we need to know whether the provider received the transaction, whether the request has a stable idempotency key, and whether that key is still within its deduplication window. If the result is unknown, look up the transaction ID or retry with the same key under the provider’s contract. Increasing the retry count alone does not make the operation safer.

For a macro that locks a door, turns off the lights, and lowers the thermostat, suppose the third step fails. We need to record each step and decide whether to compensate, resume, or request human intervention. Undoing the first two steps is valid only if we still know their previous state and no one changed it in the meantime. Physical or external actions may need a remediation process instead of rollback.

## Chapter boundaries and takeaways

Chapter 6 develops Command through the remote control, the restaurant Order, multiple command slots, Null Object, undo, macro commands, queues, logging, replay, Swing, and the toolbox/crossword review. The **Design Toolbox** on page 271 condenses the main points:

- Command separates the object making a request from the object that knows how to perform it; the command sits between them and binds a receiver to one or more actions.
- The invoker calls `execute()` and can be assigned different commands at runtime.
- Undo needs `undo()` and enough data to restore the previous state; a MacroCommand can group commands and support undo.
- A command does not always have to delegate to a separate receiver. The book notes that “smart commands” sometimes implement the request themselves.
- Command can also support logging and transactional systems, but the pattern itself provides neither durability nor atomicity.

This note preserves those threads while applying them to the backend boundary between job data and handler behavior.

The chapter’s body exercises are also included. `GarageDoorOpenCommand` holds `GarageDoor` as its receiver and calls `up()`. In the Java test, the remote turns on the light first, so the output is `Light is on`, followed by `Garage Door is Open` from the garage command; the remote only invokes the common Command interface. The page 274 Party Mode solution creates the off commands for the light, stereo, TV, and hot tub. The `MacroCommand.undo()` solution walks its array from the end to the beginning and calls `undo()` on each command, restoring in reverse execution order.

The Swing role solution is explained above. The final crossword adds no new mechanism; it checks vocabulary such as `request`, `vendor classes`, `Client`, `Command`, `Invoker`, `Receiver`, `execute`, `decoupled`, and `undo`. The diner mapping is Customer → Client, Order → Command, Waitress → Invoker, and Cook → Receiver; `takeOrder()` is close to assigning a command, while `orderUp()` is when the invoker calls the request.

Java mechanisms such as lambdas, serialization, and Swing remain in the book’s context; Go does not share the same interface and lambda model. This note does not treat JSON encoding as a way to store a closure, does not promise that a queue delivers exactly once, and does not use Undo as a promise to reverse side effects outside the system.

Keep three questions separate: **who creates the intent**, **who chooses when to execute it**, and **which component owns the rules and side effects**. When a command is stored or redelivered, ask one more: **which identity remains stable across retries, and how does the system determine whether the request already happened?**

## Sources and references

The Command pattern, remote control, restaurant Order, undo, macro, queues, logging, replay, Swing, toolbox, and crossword are adapted from *Head First Design Patterns*, 2nd edition, Chapter 6, “The Command Pattern: Encapsulating Invocation,” PDF pages 229–274. The Java examples are translated into Go design questions; Java syntax and runtime mechanisms are not treated as Go properties.

Retry and protocol claims were checked against [RFC 9110, Section 9.2.2 on idempotency](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2). Context boundaries were checked against the [Go context package documentation](https://pkg.go.dev/context@go1.27.4). Payload encoding limits were checked against [encoding/json.Marshal](https://pkg.go.dev/encoding/json@go1.27.4#Marshal). The redelivery example is scoped to [Amazon SQS standard queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues.html) and [SQS visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html); those guarantees are not generalized to every queue. The outbox example and duplicate-message caveat were also checked against [AWS Prescriptive Guidance on the transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html). The linked references were rechecked on 2026-11-28; the Go package documentation is version go1.27.4.
