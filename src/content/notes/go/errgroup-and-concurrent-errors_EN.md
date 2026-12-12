---
title: "errgroup: Coordinating Results, Errors, and Task Lifetimes"
category: "Go"
tags: ["golang", "concurrency", "errgroup", "errors", "context"]
description: "Use errgroup when several goroutines serve one operation; understand the first error, cooperative cancellation, concurrency limits, and what a group cannot undo."
updated: 2026-11-28
translationKey: "go/errgroup-and-concurrent-errors"
---

A profile page needs data from three places: user information, access permissions, and display preferences. Calling them one at a time lets the slowest source determine nearly all of the waiting time. Calling them concurrently can shorten that wait, but we need one place to know when every piece of work has ended and to return an error if any piece fails.

`errgroup` combines two tasks that otherwise require manual coordination: running a group of functions that return `error`, then waiting for the group. When the group is created with a context, an error from one function also signals the others to stop. That signal is a cooperative request; the group cannot force a goroutine to stop or undo a change that has already happened.

## From WaitGroup to a group that reports errors

`sync.WaitGroup` answers “have the registered tasks finished?” It has no standard way for a member function to return an error to its caller. We could build an error channel, collect results, and close the channel at the right time ourselves, but when the functions belong to one operation, `errgroup.Group` packages waiting and error selection into one API.

Each call to `g.Go` starts a `func() error`. `g.Wait()` waits for every function added to the group to return, then returns the first non-nil error the group records. If no function returns an error, `Wait` returns nil. An error can be wrapped where it originates so the caller knows which part failed; [Handling errors in Go](/en/notes/go/errors/) explains `%w`, `errors.Is`, and `errors.As`.

Add the functions before calling `Wait`; the first call to `Go` must happen before `Wait`. `errgroup` only collects returned errors. It does not turn panics into errors or recover panics automatically.

The zero value of a group is usable: it has no goroutine limit and no context to cancel on error. A group belongs to one set of tasks; do not reuse it for another batch after `Wait` returns. When one member’s error should ask the other members of the same operation to stop, create the group with `errgroup.WithContext`.

## Three data sources, three separate results

In this example, each call writes only to its own result variable. The caller combines the response only after `Wait`, so it does not read data while the functions are still writing:

```go
func loadPage(ctx context.Context, userID string) (Page, error) {
	group, groupCtx := errgroup.WithContext(ctx)

	var profile Profile
	var permissions Permissions
	var preferences Preferences

	group.Go(func() error {
		value, err := loadProfile(groupCtx, userID)
		if err != nil {
			return fmt.Errorf("load profile: %w", err)
		}
		profile = value
		return nil
	})

	group.Go(func() error {
		value, err := loadPermissions(groupCtx, userID)
		if err != nil {
			return fmt.Errorf("load permissions: %w", err)
		}
		permissions = value
		return nil
	})

	group.Go(func() error {
		value, err := loadPreferences(groupCtx, userID)
		if err != nil {
			return fmt.Errorf("load preferences: %w", err)
		}
		preferences = value
		return nil
	})

	if err := group.Wait(); err != nil {
		return Page{}, err
	}

	return Page{
		Profile:     profile,
		Permissions: permissions,
		Preferences: preferences,
	}, nil
}
```

The excerpt needs `context`, `fmt`, and `golang.org/x/sync/errgroup`; the types and `loadProfile`, `loadPermissions`, and `loadPreferences` functions belong to the application. Assume `ctx` is non-nil and that the three child functions accept and honor it. Three different goroutines write to three different variables; the caller reads those variables only after `Wait` returns. If multiple goroutines append to one slice or update one map, switching to `errgroup` does not make those accesses safe: ownership, a lock, or a collector is still needed.

The example returns a response only if all three sources succeed. If permissions fails early, `errgroup` cancels `groupCtx`; the other two calls may stop if their APIs observe the context. `Wait` still waits for both functions to return before `loadPage` returns. This completion boundary is the same waiting guarantee covered in [WaitGroup and task lifecycles](/en/notes/go/waitgroups-conditions-and-lifecycles/), while [Context](/en/notes/go/context/) explains the request to stop.

## The first recorded error is not the earliest error by clock time

Suppose profile returns an error after 80 ms, while permissions encounters an error after 30 ms. If scheduling lets the profile goroutine record its error first, `Wait` may return the profile error even though the permissions error occurred earlier in real time. Start order, the order errors happen in external systems, and the order the group observes function returns are different things.

So “first error” means the first non-nil error recorded by the group. It is not the set of all errors, the most serious error, or a promise to choose the smallest timestamp. If the caller needs all independent failures, design a separate aggregate result instead of expecting `errgroup` to retain them.

Member functions should return errors with context, such as `fmt.Errorf("load profile: %w", err)`. `Wait` returns one such error to the caller; the caller can decide to return it, log it at the final boundary, or translate it into an error owned by its API.

## WithContext signals cancellation but does not force a stop

`groupCtx` is a child context of `ctx`. It is canceled when a function in the group returns a non-nil error, or when `Wait` returns—whichever happens first. The second case also occurs when all tasks succeed. Therefore, do not use `groupCtx` for work started after `Wait`; that context has reached the end of its lifetime.

