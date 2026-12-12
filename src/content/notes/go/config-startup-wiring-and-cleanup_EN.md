---
title: "Starting a Go Application: Configuration, Dependency Wiring, and Cleanup"
category: "Go"
tags: ["golang", "configuration", "startup", "dependency-injection", "secrets", "lifecycle"]
description: "Follow a service from configuration loading to a third dependency failing to understand the composition root, the limits of init, and reverse-order cleanup."
updated: 2026-11-08
translationKey: "go/config-startup-wiring-and-cleanup"
---

A service needs to read configuration, open a database, create an HTTP client for payments, and then create a Kafka producer before it accepts requests. If Kafka cannot connect, the database and client created earlier still hold resources. If invalid configuration is discovered only after the database opens, the application has done unnecessary work. If a token appears in a log, a diagnostic message can become a security incident.

Application startup is an ordered process involving failures and resource ownership. We will follow one service across three boundaries: read and validate configuration; create dependencies at a visible point; and clean up what was created if a later step fails. This note connects to [wiring dependencies at the composition root](/en/notes/go/consumer-interfaces-and-dependency-wiring/), [factories and resource construction](/en/notes/go/factories-and-resource-construction/), and [global state and lifetimes](/en/notes/go/singletons-global-state-and-lifetime/).

## 1. Startup is a process that can fail

Suppose the `orders` service requires three dependencies:

1. A database for storing orders.
2. An HTTP client for calling the payment provider.
3. A Kafka producer for publishing order events.

The application should accept traffic only after the conditions it considers mandatory are ready. But configuration can be invalid, credentials can be missing, the database may not respond, or Kafka may reject the connection.

| Stage | Result | Resources currently owned by the application |
| --- | --- | --- |
| Read and validate configuration | Valid | None |
| Open database | Success | Database |
| Create payment client | Success | Database, payment client |
| Create Kafka producer | Failure | Database, payment client |
| Handle failure | Return startup error | Close payment client, then database |

Before writing code, answer two questions: “What does the next step need?” and “If it fails, who closes what has already been created?” Keeping both answers at the application assembly point makes startup order visible instead of hiding it in another package.

## 2. Config is data that has been read and checked

Configuration may come from environment variables, a file, command-line flags, or a secret-delivery system. Choose sources and precedence rules explicitly; there is no default order that fits every application.

~~~go
type Config struct {
    HTTPPort     int
    DatabaseDSN  string
    PaymentToken string
    KafkaBrokers []string
}
~~~

`Config` holds data only. Under this project’s convention, it does not read the environment, open connections, call services, or contain business rules. A function at the startup boundary reads and parses inputs; validation checks conditions before resources are opened.

A startup pipeline can be read as:

`input sources → parse → apply defaults → validate → create dependencies → run the application`

Defaults should follow the meaning of each field. A listening address may have a local default; a token used to authenticate with a provider usually must be supplied. If the same value can come from multiple sources, say which one wins instead of letting each package read a source on its own.

## 3. Distinguish an absent variable, an empty value, and an invalid value

