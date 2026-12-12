---
title: "Singletons, Global State, and Lifetime"
category: "Go"
tags: ["golang", "singleton", "global-state", "dependency-injection", "testing"]
description: "Learn how Singleton controls instance creation, why concurrent initialization can create duplicates, and when Go should use sync.Once or explicit dependencies."
updated: 2026-11-28
translationKey: "go/singletons-global-state-and-lifetime"
---

An application that calls APIs for several customers often wants to reuse its HTTP connections. Creating a new client for every request wastes connection-pool work and makes configuration harder to keep consistent. But if we use one global variable and replace its token with the current tenant's token before each request, two concurrent requests can pick up each other's credentials.

These are different needs: **the client and transport may be shared**, while **the identity configuration must belong to the right request or tenant**. From here we can see where Singleton helps and why “only one instance” does not mean “everything is safe to share.”

This note moves from the Singleton pattern in *Head First Design Patterns* to choices that fit Go. We will follow a race during instance creation, use **sync.Once** within its proper scope, separate a shared client from each tenant's configuration, and see how explicit dependencies keep tests independent. The examples are reasoned design fragments and have not been run. If you need the prerequisites, review [functions](/en/notes/go/functions/), [errors](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/).

## An application may need one shared object

An in-memory cache, logger, loaded configuration, or HTTP transport may be used by several components. Sharing can be appropriate: for example, **http.Transport** keeps connections open for later requests, while **http.Client** provides higher-level behavior such as cookies and redirects. The Go documentation recommends reusing Client and Transport; both are safe for concurrent use by multiple goroutines ([net/http](https://pkg.go.dev/net/http@go1.27.4#Client), Go 1.27.4, accessed 2026-11-27).

That does not mean **every configuration field** on a client may be changed arbitrarily while goroutines are using it. Configure a client before sharing it, then treat that configuration as immutable. Also, concurrent safety says that using an API concurrently does not corrupt its internal data structures; it does not prove that cookies or tokens from two tenants belong to the same business identity.

In the book's chocolate-boiler example, multiple boilers could lead a factory to put ingredients into one boiler but check or drain another. The Singleton intent is to limit how many objects are created and provide a shared access point. Other chapter examples include thread pools, caches, dialogs, registries/settings, loggers, and device drivers as candidates that might need one shared instance.

The question before applying the pattern is not “can we write a global accessor?” It is: **which object really needs to be shared, within what scope, and which state must remain separate?**

## “One instance” always needs a boundary

Singleton only has a clear meaning when we say what “one” is counted within:

| Scope | Example | What Singleton can guarantee |
| --- | --- | --- |
| One instance in one package of one process | One loaded immutable configuration | Callers in that scope receive the same instance |
| One instance per tenant | A client with a tenant-specific endpoint, token, or cookie | We need one instance per tenant, not one global instance |
| One instance per process or replica | A service running in four pods | There can be four instances, one per process |
| One instance across the whole cluster | Only one worker may run a job | This needs coordination between processes, not a Go Singleton |

A global pointer in one process cannot coordinate pods. If the system needs one leader across a cluster, it needs a design for distributed leases or locks, fencing, and behavior when a lease expires. Renaming a variable Singleton does not create that guarantee.

Singleton is also not the same as a global variable. In the classic description, a class has a private constructor, a static field holding its instance, and a static method that exposes it. A global variable can point to an object but does not itself limit how many objects are created. Conversely, a class made only of static methods and data may fit if it is truly a stateless utility and needs no complex initialization; in that case, we do not need to imitate a Singleton object.

In the book's Java exercise, making the class non-public only limits which callers can see it; classes in the same package can still call its constructor and create multiple instances. A `private` constructor, by contrast, restricts construction to code inside the class. The class must still retain and return the instance it has already created; otherwise, its own methods could create copies. Limiting constructor visibility alone does not enforce uniqueness: the rule for creating and retaining the instance must work together.

## The book’s pattern controls creation, not every sharing problem

The pattern's intent is **at most one instance within the chosen scope** and one access point to it. The classic Java implementation uses a private constructor, a static field, and a static accessor. “At most” matters: if the instance is created lazily, there may be no object before the first call.

In “The Little Singleton,” the book points out that a private constructor is not enough. A method inside the class can still create an instance more than once. The class must retain the instance it already created and return it on later calls.

The classic call path is: a caller invokes `Singleton.getInstance()` by class name; the static method checks `uniqueInstance`; if none exists, it calls the private constructor, stores the instance in a static field, and returns it; otherwise, it returns the stored instance. Because the accessor does not require an existing object, it solves the question “who creates the first object if the constructor is private?” Other business fields and methods remain ordinary instance members; Singleton does not mean the whole class contains only static methods. Lazy creation also means the program avoids building a resource-heavy object until someone asks for it.

Still, the pattern does not make a globally accessible object easy to replace. Every caller of the accessor can become tightly coupled to that exact object. If the object owns business state, changing its implementation or creating two variants for separate tests becomes harder than passing the dependency explicitly.

## ChocolateBoiler: one instance is not enough

The book's chocolate boiler has two flags: empty and boiled. Its constructor starts with `empty=true` and `boiled=false`; each operation changes state only when its guard is satisfied:

| Operation | Guard | State change |
| --- | --- | --- |
| fill | empty=true | empty=false, boiled=false |
| boil | empty=false and boiled=false | boiled=true |
| drain | empty=false and boiled=true | empty=true, boiled=false |

The exercise that follows asks two things: what can go wrong if an application creates multiple `ChocolateBoiler` objects, and how to change the class so there is only one. It is a prompt to apply the pattern; the code answer has not appeared on this page. Multiple boilers could split one process across objects: one step fills boiler A while a later check or drain uses boiler B, so neither object holds the full truth about the process.

The chapter then describes 500 gallons of chocolate spilling after the controller starts using multiple threads. This is an initialization race: if two threads both see `uniqueInstance == null`, each can create a boiler and return it to its caller. The static field eventually keeps only one pointer, but a thread that already received the other boiler can still use it. The code-magnet exercise asks readers to trace the order of `getInstance()`, `fill()`, `boil()`, and `drain()` across two threads; its answer appears later. This differs from races inside methods after all callers already share one instance.

Suppose fill checks isEmpty() and then sets empty=false. If two goroutines call fill, both may observe the empty boiler before either updates the flag. Singleton makes both calls operate on **the same boiler**; it does not serialize the two checks and updates.

It gets more complicated if fill and drain run at the same time. A lock must protect the related state transitions, not merely the pointer lookup in the accessor. If heating or pumping ingredients takes a long time, holding a mutex throughout the physical operation can block for too long; the design needs to separate the state decision from I/O and make ownership of the process explicit.

There are two separate questions:

1. How many instances are created?
2. Which operations on that instance may run concurrently?

Singleton answers the first. A mutex, actor, transaction, or business protocol may be needed to answer the second. None of these mechanisms replaces the others.

## Lazy initialization can create two instances

The book's first version checks uniqueInstance; if it is null, the code creates an object and stores it. The first ChocolateBoiler solution uses this path: a static `uniqueInstance`, a private constructor, and `getInstance()` that creates the object if absent and returns it. That handles sequential calls, but it does not synchronize the check-and-create step. With one execution thread, this looks correct; with two threads, the sequence can be:

| Step | Thread 1 | Thread 2 | uniqueInstance |
| --- | --- | --- | --- |
| 1 | Checks and sees nil |  | nil |
| 2 |  | Checks before Thread 1 writes and also sees nil | nil |
| 3 | Creates object A and stores A |  | A |
| 4 |  | Creates object B and overwrites it with B | B |
| 5 | Returns A | Returns B | B |

Thread 1 still holds A, while thread 2 holds B. Later, the accessor usually returns B, but that does not take A away from the caller that already received it. This is how an instance-creation race can break the assumption that the whole controller is using one boiler. Checking the pointer twice does not make “check, create, and store” atomic.

This explains the chocolate-boiler incident introduced earlier: two threads can receive two boilers while they race through `getInstance()`, then call `fill()`, `boil()`, and `drain()` on separate objects. The `uniqueInstance` field eventually points to one boiler, but it cannot take away the object already returned to the other thread. The code-magnet exercise asks readers to interleave the calls from both threads; its answer appears later in the chapter. If every caller truly receives the same instance, races inside its methods remain a separate problem.

In Go, the equivalent unlocked code also has a data race between reads and writes to the package variable:

~~~go
var shared *Cache

func CacheInstance() *Cache {
    if shared == nil {
        shared = new(Cache)
    }
    return shared
}
~~~

Adding a mutex only around the read or only around the write is also insufficient; the entire decision “if absent, create and store” must use one synchronization mechanism. If one goroutine writes data while another may read or write it, those accesses must be synchronized; multiple goroutines reading immutable data do not need a lock ([Go memory model](https://go.dev/ref/mem), Data-race-free programs and Once sections).

## Go offers several initialization choices; choose by cost and failure behavior

In Go, packages initialize according to their dependency order; package variables and init functions are initialized sequentially in one goroutine before main starts ([Go specification on package initialization](https://go.dev/ref/spec#Package_initialization)). The memory model states that completion of all init functions is synchronized before main.main ([Initialization](https://go.dev/ref/mem#Initialization)). This is a startup guarantee for packages, not a mutex protecting an object after the program begins serving requests.

An init function may still start a goroutine, and that goroutine can run concurrently with later initialization. So “init runs sequentially” does not mean every side effect started by init is outside concurrency. Importing a package also triggers its initialization, which makes hidden network or state setup in init difficult to see in the startup order.

We can choose among three common approaches:

| Approach | When it fits | Limitation to remember |
| --- | --- | --- |
| Eager initialization in the composition root | A lightweight dependency, available configuration, application-owned lifetime | The application pays the construction cost even if unused |
| Eager package variable | A cheap immutable value with no initialization error | Importing the package also brings initialization and side effects |
| sync.Once or sync.OnceValue | Lazy initialization exactly once in one process | It does not provide retry, reset, cleanup, or locking for the object's methods |

Initialization in init or a package-level initializer may run before the application reads file configuration, receives a context, or sets up logging. init functions do not return errors that a normal constructor caller can handle. Therefore, for environment-dependent or fallible resources such as opening a remote connection, it is usually easier to control initialization when the composition root calls a constructor that returns an error.

The book presents a synchronized accessor, eager initialization, and double-checked locking for Java. For the chocolate boiler, its answer chooses a synchronized accessor because performance is not a concern; eager initialization also fits because the boiler will always be used; double-checked locking is too complicated for that case. Do not copy the Java mechanism directly into Go. Go has sync.Once for lazy initialization; the least hidden option is often to construct a dependency at application startup and pass it to callers.

`synchronized getInstance()` locks the class while checking for and creating the instance, so two threads cannot both take the creation branch. Because it is synchronized, every call still acquires the lock; once the instance exists, that lock is no longer needed for creation. The book warns that synchronizing a method in a high-traffic call path can reduce performance by a factor of 100. Treat that number as the book's warning, not a benchmark for every runtime; optimize only when measurements in the application show that the lock is a real bottleneck. Eager initialization removes the lazy check and relies on the JVM completing class initialization before threads use the static field; it also creates the object even if it is never requested.

The `getInstance()` lock protects the **access and creation point**; after the method returns, it does not hold a lock while callers run `fill()`, `boil()`, or `drain()`. It prevents two instances caused by an initialization race; it does not protect every boiler state transition.

The book's double-checked locking first checks for an instance before acquiring a lock, acquires the lock if none exists, then checks again inside the lock before creating it. The second check prevents two threads from creating separate instances after waiting for the same lock. The Java example also needs volatile for safe publication starting with Java 5; the technique is unsafe on earlier Java versions discussed by the book. The chapter's final assessment calls it overkill when the boiler has no performance problem and requires Java 5 or later. This teaches us that check-and-create is one operation that needs synchronization; it is not a formula to port into Go. In Go, use a standard mechanism such as sync.Once or construct the dependency explicitly, and optimize only after measuring a real cost.

In the exercise solution, the book adds `private static ChocolateBoiler uniqueInstance`, a `private` constructor, and `public static getInstance()` that constructs the object when the field is null and then returns it. The two-thread trace shows both threads can read null, assign `object1` and `object2` in turn, and receive different references. The final discussion compares three options: a synchronized accessor is straightforward when performance is not a concern; eager initialization fits because the boiler is certainly used; double-checked locking is too complicated for this example and requires Java 5 or later.

## sync.Once runs only the initializer once

sync.Once handles the case where “several goroutines request initialization at the same time.” Each Once instance runs its body at most once; other calls to Do wait for the body to finish. Completion of the body is synchronized before another Do call returns. A Once must not be copied after its first use ([sync.Once](https://pkg.go.dev/sync@go1.27.4#Once), Go 1.27.4).

~~~go
var (
    clientOnce sync.Once
    sharedHTTP *http.Client
)

func SharedHTTPClient() *http.Client {
    clientOnce.Do(func() {
        sharedHTTP = &http.Client{Timeout: 5 * time.Second}
    })
    return sharedHTTP
}
~~~

On the first call, one goroutine creates the client. Other goroutines do not run the initializer again and continue only after it finishes. Later calls receive the same pointer.

This protects only **one-time initialization**. If sharedHTTP points to an object with mutable fields, calls to Do do not lock those fields for you. Do not change Timeout, Transport, or other configuration after sharing the client.

Two cases need a decision up front:

- If the initializer panics, Once considers that run finished; later calls do not retry the body. If OnceValue or OnceValues panics, the returned function panics again with the same value.
- If the initializer returns an error and we store it in a package variable, later calls receive that same error. sync.OnceValues (available since Go 1.21) also memoizes the pair of results, including the error; it is not a retry mechanism.

If a temporary failure must be retried, design retry policy in an owner that can observe context, time, attempt count, and cleanup state. Do not expect sync.Once to infer when it should reopen.

## Share an HTTP client, keep tenant configuration separate

We want to reuse the connection pool while each tenant has a different URL and token. Sharing an http.Client is reasonable because the client and transport support concurrent use; sharing a currentToken variable and changing it before each request is not.

The example below keeps tenant configuration in a separate service object. TenantConfig contains data only; URL validation and request creation belong to the constructor and service. Assume BaseURL is a root URL with no query or fragment; the code illustrates the main flow, has not been run, and omits imports:

~~~go
type TenantConfig struct {
    BaseURL string
    Token   string
}

type TenantAPI struct {
    client *http.Client
    config TenantConfig
}

func NewTenantAPI(client *http.Client, config TenantConfig) (*TenantAPI, error) {
    if client == nil {
        return nil, errors.New("HTTP client is required")
    }
    base, err := url.Parse(config.BaseURL)
    if err != nil || base.Host == "" ||
        (base.Scheme != "https" && base.Scheme != "http") ||
        base.RawQuery != "" || base.Fragment != "" {
        return nil, fmt.Errorf("invalid tenant base URL %q", config.BaseURL)
    }
    if config.Token == "" {
        return nil, errors.New("tenant token is required")
    }

    config.BaseURL = strings.TrimRight(config.BaseURL, "/")
    return &TenantAPI{client: client, config: config}, nil
}

func (api *TenantAPI) GetInvoice(
    ctx context.Context,
    invoiceID string,
) (*http.Response, error) {
    target := api.config.BaseURL +
        "/v1/invoices/" + url.PathEscape(invoiceID)
    req, err := http.NewRequestWithContext(
        ctx, http.MethodGet, target, nil,
    )
    if err != nil {
        return nil, err
    }

    req.Header.Set("Authorization", "Bearer "+api.config.Token)
    return api.client.Do(req)
}
~~~

The application creates the client once, then creates two wrappers with separate data:

~~~go
sharedHTTP := &http.Client{Timeout: 5 * time.Second}

tenantA, err := NewTenantAPI(sharedHTTP, TenantConfig{
    BaseURL: "https://api.example.test/tenant-a",
    Token:   tokenA,
})
if err != nil {
    return err
}

tenantB, err := NewTenantAPI(sharedHTTP, TenantConfig{
    BaseURL: "https://api.example.test/tenant-b",
    Token:   tokenB,
})
if err != nil {
    return err
}
~~~

A's request is built with A's URL and token; B's request uses B's. The wrappers share the client, not the tenant identity configuration. When calling GetInvoice, the caller still has to read and close resp.Body; sharing a client does not transfer ownership of response bodies elsewhere.

In production, if a cookie jar, redirect policy, TLS settings, or transport configuration differs by tenant, one shared http.Client may no longer be the right boundary. We can create a client per tenant while reusing the same Transport if the connection policy truly is shared. A cookie jar can be safe for concurrent use yet semantically wrong if one tenant's cookies are used for another; concurrency safety is not identity isolation.

## The composition root makes dependencies visible

A package-level global accessor lets any package obtain a client or configuration silently. When we read a handler, we cannot tell which tenant it depends on, who created the dependency, who may replace its configuration, or who must close the resource.

At the composition root—the place that reads configuration and assembles the application—we can create sharedHTTP, tenantA, and tenantB, then pass the right wrapper to each tenant's service. The dependency appears in a constructor or service field. Each service receives what it needs instead of looking up global state.

If an application has only one tenant, the root can still create one TenantAPI and pass it to the handlers. When a second tenant is added, we add another instance and route by tenant ID; we do not change a global object's currentTenant. If the tenant count changes over time, a registry with explicit locking and create/delete rules is a better fit than a fixed Singleton.

This is an architectural choice, not required Go syntax. Go review guidance says an interface usually belongs to the package that consumes its values; that is design guidance, not a language rule ([Go Code Review Comments: Interfaces](https://go.dev/wiki/CodeReviewComments#interfaces)). The Google Go Style Guide also recommends starting with the simplest standard mechanism and adding abstraction only when there is a reason ([Least mechanism](https://google.github.io/styleguide/go/guide.html#least-mechanism)). If a dependency is cheap, immutable, and never needs replacement, passing it through several layers may create useless boilerplate. Use explicit wiring when it makes ownership, configuration, testing, or implementation choice clearer.

## Parallel tests expose global state

Consider two parallel tests. Test A needs tenant A; test B needs tenant B:

| Time | Test A | Test B | Global variable |
| --- | --- | --- | --- |
| 1 | Sets currentTenant = A |  | A |
| 2 | Pauses before calling the API | Sets currentTenant = B | B |
| 3 | Resumes and sends a request |  | B |

Test A sends token B. If both tests read and write the variable without synchronization, there is also a data race. If we add a mutex only around each individual read or write, the logic bug can remain because the value may change between preparation and use. Locking the entire request may serialize the tests, but it does not make the design easier to understand and reduces concurrency.

testing.T.Parallel() allows tests to run concurrently with other parallel tests after non-parallel tests finish. t.Cleanup closes a server or returns a resource after the test and its subtests finish, in last-in-first-out order; it does not give each test a separate copy of global state ([testing.T.Parallel](https://pkg.go.dev/testing@go1.27.4#T.Parallel), [testing.T.Cleanup](https://pkg.go.dev/testing@go1.27.4#T.Cleanup), Go 1.27.4).

With explicit dependencies, each test creates a TenantAPI from its own configuration and can use its own test server. Test A does not need to reset a global token so test B can use a different value. If we need to replace HTTP behavior, a small test-owned http.RoundTripper can be passed to the client; the interface should belong to the consuming package and include only the operation it needs.

Do not add ResetSingletonForTest and call it before each test by default. Resetting while another test is running can create a race or let one test change another test's dependency. Creating a new object within each test's scope is usually clearer; Cleanup only closes resources owned by that test.

## Singleton does not manage lifetime

Creating exactly one instance does not tell us who closes it, when it stops accepting requests, or whether a startup failure may be retried. A local cache Singleton may not need Close; an HTTP client may need its owner to close idle connections as the application shuts down. CloseIdleConnections closes keep-alive connections that are idle but does not interrupt connections currently in use ([http.Client.CloseIdleConnections](https://pkg.go.dev/net/http@go1.27.4#Client.CloseIdleConnections)). That responsibility belongs to the application-lifetime owner; it does not appear automatically because we used an accessor.

If initialization partially fails, the initializer must say who closes the resources already opened. If sync.Once memoizes an error, a later call does not automatically get a retry. If the application needs ordered shutdown, the composition root can keep resources in an application object and close them at one place that can inspect errors.

Also avoid copying a struct that contains sync.Once after the Once has been used. If the Singleton holds a mutex or mutable state, its methods still need a synchronization contract. When the object becomes difficult to replace, reset in tests, or starts to own several responsibilities, that is a sign to separate lifetime management from business logic.

## Keep Singleton’s limitations in the right scope

The book describes several Java problems; we keep the design lessons without applying those runtime details directly to Go:

- **Class loaders:** in Java, each class loader has its own namespace, so loading a class twice can yield more than one Singleton. This illustrates that “one” is bounded by the code-loading mechanism. In Go, a package is initialized once in a linked program; another process or replica still has its own instance.
- **Static-only class:** the book notes that static initialization across several Java classes can create hard-to-find order bugs. Go has explicit package dependency initialization, but init side effects can still hide dependencies; do not move complex setup into a package initializer just to avoid an object.
- **Reflection and serialization:** depending on the mechanism and runtime, reflection can invoke a private constructor and deserialization can rebuild an object without following the ordinary creation path; either may create another instance. A Java enum Singleton avoids some of these problems with one `UNIQUE_INSTANCE` constant; callers access `Singleton.UNIQUE_INSTANCE` instead of calling a constructor. The guarantee remains within the loaded enum type; it does not create one instance across class loaders or processes. Go has no Java enum-object in this form, so do not copy that solution into Go.
- **Subclassing:** a private constructor makes extension difficult; making it public again lets callers create more instances. One static slot in the base class does not automatically create a “one per subtype” rule; that requires a subtype registry. The registry adds complexity and fits only when there is a real need.
- **Coupling and Single Responsibility:** a class that manages its instance and does business work has two reasons to change. Callers that find a global object directly are also coupled to that implementation.
- **Global variables:** they provide a way to access a value but do not limit the number of objects; broad use can create many sources of state and hard-to-trace side effects. Singletons can also be overused, so the book recommends restraint.

These points do not mean every package-level variable is bad. A constant or a constructed, immutable configuration differs from a global variable that requests overwrite. Ask who reads and writes it, for how long, under which identity, and how it can be isolated in tests.

## Choose by the actual requirement

| Requirement | Usually easier to control with |
| --- | --- |
| Reuse a connection pool with no per-tenant configuration | Create one client/transport at the composition root and share it |
| Lazy initialization, no error, and truly needed once | sync.Once or sync.OnceValue |
| Cheap setup needed before startup | Construct at the composition root; use a package variable only for a simple immutable value |
| Initialization can fail, retry, or must shut down in order | An explicit constructor and owner that return errors |
| Each tenant has a different token or endpoint | One wrapper/configuration per tenant; do not replace global state |
| One worker across multiple replicas | Distributed coordination with leases/fencing; not an in-process Singleton |

The Design Toolbox recalls that Singleton provides at most one instance in an application and a global access point. Java uses a private constructor with a static field/method; when choosing an approach for a multithreaded application, consider both performance and resources. The book reminds readers to account for multithreading in every application. The recap warns about double-checked locking on old Java, multiple class loaders, and introduces enums. Just before it, a Brain Power exercise asks readers to rework ChocolateBoiler as an enum; this is a Java exercise, not a Go implementation recipe. In Go, the practical lesson is to decide scope and lifetime before choosing a mechanism; sync.Once is not a universally “more optimized” Singleton.

The chapter crossword reviews these answers: **Choc-O-Holic**, **Milk**, **Boiler**, **Double-Checked**, **Class**, **One-of-a-Kind**, **Private**, **Class Loader**, **Statically**, **Lazy**, **Hershey**, **Instance**, **Multithreading**, **Global Access Point**, **Enum**, **Constructor**, and **Itself**. This is vocabulary review, not a design checklist for Go.

## Check your understanding

Two handlers for tenants A and B run concurrently. They share one http.Client, but each handler has a TenantAPI built from its own configuration. While a request is running, some code changes sharedClient.Timeout or replaces a token in a package-level variable. What stays safe, and what does not?

**Answer:** Go's documentation permits multiple goroutines to use an http.Client concurrently; sharing a transport to reuse connections is reasonable when its connection policy is the same. That does not make a global token request-scoped, nor does it make changing client configuration after sharing a sound design. Keep the token in the tenant wrapper or the individual request. Finish client configuration before sharing it. If tenants need different timeouts, cookie jars, or redirect behavior, create clients/wrappers at that scope and give them an explicit owner.

A broader follow-up: if only one worker may run across all replicas, what replaces sync.Once? sync.Once coordinates goroutines only within one process; the design needs cross-process coordination and a way to prevent an old worker from writing after it loses its lease.

## Sources and scope

The pattern discussion is adapted from *Head First Design Patterns*, 2nd edition, Chapter 5, “The Singleton Pattern: One-of-a-Kind Objects,” PDF pp.207–228. The note covers the one-of-a-kind/global-access intent, Little Singleton, ChocolateBoiler, concurrent initialization failure, the three synchronization choices in the Java example, the multithreading exercise and answer choice, Q&A on static-only classes/class loaders/reflection/serialization/subclassing/SRP/global variables, Java enum Singleton, the toolbox, and crossword. Class-loader, reflection, serialization, and enum details remain scoped to Java.

Go claims were checked against the [Go specification on package initialization](https://go.dev/ref/spec#Package_initialization), the [Go memory model on initialization and sync.Once](https://go.dev/ref/mem#Once), [sync.Once](https://pkg.go.dev/sync@go1.27.4#Once), [sync.OnceValue](https://pkg.go.dev/sync@go1.27.4#OnceValue), [sync.OnceValues](https://pkg.go.dev/sync@go1.27.4#OnceValues), [net/http on concurrent Client/Transport use](https://pkg.go.dev/net/http@go1.27.4#Client), [closing idle HTTP connections](https://pkg.go.dev/net/http@go1.27.4#Client.CloseIdleConnections), and [testing.T.Parallel/testing.T.Cleanup](https://pkg.go.dev/testing@go1.27.4#T.Parallel). Design guidance was checked against [Go Code Review Comments on consumer-side interfaces](https://go.dev/wiki/CodeReviewComments#interfaces) and the [Google Go Style Guide on least mechanism](https://google.github.io/styleguide/go/guide.html#least-mechanism); these are style guidance, not language semantics. Go package documentation was accessed 2026-11-27, version go1.27.4 ([Go release history](https://go.dev/doc/devel/release)). The tenant examples adapt the pattern to distinguish connection reuse from identity/configuration; they have not been run.

