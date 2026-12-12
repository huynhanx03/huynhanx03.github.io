---
title: "Testing and Operating a Go gRPC Service"
category: "Network"
tags: ["grpc", "go", "testing", "deployment", "kubernetes", "shutdown"]
description: "Choose test boundaries for a Go gRPC service, deploy a repeatable artifact, track readiness, and give active RPCs time to finish during shutdown."
updated: 2026-11-28
translationKey: "network/grpc-go-testing-deployment-and-lifecycle"
draft: false
---

An application calls `CreateOrder` over gRPC. The business method may pass when called directly in a unit test, yet a real request can still fail because the server registered the wrong service, protobuf decoding differs from what the test assumed, an interceptor rejects the metadata, or a deployment sends traffic to a Pod that is not ready. During a version change, an open streaming RPC can also be interrupted.

Chapter 7 opens by comparing manual and automated checks. Manual testing often means starting dependent services and walking through the flow yourself, which takes time and slows feedback when code changes. Automated tests return results sooner, but each kind sees only part of the system. The useful question is which boundary a test must cross, not how to make one test prove everything.

We need several test layers because each one can see a different part of the system. A unit test checks business rules quickly. An RPC test goes through the generated client and server to check the protocol boundary. An integration test connects an adapter to a real database. An end-to-end test checks configuration and a flow across services. During deployment, readiness determines whether a Pod should receive new requests; graceful shutdown gives active requests a bounded opportunity to finish.

This note follows one path: test the Order service, put its image into a cluster, and replace a replica while an RPC is active. General ideas about [testing at the behavior-owning layer](/en/notes/go/testing-behavior-boundaries-and-top-down/) and [wiring dependencies at the composition root](/en/notes/go/service-usecases-transactions-and-repositories/) have their own notes; here we focus on the gRPC boundary and operations.

## A test proves only what it actually exercises

Suppose a test calls `orderServer.CreateOrder(ctx, request)` directly. It can check that the handler returns the expected status and response for the input. But a direct call skips protobuf serialization, the generated client, service registration, network transport, and the interceptor chain. If the authentication interceptor is misconfigured, this test still passes.

An end-to-end test has the opposite limitation: it only tells us whether the whole flow worked. The cause of a failure might be order logic, gRPC configuration, the database, DNS, the image, or the CI environment. No single test type is fast, isolates failures well, and proves the complete real deployment at once.

| Test layer | Main path | What can it help detect? | Cost and blind spot |
| --- | --- | --- | --- |
| Unit test | Use case/service with fakes for outside ports | Business branches, validation, state, and error handling | Does not prove the adapter, protobuf, or server configuration works. |
| RPC test | Generated client → gRPC server → adapter/handler | Serialization, status mapping, service registration, interceptors, and metadata | It may run in memory, so it does not check TCP, TLS, or inter-machine networking. |
| Integration test | Adapter and a real dependency, often a database | SQL, migrations, transactions, drivers, and adapter behavior against the real system | Startup is slower; data and resources must be isolated. |
| End-to-end test | Client through multiple services in one stack | Configuration, DNS, routing, credentials, and an integrated business flow | Slower and harder to diagnose; reserve it for important flows and risks. |

The “testing pyramid” describes a tendency: many small, focused checks and fewer whole-system checks above them. It does not prescribe one fixed percentage for every team. If a risk exists only at the protocol boundary, adding more unit tests for the same function does not replace an RPC test.

In this chapter, the **system under test** (SUT) is the software being checked; depending on the question, it can be a class, a module, or the whole application. A **test suite** groups related scenarios around an SUT. For `CreateOrder`, examples include a successful order, an invalid user, an invalid product, and a network failure. These cases check different outcomes of one behavior rather than counting functions in a file.

## Check business rules through the service, not generated code

For an order, a use case might validate the cart, call `PaymentPort`, and persist the order through `DBPort`. A unit test should protect observable behavior: which input is accepted, how dependency errors become results, and which side effects are allowed. Call order and whether an order was saved when payment fails must come from the real contract; they cannot be inferred from method names alone.

A fake is a small implementation controlled by the test. It can return “payment declined” or record the order ID passed to it. Use a fake when the outcome of the rule is what matters. A mock can help when call count or interaction order is itself part of the contract, but if the test requires every internal call to follow today’s exact sequence, a harmless refactor can break it.

If the test asks how a use case creates an order, the use case is the SUT; the repository and payment port are dependencies. The book describes four phases: prepare the SUT and its dependencies, invoke the operation, assert the result against the expected outcome, then clean up resources that were created. Its `Fibonacci(3) = 2` example needs no dependency setup or cleanup: call the pure function and compare the result. A database or container fixture is different because it can leak state into later runs. A test name should describe the scenario and observable outcome so that a failure points to the contract that broke.

We can write a fake when it only needs to hold simple state, or use a mock to control a dependency for each scenario. The book’s running example has `DBPort` and `PaymentPort`: a handwritten mock can embed `mock.Mock` from `testify`, have each method call `Called`, and let the test configure results with `On(...).Return(...)`. The happy path lets both `Save` and `Charge` succeed; separate cases make `Save` return a connection error or `Charge` report a payment failure. For many interfaces, the book introduces `mockery` to generate repetitive methods. Its `mockery --all --keeptree` command belongs to the tool version used in the example; current Mockery v3 scopes generation through a config file such as `.mockery.yml` (which `mockery init` can bootstrap), followed by `mockery`. Pin the version, name the packages/interfaces to generate, review generated files, and rerun the generator when an interface changes; do not edit generated files as if they were the source of truth. A generator saves boilerplate, but it does not decide which port is a good boundary or which scenario needs an assertion. Mocks can still lock tests to internal calls that are not part of the contract, so expect only interactions that matter. If a mock becomes more complex than the behavior under test, a small fake is usually easier to read.

Do not write tests just to confirm that a getter generated by `protoc` returns the field that was just assigned. That code belongs to the generator and has its own contract. In the book’s `PlaceOrder` flow, `db.Save(&order)` runs before `payment.Charge(&order)`. If `Save` fails, the use case returns that error immediately. If saving succeeds but `Charge` reports `insufficient balance`, the use case maps it to `INVALID_ARGUMENT`, the message `order creation failed`, and a `BadRequest.FieldViolation` detail whose field is `payment` and whose description carries the payment error; it returns an empty `Order`. Since `Save` already ran, this case does not prove that no order was written. The shown code does not establish a rollback or compensating action, so any stronger side-effect guarantee needs its own contract and test.

The book’s payment-failure test checks the status code, message, and field detail; its database-failure test checks the `connection error`. This is why `err != nil` alone is not enough: a caller may need to distinguish failure classes and the invalid field. At the same time, do not turn the example’s `Save`-then-`Charge` order into a rule for every system; it is behavior of that specific example and should be evaluated against the business contract.

## A unit test follows the SUT through four phases

“Unit” does not have to mean one small function. The SUT is the behavior we want to check: it may be a pure function, a use case, an adapter, or the whole application. Figure 7.2 groups multiple scenarios into a suite around the same SUT: a successful path and cases such as an invalid user, invalid product, or network failure. Each case needs a clear input, execution condition, and expected result.

An automated test usually has four phases:

1. **Setup:** create the SUT and prepare the dependencies it needs.
2. **Invoke:** perform the action under test.
3. **Verify:** compare the observed result with the expected contract.
4. **Teardown:** release resources created for the test.

A pure function such as the book’s Fibonacci example needs no database or fixture, so setup and teardown can be omitted. When a test creates a server, file, container, or connection, clean it up even when an assertion fails; in Go, `t.Cleanup` ties cleanup to the test lifecycle. A test name should describe its scenario and outcome, not only the method name.

~~~go
func TestFibonacci(t *testing.T) {
    got := Fibonacci(3)
    const want = 2
    if got != want {
        t.Fatalf("Fibonacci(3) = %d, want %d", got, want)
    }
}
~~~

