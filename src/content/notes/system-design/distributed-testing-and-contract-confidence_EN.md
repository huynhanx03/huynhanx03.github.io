---
title: "Contract Testing and Confidence in Distributed Systems"
category: "System Design"
tags: ["system-design", "testing", "microservices", "contracts", "integration"]
description: "Build a layered test strategy that checks a service on its own, verifies its interactions with consumers, and supports safe releases while multiple versions coexist."
updated: 2026-11-28
translationKey: "system-design/distributed-testing-and-contract-confidence"
draft: false
---

Checkout calls Billing to place a hold on a payment. One morning, Billing changes a status value from `APPROVED` to `AUTHORIZED` because the new name better describes the business meaning. Billing’s tests still pass: its handler returns the new enum as expected. Checkout’s tests also pass: its mock still returns `APPROVED`, which is the value the current code understands. But when both services run together, Checkout does not recognize `AUTHORIZED`. It cannot confirm the order and may report an error even though the payment has been held.

Neither test lied. Each checked a separate part under a separate assumption. The gap was where the two services meet. In a distributed system, the question is not only “does this code work?” It is also “do both sides interpret the same request, response, message, and state; and what happens when one side changes version or fails midway?”

This article builds a boundary-based testing strategy. We will distinguish unit, integration, contract, component, end-to-end, and post-deployment checks, then combine them into a pipeline with useful feedback speed. Each layer should answer a specific question and state what it cannot prove.

You should understand [service communication and contract boundaries](/en/notes/system-design/service-communication-and-contract-boundaries/) and [how clients communicate with APIs](/en/notes/network/api-communication/). Those articles explain request, event, and error shapes; here we focus on how to verify them.

## 1. Distributed systems leave gaps between test suites

Inside one process, a function call passes arguments directly and receives a result in shared memory. Between services, data crosses a protocol, a network path, and another process. A consumer may assume a field is always present while the provider may omit it; a message may be delivered again; a server may finish processing while its response is lost; and two releases may serve traffic at the same time.

Each service usually has tests that run on its own. That is good for fast feedback, but it does not automatically check whether assumptions on both sides still match. A mock test often records a convenient example that its author made up. If that example does not come from a shared contract or get compared with the current provider, both test suites can pass while missing a mismatch.

Keep three different subjects in mind:

- **Internal behavior:** how a service calculates a charge, changes state, or rejects a request.
- **Boundary contract:** what the consumer sends, what the provider must understand, and what a response or event means.
- **Multi-component flow:** which services, databases, and brokers data and state cross before a journey is complete.

No single test is both cheap and reliable enough to prove all three. A useful strategy divides questions by boundary, then uses a small number of whole-system journeys to confirm that the important parts connect.

At the start of the chapter, Richardson describes FTGO teams handing code to QA and testing it mostly by hand afterward. Defects then surface after developers have moved on, lengthening the feedback loop and making fixes more expensive. The alternative is to run automated tests while development is in progress: change the code, run the suite, read the result, and repeat. Tests do not replace every QA activity; they move repeatable checks closer to the moment code is written. (*Microservices Patterns*, Chapter 9, pp.322–323.)

## 2. A test gives evidence only about what it observes

A test can prove an outcome under the conditions it sets up. A unit test can show that a fee calculation is correct for given inputs. A contract test can show that a consumer and provider match the interactions in a contract. An end-to-end test can show that one particular flow works through one particular system configuration.

A **test case** is described by its inputs, execution conditions, and expected results for one objective. The *system under test* (SUT) is the part being evaluated; depending on the question, it may be a class, a service, or an entire application. A **test suite** groups related test cases so a runner can execute them together. Naming these three things helps readers understand the question a test asks without extending its conclusion beyond what ran. (*Microservices Patterns*, Chapter 9, p.324.)

“Pass” does not mean “the system is certainly correct.” A test may miss a failure branch, a fixture may differ from production, a mock may repeat an incorrect assumption, a fake database may behave differently from the real engine, or the test environment may run a different service version from production. When you see a green test, ask: what data did it send, which boundary did it cross, which dependencies were real, and which conclusions are outside its scope?

Billing tests its handler response `AUTHORIZED`. That proves Billing returns that value. Checkout’s mock returning `APPROVED` proves only how Checkout behaves with the old value. A test mechanism that checks both the consumer expectation and the current provider is needed to verify compatibility between them; even that test does not prove that a real payment was captured by an external processor.

## 3. Choose the scope before choosing the framework

Each test should have a *system under test* (SUT): the part the test is meant to evaluate. Everything else in the setup is an input, dependency, or environment. A test often has four steps: **setup** a fixture, **exercise** the SUT, **verify** the result and state, then **teardown** resources when needed.

A fixture is the SUT and its dependencies in the initial state the test needs. The runner invokes a test method in a test class; setup prepares the fixture, exercise triggers behavior, and verify compares the outcome with expectations. Teardown may roll back a transaction or remove temporary data, but not every test needs a separate cleanup step. Rollback is appropriate only when the operation is inside a transaction that the driver and database can actually roll back; an external side effect does not disappear with it. (*Microservices Patterns*, Chapter 9, pp.325–326.)

Suppose a test checks an adapter that reads `AUTHORIZED` from an HTTP response. If it calls the real API client but replaces the server with a mock provider, the SUT is the client adapter. If it starts the Billing process and calls its endpoint over HTTP, the SUT may be the provider boundary. If it deploys Checkout, Billing, a database, and a payment adapter and submits a real order, the SUT has become a multi-component flow.

The name “integration” or “component” does not tell us what a test does. Different teams use the same word for different scopes. Describe each test concretely: what runs for real, what is replaced, which protocol is exercised, and which state is checked. A tool name does not replace a map of the boundaries.

## 4. Four question groups help expose missing perspectives

One useful way to organize tests uses two axes: is a test technology- or business-facing, and does it primarily support the development team or critique/evaluate the product? That gives four perspectives: technology-facing unit tests and some component tests that support the team; acceptance tests and business examples that help the team confirm what to build; exploratory testing, usability testing, or UAT that evaluates the product from a user perspective; and performance, load, or security tests that evaluate technical qualities. A test may contribute to more than one perspective, so do not force its name into one box as an absolute classification.

This matrix is a discussion aid, not a rule that every area needs the same number of tests. It can reveal a team that checks technology but does not confirm business needs, or one that has acceptance tests but rarely evaluates usability, performance, or security. The *testing quadrants* do not tell you what to write first without knowing the risks, boundaries, and feedback speed of the project.

Place Billing in the matrix: a unit test checks the rule “an authorized payment lets the order continue”; an acceptance test confirms the desired business behavior; exploratory/UAT work may evaluate how users see a pending status; a performance test checks latency and throughput at the target load. A contract test for `GET /authorizations/{id}` is another boundary-oriented test and may support several perspectives at once.

This chapter focuses on automated testing. Manual testing still has a role, but the differences introduced by microservice architecture show up mostly in how automated tests cover the system. If a team still needs many manual rounds to learn whether a change is safe, feedback is slow and the benefits of smaller services are harder to realize.

The target workflow in the chapter is short: edit code, run tests—ideally with one action—and continue. The point is not a particular shortcut; it is the short distance between a change and its evidence. Manual testing still matters for exploration and user experience. It should not be the only way to catch repeatable defects after every change. (*Microservices Patterns*, Chapter 9, pp.323–324.)

## 5. The test pyramid describes a cost trend, not a counting law

Small tests usually run quickly and are easier to isolate. Tests that start more processes, services, and external data sources tend to take longer, are more exposed to environmental noise, and are harder to diagnose. A test suite therefore often contains many local checks, fewer integration checks, and a small number of whole-system journeys.

The pyramid represents a design choice: answer most questions at the cheapest layer that can still observe what matters. It does not say that unit tests are always more important than contract tests, or that every project needs a fixed ratio. If a team creates many end-to-end tests because it lacks checks at its boundaries, the suite can turn into a “snow cone”: a small base with a large, slow top.

Do not delete end-to-end tests just to make the diagram look right. Find out why a behavior is checked at a high layer: perhaps it truly depends on routing, configuration, and several services; perhaps a lower layer has no test seam; or perhaps the end-to-end suite repeats a branch already covered by component tests. Move a test down only when the new layer can still observe the risk.

In Figure 9.5, Richardson orders unit, integration, component, and then end-to-end tests by increasing scope. Higher layers usually need more components, so they tend to run more slowly, depend more on the environment, and make failures harder to trace. The pyramid is a reminder about cost and coverage, not a requirement to hit a fixed ratio. (*Microservices Patterns*, Chapter 9, pp.328–329.)

Cohn’s rule of thumb is that each step down the pyramid may need roughly an order of magnitude more tests; it is not a required ratio. Newman describes one monolith with 4,000 unit tests, 1,000 service tests, and 60 end-to-end tests. The team found the service and end-to-end tests slowed feedback, so it replaced some coverage with smaller-scope checks. This is one team’s experience, not a target for every project. Choose a layer by the question and diagnosis cost, not by the shape of a pyramid.