A child function must pass the context to a database, HTTP client, or loop it owns, then handle `ctx.Done()` at places where it may wait. If the underlying API does not support context, or a CPU loop does not check it, the cancellation signal cannot interrupt the call. `Wait` continues waiting until that function returns. The group also does not change the context supplied by its caller: `WithContext` creates a child context for canceling the group members.

Context cancellation does not by itself make `Wait` return `context.Canceled`. `Wait` returns an error that a member function actually returned. If every function ignores the context and returns nil, `Wait` may return nil even if the parent context was canceled. Let tasks return an appropriate cancellation error when the operation’s contract requires the caller to observe that outcome.

When `Wait` returns, every function added to the group has ended. That does not mean every function completed its business operation successfully: some may have exited because of cancellation. It also says nothing about goroutines that were not registered in this group. The waiting scope includes only the functions added to this group.

## Limit the number of active tasks

A group has no concurrency limit by default. If we add one function per million records, we may create too many goroutines and concurrent dependency calls. `SetLimit(n)` caps the number of active functions in the group. Once `n` functions are active, the next `Go` call blocks the goroutine adding work until a slot is available. This is backpressure during dispatch; it is not a per-second rate limit, a memory limit for the whole pipeline, or a limit shared by other groups.

```go
group.SetLimit(8)
for _, task := range tasks {
	task := task
	group.Go(func() error {
		return process(groupCtx, task)
	})
}
if err := group.Wait(); err != nil {
	return err
}
```

The example uses `groupCtx` previously created with `errgroup.WithContext`. `SetLimit(8)` keeps at most eight functions from this group active at a time, but the caller may still keep all of `tasks` in memory. A `Go` call waiting for a slot does not itself take a context; if the dispatch loop should stop after cancellation is observed, check the context in the loop and still account for cancellation racing with the next check and addition.

A negative limit means unlimited; a limit of zero prevents any `Go` call from starting. Do not change the limit while functions in the group are active. `TryGo` starts a function only if a slot is currently available and returns `false` otherwise; the caller must choose whether to retry, queue the task, or reject it. `TryGo` does not queue waiting work for us.

## A small limit can still deadlock

`SetLimit` limits the group’s goroutine count; it does not analyze dependencies between those goroutines. If the limit is 1 and the function occupying that slot calls `g.Go` to add a child function to the same group, the nested `Go` call waits for a free slot. The slot becomes free only when the current function returns, but that function is waiting for `Go`; neither can progress.

A design that registers units of work in one place is often easier to follow, or use a worker pool with a clear queue and lifecycle. If a task really must create more tasks, account for parent and child slots, queue capacity, the result collector, and what releases each waiting point. `SetLimit` alone does not resolve a wait cycle.

## Cancellation does not roll back side effects

Return to the three sources. If the preferences function commits a change before the profile function returns an error, `errgroup` does not undo the preference change. Another worker may already have sent an email, written a file, or called an external API before observing `groupCtx.Done()`. Cancellation only helps remaining work that can still stop avoid doing unnecessary work; it does not restore external systems to their prior state.

If the requirement is “either all three changes succeed, or none change,” that needs an appropriate atomicity protocol: a transaction within one database boundary, carefully designed idempotent operations with compensation, or a recoverable workflow. Running three calls concurrently and using `errgroup` coordinates errors and waiting; it does not turn independent services into one transaction.

## Check your understanding

One of the three calls in the example returns an error. Does that guarantee the other two side effects have not happened?

**No.** The group signals cancellation after recording the error, but the other functions may already have completed side effects, may be inside an API that does not support context, or may ignore the stop signal. `Wait` still waits for them to return. The caller receives one representative error from the group, not a rollback. If atomicity is required, it must be part of the operations’ contract and a separate transaction or compensation mechanism.

## Sources and scope

- *100 Go Mistakes*, Chapter 9, #73 “Not using errgroup,” PDF pp.248–250: aggregating parallel results, waiting for the group, propagating an error, and requesting cooperative cancellation through a context.
- [`errgroup` package, `golang.org/x/sync` v0.25.0](https://pkg.go.dev/golang.org/x/sync@v0.25.0/errgroup) — `Go`, `Wait`, `WithContext`, `SetLimit`, and `TryGo`, checked on 2026-11-28; choose a version compatible with the project’s `go.mod`.
- [Official `golang.org/x/sync` repository](https://go.googlesource.com/sync/) — module source and release history.
- [Go Code Review Comments: Contexts and Handle Errors](https://go.dev/wiki/CodeReviewComments) — pass contexts explicitly and handle returned errors.
- [Go Style Guide: Synchronous Functions](https://google.github.io/styleguide/go/decisions.html#synchronous-functions) — keep concurrent work within a scope whose lifetime is easy to follow.
- [sync.WaitGroup](https://pkg.go.dev/sync#WaitGroup) — a writing function returns before the caller reads its result after `Wait`; see the completion and synchronization contract, checked 2026-11-08.

The examples are reasoned from the book and API contracts; they were not run during this writing pass. `errgroup` is an external module, not part of the standard library; choose a module version appropriate for the project’s `go.mod` instead of assuming it is installed with Go.