The book also demonstrates `testify/assert`. With this library, the correct argument order is `assert.Equal(t, expected, actual)`. The listing passes `actual` before `expected`; the equality result is still the same, but failure diagnostics label the values in reverse. The Fibonacci example is only a testing illustration: this recursive implementation recomputes branches, so its running time grows exponentially, and the `n <= 1` branch returns negative inputs unchanged. A test at `n = 3` proves neither performance nor behavior over the full input domain.

## Mocks let us control dependencies; assertions must protect the contract

A mock is useful when a test must control a dependency’s result or verify an interaction that belongs to the contract. In the `PlaceOrder` example, `DBPort` and `PaymentPort` are interfaces, so a mock can replace each dependency; this is a use-case unit test, not a test of MySQL or a connection to the Payment service. To verify SQL, transactions, or communication between services, use an integration/E2E test at the corresponding boundary.

Testify mocks record calls through `Called` and return values configured with `On(...).Return(...)`. An unexpected call can make a mock panic. In the other direction, registering an expectation without checking whether it was called does not prove that the code actually used that dependency. Call `AssertExpectations` for required interactions and `AssertNotCalled` when a branch must stop before a later dependency:

~~~go
db.On("Save", mock.Anything).Return(dbErr)

_, err := app.PlaceOrder(order)
if !errors.Is(err, dbErr) {
    t.Fatalf("PlaceOrder() error = %v, want %v", err, dbErr)
}

db.AssertExpectations(t)
payment.AssertNotCalled(t, "Charge", mock.Anything)
~~~

When the database fails, the use case should return that persistence error and must not call Payment. A happy-path test should check the returned result and required interactions, instead of asserting only `err == nil`. Constrain call order only when it affects business behavior; otherwise, a mock can make a test fail after a harmless internal refactor.

In the book’s `PlaceOrder` listing, `Save` runs before `Charge`. If `Save` fails, the use case returns immediately. If `Charge` fails, the order may already have been written; mapping the error to `INVALID_ARGUMENT` does not roll back the row. A test should express the chosen policy: a database transaction, a pending state, deletion/compensation, or accepting an unpaid order. The example shows no rollback or compensating action, so we cannot conclude that the side effect was undone.

Two details in the listing need care. `status.FromError` returns an additional `ok` flag; for an ordinary `errors.New(...)`, it produces an `Unknown` status and `ok == false`. If only the message is used for a field detail, do not treat that converted status as a trustworthy gRPC code. `status.WithDetails` also returns a second error; production code should handle it instead of discarding it.

## An RPC test should use the generated client

We can run a gRPC server and client in the same process with `bufconn`. This listener creates an in-memory `net.Conn`, but the generated client still encodes the message, the server decodes it, interceptors run, and the status returns to the client. It tests the real RPC layer without opening a TCP port.

The following is an illustrative skeleton; package and method names must match the application’s `.proto`. The test should register the real gRPC adapter implementation and call it through the client generated from the same contract:

```go
listener := bufconn.Listen(1 << 20)
server := grpc.NewServer()
pb.RegisterOrderServiceServer(server, orderAdapter)

serveDone := make(chan error, 1)
go func() { serveDone <- server.Serve(listener) }()
t.Cleanup(func() {
    server.Stop()
    _ = listener.Close()
    <-serveDone
})

ctx, cancel := context.WithTimeout(context.Background(), time.Second)
defer cancel()
conn, err := grpc.NewClient(
    "passthrough:///bufnet",
    grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
        return listener.DialContext(ctx)
    }),
    grpc.WithTransportCredentials(insecure.NewCredentials()),
)
if err != nil {
    t.Fatal(err)
}
defer conn.Close()

client := pb.NewOrderServiceClient(conn)
got, err := client.CreateOrder(ctx, &pb.CreateOrderRequest{CustomerId: "c-17"})
```

After the call, check the response, status, and side effects promised by the contract. For example, if `CreateOrder` returns `INVALID_ARGUMENT` when `customer_id` is missing, assert that the client receives that code; do not only compare the error description string. A separate test can send fake metadata and confirm that the interceptor rejects it, then send valid credentials and confirm that the call proceeds.

If `protoc` generates a new server interface, handwritten code must implement it; the test should register the implementation with the generated `Register...Server` function. CI can regenerate code and check the diff to catch a mismatch between `.proto` files and generated source. This checks contract reproducibility; it does not replace an RPC behavior test.

`bufconn` is not a miniature TCP network. It does not test TLS handshakes, DNS, load balancers, NetworkPolicies, socket timeouts, or how a proxy handles HTTP/2. If those are risks that need coverage, add an integration test with a TCP listener or the relevant environment. We do not need to move every test to TCP: choose the smallest boundary that can observe the failure in question.

An RPC test does not necessarily need a real database either. The adapter can use the real service while the service receives a fake database port. One test can then check request decoding, interceptors, handler, service, and response encoding while keeping business data predictable.

For manual endpoint inspection, `grpcurl` can use server reflection to discover the service and message schema; if the server does not enable reflection, provide the `.proto` files or a descriptor set. Reflection is optional and is not enabled automatically on a gRPC server. The book’s example registers it only in the development environment. Before exposing it on a public endpoint, consider that clients can enumerate the services and methods being served. Manual inspection helps reveal what the server publishes, but it does not replace an RPC test with a generated client for checking the contract and behavior.

### A manual call connects a running service to its Protobuf contract

The book starts MySQL in a container, then runs the Order service with `DATA_SOURCE_URL`, `APPLICATION_PORT`, and `ENV`. This is a minimal local smoke test that provides a real endpoint to call; `docker run -p 3306:3306` publishes the database port to the host and uses a root account with a sample password, but the snippet defines neither a volume nor a database-readiness wait. Because it omits `-d`, Docker keeps the terminal attached to the container; run the service in another terminal or deliberately choose a background workflow. Do not reuse the sample password or configuration on a public environment.

The book suggests `go mod tidy` when dependency errors occur. That command synchronizes `go.mod` and `go.sum` with packages and tests in the module; it cannot repair every network, API, or compile error. Review its diff and see [the Go modules and dependencies note](/en/notes/go/modules-dependencies-and-workspaces/).

The book’s `grpcurl -d` call sends JSON to `Order/Create` on `localhost:3000`; the response contains `orderId`. JSON makes the request easier to read, while grpcurl still needs a schema from reflection or `.proto`/descriptor files to map JSON to Protobuf. The `-plaintext` flag deliberately disables TLS, so this example is appropriate only for a matching local/development server. A successful response checks the basic call path; it does not replace RPC tests for errors, statuses, interceptors, or business behavior.

### A public endpoint can call a dependency that exists only on the service network

In the final Chapter 5 run example, the book starts Payment with its own database on port `3001`, then starts Order on `3000` with `PAYMENT_SERVICE_URL=localhost:3001`. The client calls only `Order/Create`; Order calls Payment when the use case needs to charge. This is a local topology with two processes on one machine, not an address that can be copied into every deployment. When the processes run in separate containers, `localhost` points to the container itself; Order must use a service name or address resolvable on a network shared by both containers.

The book says Payment has no endpoint for end users while Order accepts outside requests. “Private endpoint” here describes routing; it does not authenticate the calling service, authorize access to an order, or encrypt the RPC. Combine the network boundary with TLS/mTLS and authorization from [the gRPC security note](/en/notes/network/grpc-security-and-interceptors/), and see [the channel and service discovery note](/en/notes/network/grpc-channels-resolution-and-load-balancing/) for where the target is wired at startup.

The listing saves Order as `PENDING` before calling Payment. If Payment returns an error, the example returns it through the RPC but shows no rollback or compensating action for the row already saved. This is a case to test through the service contract; see [Saga, compensation, and business invariants](/en/notes/system-design/sagas-compensation-and-business-invariants/) when designing the next state. `ENV=development`, MySQL with sample credentials, and plaintext are suitable only for a local exercise; do not use them as public deployment configuration.


## Old and new versions must coexist during a rollout

A rolling update usually leaves old and new replicas serving at the same time for a while. Clients also do not upgrade together: a new client may call an old server, and an old client may call a new server. We therefore need to consider both directions, not just a client and server built together.