## 6. Unit tests check behavior within a small scope

Unit tests suit rules that can be checked with specific inputs and outputs: does a fee exceed a limit, which state transitions are allowed, and when should a compensating command be created? When feasible, drive the entry point that owns the rule instead of calling only a helper and claiming the whole flow is correct.

A unit test can focus on calculating an Order subtotal. Calling the Order Service through REST and provisioning the whole application would make that test slower and more complex than necessary. Figure 9.10 distinguishes a **solitary unit test**, which isolates a class and replaces dependencies with mocks or stubs, from a **sociable unit test**, which exercises the class with its collaborators. Both can still be unit tests; choose based on the class’s responsibility and the question the test needs to answer. (*Microservices Patterns*, Chapter 9, p.337.)

Figure 9.11 applies that choice to a service architecture. Controllers, domain services, and inbound/outbound messaging gateways are typically tested as solitary units; entities, value objects, and sagas are typically tested with the collaborators they need. Treat this as a starting point based on class responsibility, not a rigid rule: if an object has no meaningful collaborator, testing it directly is still the simplest choice. (*Microservices Patterns*, Chapter 9, pp.338–339.)

For the `Order` entity, Listing 9.2 creates an order before each test, invokes the behavior under test, and asserts its return value or state. For example, `shouldCalculateTotal` checks that the total equals an item’s price multiplied by its quantity. This is a sociable unit test: Order is tested with `Money`, a collaborator on which the calculation depends. (*Microservices Patterns*, Chapter 9, pp.339–340.)

The `Money` value object shows a simpler case. Because it is immutable and has no side effects, a test only needs to construct a value in a particular state, call a method, and compare the result: add two amounts or multiply an amount by an integer. Listing 9.3 calls these solitary tests because `Money` has no dependency on another application class. The solitary/sociable label therefore follows the collaborators actually involved in a test; the class-type guidance is a useful starting point, while the concrete example determines the final scope. (*Microservices Patterns*, Chapter 9, p.340.)

A saga needs tests for both success and rollback. `CreateOrderSaga` is a stateful object that sends commands to participants and processes their replies, so tests should check the expected sequence of messages and commands. Listing 9.4 follows order creation, a successful reply, and the next command; another test simulates a participant rejecting the order and checks that the saga sends a compensating command. A real database and broker plus stub participants would still make the test slow, so the example mocks the classes that interact with the database and messaging infrastructure to focus on the saga’s orchestration responsibility. (*Microservices Patterns*, Chapter 9, pp.340–342.)

Business logic that does not belong in an entity or value object can live in a domain service such as `OrderService`. The book recommends a solitary test organized in three steps: **Setup** configures dependency mocks; **Execute** invokes a service method; **Verify** checks the result and required interactions. Listing 9.5 uses order creation to verify that the service saves the Order, publishes `OrderCreated`, and starts a saga. Checking interactions matters because a correct return value alone does not prove that required side effects occurred. (*Microservices Patterns*, Chapter 9, pp.342–343.)

Controllers should also be tested separately from mocked services and repositories, but directly calling a Java method does not check whether the HTTP route is wired correctly or JSON is converted correctly. Listing 9.6 uses a mock HTTP request through an MVC framework to check routing, status, and response-body fields without opening a real network connection. The book notes that frameworks such as Spring Mock MVC and Rest Assured are heavier than plain unit tests, so teams may classify them differently; what matters is knowing which adapter and routing behavior the test observes. (*Microservices Patterns*, Chapter 9, pp.343–345.)

An inbound message handler is an adapter like a controller: it receives a message/event from another system and maps its data to the appropriate domain-service method. Listing 9.7 constructs `OrderEventConsumer` with a mocked `OrderService`, configures its event handler, publishes `RestaurantCreated`, and verifies that the consumer calls `OrderService.createMenu` with the event data. Eventuate Tram Mock Messaging provides a DSL for simulating the channel; messaging infrastructure is replaced, so no real broker is involved. The test is fast because it checks only routing and dispatch in the adapter. (*Microservices Patterns*, Chapter 9, pp.345–346.)

A transition rule might take `PENDING` and `AuthorizationSucceeded` and return `CONFIRMED`; with `AuthorizationDeclined`, it may return a failure state or request compensation according to policy. The test should state the starting state, event, expected output, and side effects. An assertion that merely checks “no error” can miss an incorrect state or command. For a saga, call the coordinating service/use case and check the command sequence: if stock reservation succeeds but payment is declined, the system should send a release-stock command under the chosen policy. Models in this repository are plain data; business rules and transitions belong in the service/use-case layer, so test the layer that owns the behavior instead of attaching a rule to a struct just to test it.

In the development loop, unit tests should be fast enough to answer within seconds. TDD does this by writing a test that does not pass, running it to see the failure, and then writing code that makes it pass. When fixing a bug, first preserve the failing condition as a regression test; without that condition, the bug can return while the suite stays green. (*Microservices Patterns*, Chapter 9, p.327.)

At the service layer, a controller/handler can be tested as a small adapter: reject a bad request before calling the use case, pass the right data for a valid request, and map a use-case result to a response. A message handler can also be tested separately with a sample event and controlled dependencies. These tests cover adapter logic; a contract test is still needed for the boundary payload, while an integration test checks real serialization or protocol behavior.

A unit test should not pretend to test the network, database engine, or broker behavior after replacing them with doubles. If a business function has no external dependency, direct testing is often fast and clear. If there are several state branches, cover success, error, boundary inputs, and disallowed transitions, not just the happy path.

TDD and property-based testing often produce many small checks. A good unit test does not need to launch a service or call the network; fewer file, network, and environment dependencies make it easier to repeat. Newman expects these tests to be very fast—thousands in under a minute on the hardware of the book’s time—so the team learns about failures early and can refactor with confidence. Treat that as a feedback goal, not a fixed timing guarantee.

## 7. Test doubles replace dependencies intentionally

A test double is a broad name for a fake dependency in a test. A stub returns predefined data; a mock often checks interactions such as which call was made; a fake has a simple working behavior, such as an in-memory repository. Teams sometimes use these terms loosely, so describe what the double actually does.

Richardson makes the distinction explicit: a stub supplies a return value to the SUT; a mock checks whether the SUT called a dependency as expected. Teams sometimes use the labels interchangeably, and a mock can also be configured to return data. Ask which output or interaction the test observes instead of inferring it from the library’s name. (*Microservices Patterns*, Chapter 9, p.326.)

If a Checkout test needs Billing to return `AUTHORIZED`, a stub provider can return that response. But the test does not confirm that real Billing returns the same response. If a test checks only that Checkout calls `Authorize` once without caring about the business result, it can be overcoupled to implementation and still pass when user-facing behavior is wrong.

Use a double at the boundary the test wants to ignore. If the test needs to confirm that request-body parsing happens before a dependency is called, do not stub out both the parser and the handler. Pact also recommends replacing only layers beneath input parsing and validation; otherwise provider verification can pass while malformed payloads are silently ignored by a stub. When a lightweight real database can run in a test, using the actual engine verifies more semantics than a fake, but its cost and state isolation still matter.

In Newman’s example, a loyalty-bank stub can always return 15,000 points for customer 123 and does not care whether the service calls it zero, one, or 100 times. A mock can fail when an expected call does not occur. Mocks help verify an important side effect: for example, creating a customer should initialize a new points balance. But checking too many internal calls makes tests brittle when implementation changes; the author generally favors stubs in service tests. Fakes, spies, and dummies are also test doubles, though teams may use these terms differently. For a deeper discussion of the trade-off, Newman recommends *Growing Object-Oriented Software, Guided by Tests* by Steve Freeman and Nat Pryce.

## 8. Unit, integration, component, and end-to-end tests have different SUTs

These names do not have identical natural boundaries in every team. A practical distinction asks which parts run for real and how many boundaries are exercised:

| Scope | What usually runs for real | Typical question | Remaining cost or risk |
| --- | --- | --- | --- |
| Unit | One small behavior; external dependencies are replaced or absent | Does this rule handle this input and state correctly? | Does not prove the wire protocol or real storage behavior |
| Integration | One adapter with an external system such as a database, broker, or HTTP boundary | Do the query, serialization, or protocol semantics match? | Does not prove the full service and all consumers work together |
| Component | One service as a black box, often through its API; other dependencies may be stubbed | Does the service meet its boundary contract when its pieces are wired together? | Does not cover real downstream services |
| End-to-end | A journey through multiple services and infrastructure | Does the flow connect in this deployment? | Slow, many moving parts, and difficult to diagnose |

Do not turn test-layer names into a terminology debate. Two tests may both call HTTP but differ: one calls an in-process handler, while another deploys a container with a database. Stating the SUT and real dependencies helps readers understand the confidence a test provides.

A controller test using an MVC framework sits between a direct method call and a real HTTP integration test. Sending a mock HTTP request in-process can check routing, status, and JSON conversion, but it does not open a network connection. Teams may therefore call it a unit test or an integration test according to their conventions. Describe the harness and the boundary it actually exercises so readers know what evidence it provides. (*Microservices Patterns*, Chapter 9, pp.343–345.)