`os.Getenv` returns an empty string when an environment variable is not set, so that result cannot distinguish “absent” from “present but empty.” `os.LookupEnv` also returns a boolean indicating whether the variable exists. Use it when an absent value may receive a default but a present, empty value should fail. See the [os.LookupEnv documentation](https://pkg.go.dev/os#LookupEnv).

~~~go
func loadConfig() (Config, error) {
    portText, found := os.LookupEnv("HTTP_PORT")
    if !found {
        portText = "8080" // Apply the default only when the variable is absent.
    }

    port, err := strconv.Atoi(portText)
    if err != nil || port < 1 || port > 65535 {
        return Config{}, errors.New("HTTP_PORT must be a valid TCP port")
    }

    paymentToken, found := os.LookupEnv("PAYMENT_TOKEN")
    if !found || paymentToken == "" {
        return Config{}, errors.New("PAYMENT_TOKEN is required")
    }

    cfg := Config{HTTPPort: port, PaymentToken: paymentToken}
    if err := validateConfig(cfg); err != nil {
        return Config{}, err
    }
    return cfg, nil
}
~~~

This is an illustrative fragment; reading the DSN and broker list is omitted. If `HTTP_PORT` is absent, the application chooses 8080. If the variable is present but empty or invalid, startup is rejected. A missing or empty token is also rejected, but the error does not print the secret.

Do not apply the same trimming rule to every field. Trimming whitespace around an address may be reasonable; silently changing an opaque secret may turn it into a different token from the one that was issued. Validate each field according to its source contract.

## 4. Validate before opening resources

Startup validation should check what can be concluded from local data: required fields, numeric types, ranges, URL formats, valid modes, and mutually exclusive options. Finding a bad value before opening a resource lets the application return a clear error without rollback.

Validation does not prove that a remote dependency is working. If policy requires the database to be ready before requests are accepted, readiness is a separate step with its own deadline and error. If the application can run without an optional component, state which feature is disabled, what signal reaches the operator, and which parts remain available.

“Malformed DSN” is an input error; “database currently cannot be reached” is an environmental failure. Recovery and retry policies may differ.

## 5. A secret is not data to print for debugging

A payment token, database password, or private key may be injected during deployment or fetched from a secret manager. Environment variables are a configuration-delivery method that may suit some environments, but they are not a secret vault by themselves: process access, deployment configuration, memory dumps, and logs all belong in the threat model. Do not put secrets in source code, Docker `ENV`/`ARG`, or committed configuration files.

Limit who can read a secret and design how it is issued, rotated, and revoked in the deployment system. Do not log the whole `Config`, the environment, or authentication requests. A driver’s error may contain a DSN or sensitive input; `fmt.Errorf("open database: %w", err)` does not automatically make the message safe to log. At the logging boundary, redact sensitive error data while recording safe metadata such as the dependency, stage, a filtered error code, and a correlation ID. The [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) discusses access control, secret lifecycle, and risks of passing secrets through container environments.

## 6. `init` runs before `main`, but it is not a bootstrap API

An `init` function takes no parameters and returns no results. Go initializes package variables, then calls a package’s `init` functions; an imported package is initialized before the package importing it. Only after program initialization does Go call `main`. This is a language-defined sequence, not a callback the application can invoke at will. The [Go specification on package initialization](https://go.dev/ref/spec#Package_initialization) gives the sequence.

A package may have multiple `init` functions, in the same file or across files. Within one file, they run in source order; across files, they run in the order the build system presents those files to the compiler. The specification encourages presenting files in lexical filename order for reproducibility, but renaming a file can change that order. Do not use `init` order to express a dependency: if B must run after A, call A and then B explicitly in a startup function.

Because `init` cannot receive runtime configuration or return an error under an ordinary constructor contract, it is a poor place to open a database or call an external service. If the connection fails, the package may panic or hide the error; the caller cannot choose a fallback, add context, or clean up dependencies created earlier.

Mistake #3 in *100 Go Mistakes and How to Avoid Them* uses a connection created in `init` to show the consequences: tests cannot select configuration before the package runs; an initialization error may prevent the entire program from starting; and global state makes dependencies hard to see and replace. The lesson is not “ban every `init`,” but move work that needs inputs or can fail to an explicitly called function.

## 7. When `init` is still a good fit

`init` can be used for deterministic package setup that needs no caller-provided configuration and no caller-controlled error handling, such as filling an immutable lookup table or registering a type with a package registry. A blank import such as `import _ "driver/package"` may intentionally register a driver through the library’s package mechanism. The book’s static HTTP setup registers routes and file handlers this way; an application cannot call `init()` as an ordinary bootstrap function. If tests need a separate mux or routes depend on configuration, put registration in an explicit function that accepts `*http.ServeMux` instead of writing to the global mux.

Even so, an import with side effects is a choice that should be visible. Do not turn a dependency that looks like pure data into a network call, file write, or background workflow the caller cannot control. For connections, environment-specific tokens, retries, readiness, and cleanup, let the composition root call a function with inputs and an error path. The [note on singletons and lifecycle state](/en/notes/go/singletons-global-state-and-lifetime/) explores the costs of hidden initialization.

## 8. The composition root is where the application is assembled

The **composition root** is the boundary that knows which concrete implementations are selected and passes them to one another. In Go, it often lives near `main`, under `cmd/...`, or in a `run` function called by `main`.

There, the application reads config, creates database/payment/Kafka dependencies, passes them to services, and then starts a server or consumer. Handlers and use cases receive dependencies through constructors or parameters; they do not read the environment and quietly create clients. See [consumer-owned interfaces and dependency wiring](/en/notes/go/consumer-interfaces-and-dependency-wiring/) and [the factory note](/en/notes/go/factories-and-resource-construction/).

Not every location needs an interface or a dependency container. If an implementation is stable, one concrete constructor call at the composition root may be enough. What matters is that a reader can see who creates, passes, and closes each dependency.

## 9. Constructing an object is different from starting a workflow

A constructor’s name should describe what it does. `NewPaymentClient` may only create a local client from a URL and token; `OpenDatabase` or `ConnectKafka` signals that a call may open a resource or contact the network. If a function performs a readiness check, registers a consumer, or starts a goroutine, its contract should say so and explain how to stop it.

Do not turn `NewOrderService` into a place that opens a database, runs migrations, publishes “service started” to Kafka, and then returns a service. These actions have side effects and error policies of their own. Hiding them in a constructor makes the caller think it is only assembling data while it is actually running a workflow. Migrations can be an intentional startup phase, but ownership, one-time execution, multiple instances, and failure consequences need separate decisions.

This does not require every `New` function to be pure. Creating a real resource can involve I/O. State when I/O starts, which errors are returned, which resources were created, and who cleans them up if initialization is incomplete. See [resource construction and failed initialization](/en/notes/go/factories-and-resource-construction/).

## 10. Trace the failure of the third dependency

Assume `loadConfig` returns valid configuration. `run` opens the database, performs the readiness check required by policy, and then creates the payment client. After each successful step, `run` takes ownership and registers cleanup immediately. Next, `ConnectKafka` returns `ErrBrokerUnavailable`.

The application now knows Kafka is not ready under that call’s contract; `run` owns the database and payment client; and a complete application has not been handed to `main`. Because all three dependencies are mandatory in this example, startup fails. The application closes the payment client first, then the database, and returns the Kafka error together with any cleanup errors.

The example assumes a Kafka constructor leaves no resource for its caller when it returns an error. If an API can return a non-nil resource together with an error, the caller must close that value under the API’s contract.

## 11. Register cleanup as soon as ownership begins

In Go, deferred calls run in reverse order when a function returns. Cleanup can therefore be registered immediately after each successful creation. The following fragment belongs in a composition root; type names and constructors are illustrative. Each `open...` function has an all-or-nothing contract and cleans up its own internal partial resources if initialization fails.

~~~go
func run(ctx context.Context, cfg Config) (runErr error) {
    db, err := openDatabase(ctx, cfg.DatabaseDSN)
    if err != nil {
        return fmt.Errorf("open database: %w", err)
    }
    defer func() {
        runErr = errors.Join(runErr, db.Close())
    }()

    payment, err := openPaymentClient(ctx, cfg.PaymentToken)
    if err != nil {
        return fmt.Errorf("open payment client: %w", err)
    }
    defer func() {
        runErr = errors.Join(runErr, payment.Close())
    }()

    kafka, err := connectKafka(ctx, cfg.KafkaBrokers)
    if err != nil {
        return fmt.Errorf("connect Kafka: %w", err)
    }
    defer func() {
        runErr = errors.Join(runErr, kafka.Close())
    }()

    app := newApplication(db, payment, kafka)
    if err := app.Run(ctx); err != nil {
        return fmt.Errorf("run application: %w", err)
    }
    return nil
}
~~~

If `connectKafka` fails, the payment defer runs first, followed by the database defer. If all three succeed, the Kafka, payment, and database defers still run when `app.Run` returns, whether the application stops normally or returns an error. `run` only completes after it has attempted to clean up every resource it owns.

`errors.Join` preserves a startup or `app.Run` error together with `Close` errors encountered by the deferred calls; `errors.Is` and `errors.As` can still inspect the error tree. The API was added in Go 1.20. If the project supports an older toolchain, choose another policy that does not discard cleanup errors. See [errors.Join](https://pkg.go.dev/errors#Join) and the [note on errors and recovery](/en/notes/go/errors/).

## 12. Clean up in reverse order because dependencies use one another

The payment client and Kafka producer have separate lifetimes. If B is built on A or still needs A during shutdown, closing A first may remove a foundation B relies on. Reverse creation order gives later-created resources a chance to release themselves before foundational resources.

This is useful when dependencies form a chain, but it does not replace each resource’s `Close` contract. A Kafka client may need to flush before closing; a server may need to stop accepting work before the database closes; a handle cannot prove every remote side effect was rolled back. Graceful-shutdown budgets and ordering are covered in [the cancellation, goroutine leaks, and shutdown note](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/).

## 13. A constructor that fails partway must say who cleans up

Suppose `openDatabase` creates a `*sql.DB` but `PingContext` fails. If the function only returns `nil, err`, the caller cannot close the discarded handle. `openDatabase` must close what it owns before returning. If that cleanup also fails, the returned error should preserve both the ping failure and cleanup failure. The [SQL connection and resource-ownership note](/en/notes/go/sql-connections-context-and-resource-ownership/) explains the lifecycle of `sql.DB` and `PingContext` separately.

A simple contract is:

- On success: return a complete resource and transfer ownership to the caller.
- On failure: return no resource to the caller; the constructor cleans up what it created.
- If the API returns a partial resource with an error: say what the caller must close and in what state.

This lets `run` clean only constructors that returned successfully. Without that guarantee, the caller needs a branch to close partial resources. Do not infer ownership from a function’s `New` name.

## 14. The primary error and cleanup errors describe different problems

`ErrBrokerUnavailable` explains why the service could not start. `payment.Close` might fail while flushing a buffer; `db.Close` may report a separate problem. Returning only the last close error hides the startup cause. Ignoring all close errors loses a signal that a resource may not have been released as expected.

`errors.Join` lets callers inspect the original error and cleanup errors without replacing them with one string. Logs should identify the stage and filter secrets; preserving an error object for the caller does not mean logging every error verbatim.

If cleanup is the only failing operation, `run` may still return an error so callers can see that shutdown did not finish cleanly. The application decides whether a close error should fail the process or produce a warning based on the resource and recovery options; `errors.Join` does not choose that policy.

## 15. Required and optional dependencies need different policies

A transactional database may be required because without it the service cannot process new commands. A metrics exporter may be optional: the service still works, but visibility is reduced. Kafka may be required when the business flow must publish synchronously; another system may use an outbox to continue processing and publish later.

Do not use one rule such as “every dependency failure stops the application.” For each dependency, state:
- Must it be ready before traffic is accepted?
- May a startup connection failure be retried for a bounded period?
- If it is absent, which feature stops or data is delayed?
- What state do health/readiness checks report?
- Who owns the resource and cleanup?

Readiness is an observation at one point in time. A dependency may fail later; one ping does not guarantee it will remain healthy for the application’s lifetime.

## 16. Let `main` decide how the process exits

`run` can return an error after its deferred calls have executed. `main` receives the result and chooses how to report it and which exit code to use. Do not call `log.Fatal` or `os.Exit` inside a function that owns resources: exiting there skips deferred calls that have not run.

The [dependency-wiring note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) also separates a `Serve` error from the composition root’s responsibility to close resources. Signal handling, context cancellation, stopping new requests, and waiting for workers belong to graceful-shutdown policy; see [the lifecycle and shutdown note](/en/notes/go/concurrency-leaks-deadlocks-and-shutdown/).

## 17. Check yourself: Kafka fails after two successful steps

The database and payment client opened successfully. Kafka returns an error while connecting. Which resources must be closed, in what order, and which error must be preserved?

**Answer:** `run` registered database cleanup first and payment cleanup second; Kafka ownership was not transferred because its constructor failed under the all-or-nothing contract. As `run` returns, the defers close payment and then database. The final error must preserve the Kafka connection error as the startup cause and retain any resource-close errors. If the Kafka constructor can return a partial producer with an error, clean up that producer under its contract before returning; do not assume `nil, err` when the API does not guarantee it.

If the only change is that `HTTP_PORT` is present but contains `abc`, parsing or validation should fail. No resource has been opened, so there is no database or payment client to close. That is why local checks should precede I/O.

## 18. Sources and scope

The `init` discussion is adapted from *100 Go Mistakes and How to Avoid Them*, Chapter 2, mistake #3, PDF pp.32–37. The note keeps both sides of the advice: do not create a fallible connection in `init`, but deterministic static setup and intentional registration may still fit. Package ordering is checked against the [Go specification, Package initialization](https://go.dev/ref/spec#Package_initialization).

The appendix of *Build an Orchestrator in Go*, PDF pp.420–422, shows Linux installation, project initialization, and installing a package list for the book’s release. These setup instructions depend on environment and release, so this note does not turn them into durable configuration rules. Go module mechanics are covered in [the modules and dependencies note](/en/notes/go/modules-dependencies-and-workspaces/). PDF pp.423–427 are an index that helps locate pages; they do not add a startup rule.

`os.LookupEnv` is checked against the [os package documentation](https://pkg.go.dev/os#LookupEnv); cleanup-error aggregation is checked against [errors.Join](https://pkg.go.dev/errors#Join) and the [Go 1.20 release notes](https://go.dev/doc/go1.20). Secret access and lifecycle guidance refers to the [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html). The code illustrates mechanisms and contracts; it has not been compiled or run.