| Client | Server | Question to check |
| --- | --- | --- |
| Old | New | Does the new server still understand the old request? Does the old client ignore a new response field? |
| New | Old | How does the old server handle the new field under protobuf rules? Does the new client handle a missing field or default value? |

These tests must use contract artifacts generated from two schema versions. If both sides are generated from the same newest file, the test does not model a mixed-version rollout. When the schema changes, build a version matrix for the pairs that can actually occur in production. Field numbers, presence, and removed-field rules are explained in the [Protobuf schema and evolution note](/en/notes/network/grpc-protobuf-schema-and-evolution/); here the goal is to verify the real upgrade path.

For example, a new version adds `delivery_note`. The new server must handle a request from an old client that does not send this field. A new client calling an old server must define what a response without the note means. If the business requires a note, a default value should not silently make an old request valid; the rollout needs a transition rule or a separate rollout step.

## Integration tests need real dependencies and isolated data

A unit test cannot tell whether SQL runs on the real engine or whether a migration created the right constraint. An integration test starts a real database, applies migrations, calls the adapter or repository, and checks the result across that boundary. Tools such as Testcontainers can create a dependency for a test and clean it up afterward.

A test suite needs clear ownership of its container, connection pool, schema, and data. The book demonstrates an `OrderDatabaseTestSuite`: `SetupSuite` starts MySQL with Testcontainers, uses a SQL wait such as `SELECT 1` to confirm that the database accepts queries, and passes the endpoint to the adapter; tests call `Save` and `Get`, then check the retrieved order, such as its `CustomerID`. This proves that the adapter works with the real database engine, not just a mock. The example pins `mysql:8.0.30`; that is the example’s version, not a current recommendation. It also uses the MySQL `root` account for the test container and notes that a real environment should use a less privileged user. If tests share one database within the suite, isolate their rows or clean them up; parallel tests sharing mutable state can become order-dependent. Use deadlines and a concrete wait strategy instead of a fixed sleep.

Testify suites have hooks around each test and around the suite as a whole. In the current API, `SetupSuite`/`TearDownSuite` run once around the suite, while `SetupTest`/`TearDownTest` run around each test. The book’s description of per-test hook names is inconsistent, so use the API of the Testify version installed. A shared container can be created once per suite, while rows or fixtures still need per-test cleanup.

The book’s lifecycle list uses names such as `TestSetupTest` and `TestTearDownSuite`; Testify does not recognize those as hooks. Its current names are `SetupTest`, `TearDownTest`, `SetupSuite`, and `TearDownSuite`. Read figure 7.5 as the idea of “once for the suite, once around each test,” not as a list of API names to copy. Testify suites do not support parallel tests; if you need `t.Parallel`, choose another test structure or confirm the installed library’s limits explicitly.

The `Test_Should_Get_Order` listing also ignores errors while creating the adapter, saving the order, and reading it back; it checks only `CustomerID`. If the save fails, the test continues without valid data. If the query fails, the result may not be a valid order. A reliable version must stop when setup or an operation fails, then compare the fields that belong to the round-trip contract. Because the tests share one database in the suite, each case must delete the data it creates or use an isolated schema/database so results do not depend on test order.

The current Testcontainers for Go MySQL module provides `mysql.Run`, a connection string, and a container termination function. This shortened example keeps the container within the test’s lifetime; real code needs the imports, SQL driver, and configuration for the pinned versions:

~~~go
container, err := mysql.Run(ctx, "mysql:8.0.36",
	mysql.WithDatabase("orders_test"),
	mysql.WithUsername("test"),
	mysql.WithPassword(testPassword),
)
if err != nil {
	t.Fatal(err)
}
t.Cleanup(func() {
	if err := testcontainers.TerminateContainer(container); err != nil {
		t.Errorf("terminate MySQL: %v", err)
	}
})
dsn, err := container.ConnectionString(ctx)
if err != nil {
	t.Fatal(err)
}
~~~

`mysql.Run` returns after the container passes the module’s readiness strategy; a query such as `SELECT 1` is one concrete check when configuring SQL wait yourself. After creating a pool, close it before removing the container. `t.Cleanup` releases the fixture even when a test exits early with `t.Fatal`; do not call `log.Fatal` from setup because it exits the process instead of reporting through the test runner. Give the test account only the permissions it needs, and keep its password inside the disposable test environment.

If a whole suite shares one database, applying migrations once may save time, but each test still has to clean up its rows. `t.Cleanup` is useful for closing resources at the end of the test lifetime. Do not share mutable global state between package tests just to save a few seconds: a test that fails halfway through can leave data for the next one.

Containers are not necessary for every test. Business-rule tests should use fakes. Adapter tests need a real database. If the goal is only to check an HTTP or gRPC entry point, a locally started server may be faster and easier to control. Classify tests by the dependency they need to verify, then separate the fast group from the Docker-backed group in CI.

## An end-to-end test checks that the stack is wired correctly

An order stack might include a test client, Order service, Payment service, and database. An end-to-end test starts the services, calls gRPC from outside the system boundary, then checks that an order was created or declined for the scenario. It can catch a wrong service name, missing environment variable, certificate mismatch, or startup ordering that leaves the app unready.

`docker compose` describes services, networks, ports, volumes, and startup configuration. But “the container is running” does not mean “the service is ready to process RPCs.” Short-form `depends_on` orders service startup; to wait for a dependency’s health check, use long-form `depends_on` with `condition: service_healthy` and a matching health check. That condition proves the configured check passed, not that the complete RPC flow works. The test should set an overall deadline and capture logs if setup fails. If the test times out at `CreateOrder`, we need to know which container never became healthy, not only see one generic timeout.

Chapter 7 moves from database and Payment/Order service checks to the whole stack. Its E2E example uses a separate Go module, with `docker-compose.yml` and `init.sql` under `e2e/resources/`; the SQL initializes two databases, `orders` and `payments`. Compose assembles MySQL, Payment, and Order with `build`, `environment`, `depends_on`, health checks, ports, and volumes. Testcontainers starts the stack in `SetupSuite`; a generated gRPC client calls Order’s `Create` and `Get` methods and compares the user/customer and product fields, such as ID, quantity, and unit price. `TearDownSuite` runs `docker compose down` after the suite to release resources, including after a test failure. The book’s command for only the E2E suite is `go test -run "^TestCreateOrderTestSuite$"` from the `e2e` module. The layers answer different questions: can the adapter save and read through MySQL, does the service handle Payment correctly, and does the Order→Payment→database path work end to end? The book’s Testcontainers methods and Compose configuration are version-specific; check current documentation before copying them. Avoid `log.Fatal` in test setup because it exits the process instead of reporting through the test runner; fixtures should report the error and clean up any partially started stack.

One correction to the book’s Compose explanation is the meaning of `version` and `depends_on`. Current Compose has merged the 2.x and 3.x formats into the Compose Specification; the top-level `version` field is obsolete metadata and no longer selects a schema. The current command is `docker compose`. Short-form `depends_on` orders service creation/startup but does not wait for an application inside a dependency to accept connections. To wait for a health check, use long-form `depends_on` with `condition: service_healthy`; Compose then waits for that check to pass, which still does not prove that Payment or Order can complete a business RPC.

Keep `ports` separate from internal service addresses: published ports let a test client on the host connect, while containers on the same Compose network use a service name and the container port, such as `mysql:3306`. Do not publish the database or Payment service only so Order can reach them. The MySQL `healthcheck` must use the matching credentials; in the book’s listing, `-ps3cr3t` joins the `-p` option with the password `s3cr3t`, so it is not a different password. The mounted `init.sql` creates two databases for the test container; it is not a complete migration for every schema, and repeatable initialization assumes fresh test data.

The Order listing on page 137 sets `PAYMENT_SERVICE_URL` to `localhost:8081`. That address is wrong when Order runs in its own container: `localhost` points back to the Order container. On the shared Compose network, Order should call `payment:8081` if the service is named `payment` and listens on port `8081`. A test client running on the host still calls Order through `localhost:8080`, using the `8080:8080` port mapping. The two addresses differ because they are on opposite sides of the container boundary.