## 9. Integration tests check an adapter with a real dependency

Integration tests help when a defect may be in external-system semantics: the type returned by a driver, a transaction, a SQL dialect, an index, serialization, broker acknowledgements, routing, or headers that actually cross the HTTP stack. A unit test with a fake repository cannot prove that a PostgreSQL query runs as intended; it checks only how code interacts with that fake.

Keep the scope small. A repository test can create its own database, insert a record, query through the adapter, then check both the data and constraints. A message-adapter test can send a real message to a test broker and check serialization, routing, acknowledgement, or retry semantics. If the test deploys an entire service graph only to prove one query, it is using a more expensive layer than necessary.

Isolate state with a separate database or schema, transaction rollback where the engine and driver support the needed behavior, or clearly identified setup and teardown. Rollback is not universal: some actions are not transactional, a connection pool may retain state, or an external side effect cannot be rolled back with the database. Each test needs to know whether it can remove the data and resources it creates.

The Chapter 9 summary makes clear that unit tests do not prove that services integrate correctly: they do not confirm that an Order is really persisted in MySQL, that a saga sends a message in the right format on the right channel, or that a consumer handles an event with the same structure the provider emits. Those questions need integration tests across the relevant dependencies and adapters; a component test checks a complete service in isolation. Choose the layer that can observe the boundary in question. (*Microservices Patterns*, Chapter 9, p.347.)

Chapter 10 turns this boundary into a concrete approach. Figure 10.1 shows Order Service receiving REST requests from the API Gateway, persisting Orders in MySQL, publishing a domain event for Order History, and sending a command and receiving a reply from Kitchen Service. Starting every service and calling through their APIs would be end-to-end testing—slow, brittle, and hard to diagnose. Integration tests instead focus on the adapters that implement each communication path; Figure 10.2 places this layer above unit tests and below component/end-to-end tests. (*Microservices Patterns*, Chapter 10, pp.349–350.)

The book presents two complementary strategies. One tests an adapter directly with the real dependency needed for the question, such as a repository with a real database or a publisher with a serialized event. The other uses contracts to test both sides of an interaction without running both real services together. Table 10.1 maps three communication styles to their contracts: REST between API Gateway and Order Service uses an HTTP request/response; Order Service → Order History uses a domain event; Order Service ↔ Kitchen Service uses an asynchronous command and reply. A pub/sub contract has one message; request/response and asynchronous request/reply contracts have two. (*Microservices Patterns*, Chapter 10, pp.350–351.)

For contract integration tests, the consumer-side test uses the contract to configure a provider stub, so it can run the consumer adapter without starting the provider. The provider-side test uses the same contract to test the provider adapter, typically with its lower-level dependencies mocked. This provides evidence that both adapters follow the recorded interaction; it does not replace persistence testing or checks against a real broker when those semantics are the risk. (*Microservices Patterns*, Chapter 10, p.351.)

## 10. A contract is an observable promise at an interaction

A contract between services describes the communication a consumer depends on: endpoint or channel; method, headers, and status; field shape and meaning; response or message; state conditions; and possible errors. A schema such as OpenAPI or Protobuf describes shape and some structural rules. It does not prove that the implementation actually sends or receives the right thing, and it may not express every business rule.

A consumer-driven contract (CDC) records interactions that a real consumer uses. It need not list every capability of the provider. That helps when a provider serves many clients but each client needs only a small part. However, a contract test cannot detect behavior that the consumer has not put into a test, and one consumer’s contract should not become a rule that every new client must follow.

Each arrow between services is a boundary that can evolve independently. Testing an API by starting the provider, consumer, and all of their transitive dependencies is close to end-to-end testing: the environment is complex, feedback is slower, and a failure is harder to localize. CDC narrows the question to interactions a real consumer uses, then lets the provider verify them without starting every real consumer. (*Microservices Patterns*, Chapter 9, p.331.)

The Chapter 10 contract-integration diagram tests both ends of one REST interaction: API Gateway and Order Service. The consumer-side `OrderServiceProxy` test uses the contract to configure WireMock, an HTTP stub server that returns the declared response. The provider-side test generates a test for `OrderController` from the contract and runs it through an MVC harness with mocked dependencies. Both tests exercise the adapter that matters without starting the entire service graph. (*Microservices Patterns*, Chapter 10, Figure 10.3, pp.353–355.)

Listing 10.2 shows the information a REST contract needs for both messages: the request specifies its HTTP method, path, and optional headers; the response specifies its status, optional headers, and expected body. The example `GET /orders/1223232` expects `200`, `Content-Type: application/json`, and a body containing the order ID and state. The contract checks expectations at the HTTP boundary; by itself, it does not prove that the database persisted the order correctly or that other side effects occurred. (*Microservices Patterns*, Chapter 10, p.354.)

Distinguish CDC from a provider contract test that uses OpenAPI as a reference. The latter can detect code that diverges from the schema, but on its own it does not prove the consumer calls the provider correctly or that the provider satisfies every consumer’s actual expectations. Pact calls tests of concrete interactions between consumers and providers integration contract testing; schema validation and CDC answer related but different questions.

The problem CDCs address is how to change a provider while preserving the expectations of its current consumers, without starting every real consumer. Consumer and provider teams should collaborate on the interaction; once a consumer publishes its contract, the provider build can verify it against the service being built with downstream dependencies stubbed. A failure identifies the affected consumer, so teams can fix it or discuss a breaking change before production.

## 11. CDC starts from behavior the client actually uses

Suppose Checkout needs to know an authorization status to decide whether to confirm an order. Its contract does not need to describe the entire Billing API. It needs the request required to look up an authorization, the response fields Checkout actually reads, and the statuses the consumer handles.

Create the contract alongside a client test: the test sends the client’s real request to a framework-created mock provider, the mock checks the request and returns an example response, and the test confirms that the client understands that response. The interaction is saved as an artifact that can be shared. The contract is therefore not just a file someone wrote by hand; it is tied to a test that demonstrates what the consumer sends and reads.

Keep expectations minimal but faithful to the need. If Checkout reads only `status`, requiring Billing to always return ten unused fields creates unnecessary coupling. On the other hand, if Checkout needs `currency` so it does not interpret `100` as USD instead of JPY, the contract must retain both the field and its meaning. “Test only what is used” does not mean ignoring properties that affect a business decision.

A contract is often described **by example**: a concrete request and response for one interaction. A schema alone does not show which request the consumer sends or which response it expects, so the exchanged examples matter. In a consumer test, the framework configures a provider stub from the contract: it checks the request the client actually sends, returns an example response, and lets the test verify that the client understands it. This tests the consumer side; the provider still needs a separate test showing that its real implementation satisfies the same example. (*Microservices Patterns*, Chapter 9, pp.332–333.)

Figure 9.7 shows consumer teams contributing contract suites for Order Service; its deployment pipeline runs all of them. If one fails, the provider team learns which consumer expectation broke and can fix the API or discuss the change with that team. This checks declared interactions without running every real consumer at once. (*Microservices Patterns*, Chapter 9, p.332.)

Newman illustrates the same idea with Customer Service and two consumers: Helpdesk and Web Shop. Each team writes contract tests for the interactions it actually uses; Customer Service’s pipeline runs both suites against the provider being built, with downstream dependencies stubbed. A failure identifies which consumer may be affected. In the test pyramid, CDC sits near service tests because it checks one service with out-of-scope collaborators replaced, but its question is whether a consumer can keep using the API as expected. (*Building Microservices*, Chapter 7, pp.164–165.)

## 12. Provider verification asks whether the provider meets the interaction

The Pact file generated by the consumer is replayed against a provider running locally or in CI. The framework sends each request, the application returns its actual result, and the verifier compares it with the minimum response the consumer expects. Provider state sets up the required condition before each interaction, such as an authorization that has already been approved.

The consumer test answers, “Does the client send this request and handle an example response correctly?” Provider verification answers, “Does the current provider produce a response that satisfies this interaction?” Only pairing the two sides provides evidence about the contract; running only the consumer test with a mock or only the provider test against a schema does not prove the pair is compatible.

Run verification before deployment for fast, reproducible feedback. Pact recommends testing against a local/CI provider instance; downstream dependencies may be stubbed, while a lightweight database can run for real if appropriate. Stub only below input parsing and validation, or malformed data may be ignored along with the stub.

In the chapter’s Pact workflow, a consumer defines expectations in a DSL, runs them against a local mock server to check its client, and generates Pact JSON. That JSON becomes an artifact for the provider build to retrieve and verify against the real API; an artifact repository or Pact Broker can retain multiple contract versions, such as the consumer in production and its latest build. JSON lets one language create the consumer contract and another language verify the provider. The book traces Pact to an in-house tool at RealEstate.com.au, initially Ruby-based, with JVM and .NET ports and Beth Skurrie leading much of its development at the time. It distinguishes Pacto, which records client/server interactions and produces relatively static expectations, from Pact, where the consumer regenerates expectations with each build. Tool names, DSLs, and language ports reflect the book’s publication period.

The Spring Cloud Contract example continues with two adapter tests. A provider test uses a contract-generated class to configure `OrderController` with mocked dependencies and checks the API response. The consumer test starts the API Gateway proxy and uses Stub Runner to retrieve the contract artifact and configure WireMock on a dynamic port, then points the proxy at that stub. Listing 10.4 begins this setup on p.355; the test execution and specific branches continue outside this block. Spring Cloud Contract, Rest Assured Mock MVC, and Stub Runner are the book’s publication-era toolchain, not required choices today. (*Microservices Patterns*, Chapter 10, pp.353–355.)

The book’s Spring Cloud Contract example uses a different artifact flow. In Figure 9.8, the API Gateway team writes the contract; the Order Service team generates and runs tests against the real Order Service; after they pass, that team publishes a contract JAR to Maven; the API Gateway team downloads it and writes an integration test for the gateway. Listing 9.1 shows `GET /orders/1223232` and a `200` response with `Content-Type: application/json` and an example JSON body. The contract supplies test data and describes expected boundary behavior. Spring and Maven are examples from the book’s publication period, not a recommendation to copy that toolchain today. (*Microservices Patterns*, Chapter 9, pp.333–335.)

## 13. Provider states make interactions independent

A login request may need an existing user; an invoice lookup may need an invoice in a particular state. Provider state declares an interaction’s precondition and sets up the data before replaying its request. This lets tests check each interaction in a known condition instead of relying on a hidden sequence of requests.

For example, one Pact interaction can cover `POST /users`, while a separate login interaction uses the provider state “user already exists.” Each test asks one question; when login fails, the relevant precondition is clear.

Provider state should not call a live service to create test data, because that couples verification to a running system. Setup should control the provider’s data within the test. If state setup replaces a dependency before the provider parses the request, verification may produce false confidence.

## 14. Message contracts test asynchronous payloads, not the entire broker

For publish/subscribe, a consumer needs a message with the right shape and metadata; a provider needs to emit the message on the correct channel and with the right content. A message contract can run the consumer handler with an example message, then check the provider’s emitted message against the corresponding contract. This separates both sides without starting an entire Kafka/RabbitMQ cluster just to compare an event’s shape.

For asynchronous request/reply, an interaction includes an input command/message and an expected reply, each with a channel, body, and headers. A consumer-side test checks that a proxy structures the command and handles the reply; a provider-side test sends a sample command to the handler and checks the reply. Matching message shapes does not prove ordering, durability, redelivery, partitioning, consumer lag, or broker authorization; those need separate integration or operational tests.

In the book’s example, the consumer-side test configures a stub subscriber to receive the request and return the expected response; the provider-side test sends the contract’s request to the real handler and compares its reply. Both sides test the same asynchronous interaction, but neither tests the broker’s delivery mechanism. (*Microservices Patterns*, Chapter 9, p.335.)

Do not conflate a message handler’s unit test with a message-contract test. Listing 9.7 checks whether a particular handler maps `RestaurantCreated` to a `createMenu` call. A message-contract test checks whether producer and consumer agree on payload shape and content. Neither starts a broker in this example, so delivery, redelivery, ordering, and acknowledgements still need a separate integration test when those risks matter. (*Microservices Patterns*, Chapter 9, pp.345–346.)

Publish/subscribe integration tests check the adapters on both sides separately but use the same contract. Figure 10.4 and Listing 10.5 describe an `OrderCreated` event by channel, body, and headers; `label` tells the consumer test which event to trigger, while `triggeredBy` connects the provider test to the hook it must invoke. The consumer-side test publishes the contract event through a messaging stub and verifies that `OrderHistoryEventHandlers` calls the expected DAO. The provider-side test invokes the real publisher through a contract-generated test class and compares the emitted event with the expected message. Listing 10.6 uses in-memory messaging for speed; it does not prove that a real broker delivers the event. (*Microservices Patterns*, Chapter 10, pp.356–359.)

Asynchronous request/reply needs a contract for both the command and the reply. Listing 10.8 specifies the channels, bodies, and headers of both messages. From the provider’s perspective in the book’s contract, `messageFrom` names the channel from which Kitchen Service reads the incoming command, while `sentTo` names the channel on which the saga receives the reply. Figure 10.5 shows a consumer-side test checking that the proxy sends a correctly structured command and handles the reply, while a provider-side test checks that a handler receives the command and emits the expected reply. Listing 10.9 uses `KitchenServiceProxy` with `SagaMessagingTestHelper` to send a command and wait for a reply through in-memory messaging. This checks proxy behavior without starting a broker. Broker delivery, redelivery, and timeout behavior still need an appropriate test layer when they are part of the risk. (*Microservices Patterns*, Chapter 10, pp.360–363.)

Listing 10.10 completes the provider-side pair: a contract-generated test sends a sample command to `KitchenServiceCommandHandler`, replaces `KitchenService` with a mock, and compares the reply with the declared output message. This checks how the handler turns a command into a service call and reply. It still does not prove that a real broker delivers the message or that another service responds this way. (*Microservices Patterns*, Chapter 10, p.364.)

For example, `OrderAuthorized` should mean that the payment has been authorized, not captured. A consumer may need a snapshot from the time the event was emitted or only an `order_id`; the contract should clarify which fields a real consumer uses and how stale data may be. If the contract itself assigns the wrong meaning, tests can pass while both sides share the same misunderstanding.

## 15. A contract is not a complete business test

A contract may confirm that a response contains `status: AUTHORIZED`, but it may not prove that the system captured funds, wrote a journal entry, sent events in the right order, or safely handled duplicate requests. A contract covers a minimal part of communication; business invariants often need unit/service-level tests, persistence integration, or a few acceptance tests.

Pact interactions are usually independent. If a process has a state machine for reserving stock, authorizing payment, confirming an order, and sending email, one contract interaction does not prove that the whole process works. Separate interactions for precise feedback, then retain selected workflow tests for orchestration, compensation, and state transitions.

Contracts also do not replace discussion when an API changes. A consumer may expect the wrong thing or its tests may omit an error case. “Consumer-driven” does not mean that the consumer unilaterally dictates every decision; both teams need to agree on meaning, ownership, deadlines, errors, deprecation, and rollout timing.

CDCs work only when consumers and providers can communicate and trust one another enough to agree on interactions. If the provider is a third party and the teams rarely communicate, a few broader integration tests around that component may be more practical. For a public API with many consumers, the provider can act as a consumer itself or work with a representative subset to define important interactions. The more consumers a breaking change can affect, the more valuable it is to know which expectations are in use.

Treat a CDC as an executable record of those conversations. When a contract fails, that is a prompt for the teams to discuss how the API is changing and which consumers need time to adapt, not merely a red CI job. Breaking a public API used by thousands of external consumers can be costly, which makes contracts and explicit conversations about API evolution especially valuable. (*Building Microservices*, Chapter 7, p.147.)

## 16. Check compatibility before releasing

Billing changes `APPROVED` to `AUTHORIZED`. If Checkout’s contract accepts only `APPROVED`, provider verification should fail, and that is useful feedback: the new provider does not meet the expectation of a consumer that still exists. Roll out the change in steps:

1. Keep Billing compatible with both representations for a while, or add a new field that old consumers can safely ignore.
2. Update Checkout to understand the new value, run its consumer test, and release it.
3. Check the contracts of every active consumer, including the versions currently in production.
4. Remove the old value only when evidence shows no consumer still needs it and rollback does not depend on it.

Adding an enum value is often incompatible with a consumer that treats the enum as closed. Adding a field may be structurally compatible but still break semantics if it changes a decision. “New schema version” does not automatically create a safe migration; versions must coexist during a deployment window.

A Pact Broker can store contracts and provider-verification results; `can-i-deploy` compares the version about to be deployed with the integrated versions the Broker knows are present in the target environment. The deployment pipeline must therefore record successful deployments so the Broker knows the right version and environment. If deployment records or verification results are missing or stale, the answer reflects the Broker’s matrix; it does not guarantee that production still matches that view. Check a specific version against a specific environment instead of asking only about “the latest.” This is the current Pact Broker deployment model; CLI details depend on the Broker version in use.

Newman calls a shared version number for multiple services a metaversion. It may seem convenient because it names a combination that ran together, but if it becomes the regular release unit, teams start deploying several services at once and create coupling. An end-to-end fan-in should validate a few journeys without removing each service’s ability to deploy independently; keep a manifest of running versions for diagnosis, not as a requirement that every service upgrade in lockstep.

## 17. A layered pipeline balances fast feedback with relevant evidence

A pipeline can run unit tests when code changes; consumer contracts when a client changes; provider verification when a provider changes or a new contract is published; integration tests with a real database/broker at a separate stage; and a few component/end-to-end checks against the release artifact.

Figure 9.9 illustrates **pre-commit → commit → integration → component → deploy → production**. Developers run unit tests before committing. The commit stage compiles the service, runs unit tests, and performs static analysis; later stages run integration tests, component tests, and deployment. Tests generally become more thorough and environments more production-like as code moves forward, while execution time grows and feedback slows. The book also allows a manual step, such as approving successful tests on staging before continuing; a useful pipeline need not be fully automated. (*Microservices Patterns*, Chapter 9, pp.335–336.)