The `e2e` module has its own `go.mod`, so run Go commands from that module or from a workspace that includes it; `go test ./...` from the root module does not automatically traverse a nested module. Keep the E2E stack for a few flows that need real wiring. When it fails, retain each service’s logs and distinguish setup, readiness, RPC, and assertion failures so we can tell what the test actually proved.

The test example also needs safeguards before it is used as-is. `c.Nil(errCreate)` records an assertion but does not stop the test; if the RPC fails, the code still reads `createOrderResponse.OrderId` and may panic. Stop the test case on an error, check the response before using it, and give each RPC a deadline instead of using an unbounded `context.Background()`. Creating a `ClientConn` does not prove that Order is ready to accept a request; an RPC with a deadline checks the actual path. The example uses `insecure.NewCredentials()` for a local test environment, not as a TLS configuration for production.

The UUID in the Compose project name reduces collisions between container and network names, but it does not replace data isolation between test cases. The suite should remove the stack after the tests and handle a partially started stack. Do not call `log.Fatalf` from setup or teardown: it exits the process, bypasses normal test-runner reporting, and can skip cleanup. Report errors through the test runner, retain container logs, and remove every resource that was created.

The book uses `testcontainers.LocalDockerCompose`. When rechecked on 2026-11-28, Testcontainers for Go documentation still marked this API deprecated and named `ComposeStack` as its replacement; the current Compose module documentation required Go 1.26. Choose an API that matches the project’s Go version and pin the library version instead of copying the listing unchanged.

Reserve end-to-end tests for a few important flows and integrations that smaller tests cannot model reliably. If every field is checked only through the whole stack, feedback gets slow and the cause of a failure becomes vague. If there are only unit tests, Compose configuration, networking, or service discovery can break while CI remains green.

## Coverage is a signal about where code ran

Go’s built-in coverage reports the proportion of **statements** that ran. It does not prove that assertions catch bugs, that a test crossed an important boundary, or that the real contract was checked. A handler test can raise its coverage while still skipping serialization and interceptors.

Start with these commands to see package coverage and open the saved profile in a browser:

```sh
go test -cover ./...
go test ./... -coverprofile=coverage.out
go tool cover -func=coverage.out
go tool cover -html=coverage.out
```

`-cover` reports statement coverage; a profile helps identify packages or code that did not run. The book illustrates feeding test and coverage results into CI so a pull request can be checked; a configured threshold may fail a check when coverage drops, but the percentage alone does not tell us whether assertions are useful. Do not turn a number from a book example into a universal target for every service.

Go 1.20 and later can also build an application binary with `go build -cover` to collect coverage from an integration scenario that runs the real process. A test harness sets `GOCOVERDIR`, starts the binary, sends the requests it needs to measure, and lets the process exit normally; `go tool covdata` reads or merges the resulting data. By default, packages in the main module are included; use `-coverpkg` to add dependencies. This extends observation from individual package tests to a path through multiple packages, but it still counts only statements that ran. If a process is killed abruptly or ends in an unrecovered panic, that run’s profile may not be written completely.

CI can run unit tests on every change, integration tests when dependencies are available, and E2E tests for critical flows or before a rollout. Caching and parallel execution help only when fixtures are independent. If a test requires a database or Compose, identify that group and retain startup logs so an environment failure is not mistaken for a business-logic failure.

The book’s CI example checks test coverage, static analysis, and vulnerability analysis for a pull request and blocks merging when a check fails. After merge, it builds a Docker image whose version can be derived from a Git tag. This is one pipeline example, not a required layout for every repository; the important property is that a failing required check prevents an artifact from advancing as if it were verified.

## From a Dockerfile to a runnable image

A Docker image packages a binary and the runtime files it needs. A multi-stage build separates compilation from the runtime image: the builder has the compiler and build dependencies; the final stage keeps the binary, CA certificates, or other runtime data it needs. This can make an image smaller, but does not by itself guarantee that the binary matches the target architecture, runs as a safe user, or has the certificates it needs.

The Payment and Order Dockerfiles on page 136 illustrate the same structure: build a Linux binary in a Go stage, then copy only that binary into a `scratch` image. This demonstrates the build/runtime boundary; it does not guarantee that `scratch` is sufficient for every application. The image has no shell, CA bundle, or timezone database; a service that calls dependencies over TLS, reads time zones, or needs other runtime files must include them. The Go 1.18 tag and build flags in the book are publication-time details, so check the current toolchain and dependencies before using them.

In a local build, source files copied from the host must be inside the build context. In `docker build -t order:1.0.0 .`, the final `.` selects the current directory as the context; it is not part of the image name. The book prints `docker build -t order.`—that command is missing a space and a context argument. If the Dockerfile and Go module are both under the `order` directory, you can build from there:

```sh
cd order
docker build -t order:1.0.0 .
```

`COPY . .` can see only files in the context, so it cannot copy a `go.mod` located outside the directory sent to the builder. For a monorepo whose module is at the repository root, choose an appropriate context, select the Dockerfile with `-f`, and adjust the `COPY` paths. `.dockerignore` excludes files such as `node_modules`, `.git`, local configuration, or data that the build does not need. Do not put credentials in the image or in build arguments.

Pushing an image by digest, or using a tag that the registry enforces as immutable, helps a rollout reproduce the artifact that was tested. An ordinary tag can be overwritten; a digest identifies specific content. Client-side TLS and certificates must be configured at the correct trust boundary; see the [gRPC security note](/en/notes/network/grpc-security-and-interceptors/).

## Kubernetes reconciles a manifest toward a running state

Kubernetes does not run a Dockerfile directly. We declare an object through the API; the object names a resource kind and the state we want. A typical manifest has four foundational fields: `apiVersion`, `kind`, `metadata`, and `spec`. The book omits `metadata` from its list of three required fields and describes `spec` as holding metadata. The distinction is: `metadata` identifies the object, while `spec` describes what we want the system to maintain. The observed state usually appears under `status`, which Kubernetes updates.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: order
  labels:
    app: order
spec:
  containers:
    - name: order
      image: registry.example/order:1.0.0
      env:
        - name: PAYMENT_SERVICE_URL
          value: "payment:8081"
      resources:
        requests:
          cpu: "250m"
          memory: "256Mi"
        limits:
          cpu: "500m"
          memory: "512Mi"
```

When we run `kubectl apply -f order.yaml`, kubectl sends the object to the API server. The API server authenticates and validates the request, then stores desired state in the control plane’s data store, usually etcd. The scheduler selects a node for an unassigned Pod; controllers watch the objects they own and create or adjust the resources needed. On the node assigned the Pod, kubelet uses the Container Runtime Interface (CRI) to ask a compatible runtime—such as containerd or CRI-O—to pull the image and start the sandbox and containers. Kubelet keeps reconciling the Pod spec with the running state and reports observed status back to the API server.

These are cooperating control loops, not one synchronous command that waits for every component to finish. A successful `kubectl apply` therefore means only that the API accepted the object; it does not prove the Pod was scheduled, the image could be pulled, or the application is ready. Kubernetes 1.24 and later also no longer include `dockershim`; Docker can still build images, but cluster nodes need a runtime that communicates with kubelet through CRI.

When a Pod does not run, inspect each boundary instead of relying only on the result of `apply`:

```sh
kubectl get pods,services
kubectl describe pod order
kubectl logs order
kubectl get events --sort-by=.metadata.creationTimestamp
```

`Pending` usually leads us to inspect scheduling and resource requests; `ImagePullBackOff` points toward the image name, registry, or pull secret; `CrashLoopBackOff` calls for logs and the previous start. These states are diagnostic clues, not automatic explanations.

## A Pod is where containers run together

A Pod is Kubernetes’ smallest scheduling and deployment unit. It can contain one or more containers that need to be placed together; they share a network namespace and IP address, can call one another over `localhost`, and can mount the same volume. Do not treat each container in a Pod as an independent replica. A Pod has its own lifecycle and may be replaced by a new Pod with a different IP, so other applications should not keep a Pod IP as a long-lived address.

In the manifest above, `requests` and `limits` answer different questions. The scheduler uses a request to choose a node with enough budget; a request is not an absolute cap on actual usage. The runtime enforces a limit: CPU may be throttled when it reaches the limit, while exceeding a memory limit can cause the operating system to terminate the container with a state such as `OOMKilled`. A workload with no declared budget can be scheduled using overly optimistic information and compete for resources with other workloads.

A Pod gives us one running unit. Higher-level resources take responsibility for keeping a replica count and replacing Pods when needed. When checking an application, distinguish “the container process is running” from “the expected number of Pods exists” and “the Pod is eligible to receive traffic.”

## A Deployment keeps replicas and coordinates versions

A Deployment is the resource we usually change to release an application version. The Deployment controller watches the desired state in `spec`, creates a ReplicaSet to keep the requested number of Pods, and adjusts ReplicaSets when the Pod template changes. A ReplicaSet maintains the Pod count; the Deployment manages history and transitions between templates. We declare a Deployment instead of creating Pods individually or controlling ReplicaSets ourselves.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payment
  labels:
    app: payment
spec:
  replicas: 2
  selector:
    matchLabels:
      app: payment
  template:
    metadata:
      labels:
        app: payment
    spec:
      containers:
        - name: payment
          image: registry.example/payment:1.0.2
          env:
            - name: APPLICATION_PORT
              value: "8081"
            - name: DATA_SOURCE_URL
              valueFrom:
                secretKeyRef:
                  name: payment-db
                  key: dsn
```