Fast stages should catch defects early. Slow tests still matter, but fewer may run at a time or on a schedule suited to their cost. If every end-to-end test runs synchronously for every commit and must deploy the whole system, the pipeline can take longer than the development feedback cycle; teams may start skipping tests or release larger batches. Then the suite reduces feedback instead of increasing confidence.

A Broker and CI can share artifacts and verification results across repositories. They do not replace local reproducibility or communication between teams. Contracts should be generated and verified automatically from real code; manual file updates can cause the test to compare a provider with an old contract and report a false pass. Plugin versions shown in books are historical examples, not current dependency recommendations.

One way to organize end-to-end tests is for each service pipeline to run its own unit/service tests, then fan the builds into a shared end-to-end stage. That stage must choose which consumer versions run with each provider: the production version, the latest build, or a pinned version; otherwise, the result does not identify which combination was tried. Fan-in also avoids every service rebuilding the whole system and repeating the same journeys. The trade-off is that a failure in the shared stage can block several pipelines: while it is fixed, upstream changes keep arriving and can accumulate into a larger release. Preventing all check-ins during a seven-hour suite is usually impractical, but letting the queue grow also increases release scope and risk.

Newman describes end-to-end suites that took a day and one regression suite that took six weeks. Parallel tools such as Selenium Grid can reduce runtime, but they do not replace removing duplicate tests or cases that no longer answer a useful question. Slow feedback combined with flaky failures tells a team too late that a build is broken; coverage and runtime need active curation.

Pruning a test suite can be politically difficult: few people are praised for deleting tests, but the person who removed one may be blamed if a defect escapes. Reduction should therefore identify what behavior was redundant and which risk remains observable at another layer; “make the suite faster” alone is not enough.

## 18. Component tests check one service as a black box

A component test starts one service with the minimum required infrastructure, sends a request through its public boundary, and checks the response/message/state that matters. Downstream dependencies outside the SUT can be stubbed. This exercises routing within the service, serialization, wiring, and coordination among adapters that a unit test may skip.

There are different fidelity levels. An in-memory fake can make a test fast and repeatable, but a fake database or broker may differ from the real product in transactions, constraints, serialization, and delivery. Running the service container with a real database or broker is closer to the release artifact but costs more resources, takes longer to set up, and can be noisy if state is not isolated.

Choose according to the question. A unit test is enough to check a rule that classifies `AUTHORIZED`. A component test helps verify that an HTTP handler, middleware, and JSON encoder work together. For example, an Order Service may run in a container with test MySQL and Kafka, receive a command, then have its API or emitted event checked; other dependencies can be stubs. Use the real PostgreSQL engine if the question is whether an actual PostgreSQL constraint works. Not every component test needs to become a complete production-like deployment.

A service test still deploys the real service and checks its capabilities directly; only downstream collaborators outside the scope are replaced with stubs. For example, launch Customer Service with a stub Loyalty Points Bank, configure the service to connect to it, and return known point balances for customers. Mountebank is a tool example from the book’s edition: tests send HTTP commands to choose an endpoint’s port and protocol and define request expectations and responses; endpoints can be added or removed as needed so one server can simulate several dependencies. The book names TCP, HTTP, and HTTPS. Its internal Node.js implementation is opaque to the calling service. The tool name and version are historical; the reusable idea is a programmable stub with deterministic responses.

When choosing how to run a component test, distinguish **in-process** from **out-of-process**. An in-process test starts the service in the test’s process, often with a fake or in-memory database/broker and stubs for other services. It is lightweight and fast, but it does not run the deployable package. An out-of-process test packages the service as it would be released and runs it in a separate process or container; it can use real infrastructure such as MySQL and Kafka while stubbing downstream business services. This checks the artifact and wiring more closely, at the cost of setup, runtime, and more opportunities for infrastructure or shared-data failures. You do not have to choose “everything real” or “everything fake”: choose each dependency according to the question the test must answer. (*Microservices Patterns*, Chapter 10, pp.369–370.)

Contracts can help create dependency stubs, but a contract-test setup may be heavyweight for component tests if it requires publishing and downloading JARs through Maven; dynamic values can also be awkward to express. A direct stub, such as WireMock for HTTP or a messaging test library for events, may be simpler. Figure 10.7 illustrates the out-of-process FTGO choice: Order Service runs in Docker, MySQL and Kafka provide infrastructure, and downstream business services outside the SUT are stubbed. Cucumber runs scenarios through the service API. Listing 10.13 uses `SagaParticipantStubManager` to make Accounting Service reply successfully for a valid card or reject an expired one. The plugin and library names belong to the book’s toolchain; the key is to keep clear which service is the SUT and which dependencies are real or controlled by stubs. (*Microservices Patterns*, Chapter 10, pp.369–371.)

Listings 10.14–10.16 show how those steps reach a real boundary. The `When` step sends `POST /orders` to Order Service and keeps the response; `Then` extracts the `orderId`, checks the successful HTTP response, and uses `eventually()` to read `GET /orders/{id}` until the order reaches its expected state. The event check uses `MessageTracker` to confirm that a domain event was published. `eventually()` lets the test wait for an observable asynchronous result instead of guessing a fixed `sleep` duration. These assertions establish Order Service behavior in the test environment, not long-term operational evidence about the broker. (*Microservices Patterns*, Chapter 10, pp.372–374.)

Because a component test starts the service and its infrastructure, the book keeps it out of the ordinary `./gradlew test` run, puts it in a separate directory, and invokes a `componentTest` task. Docker Compose starts the required service/dependencies; Gradle ensures the Docker image is built first; the containers stop afterward. The example takes a few minutes and uses the book’s Java/Gradle/Docker-era toolchain. The reusable idea is to run a slower suite in a separate stage with an explicit command and automatically managed environment. (*Microservices Patterns*, Chapter 10, pp.374–375.)

## 19. Acceptance tests describe business behavior at a boundary

Acceptance tests use user or domain language to state an outcome, rather than naming internal classes. A scenario might look like this:

```gherkin
Given authorization A-19 has status AUTHORIZED
When Checkout reads the status of A-19
Then the order moves from PENDING to CONFIRMED
And OrderConfirmed carries the correct order_id
```

`Given` sets up state, `When` is the action being evaluated, and `Then` describes an observable result. It can be written in Gherkin or readable test code; a DSL does not make a test an acceptance test by itself. The important parts are a business-meaningful scenario, verifiable facts, and an implementation running at the selected boundary.

If the written scenario and step definitions are maintained separately, they can drift: the text says “emitted once” while the code checks only that an event exists. Treat the scenario as executable specification or have an explicit way to compare them; attractive documentation is not evidence.

Gherkin organizes examples into **features** and **scenarios**. A feature usually has a name and a short description of the business purpose; each scenario states one concrete case using Given–When–Then. Cucumber runs those sentences through step definitions: `Given` establishes the starting conditions, `When` performs the action, `Then` checks the result, and `And` adds another step of the same kind. This removes the manual translation from a written story to test code, where the two versions can drift. A scenario still provides test evidence only when its steps reach the implementation at the chosen boundary and `Then` checks an observable result. (*Microservices Patterns*, Chapter 10, pp.366–368.)

In the Order Service example, one scenario places an order successfully and another rejects it because the card has expired. The `Given` step definition configures a stub participant so the saga receives the corresponding reply; later steps call the service and observe state or events at its boundary. This is an acceptance test because it asks whether a customer can place an order under those conditions, not which internal class was called. Figure 10.7 shows the feature, step definitions, Order Service, and test dependencies working together as a component test. (*Microservices Patterns*, Chapter 10, pp.366–371.)

## 20. Keep a small number of high-value end-to-end journeys

An end-to-end test runs a journey through several services, databases, and infrastructure to find wiring, routing, configuration, or integration defects that lower layers miss. It is useful for a critical journey such as placing an order and checking its final status.

But every added service and dependency brings another way to fail because of the product, environment, or test data. A test that takes minutes can fail because a database was not ready rather than because behavior changed; with hundreds of such tests, diagnosis and repetition become difficult. Keep a few representative journeys instead of duplicating every business branch at the top of the pyramid.

A compact strategy might use one customer journey for creating, checking, and cancelling an order, while checking enum, validation, and transition branches below. When an end-to-end test finds a bug, add a regression test at the lowest layer that still catches it. Retain the end-to-end test if it protects wiring or a flow that only the whole system can observe.

An end-to-end test can drive a browser UI or mimic a user action such as uploading a file; it joins several services and infrastructure to check a real journey. When a Customer Service change could affect the Helpdesk or web shop, a journey across those services can reveal wiring and compatibility defects that isolated service tests miss. The trade-off is a slower service pipeline if every change must deploy the whole system for all end-to-end tests. Keep a few high-value journeys and use narrower boundary checks for faster diagnosis.

The book illustrates two ways to place end-to-end tests in a pipeline. The simplest appends an end-to-end stage to the Customer Service pipeline: build → unit tests → service tests → end-to-end tests. But if the journey calls Helpdesk and the web shop, the team must choose whether to use their production versions or the new artifacts under test. Another design gives each service its own build, unit-test, and service-test stages, then fans them into a shared end-to-end stage. This avoids every pipeline rebuilding and deploying the whole system; the shared stage still needs a compatible set of versions and a deterministic integration environment. “Fan-in” describes pipeline wiring; it does not choose versions or make tests independent of the environment.

End-to-end tests can remain manageable with one or two services; as more services and one-test-per-story additions accumulate, the number of combinations can grow like a Cartesian product. Newman recommends keeping a very small set—even the low double digits for a complex system—for high-value journeys such as ordering a CD, returning a product, or creating a customer. Teams should agree on and jointly own these journeys; other business branches belong in isolated service tests. A passing test shows that the journey worked in the combination tried, not that every permutation is safe.

As a team improves CDCs, monitoring, and deployment, it can reduce pre-production E2E testing; in some systems, older E2E journeys become semantic monitoring in production to check outcomes that matter to users. While learning contracts and building operational capability, E2E tests can act like training wheels: a useful safety net while the team trades some release speed for lower risk. The right amount also depends on the organization’s risk appetite. Even extensive pre-release testing cannot prove that every defect has been removed, so production monitoring and remediation still matter.

Figure 10.8 puts E2E at the top of the pyramid: the test must start the whole application and the services and infrastructure it needs. Each added dependency makes setup slower and adds another way to fail because of the environment, so the suite becomes slow, brittle, and costly to develop. The book recommends only a small number of E2E tests, rather than one large test for every story. A **user-journey test** can create an order, revise its quantity, and then cancel it; other business branches stay in component or lower-level tests.

Listing 10.17 describes that journey in Gherkin. One scenario contains several consecutive actions and checks the outcome after each: the order is created, its total changes when items are added, and its state becomes `CANCELLED`. It is still a business-facing acceptance test, but it is end-to-end because the steps run through the whole application rather than one service. To run it, FTGO uses Docker Compose to start every service; even the book’s sample application takes around four to five minutes to start the containers and run the tests. That timing describes the book’s example, not every system. As the number of services grows, prefer narrower tests and retain E2E for high-value journeys that lower layers cannot observe end to end. (*Microservices Patterns*, Chapter 10, pp.375–376.)

## 21. Data and persistence tests need repeatable state

A persistence test should establish an initial condition and read the state after an action. For example, create a clean authorization table, call the repository to save `AUTHORIZED`, and read it back through the product’s read path. If the test only mocks a SQL driver and asserts that code called `Exec`, it has not proved the SQL is valid, the mapping is correct, or the real constraint works.

Shared fixtures can make tests seem faster at first but introduce order dependencies. Test A changes a fixture and test B accidentally depends on that result; they pass individually and fail when run in parallel. Create data per test, use unique IDs, isolate a schema/transaction, and clean up when possible. If an action sends email, calls payment, or publishes an event, rolling back the database cannot undo that side effect.

A test does not have to choose between a fully mocked system and production itself. It might use a real database with a stubbed provider, a real broker with a fake downstream consumer, or a real service with a fake HTTP provider. Choose the real dependency set according to the semantics that need verification.

The Chapter 10 persistence example tests `OrderRepository` with a real database through JPA. Its lifecycle can include Setup—create the schema and establish known state; Execute—perform the database operation; Verify—read state back and check the object; and optional Teardown—roll back changes when the test setup requires it. Listing 10.1 uses two transactions: the first saves an Order, and the second loads it and checks its state, restaurant ID, consumer ID, and line items. Reading in another transaction prevents the test from merely seeing an object still held in the persistence context. The example relies on JPA to create the schema and does not depend on preexisting database state, so it does not roll back its changes; that is the book’s setup choice, not a rule for every database test. (*Microservices Patterns*, Chapter 10, pp.351–352.)

Because the test needs engine semantics rather than just repository calls, the database must actually run during the test. The book suggests starting a dedicated instance in a Docker container and mentions the Docker Compose Gradle plugin as one way to automate service startup. MySQL can be run the same way for a persistence integration test. The plugin is part of the source-era toolchain; the principle is to control the engine version and fixtures so the test is repeatable. (*Microservices Patterns*, Chapter 10, p.352.)

## 22. Test faults within a controlled boundary to expose partial failure

The happy path shows only what happens when every dependency responds under favorable conditions. A distributed flow needs targeted cases: a timeout after a side effect may have committed; a transient error response; a message delivered twice; an unavailable dependency; invalid data; or one successful step followed by a failed step.

For Checkout and Billing, test the cases separately: Billing has not processed the request; Billing authorized the payment but the response was lost; or Billing explicitly declined. These require different handling. A timeout means the result is unknown; a decline is a business result; unavailability may allow a retry within the deadline. Treating all three as “payment failed” can cause a second authorization or incorrect compensation.

Fault injection is useful when its scope, stop condition, and impact are controlled. Injecting delay or errors into a test dependency can verify deadlines, pending state, and retry policy. But a test that injects one fault does not prove resilience against every kind of failure; do not run experiments with production data and side effects unless they are explicitly designed and controlled as an operational activity.

When the question is whether the organization can recover, an exercise can move from one simulated dependency to a real failure domain. Newman describes Google's DiRT, where teams rehearse disasters such as losing a data center, and Netflix tools as they existed when the book was written: Chaos Monkey randomly disrupts machines, Chaos Gorilla simulates losing an availability zone, and Latency Monkey adds network delay. These names and implementations are historical examples, not a checklist every team must adopt. Each exercise needs a specific hypothesis, the smallest practical blast radius, an owner, a stop condition, and a recovery path that has been rehearsed; begin in a test environment or a tightly bounded production slice.

## 23. Flaky tests weaken the signal

A test is flaky when the same code and intent sometimes pass and sometimes fail because scheduling, time, network, or state is uncontrolled. If a team gets used to rerunning until green, it gradually accepts real failures being hidden by retries—a form of normalization of deviance.

When a test fails, first preserve logs, seeds, dependency versions, and environment details to find the cause. Separate product assertions from setup, make test data independent, use synchronization rather than fixed sleeps for concurrency tests, control the clock when time is an input, and avoid relying on an unstable external test API when it is not the SUT. Martin Fowler, as cited by Newman, recommends shrinking and fixing flaky tests; if they cannot be fixed immediately, take them out of the blocking suite rather than rerunning until they happen to pass. Avoid multiple threads where possible, stabilize the environment, move checks to a smaller scope, or change the SUT to make it easier to test. If a test is temporarily disabled to unblock the pipeline, record an owner, reason, and repair deadline; do not silently discard it.

Rerunning alone is not a fix. If the defect is nondeterministic code or a race, a rerun may hide a regression. If the harness is defective, show that the revised harness still observes the behavior it is meant to protect.

Newman connects accepting intermittent test failures as normal with “normalization of deviance,” a term Diane Vaughan analyzes in The Challenger Launch Decision: Risky Technology, Culture, and Deviance at NASA (1996). The chapter’s footnote cites that book.

## 24. End-to-end and large-suite ownership must be explicit

The service team should own its unit, integration, and contract tests: it understands the adapters, schema, and how to reproduce a defect. A cross-team end-to-end test needs shared ownership; every team must know its part, have a path to report failures, and be able to fix them. Assigning the whole suite to QA or a central team without giving them authority to change services creates a bottleneck and separates knowledge from the code.

The opposite extreme is a free-for-all: if every team adds E2E cases without anyone watching the shared suite’s health, it can grow into a test snow cone and failures may be dismissed as somebody else’s responsibility. Newman recommends treating the shared suite as a codebase with joint ownership: teams can contribute journeys, but share responsibility for suite reliability and runtime.

A system can have one representative E2E journey for the core checkout path instead of hundreds of tests that repeat every permutation. Business rules still need coverage, but most can be checked through a service entry point or contract boundary. Put an E2E test in a slower pipeline only when it adds evidence, not merely because it is considered a “higher-level test.”

Ownership includes test data and environments. The responsible people should know which versions a test calls, who can change fixtures, how to inspect logs/traces on failure, and when an obsolete suite can be removed. If nobody owns a failure, a red pipeline will soon be ignored.

## 25. Performance and stress tests need a measurable target

A performance test needs a meaningful workload: request rate, payload size, data distribution, concurrency, and duration. A stress test asks how far the system can go before latency, error rate, queue depth, or saturation exceeds a threshold. A benchmark using one small request does not show the capacity of a production workload.

Set thresholds from an SLO or service requirement—for example, a target p95 latency at expected load—not only a maximum requests-per-second number. Observe dependencies as well as the service because a database pool, lock, broker, or downstream may be the limiting factor. Use an environment sufficiently similar to answer the question; if CPU, storage, or topology differ, state that limit when interpreting results.