`replicas: 2` is the desired state, not a promise that two Pods are always healthy. The `spec.selector` must match the labels in `spec.template.metadata.labels`; otherwise, the API rejects the manifest. In `apps/v1`, a Deployment's selector cannot be changed after creation, so choose stable labels up front. Avoid overlapping selectors between controllers, because they can both believe they manage the same Pod.

When the template image changes, the Deployment creates a new ReplicaSet, then increases the new version and decreases the old one according to the rollout strategy. Both versions may coexist during the transition; the rollout section below explains how the Pod counts change and when a transition is considered complete. Watch progress with `kubectl rollout status deployment/payment`. If the new version fails, `kubectl rollout undo deployment/payment` restores the previous template while its history is retained.

A rollback restores only the workload template. It does not undo a database migration, written data, external changes, or side effects produced by the new version. A rollout therefore needs backward-compatible protocol and data changes. The book's example places `root:changeit` directly in the DSN environment variable; that is sample login data, not something to copy into a production manifest. Use a Secret or an appropriate secret manager, and keep in mind that a Secret still needs access controls and storage encryption.

## A Service keeps a stable address for a group of Pods

A Pod can get a different IP after it is replaced. A ClusterIP Service—the usual default—provides a stable address for a group of backends; its selector matches Pod labels, while EndpointSlices record current endpoints and readiness for the data plane to choose from. Headless Services and `ExternalName` have different address behavior. For example, a Service named `payment` can select Pods labeled `app: payment` and let Order call `payment:8081` in the same namespace. `localhost:8081` inside the Order Pod instead points back to Order itself, not Payment.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: payment
spec:
  selector:
    app: payment
  ports:
    - name: grpc
      port: 8081
      targetPort: 8081
```

Usually, kube-proxy watches Services and EndpointSlices and configures forwarding rules on nodes. Some network plugins replace kube-proxy with their own data plane. Either way, kube-proxy is not the default component at the Internet edge that receives every request; it implements service proxying inside the cluster network. If the selector is wrong, the Service may exist while having no matching backend endpoints.

Services keep a stable name and destination as Pods are replaced. Four common types differ in where clients can reach them:

| Type | Entry point | Use when |
| --- | --- | --- |
| `ClusterIP` | An address inside the cluster; the default | Workloads inside the cluster call the Service |
| `NodePort` | A static port on each node, forwarded to the same backend group | A node-level entry point is needed or a simple environment is being assembled; node IPs and firewalls must be managed |
| `LoadBalancer` | An external load balancer supplied by a cloud provider or controller | The Service needs a direct external address and the cluster has a matching integration |
| `ExternalName` | DNS returns a CNAME for another hostname | Only a DNS alias is needed; this type does not proxy to Pods |

`port` is the Service port; `targetPort` is the application port in the Pod. For example, `port: 80` and `targetPort: 8081` let clients call port 80 while the container listens on 8081. For gRPC, a Service mainly forwards TCP connections to backends; it does not understand RPC methods, encrypt TLS, or issue certificates. NodePort is allocated from 30000–32767 by default, though a cluster can configure a different range. A LoadBalancer Service does not mean Kubernetes always supplies a physical load balancer: provisioning is asynchronous and requires provider/controller support; the assigned address is published in `status.loadBalancer`.

An Ingress controller or Gateway may group many routes behind one entry point, as Figure 8.8 illustrates, but the number of load balancers and the topology depend on the controller, cloud, and configuration. Do not assume every `LoadBalancer` Service always needs its own device or that every Ingress definitely shares one.

If a Service exists but a client still cannot connect, check the Service name/address, selector and EndpointSlice, `port`–`targetPort`, and then the Gateway/Ingress controller and TLS. Walking each hop shows whether traffic was lost before or after it reached a Pod.

## Ingress defines rules; a controller implements routing

An Ingress resource describes hosts, paths, and backends for HTTP(S) traffic; a controller watches those resources and configures a proxy or load balancer. Without an Ingress controller, an Ingress object just sits in the API and creates no traffic path. Kubernetes keeps the Ingress API stable but has frozen new feature development and recommends Gateway API for new needs.

The book's manifest uses the `kubernetes.io/ingress.class: nginx` annotation, the `nginx.ingress.kubernetes.io/backend-protocol: GRPC` annotation, HTTPS redirection, and an example path. The `kubernetes.io/ingress.class` annotation has been deprecated since Kubernetes 1.18; new manifests should reference an `IngressClass` through `spec.ingressClassName`. The backend-protocol annotation belongs to the NGINX controller; it is not a standard field every controller must understand. The Helm commands and proxy configuration in the book are also tied to a particular implementation version. Gateway API has `GRPCRoute` for declaring routes by gRPC service or method and requires an implementation that supports direct HTTP/2, but a Gateway implementation still has to be installed. The chart in the book installs the community `kubernetes/ingress-nginx` project; that specific controller project was retired on March 24, 2026. Other NGINX products are separate projects. Keep the model “client → entry point → rule → Service,” then choose a supported controller for the environment in use.

## Keep configuration and certificates at the right boundary

ConfigMaps are for non-secret configuration. Kubernetes Secrets separate sensitive data from ordinary configuration, but values in the `data` field are Base64-encoded, not encrypted; `stringData` accepts plain strings that Kubernetes converts when storing the object. Secrets are not encrypted in etcd by default. Configure encryption at rest, limit which RBAC principals and workloads can read or mount a Secret, and avoid writing its value to logs. Creating a Secret object does not itself provide confidentiality.

cert-manager is installed as a system in the cluster, with CRDs that let Kubernetes recognize resources such as `Certificate`, `Issuer`, and `ClusterIssuer`, plus controllers and a webhook that operate their lifecycle. Install it once using a version and method supported by the official documentation; the book pins cert-manager v1.10.0, so its commands are not current-version instructions. Keep CRD and controller versions coordinated during upgrades. If a CRD is deleted, Kubernetes also deletes objects of that CRD, including declared Certificates.

An `Issuer` is scoped to one namespace; a `ClusterIssuer` is cluster-scoped and can be referenced from multiple namespaces. Both describe a source or signing mechanism; neither is an application certificate. A `Certificate` declares the target Secret name, hostname/SANs, and issuer reference. The controller creates a signing request, writes the certificate and private key to a Secret, then tracks expiry for renewal. Attaching a Certificate to an Ingress or Gateway is a provisioning and renewal workflow, not the TLS protocol itself.

Page 159 uses `selfSigned: {}` to create a `ClusterIssuer`. This is suitable for local experiments or bootstrapping a private CA; a self-signed certificate is not automatically trusted by clients. If the client does not already have the certificate or its CA in a trust store, TLS verification still fails. A public service needs an appropriate issuer and a trustworthy way to distribute the trust chain; disabling certificate verification does not solve missing trust. Clients must still verify the hostname, SAN, and trust chain; the handshake and verification are covered in the [gRPC security note](/en/notes/network/grpc-security-and-interceptors/).

### Where Ingress uses the certificate, and how the client trusts it

On p.160, the book attaches an issuer to the Ingress with an annotation and lists a hostname under `spec.tls`. With current cert-manager, `ingress-shim` also needs `spec.tls[].secretName`: from the annotation and TLS host, it creates a `Certificate` in the same namespace and stores the certificate and private key in that Secret. If you create a `Certificate` directly, make sure its `secretName` matches the Secret referenced by the Ingress.

This is the relevant configuration excerpt, not a complete manifest:

```yaml
metadata:
  annotations:
    cert-manager.io/cluster-issuer: public-issuer