Synthetic load can cover code paths but does not create the same state coverage as real traffic. Increasing load on a mutable system may send emails, charge cards, or fill a database. Use a dataset, sandbox, and isolated side-effect sink; if testing in production, define safe operations, traffic limits, a stop plan, and reconciliation first.

Some requirements are often called “nonfunctional,” even though they describe how the system serves people: page latency, concurrent-user capacity, accessibility for people with disabilities, or protection of customer data. This chapter calls them cross-functional requirements (CFRs) because they often emerge from work spanning services and teams. Some can only be fully assessed in production, but tests can still show whether the system is moving toward measurable goals.

Assess CFRs at the right scope. A payment service may need higher availability than recommendations; a ten-minute recommendation outage might be acceptable if the core business flow continues. CFR testing should also follow the pyramid: an end-to-end load test may expose a bottleneck, after which a smaller test can target the service or dependency responsible. Accessibility can sometimes be checked quickly by inspecting rendered HTML for the right controls, with no network round trip. Define CFRs early and revisit them as architecture, load, or usage changes.

A microservice design can turn an operation that once made one database call into three or four network calls plus several database calls. With a synchronous call chain, one slow service slows the whole journey. Performance testing should therefore start before the final days before launch: test individual services as well as core journeys, and gradually increase simulated users to see how latency changes with load.

Results are useful only when their conditions are understood. The closer data, machine count, configuration, and topology are to production, the easier the comparison; differences can create false positives or false negatives. If cost makes it impractical to run every test on every commit, run a smaller subset daily and a larger one weekly, but inspect the results. Set targets in advance so the build can go red or green, and use observability tools similar to production to compare behavior across environments.

## 26. Post-deployment checks and canaries add evidence outside a hermetic environment

A post-deployment smoke test checks minimum readiness: a health endpoint, a required dependency connection, or one safe operation. It does not confirm all business logic and is not necessarily the same as a long-running production test. Production tests observe the running system, but a rollout can leave several binary and configuration revisions in the same environment.

A canary sends a small portion of traffic to a new version for a deliberate period, compares signals with a control, then decides whether to continue, stop, or roll back. It may reveal defects that appear only with real inputs, state, and traffic. A canary is not a deterministic test and will not catch every fault; metrics need to reflect important behavior, be split by version, and have clear stop rules.

If 5% of traffic goes to a canary and the canary fails 20% of its requests, release-related errors may account for about 1% of total traffic if load is evenly distributed. This is only an illustration; it ignores uneven load, different severities, data leaks, and cohort-specific impact. Do not rely on a system-wide aggregate, because errors in a small population may be hidden by the rest.

Traffic replay/teeing also needs care. A request copy may inflate cache hits or share unexpected state; a billing flow may trigger real charges. Canary and production testing must control side effects, reconcile data, and provide a path back to a known-good state.

A smoke test should be part of the standard deployment command so every deployment checks minimum readiness: the service starts, required dependencies connect, and a safe operation crosses the boundary. This checks the deployment in its target environment; it does not replace business tests.

Keep a post-deployment smoke test distinct from an end-to-end user journey. A smoke test asks whether the new deployment starts and can perform a minimal safe operation; an E2E test starts several services and their infrastructure to complete a business journey. FTGO uses Docker Compose to run the whole application for E2E tests, so that is a separate, slower suite rather than a small health check in every deployment command. (*Microservices Patterns*, Chapter 10, pp.375–376.)

Blue/green keeps two versions deployed at once, but sends real traffic to only one. Deploy the new version alongside the running one, smoke-test it in place, then switch traffic when it is ready. Keeping the old version for a short time gives a fast fallback. This requires routing traffic to two host groups and enough capacity to run both; DNS or load-balancer changes can make the switch nearly invisible when the mechanism supports it. Two versions alone do not guarantee zero downtime: database migrations, sessions, configuration, and compatibility still matter.

The book’s Customer Service example starts with v123 serving production traffic. Deploy v456 alongside it without sending user traffic to v456; after its smoke tests pass, redirect traffic and keep v123 briefly as a fast fallback. This separates **deploying** a version from **releasing** it to users. The switch is safe only if both versions remain compatible with the data and dependencies they use. (*Building Microservices*, Chapter 7, pp.148–149.)

A canary differs because both versions may receive different traffic shares for a longer period. Observe latency, error rate, and business outcomes, then increase, decrease, or stop the new version’s share. One option is shadow traffic: copy production requests to the canary, compare both results, but return only the result from the version serving users. Both versions then see the same input, but this is more complex and risky for non-idempotent operations: a replay can send another email, create another transaction, or mutate state twice.

Canary analysis needs a baseline representing the version already serving users. A recommendation service might meet its latency target while producing worse recommendations, so the book also compares business outcomes such as expected sales rather than checking only for successful HTTP responses. Start with a small traffic share, observe for a deliberate period, then increase it or roll back. Traffic percentages, observation time, and routing make a canary more flexible than blue/green, but also require more setup and resources. (*Building Microservices*, Chapter 7, pp.149–150.)

More pre-release tests can help reduce defects that reach users, but they cannot reduce risk to zero. The chapter frames this choice alongside MTBF (*mean time between failures*) and MTTR (*mean time to repair*). Tests try to prevent some failures; monitoring, rollback, and incident response help detect and recover faster when a failure still occurs. The author observes that many teams add tests while investing little in production monitoring and recovery. Weigh the value of another test against the ability to shorten the impact of an incident; the right investment depends on the real consequences of failure and the product’s goals.

## 27. A sample pipeline organized by boundary

| When | Evidence | Why it belongs here |
| --- | --- | --- |
| When business logic changes | Unit/service tests for rules and state transitions | Cheap, isolated, and points to the failing branch |
| When a consumer changes | Consumer contract test generated from the real client | Finds a changed request/response without running the whole provider |
| When a provider changes or a Pact arrives | Provider verification with a local/CI app and state fixtures | Compares current code with contracts published by consumers |
| Before integrating the artifact | Adapter integration test with the needed DB/broker | Checks real product semantics at a specific boundary |
| Before release | Selected component and user-journey E2E tests | Checks wiring and critical journeys |
| During rollout | Smoke/canary signals by version and SLO | Observes real behavior and limits blast radius |

The pipeline can vary with feedback speed, cost, and risk. Do not rerun every tier for a documentation-only change; conversely, do not skip provider verification because consumer unit tests pass. Contract pipelines are most useful when both provider and consumer know which interaction failed, who needs to fix it, and which version is safe to deploy.

## 28. Follow a change from contract through rollout

Checkout v1 accepts `APPROVED`; Billing v1 emits that value. Billing v2 now wants to call the same state `AUTHORIZED`.

1. Checkout’s consumer test still sends the same request and handles the old response. The Pact artifact records the `APPROVED` expectation.
2. Provider verification runs that contract against Billing v2. If Billing returns only `AUTHORIZED`, the verifier reports a mismatch before deployment.
3. Billing v2 is updated temporarily to satisfy both old and new consumers, or it exposes a new response with a clear compatibility strategy.
4. Checkout v2 changes its interpretation, its consumer test produces a new contract, and both contracts are verified against the provider.
5. Before removing `APPROVED`, check production consumers/versions and confirm a rollback path remains.

The outcome does not depend on which enum name sounds better. It depends on whether both versions have the same observable behavior while migration is in progress. A contract test finds a specific interaction; a component/E2E test adds broader behavior checks; a canary checks a release against some live traffic. They produce different kinds of evidence.

If Checkout v1 used a hand-written mock unrelated to any contract, both unit suites could pass even though provider verification does not exist. Add a consumer contract at the client boundary and put verification into CI; do not update the mock to the new value and treat two green suites as compatibility evidence.

## 29. Change one condition: Billing held the payment, but the response disappeared

Suppose Billing v2 receives the command, successfully authorizes the transaction, but the response is lost on the network. Checkout times out.

**We cannot conclude that authorization did not happen.** A provider contract describes a successful response for a prepared state; it does not check a lost response after a side effect. Add a separate test for “the request committed, but the caller does not know the result”: use a stable idempotency key, query state or reconcile, and confirm that a retry does not create a second authorization. If the condition changes to Billing explicitly returning `DECLINED` before any side effect, Checkout may mark the order failed according to business policy. If Billing never received the request, retry policy within the deadline may apply. Each condition needs its own outcome.

The key boundary is between “the provider did not act” and “the provider acted but the caller does not know.” A test should preserve the request ID, initial state, side-effect time, and observed response so the conclusion can be checked; asserting only HTTP 504 is not enough.

## 30. Check your understanding: are two green unit suites enough?

**Question:** Billing’s unit tests pass when it emits `AUTHORIZED`; Checkout’s unit tests pass when it receives `APPROVED`. Is there evidence that the services are compatible?

**Answer:** No. Each suite proves behavior with its own fixture. Checkout’s old fixture is not an expectation from a shared interaction, and the current provider has not been run against that contract. Add a consumer contract test for the request/response the real client uses, run provider verification when Billing changes, and ensure the pipeline checks compatibility with the provider version in production. These checks do not replace a component test for the adapter, persistence/integration tests, or a few E2E tests for important business flows.

## 31. Choose tests by risk and feedback path

Before adding a test, write down the question it should answer: which behavior could cause harm if it changes, which boundary would expose a defect, and what is the cheapest layer that can still observe it? Then choose real or replaced dependencies, initial state, expected result, meaningful failure cases, and cleanup conditions.

If a test needs many services because nobody knows which service owns the rule, the boundary may need clarification. If every small change takes minutes to discover what a formatter does, the pipeline has misplaced its evidence. If a fast test misses an enum mismatch, a contract check is missing; if the contract is green but Payment could charge twice after a timeout, a state/failure test is missing.

No fixed test ratio can replace these decisions. The goal is to make failures diagnosable, feedback fast enough for the team to act, and evidence stronger for flows where a defect causes greater harm.

Chapter 9’s summary connects these choices into a strategy: automation is foundational to fast, safe delivery; every test should identify its SUT, from one class to an application or service; test doubles help isolate behavior; and the pyramid favors many small, fast, maintainable tests while limiting slow, brittle, costly end-to-end tests. Unit tests still cannot answer questions about persistence, protocols, or service-to-service interactions; add integration or component tests where those boundaries need evidence. (*Microservices Patterns*, Chapter 9, p.347.)

Chapter 10’s Summary connects three layers into a test strategy. Use contracts as example messages to check each service adapter separately; use component tests to check one service through its API with dependency stubs; and use a small number of user-journey E2E tests to check a larger slice of the application. Each layer answers a different question. Move most business branches into component/service tests, then reserve E2E for important journeys that only the full system can verify. (*Microservices Patterns*, Chapter 10, p.377.)

A useful way to read the chapter as a whole is: fast feedback helps find defects early; CDCs give consumers and providers a clear point for discussion and reduce the need for E2E tests on every change; the E2E journeys that remain need shared ownership; and an organization must balance preventing defects before release against detecting and repairing them quickly afterward (MTBF versus MTTR). The next chapter moves from checking behavior to monitoring how the running system actually behaves.

For more on test quadrants and organizing testing, Newman recommends *Agile Testing* by Lisa Crispin and Janet Gregory. It is further reading; the quadrants should still be distinguished by whether a test supports or critiques the product, not by whether it covers a small unit or the whole system. (*Building Microservices*, Chapter 7, p.154.)

## 32. Sources and scope

- Sam Newman, *Building Microservices*, Chapter 7 “Testing”, physical PDF pp.151–174. The complete page bodies were read, including testing quadrants/pyramid, test scope, CDCs, ownership, end-to-end testing, performance/nonfunctional testing, and post-deployment checks. Figures 7-1–7-12 and their captions were visually inspected. Pact examples are retained at the mechanism level; the tool versions are not presented as current guidance.
- Sam Newman, *Building Microservices*, Chapter 11, “Resilience,” physical PDF pp.230–231: organization-wide recovery exercises and the source-era DiRT/Chaos Monkey/Chaos Gorilla/Latency Monkey examples. They illustrate controlled failure exercises; they are not recommendations for a particular toolset.
- Chris Richardson, *Microservices Patterns*, Chapter 9 “Testing microservices: Part 1”, physical PDF pp.322–329: the chapter opening, test cases/SUT/suites, fixtures and setup–exercise–verify–teardown, test doubles, four test categories, quadrants, pyramid, and the challenge of testing service interactions. Figures 9.1–9.5 were visually inspected. P330 begins Figure 9.6 on service interactions and was used only as the boundary for the next block.
- Chris Richardson, *Microservices Patterns*, Chapter 9, physical PDF pp.330–337: Figure 9.6’s consumer/provider interaction map; REST and message contracts by example; consumer suites in the provider pipeline; the book-era Spring Cloud Contract artifact workflow and Listing 9.1; deployment stages in Figure 9.9; and the Order subtotal, solitary, and sociable unit-test distinction in Figure 9.10. Figures 9.6–9.10 were visually inspected. P338 opens the next unit-testing block and is not included here.
- Chris Richardson, *Microservices Patterns*, Chapter 9, physical PDF pp.338–345: Figure 9.11 and choosing solitary/sociable tests by class responsibility; Listings 9.2–9.3 on testing the Order entity and Money value object; Listing 9.4 on saga happy and compensation paths; Listing 9.5 on the Setup–Execute–Verify domain-service test; Listing 9.6 on controller HTTP routing/responses; and the opening of event/message-handler testing on p.345. Java/Spring examples illustrate the book’s approach; the message-handler test DSL continues beyond this block boundary.
- Chris Richardson, *Microservices Patterns*, Chapter 9, physical PDF pp.346–347: Listing 9.7 uses Eventuate Tram Mock Messaging to test `OrderEventConsumer` dispatching `RestaurantCreated` to `OrderService.createMenu` without a real broker; the chapter close distinguishes what unit tests cannot establish about MySQL persistence, message channels/payloads, and service interactions, then summarizes SUT scope, test doubles, and the test pyramid. P348 begins the next chapter and is not included in this block.
- Chris Richardson, *Microservices Patterns*, Chapter 10, physical PDF pp.348–355: Figure 10.1’s FTGO REST, persistence, event, and asynchronous request/reply interactions; Figure 10.2’s integration-test layer; Table 10.1 mapping interaction styles to consumers/providers/contracts; the persistence-test lifecycle and Listing 10.1; Docker for running a database; Figure 10.3’s contract integration tests for API Gateway and Order Service; Listing 10.2’s REST request/response; and the opening of Listings 10.3–10.4 on provider/consumer adapters. P356 continues Listing 10.4 and opens pub/sub, so it is boundary-only and is not credited here.
- Chris Richardson, *Microservices Patterns*, Chapter 10, physical PDF pp.356–363: Figure 10.4 and Listing 10.5 specify an `OrderCreated` publish/subscribe contract; Listing 10.6 and Figure 10.4 show consumer-side handler and provider-side publisher tests using in-memory messaging; Listing 10.7 checks that `OrderHistoryEventHandlers` calls its DAO. Figure 10.5 and Listing 10.8 describe an asynchronous request/reply contract with command and reply channels/bodies/headers; Listing 10.9 tests `KitchenServiceProxy` with a helper that sends a command and receives a reply. P364 opens the detailed provider-side test and belongs to the next block.
- Chris Richardson, *Microservices Patterns*, Chapter 10, physical PDF pp.364–371: Listing 10.10 verifies the provider-side asynchronous request/reply handler with a mocked service; Figure 10.6 places component tests between integration and end-to-end and shows one service with dependency stubs; acceptance scenarios and Gherkin/Cucumber through Listings 10.11–10.13; in-process/out-of-process trade-offs, real infrastructure, and stubbed application dependencies; and Figure 10.7’s FTGO Order Service in Docker with MySQL/Kafka and stubbed participants. P372 was inspected only as the boundary.
- Chris Richardson, *Microservices Patterns*, Chapter 10, physical PDF pp.372–377: Listings 10.14–10.16 call Order Service over HTTP, await state with `eventually()`, and verify a domain event with `MessageTracker`; the separate Gradle/Docker Compose component-test run; Figure 10.8 and Listing 10.17’s Gherkin user journey through order creation, revision, and cancellation; and the Summary of contract, component, and E2E testing. P378 begins Chapter 11 and was inspected only as the boundary.
- Chris Richardson, *Microservices Patterns*, Chapter 9 “Testing microservices: Part 1”, physical PDF pp.322–347, and Chapter 10 “Testing microservices: Part 2”, pp.348–377. The body was read for doubles, contracts, unit/integration/component/acceptance/end-to-end tests; the HTTP, pub/sub, async request/reply, state setup, database, and Order Service examples were followed. Figures 9.1–9.11 and 10.1–10.8 were visually inspected. Java/Spring code illustrates ideas; it is not a recommendation for current dependencies or versions.
- [Pact: What is contract testing?](https://docs.pact.io/) and [How Pact works](https://docs.pact.io/getting_started/how_pact_works) — used to check consumer tests, interaction artifacts, provider verification, provider states, and message contracts; only the cited topics were consulted.
- [Pact: Verifying Pacts](https://docs.pact.io/provider) — used to check local/CI provider verification, where to stub dependencies, input validation, and publishing verification results.
- [Pact FAQ](https://docs.pact.io/faq) — used to check consumer/provider responsibilities, Broker results, production versions, and expand-and-contract migration.
- [Pact Broker: Can I Deploy](https://docs.pact.io/pact_broker/can_i_deploy) — describes matching the version about to be deployed with versions recorded in the target environment. The result depends on current deployment records and verification results. Accessed 2026-11-28.
- [Google SRE: Testing for Reliability](https://sre.google/sre-book/testing-reliability/) and [Google SRE Workbook: Canarying Releases](https://sre.google/workbook/canarying-releases/) — references for regression/system-test cost, production testing, stress tests, canaries, synthetic load, and traffic teeing. Numbers in the example are illustrative, not a prediction for a real system.

These test layers provide different kinds of confidence at different costs. A safe release usually needs evidence before deployment and controlled observation after deployment; no layer proves that the entire system is always correct.