spec:
  ingressClassName: public-controller
  tls:
    - hosts: [orders.example.com]
      secretName: orders-edge-tls
```

The hostname in TLS must match the host the client calls and a SAN on the certificate. An Ingress controller commonly terminates TLS at the entry point; traffic from there to the Service or Pod may be plaintext unless we configure TLS or mTLS for that internal hop too. Therefore, “the client uses TLS for gRPC” does not prove the entire route is encrypted.

The book's local example maps `ingress.local` to `127.0.0.1` in `/etc/hosts`, starts `minikube tunnel`, then installs the certificate into a trust store so the client can validate the self-signed certificate. Do this only in development, and trust only the certificate or CA you just created. With `grpcurl`, load `.proto` files using `-import-path` and `-proto` when the server does not expose reflection; a normal Go application uses generated clients and descriptors compiled into the binary, so it does not need `.proto` files at runtime. Both approaches still need to verify the hostname and trust chain.

cert-manager can connect to public CAs such as Let's Encrypt or PKI systems such as Vault; Cloudflare integration also depends on the issuer, DNS challenge, and where TLS terminates. External Secrets Operator reads secrets from an external store and syncs them into Kubernetes Secrets. This can centralize secret lifecycle management, but the workload and cluster still have a Kubernetes Secret to protect with least-privilege access and encryption at rest.

## A rollout is when two versions meet

A Deployment uses RollingUpdate by default: when the Pod template changes, the Deployment creates a new ReplicaSet, gradually adds new Pods, and scales down the old ReplicaSet. Both versions may serve requests during the transition. `maxSurge` limits how many Pods can be created above the desired replica count; `maxUnavailable` limits how many Pods may be unavailable. The current default for each is 25%; percentages are rounded in different directions to respect the budget. With two replicas, the defaults allow one extra Pod and no loss of an available replica. Readiness determines whether a new Pod counts as available; `kubectl rollout status` tracks progress, while `rollout undo` only restores a saved Pod template.

In Figure 8.9, the Service gradually moves from old endpoints to the new Pod set. If a new Pod never becomes ready, the rollout may remain incomplete instead of proving that the application is correct. A Deployment can also use the `Recreate` strategy, stopping old Pods before creating new ones and usually causing an interruption; RollingUpdate avoids replacing everything at once but does not guarantee zero downtime by itself.

The hard part is that two versions usually coexist for a while. An old client may call a new server, or a new client may reach an old server; new code may read data written by old code and vice versa. RPC and database schemas therefore need the necessary two-way compatibility during the rollout window. For a database, this often means expanding before contracting: add a field or table that old code can ignore, deploy code that can safely handle both forms, move data or traffic, and remove the old structure only after no version depends on it. Rolling back an image cannot restore data that a destructive migration already removed.

Blue-green keeps two environments: one is receiving traffic while the new version is prepared and checked on the other side. Once it meets the release conditions, a Gateway, load balancer, or DNS changes the route to the new version; the old one can be kept briefly for a quick switch back. Figure 8.10 shows two Ingress/load-balancer paths and a route change, though the cutover mechanism depends on the infrastructure. A DNS change is not necessarily immediate because resolvers may cache it; keeping the old environment does not restore database state that has already changed. The trade-off is that preparing the release can require close to twice the resources for the duplicated part of the system.

A canary lets some traffic reach the new version first, measures errors, latency, and real behavior, and then increases that share. Figure 8.11 shows two Deployments selected by one Service selector; this puts endpoints from both versions into one group, but a Service alone does not declare a weighted canary percentage. More replicas can only approximate a connection share under some conditions; they do not guarantee a precise percentage of requests. With gRPC, one long-lived HTTP/2 connection can carry many RPCs to the same Pod, so splitting connections does not mean evenly splitting individual RPCs or users. For a weighted split, use a routing layer that supports it, such as Gateway API `GRPCRoute` with `backendRefs.weight`, and a controller that implements that feature. A canary also needs version-specific metrics, meaningful user cohorts, and clear stop/increase criteria; otherwise, the new version is in production without controlled exposure.

No strategy makes a breaking migration safe by itself. A change may need several steps: add the new structure while keeping the old path, deploy code that understands both forms, move traffic or data, then remove the old structure after no client depends on it. Deployment and schema changes must be designed together.

GitOps describes the desired state in Git, then lets a controller fetch a configured revision, compare it with the cluster, and reconcile the difference. Argo CD can report `OutOfSync` and sync manually or automatically; Flux uses source and reconciliation resources to apply configuration. A push leads to deployment only when the controller tracks that branch, tag, or commit and its sync policy allows it. Depending on configuration, a direct cluster change may only be reported as drift or may be automatically corrected; deleting resources absent from Git also requires pruning to be enabled. GitOps creates a reviewable and traceable change path, but does not prove that the manifest is correct, the image is safe, or the workload is ready.

A common pipeline has two connected steps: CI checks, builds, and pushes an immutable image; then a reviewed change updates its tag or digest in the configuration repository, and the GitOps controller applies that desired state. Keeping application source and deployment configuration in separate repositories is optional, but the image and deployed configuration need identifiable versions. With GitOps, rollback usually means reverting or selecting a configuration revision for the controller to reconcile; a manual cluster edit may be overwritten.

This section covers Ingress certificates and client trust, RollingUpdate, blue-green, canary, GitOps, and External Secrets on pp.160–166. These pages do not explain probes, gRPC health checking, or graceful draining; those sections in this note come from separate Kubernetes/gRPC documentation and are not credited to R160. Page 167 is blank; p.168 opens Part 3 and is used only as the boundary for the next reading block.

## Startup, liveness, and readiness answer different questions

A startup probe asks whether the application has finished starting. A liveness probe asks whether the process is making progress or is stuck badly enough to need a restart. A readiness probe asks whether the Pod can accept new traffic right now. Using one endpoint for every question can cause an outage: a temporarily slow dependency may make liveness restart every Pod, shifting more load to the replicas that remain.

gRPC has a standard health service with `Check` for one-time queries and `Watch` for status updates. The application is responsible for changing `SERVING` or `NOT_SERVING`; the library does not know which dependencies are required. If client-side health checking is enabled and the load-balancing policy supports it, a client can avoid a backend that is not serving. Kubernetes readiness is a separate signal used to remove a Pod from Service traffic. Each side must be configured; gRPC `NOT_SERVING` does not automatically mean the EndpointSlice has changed, and a Kubernetes probe does not replace a client-side health watch.

Choose readiness to reflect the service contract. If the service cannot accept orders when its primary database is unavailable, readiness may reflect that. If an optional secondary service fails but the service can still handle other requests, marking the whole Pod unready may remove too much capacity. Liveness should detect a process state that will not recover on its own; do not use it to restart the service for every brief downstream error.

## A server needs a shutdown deadline

When a Pod is deleted, Kubernetes starts a grace period. A `preStop` hook, if present, consumes part of that same window; the runtime then sends a stop signal, usually `SIGTERM`, to the main process. The EndpointSlice marks the endpoint as terminating; it is not removed immediately, but `ready=false` means load balancers do not use it for regular traffic. The `serving` condition can describe whether the endpoint is still serving during a drain; it does not close existing connections, and a proxy must handle that signal according to its implementation. Endpoint updates and process signaling happen in different components. Do not rely on a fixed `sleep` to guess that every client has stopped calling.

One possible application sequence is:

1. Receive the shutdown signal and stop accepting new work at the application’s ingress points.
2. Set the gRPC health service to `NOT_SERVING` so clients using `Watch` can remove the backend from their choices.
3. Call `GracefulStop` so gRPC stops accepting new RPCs and waits for active RPCs to finish.
4. If the time budget expires, call `Stop` to close remaining connections; continue cleaning up application-owned goroutines and dependencies.

In gRPC-Go, `GracefulStop` waits for active RPCs and does not take a context deadline. If the server has a long-lived stream that never ends, the call can wait forever. Set an external timer that calls `Stop` after a bounded drain period. `Stop` closes connections and fails active RPCs; a client should retry only when the operation is safe to repeat or has a suitable cursor/idempotency mechanism.

The application’s budget must be smaller than the Pod’s remaining grace period. For example, if the Pod has 30 seconds total and `preStop` uses 5 seconds, the process does not still have 30 seconds for `GracefulStop`; time for final cleanup must also fit. These numbers illustrate the arithmetic, not a general configuration. Choose the deadline from valid RPC duration, rollout timing, and endpoint update latency. Once it expires, a controlled exit is preferable to holding the Pod indefinitely.

Long-lived streams need their own contract. The server can limit stream lifetime, notify the client that it is stopping, save a checkpoint, and let the client open a new stream from its last confirmed offset. If a stream transfers money or creates an order without an idempotency key, reconnecting and resending a message can duplicate the side effect. Graceful shutdown offers a chance to finish; it does not guarantee that a stream can outlive the platform deadline.

## Follow one rollout with an open stream

Suppose the Order service runs three `v1` Pods. A client holds a server stream for `ord-742`; it has been open for 18 seconds. The Deployment creates a `v2` Pod, waits for readiness to succeed, and then begins terminating one `v1` Pod.

The `v1` Pod receives `SIGTERM`. The application sets gRPC health to `NOT_SERVING`; clients with a health watch stop selecting it for new RPCs. Kubernetes marks the endpoint as terminating and not ready for normal traffic. The server begins graceful stop: the open stream remains active, while the stopping server does not accept new RPCs. Other calls may go to the remaining Pods, depending on the client channel and proxy.

Now change one condition: the stream is expected to last 25 seconds, but the drain budget is only 20 seconds. After 20 seconds, a timer calls `Stop`; the stream is interrupted before the server sends a normal completion. The client receives an error instead of a final response. If the protocol has confirmed sequence numbers, the client can open a new stream from the next sequence; without them, the client cannot know for sure whether the last message was processed. That behavior belongs in the stream contract, not in an assumption that Kubernetes will restore the message.

This scenario needs two different groups of checks: an RPC test for status, interceptor, and serialization; and a shutdown test that keeps an RPC open while draining begins so we can observe which RPCs are accepted and how the existing call ends. A test that only calls the handler will not detect a missing shutdown signal or a server that keeps accepting new clients.

## Check yourself: is a direct handler call enough?

No. It tests the method implementation, but it does not go through the generated client, protobuf serialization, service registration, transport status, or interceptors. Use unit tests for service rules, RPC tests for the gRPC contract, and integration/end-to-end tests when the risk is in the database, networking, configuration, or interaction among services.

If a new client can meet an old server during rollout, create a test pair using two different schema artifacts. If a stream may last longer than the grace period, decide from which state the client can resume. Those questions tell us which boundary the test must cross and which condition is still missing.

## Book source and scope

Chapter 4 of *gRPC Microservices in Go*, physical PDF pp.64–81, and the two-service run path in Chapter 5, pp.90–91 and 97, have been read and used to preserve the boundary among the application core, ports/adapters, composition root, endpoint, and private Payment address. Chapter 8, pp.144–167 and the summary on p.166, has also been read: image/Docker, Kubernetes resources, Pod/Deployment/Service/Ingress, certificate workflow, GitOps, and RollingUpdate/Blue-Green/Canary. Commands and manifest versions in the book are publication-time examples; this note focuses on mechanisms and checks them against current contracts.

The body of Chapter 7, PDF pp.120–143 (printed pp.103–126), has been read; semantic reconciliation is recorded by page block rather than inferred from the body-read marker. The scope covers the testing pyramid; SUT and test suites; setup–invoke–verify–teardown; handwritten and generated mocks; integration tests with MySQL/Testcontainers; suite lifecycle; Compose E2E with MySQL, Payment, and Order; coverage; and CI. Figures 7.1–7.8 were visually inspected in their assigned blocks. The example’s `mysql:8.0.30`, test credentials, `mockery` flags, and Testcontainers APIs are publication-time details rather than current recommendations. Example code in the note has not been run.

R120 separately audits physical PDF pp.120–127: the motivation for automated testing, Figure 7.1’s trade-offs, the SUT/test suite in Figure 7.2, the four test phases, the mock-versus-real-dependency choice in Figure 7.3, and the `PlaceOrder` error branch. The note corrects the expected/actual order in `assert.Equal`, points out that the sample happy-path does not verify its result or mock expectations, and records that `status.FromError` returns an `ok` flag and `WithDetails` returns an error. The payment-failure test continues on p.128; R120 records p.128 only as its boundary.
R128 audits physical PDF pp.128–135: Figure 7.4 on coverage, mock generation, Figure 7.5 on suite lifecycle, MySQL/Testcontainers integration tests, Figure 7.6 on the E2E stack, Compose service fields, the E2E module, and the database/Payment setup. The note distinguishes the real Testify hook names from those misstated in the book, points out ignored setup/assertion errors in the `Get` example, updates Testcontainers/Mockery/Compose details against official documentation, and states exactly what a health check proves.

R136 audits physical PDF pp.136–143: the Payment and Order Dockerfiles, the Order Compose address and host port, stack startup and teardown, the generated-client `Create`/`Get` flow, coverage reports, Figure 7.8’s PR checks and image build, and the chapter summary. The note corrects the container-local `localhost:8081` address to Compose service discovery, records the missing RPC deadline and unsafe use of a response after an error in the E2E listing, checks the current Testcontainers Compose API, and extends coverage to Go’s instrumented-binary workflow. Figure 7.8 is one CI example; test-pyramid proportions are a heuristic, not a required percentage. Page 144 was read as the R136 boundary and is audited separately in R144.

R144 audits physical PDF pp.144–151 and visually inspects Figures 8.2–8.3, the Pod manifest, and the description of `kubectl apply`. The note corrects the missing space and build-context argument in `docker build -t order.`, distinguishes `metadata` from desired `spec` and observed `status`, and explains how the API server, controllers, scheduler, kubelet, and CRI runtime work together to bring a Pod to a running state. It also distinguishes `requests` from `limits`, connects Service selectors to EndpointSlices, and corrects the figures’ simplified routing: kube-proxy performs Service forwarding inside the cluster (or is replaced by a network plugin), while a Gateway or Ingress controller manages an external entry point. The Ingress API is frozen; current Kubernetes docs recommend Gateway API, whose `GRPCRoute` can express method routing when the controller supports it. Page 152 begins the Deployment section; the `kubectl apply` flow figure is also on this boundary page. R144 does not count the content or figure on p.152, nor the ReplicaSet mechanics. The chapter introduction mentions certificates and deployment strategies, but their detailed mechanisms belong to later page blocks.

R152 audits physical PDF pp.152–159, visually inspecting Figure 8.4 on the apply flow, Figure 8.5 on the Deployment–ReplicaSet–Pod relationship, the Deployment manifest, Figures 8.6–8.8 on Service/NodePort/Ingress, and the cert-manager listings. The note explains that a Deployment selector must match the Pod template labels and is immutable after creation, that a template update creates a new ReplicaSet, that a rolling update replaces versions within `maxSurge`/`maxUnavailable` budgets, and that rollback cannot undo a data migration. It distinguishes ClusterIP, NodePort, LoadBalancer, and ExternalName, and corrects the expectation that Kubernetes always supplies a load balancer or that every microservice must have its own device. The Ingress section identifies the controller and NGINX annotations as implementation-specific and calls out the HTTP/2 requirement for gRPC. The `selfSigned` example on p.159 is marked for local/bootstrap use and does not establish client trust. The plaintext DSN password in the book’s manifest is retained as an example to correct by moving it to a Secret. Page 160 was checked only as the certificate-usage boundary and receives no R152 credit.

## References

- [Manning liveBook: Chapter 7 overview](https://livebook.manning.com/learn/grpc-microservices-in-go)
- [Manning liveBook: unit tests and SUT](https://livebook.manning.com/learn/concepts/test-case--domain-concept/grpc-microservices-in-go)
- [Manning liveBook: mocks](https://livebook.manning.com/learn/concepts/mocking--technique/grpc-microservices-in-go)
- [Manning liveBook: Testcontainers and test suites](https://livebook.manning.com/learn/concepts/test-suite--technique/grpc-microservices-in-go)
- [Manning liveBook: Docker Compose E2E](https://livebook.manning.com/learn/concepts/docker-compose--tool/grpc-microservices-in-go)
- [Manning liveBook: end-to-end testing](https://livebook.manning.com/learn/concepts/end-to-end-testing--technique/grpc-microservices-in-go)
- [Manning liveBook: code coverage](https://livebook.manning.com/learn/concepts/code-coverage--metric/grpc-microservices-in-go)
- [Author’s example repository](https://github.com/huseyinbabal/microservices)
- [Mockery v3 configuration](https://vektra.github.io/mockery/latest-v3/configuration/)
- [Go: Coverage profiling](https://go.dev/doc/build-cover)

- [Go: Add a test](https://go.dev/doc/tutorial/add-a-test)
- [Go `testing` package](https://pkg.go.dev/testing)
- [Testify assertions](https://pkg.go.dev/github.com/stretchr/testify/assert)
- [Testify mocks](https://pkg.go.dev/github.com/stretchr/testify/mock)
- [gRPC-Go status package](https://pkg.go.dev/google.golang.org/grpc/status)
- [gRPC-Go API](https://pkg.go.dev/google.golang.org/grpc)
- [gRPC-Go `bufconn`](https://pkg.go.dev/google.golang.org/grpc/test/bufconn)
- [gRPC Health Checking](https://grpc.io/docs/guides/health-checking/)
- [gRPC-Go health package](https://pkg.go.dev/google.golang.org/grpc/health)
- [gRPC reflection](https://grpc.io/docs/guides/reflection/) and [gRPC-Go server-reflection tutorial](https://github.com/grpc/grpc-go/blob/master/Documentation/server-reflection-tutorial.md)
- [gRPC Graceful Shutdown](https://grpc.io/docs/guides/server-graceful-stop/)
- [Testcontainers for Go: Docker Compose](https://golang.testcontainers.org/features/docker_compose/)
- [Testcontainers for Go: SQL wait strategy](https://golang.testcontainers.org/features/wait/sql/)
- [Testcontainers for Go: MySQL module](https://golang.testcontainers.org/modules/mysql/)
- [Testify suite lifecycle API](https://pkg.go.dev/github.com/stretchr/testify/suite)
- [Docker Compose startup and shutdown order](https://docs.docker.com/compose/how-tos/startup-order/)
- [Docker Compose version and name fields](https://docs.docker.com/reference/compose-file/version-and-name/)
- [cert-manager: Issuer](https://cert-manager.io/docs/concepts/issuer/)
- [cert-manager: Certificate](https://cert-manager.io/docs/usage/certificate/)
- [cert-manager: Gateway](https://cert-manager.io/docs/usage/gateway/)
- [cert-manager installation](https://cert-manager.io/docs/installation/): installation and CRD management.
- [cert-manager: SelfSigned issuer](https://cert-manager.io/docs/configuration/selfsigned/): bootstrap use and trust limits for self-signed certificates.
- [cert-manager: annotated Ingress](https://cert-manager.io/docs/usage/ingress/): how ingress-shim creates a Certificate from annotations and a TLS Secret.
- [Kubernetes Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Kubernetes: update a Deployment without downtime](https://kubernetes.io/docs/tasks/run-application/update-deployment-rolling/): default RollingUpdate budgets and `Recreate` behavior.
- [Kubernetes Service types](https://kubernetes.io/docs/concepts/services-networking/service/): ClusterIP, NodePort, LoadBalancer, ExternalName, `port`/`targetPort`, and provider/controller requirements.
- [Kubernetes Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/): API scope, HTTP(S) boundary, and Gateway API recommendation.
- [Kubernetes: Ingress NGINX retirement](https://kubernetes.io/blog/2026/03/30/kubernetes-v1-36-sneak-peek/)
- [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/)
- [Kubernetes Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)
- [Kubernetes Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/): EndpointSlice termination, readiness, and serving conditions during drain.
- [Kubernetes container lifecycle hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/): when the grace period starts and how `preStop` uses the same shutdown budget.
- [Kubernetes Secret good practices](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
- [Kubernetes encryption at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
- [grpcurl official project guide](https://github.com/fullstorydev/grpcurl): JSON request translation, descriptor sources, and plaintext mode.
- [Docker `run` reference](https://docs.docker.com/reference/cli/docker/container/run/): port publishing and attached/detached container execution.
- [Docker Compose networking](https://docs.docker.com/compose/how-tos/networking/): service-name discovery on a shared Compose network and the difference between host and container ports.
- [Docker build context](https://docs.docker.com/build/concepts/context/): the files available to `COPY` and the meaning of the positional context argument.
- [Kubernetes components](https://kubernetes.io/docs/concepts/overview/components/): control plane and node responsibilities.
- [Kubernetes objects](https://kubernetes.io/docs/concepts/overview/working-with-objects/): `apiVersion`, `kind`, `metadata`, `spec`, and observed `status`.
- [Kubernetes kubelet sync loop](https://kubernetes.io/docs/reference/node/kubelet-sync-loop/): reconciliation of Pod spec through the Container Runtime Interface.
- [Kubernetes container runtimes](https://kubernetes.io/docs/setup/production-environment/container-runtimes/): CRI-compatible runtimes and dockershim removal.
- [Kubernetes Pods](https://kubernetes.io/docs/concepts/workloads/pods/): Pod container, network, and volume boundaries.
- [Kubernetes resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/): how requests affect scheduling and limits are enforced.
- [Kubernetes Services](https://kubernetes.io/docs/concepts/services-networking/service/): selectors, stable service addresses, and EndpointSlices.
- [Kubernetes virtual IPs and service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/): kube-proxy’s role and alternative implementations.
- [Kubernetes Ingress controllers](https://kubernetes.io/docs/concepts/services-networking/ingress-controllers/): the Ingress API is frozen and Gateway is recommended for new capabilities.
- [Kubernetes Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/): Gateway, HTTPRoute, and GRPCRoute behavior.
- [Gateway API GRPCRoute](https://gateway-api.sigs.k8s.io/reference/api-types/grpcroute/): gRPC request routing and weighted backend references; support depends on the Gateway implementation.
- [Gateway API traffic splitting](https://gateway-api.sigs.k8s.io/guides/user-guides/traffic-splitting/): weighted backends for staged traffic shifts.
- [Argo CD automated sync](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/): opt-in automatic sync, self-heal, prune, and retry behavior.
- [Flux core concepts](https://fluxcd.io/flux/concepts/): Git sources and reconciliation against desired state.
- [External Secrets Operator](https://external-secrets.io/latest/): syncing values from external secret stores into Kubernetes Secrets.
- [Kubernetes Ingress TLS](https://kubernetes.io/docs/concepts/services-networking/ingress/): TLS Secret, SNI/host behavior, and the usual termination boundary.
- [Go Modules Reference: `go mod tidy`](https://go.dev/ref/mod#go-mod-tidy): what tidy synchronizes in go.mod/go.sum.
