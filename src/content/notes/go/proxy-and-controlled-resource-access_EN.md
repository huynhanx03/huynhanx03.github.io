---
title: "The Proxy Pattern and Controlled Resource Access"
category: "Go"
tags: ["golang", "proxy-pattern", "authorization", "caching", "remote-access"]
description: "Study remote, virtual, protection, and caching proxies; trace calls through a proxy, then design a Go document-reading path with clear boundaries for authorization, caching, and network errors."
updated: 2026-11-27
translationKey: "go/proxy-and-controlled-resource-access"
---

An image library may contain thousands of images, while a reader opens only a few during one session. Loading everything when the page opens wastes bandwidth and makes the application wait for images that may never be viewed. At the same time, a document service may keep its content on another machine and must ensure that each user can read only documents they are allowed to see. These problems look different, but they raise the same question: when, through which path, and with what permission should a caller reach the real resource?

Chapter 11 of *Head First Design Patterns* answers with Proxy. The book moves from a gumball machine called over a network to an image loaded only when needed, and then to an object whose setters are restricted by role. This note follows that path before adapting it to Go and a document-reading service. The Go example is reasoned through but has not been run. You should know [functions](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/).

## Start with who can reach a resource and when

Suppose a client needs to call `Read` on a document. The document may already be in memory, may live in a database, may need to be fetched over a network, or may be unavailable because the caller has no read permission. If the client depends directly on how the document is created and where it lives, changes to those details spread to the client. We want to keep the client’s request stable while placing an object in the middle to decide how access proceeds.

The book calls this middle object a **Proxy**: a representative or placeholder that stands in front of a subject and controls access to it. In the general diagram, `Subject` is the contract the client calls; `RealSubject` does the main work; and `Proxy` also satisfies the contract, deciding whether to forward, defer, deny, or otherwise serve a request. A proxy may hold a reference to the real subject. Sometimes the subject does not exist yet or lives on another machine.

The proxy’s value does not depend on physically wrapping an object. Across the variants in the book, the common behavior is that the proxy intercepts a call the client wants to make to the subject. That intermediate point lets the client avoid handling network setup, expensive resource creation, or rules about which caller may invoke which methods.

The book’s concise definition is: **the Proxy Pattern provides a surrogate or placeholder for another object to control access to it.** The general class diagram has three roles:

| Role | Responsibility |
| --- | --- |
| `Subject` | The contract called by the client; both the proxy and the real object satisfy it. |
| `RealSubject` | The object that performs the main work. |
| `Proxy` | Receives calls on behalf of the real object, then decides whether to forward, defer, deny, or otherwise manage access. A proxy often holds a `Subject` reference; in some variants, it also creates or manages the real object’s lifecycle. |

Because both implement `Subject`, the client can use a proxy wherever it would otherwise use `RealSubject` without knowing the concrete class. A remote proxy controls the path to a distant object; a virtual proxy controls when an expensive resource is created; a protection proxy controls which calls are allowed. Their common point is the **intent to control access**, not one shared internal mechanism.

## A remote proxy represents an object in another process

In the gumball machine example, the CEO wants a `GumballMonitor` to inspect each machine’s location, inventory, and state. The first version calls `getLocation`, `getCount`, and `getState` directly on the machine object. That works only while the monitor and machines run in the same process. Once the machines are in several cities, the monitor needs a way to communicate over a network.

The book first builds a **local** monitor as a baseline. `GumballMachine` gains a `location` constructor argument, stores it in a field, and exposes `getLocation()`. `GumballMonitor` holds a machine reference; `report()` prints the location, inventory from `getCount()`, and state from `getState()`. The test driver accepts a location and inventory on the command line, creates the machine, then creates the monitor. Running it with `Austin 112` prints Austin, 112 gumballs, and `waiting for quarter`. Everything is still in one JVM; this step only proves the report can read the three required values.

The CEO then asks to monitor machines remotely. If the monitor still holds a direct reference to a machine object, it works only in the same heap. A remote proxy puts a stand-in beside the monitor: the monitor keeps calling methods on the local representative, and the representative forwards requests to the real machine in another JVM or address space.

The book uses Java RMI to make the parts of a remote call visible. The client helper is called a **stub**; the server side in the diagram is called a **skeleton**. When the monitor calls `getState`, the stub packages the method name and arguments and sends them over the network. The server receives the request, finds the target method and object, and calls the real machine; the result is packaged and sent back for the stub to return to the monitor. A Q&A on PDF p.478, assigned to R0471, clarifies that this is an explanatory model: the RMI version described in the book does not use a separate skeleton; the runtime dispatches directly to the remote service using reflection, while the client stub is generated dynamically with Java Dynamic Proxy.

The monitor changes its field type from the concrete `GumballMachine` to `GumballMachineRemote` and obtains a proxy through lookup. Its reporting calls stay almost the same, but it must now handle `RemoteException`. To start the server in the example, the program opens the registry, creates the service, exports the service, and registers a name that clients can look up. Types that cross the RMI boundary must be representable over the network; the book marks state implementations as `Serializable` and avoids serializing a back-reference to the entire machine by marking the relevant field `transient`.

The RMI detour lays out four service-side steps. First, define a remote interface that extends `java.rmi.Remote`; every remote method declares `RemoteException` because network and I/O calls can fail. Arguments and return values must be primitive or serializable. Next, the implementation both implements that interface and extends `UnicastRemoteObject`; the example declares a `serialVersionUID`, gives the class a no-argument constructor that declares `RemoteException`, then registers the service under a name with `Naming.rebind`. The registry must be running before the service registers; the book says to start `rmiregistry` in a terminal from the classes directory, then start the service implementation in a second terminal. RMI registers the exported stub for lookup, not a reference to the server's local object. These are details of the Java RMI example, not a required template for a Go client using HTTP/gRPC.

The first, smaller RMI example defines `MyRemote extends Remote` with `sayHello() throws RemoteException`. `MyRemoteImpl` extends `UnicastRemoteObject`, implements the interface, and returns `Server says, 'Hey!'`. The server creates that implementation and registers it as `RemoteHello` with `Naming.rebind`; its `main` catches `Exception` and prints a stack trace if creation or registration fails. The client looks up `rmi://127.0.0.1/RemoteHello`, casts the stub to `MyRemote`, and calls `sayHello()`. The client also catches `Exception` and prints a stack trace to demonstrate where failures surface; that is not yet a suitable error policy for a user-facing or production application.

### Server: expose a remote contract, then register the stub

`GumballMachineRemote` exposes only the operations the monitor needs: `getCount()`, `getLocation()`, and `getState()`. Because `State` is a user-defined type, the book makes `State` extend `Serializable`; each state object can then cross the RMI boundary. But a state also keeps a reference back to `GumballMachine` so it can ask the Context to change state. Serializing that reference could pull the machine’s entire object graph along with it. The example marks the field `transient` and declares `serialVersionUID` on classes that need serialization. The back-reference is absent from the transmitted copy, so a state received by the client should be used as display data, not as a behavior object still attached to the original machine.

`GumballMachine` itself becomes the remote service: it extends `UnicastRemoteObject`, implements `GumballMachineRemote`, and declares `serialVersionUID`. Its constructor declares `RemoteException` because the superclass constructor can throw. The getters keep returning their fields; the important change is that the object can be exported and reached through the remote interface. The test driver requires at least two arguments: hostname and inventory. If either is missing, it prints usage and exits with status 1; otherwise it parses the inventory with `Integer.parseInt`, creates the machine, and calls `Naming.rebind` with a name such as `//<host>/gumballmachine`. Parse, construction, or registration exceptions are caught and printed as a stack trace. After starting the registry, the example runs `java GumballMachineTestDrive austin.mightygumball.com 100`.

### Client: look up the stub through the remote interface

The client calls `Naming.lookup` with the registered address and name, such as `rmi://127.0.0.1/RemoteHello`, then casts the returned `Object` to the remote interface. The client does not need to know the service implementation class; it compiles against the interface shared by both sides. The gumball monitor therefore holds `GumballMachineRemote` instead of a concrete `GumballMachine`. When it calls the getters, it still has to handle `RemoteException`.

Lookup returns the exported stub from the registry, and RMI deserializes the stub for the client. The client then calls methods on the stub as if it were the real service. “Like a local method call” describes the API surface; lookup, serialization, networking, and failure points still exist underneath. The sample also calls out two easy setup mistakes: forgetting to start `rmiregistry` before the service, and passing an argument or return type that cannot be serialized. The second problem may appear only at runtime rather than being caught by the compiler.

The p.483 gumball diagram makes the mapping concrete: the CEO and `GumballMonitor` are in the client heap; the monitor calls `GumballStub`, while the real `GumballMachine` is in the server heap. A server-side helper receives the request and forwards it to the real machine; “skeleton” in the diagram is an explanatory role, not a required separate skeleton in the RMI version described by the book. The exercise asks what changes when the local version becomes remote: the service needs a remote interface, its implementation must be exported and registered, and the monitor must look up a stub through that interface and handle remote errors. The report logic for location, inventory, and state stays the same.

This is a **remote proxy**: it is a local representative for a remote object; behind the scenes it forwards requests to a subject on another machine. The figure on printed page 430 separates two heaps: `GumballMonitor` is the client object in the client heap, the proxy is there too, and the real `GumballMachine` lives in the remote heap. The proxy handles communication details that the monitor does not. The book’s three-step plan is to review RMI, make the gumball machine a remotely callable service, then create a proxy so the monitor can watch any number of machines. Changes to the contract and the possibility of network errors show why a proxy does not make a remote subject truly local.

The question “should remote calls be completely transparent?” has a benefit and a risk. Keeping method-call syntax hides transport details from the caller, but it can also hide latency, timeouts, and network errors as though this were an ordinary local function call. A familiar interface does not preserve the call’s semantics, reliability, or cost.

## A network call still differs from an in-process call

The remote-call diagram splits the path into six steps: the client calls a method on the client helper; that helper packages the method name and arguments; the server helper/runtime unpacks and dispatches the request to the real remote service; the service returns a result; the server sends the packaged result across the network; and the client helper unpacks it and returns it as the method result. To the client, the path looks almost transparent. But packaging, registry lookup, sockets, and remote execution still happen in the middle. “Skeleton” in the diagram should not be mistaken for a separate server object that must be written in the RMI version described by the book.

In the demonstration, three machines return three different locations, inventory counts, and states. The monitor loops over the proxies; each getter makes another request. If a machine does not respond, the client must represent that failure. If a machine is slow, the full report takes longer as requests accumulate. If the connection breaks mid-request, the result may not arrive even though the server has already done work.

The test driver builds an RMI endpoint list for Santa Fe, Boulder, and Austin, then allocates a `GumballMonitor` array of the same length. For each endpoint, the client calls `Naming.lookup`, casts the stub to `GumballMachineRemote`, and passes that proxy to a monitor. After the lookup loop, it walks the monitor array and calls `report()` for every machine. Each server runs separately: start `rmiregistry`, then run `GumballMachineTestDrive` with a hostname and its initial inventory. The example starts machines with 100, 100, and 250 gumballs; when the CEO views the report, the displayed snapshots are Santa Fe with 99 gumballs waiting for a quarter, Boulder with 44 waiting for a turn of the crank, and Austin with 187 waiting for a quarter. These are observed counts after the machines have been used, not their initial counts.

The diagram behind that output follows one concrete path: the monitor looks up `austin` in the registry and receives a stub; it calls `getState()` on the stub; the server forwards the call to `GumballMachine`; the state is serialized across the network; and the stub deserializes it and returns the state object to the monitor. `getCount()` and `getLocation()` cross the same boundary. The example looks up each service in the registry on its host; an application spanning the wider Internet still needs a locator service to tell clients where to find a service. The sample catches exceptions during lookup, but its later report loop assumes that every monitor was created. A real application should retain a result or error per machine so one unavailable endpoint does not break the entire report.

So the same method name does not imply the same cost or failure behavior. A local call does not normally wait on sockets, DNS, timeouts, or serialization. A remote proxy can preserve much of an interface’s shape, but it cannot remove latency, timeouts, partial failure, or uncertainty about an outcome. Design the interface and call path to make I/O visible: accept `context.Context`, return errors, set deadlines from the request, and do not hide retries when a retry could repeat a side effect.

In Go, a common approach is to write the client transport explicitly: an HTTP or gRPC adapter can implement the interface a use case needs. The consumer can define a narrow interface where it uses the value; Go checks implicit implementation through method sets and does not require an `implements` declaration. This is an idiomatic design choice, not a requirement of the Proxy pattern. A local `DocumentReader` can point to a remote implementation, but its contract should make errors and waiting explicit instead of pretending that a network behaves like memory.

## A virtual proxy defers creating or loading an expensive resource

The book’s Album Viewer loads an image from a URL. If it creates the image as soon as an album is selected and waits for it to finish loading, the interface can freeze while the network transfers the bytes. `ImageProxy` keeps the URL instead of creating an `ImageIcon` immediately. The first time the client needs to paint, the proxy displays a loading message and starts the fetch on another thread. When the image has been created, the proxy asks the component to repaint; later calls delegate to the real `ImageIcon`.

This is a **virtual proxy**. It represents an expensive or not-yet-created object, then creates or fetches it when it is needed. Before the image is ready, the proxy also has to provide default dimensions for the component’s layout. When the user selects a different album, the book creates a new proxy with the new URL and begins a new load cycle.

In the Album Viewer diagram, `Icon` is the contract with `getIconWidth()`, `getIconHeight()`, and `paintIcon()`. Both the real `ImageIcon` and `ImageProxy` implement it, so `ImageComponent` can accept the proxy wherever it needs an icon. The proxy initially needs only the URL. While the image is absent, it returns default dimensions of 800 × 600 so the window can still lay itself out, and draws “Loading album cover, please wait...”. Once the image is available, both dimensions and painting are delegated to the `ImageIcon`.

The test drive creates an `ImageProxy` from an initial URL, wraps it in an `ImageComponent`, and adds the component to the window. The album menu creates a new proxy for each selection, so each image has its own URL and load cycle. The URL lookup catches `MalformedURLException`, prints a stack trace, and returns `null`; the sample does not turn this into a user-facing error or fallback image. Running the program lets the reader switch albums to see the loading message, resize the window while waiting to observe that the interface remains responsive, or add favorite albums to the menu. The example’s goal is to defer image retrieval until the interface needs to paint it, rather than loading every image at startup.

Tracing the listing shows that its two repaint requests serve different purposes. When the user selects a menu item, the listener replaces the current icon with `new ImageProxy(url)` and calls `frame.repaint()`. `ImageComponent.paintComponent()` asks the icon for its width and height, computes its position using the fixed 800 × 600 constants, and calls `paintIcon()`. The proxy has no image yet, so it returns placeholder dimensions, paints the message, and starts `retrievalThread` only if no retrieval is already in progress. The background thread creates `ImageIcon(imageURL, "Album Cover")`, publishes it through the `synchronized` setter, then calls `c.repaint()`; the next paint delegates to the real image. If the user selects another album while an older thread is running, that thread only requests a repaint; it does not assign its old image to the icon currently held by the component. The old request still runs because the example does not cancel it. Its drawing coordinates use a fixed 800 × 600 canvas, so resizing demonstrates that the interface is not blocked; it does not demonstrate automatic recentering at every window size.

The same idea can be used for lazy loading documents, images, or metadata: initialize a lightweight client first and contact the data source only when an operation actually needs the content. But “lazy” describes when loading happens. By itself, it does not answer what happens when a request is canceled, when two callers trigger the same fetch, when a fetch fails, when the data is stale, or whether the caller is allowed to receive it.

## Asynchronous loading needs explicit states, not just a `loading` flag

In the book’s code, `ImageProxy` implements `Icon` and keeps the URL, an `ImageIcon` that may not have been assigned yet, a retrieval thread, and a `retrieving` flag. Its states can be read as not loaded/loading and loaded. When `paintIcon()` runs before an `ImageIcon` exists, the proxy draws the message; if no retrieval is in progress, it sets `retrieving` and starts a background thread. That thread constructs an `ImageIcon` from the URL, assigns it to the proxy, then calls `repaint()` on the component. The next paint sees the image and delegates to `ImageIcon`. The `ImageIcon` constructor waits for retrieval to finish, but it runs on the background thread, so the UI thread does not wait on the network. The end-of-chapter design solution separates the two paint branches into `ImageNotLoaded` and `ImageLoaded`: begin in the not-loaded state, then transition to loaded after retrieving the `ImageIcon`. The State pattern groups behavior by state; it does not add the failure, retry, or cancellation states that the sample leaves undefined.

A Go implementation has more decisions to make: if loading fails, does it return to “not loaded” so it can retry, or keep the error for the caller to see? If a new image is selected while the old one is loading, may the old response replace the new image? If several goroutines call concurrently, should they create duplicate requests? A single boolean cannot answer these questions. The sample catches an exception in the retrieval thread and prints a stack trace, but it does not define a `failed` state, a user-facing error, or a retry. It also does not reset `retrieving` in the error branch, so the example supplies no recovery policy.

The book marks the `imageIcon` reference `volatile` and uses a `synchronized` setter to publish the loaded image between the background and UI threads. The author says only one thread calls `paint`, so checking and setting `retrieving` cannot race between two paint callers in this example. That is a narrow assumption of the sample Swing program; it does not protect a loader called concurrently by multiple threads. In Go, use a mutex, channel, or suitable synchronization mechanism to protect shared state, and keep the goroutine lifetime within a boundary that can be canceled. An explicit state machine (`idle`, `loading`, `ready`, `failed`) can help when each state has different behavior; for one simple request, a direct loading function may be easier to understand than several State objects.

## A protection proxy permits or rejects operations by access rights

In the matchmaking service, `Person` has getters for name, gender, interests, and geek rating, along with setters for those values. The example labels geek rating as a 1–10 scale, but `PersonImpl` only adds the supplied integer to the total and increments the count; the code does not validate the range. The rules depend on who is calling: the account owner may edit their own profile but cannot rate themselves; another user may view the profile and submit a rating but cannot change personal information. If every client can call the object directly, the shared interface allows too many operations.

The book creates two protection proxies: owner and non-owner. Both receive the same `Person`, but allow different sets of methods:

| Operation | Owner proxy | Non-owner proxy |
| --- | --- | --- |
| Read name, gender, interests, and rating | Allow | Allow |
| Change name, gender, and interests | Allow | Deny |
| Submit a geek rating | Deny | Allow |

`PersonImpl` keeps the total rating and number of ratings; `setGeekRating` adds the new score to the total and increments the count. `getGeekRating` returns 0 if nobody has rated the person; otherwise, it divides the total by the count to get an integer average. In the test drive, ratings of 7 and 3 produce an average of 5; a forbidden setter is rejected by the proxy with an exception. The real object still offers the full set of methods; the proxy decides which caller may reach each method.

This is a **protection proxy**: it decides whether a caller may perform an operation on a subject. The book’s employee, manager, and HR example shows that permissions can differ by role and by method. Permissions must be based on an authenticated identity, the resource being accessed, and the requested action. An arbitrary `userID` in a request body is not proof that the caller owns the account.

## Java’s dynamic proxy handles dispatch; it does not create a correct policy

Java can create a proxy class at runtime from a set of interfaces. The proxy forwards every call to `InvocationHandler.invoke`. The handler receives the method and arguments, examines the method name, and decides whether to call the real `Person` or reject the request. The example separates owner and non-owner handlers, then uses a factory to wrap an object with the appropriate handler. The test drive demonstrates a different result for each proxy type.

The proxy class is generated at runtime instead of being written in the source code. `Proxy.isProxyClass(SomeType.class)` tells you whether a `Class` is a proxy class generated by this mechanism. Identifying the class as a proxy only tells you how the object was created; it does not prove that its handler enforces a safe policy.

### How one call passes through `InvocationHandler`

When a client calls `ownerProxy.setInterests(...)`, it calls the proxy generated at runtime. The proxy does not change the profile itself; it sends the call details to its handler:

1. `proxy` is the proxy instance that received the call.
2. `method` is metadata for the invoked method, such as `setInterests`; the handler can inspect `method.getName()` to choose a branch.
3. `args` contains the original arguments, such as the new interests string.
4. If policy allows the call, the handler invokes `method.invoke(person, args)` on the real `Person` and returns the result to the client. If policy denies it, the handler throws instead of forwarding.

The path is: `client → proxy → handler → (deny | real Person)`. Inside the handler, invoke the method on `person`, the real subject. Calling the method on `proxy` again would re-enter the handler and can create recursive dispatch.

The book’s `OwnerInvocationHandler` demonstrates policy by method name: getters starting with `get` are forwarded; `setGeekRating` is denied; other setters starting with `set` are forwarded. The handler catches `InvocationTargetException` if the subject method fails, prints a stack trace, and eventually returns `null`. A method that matches none of those branches also falls through to `null`. This is compact teaching code, not a backend error contract: it hides the real failure behind a log, a new method may accidentally fall through, and `null` is invalid for a primitive return type. Production code should use an explicit allowlist, reject unknown methods, and return a meaningful error to the caller.

In the book’s owner handler, the branch that blocks `setGeekRating` throws `IllegalAccessException` instead of invoking the method on the real `Person`.

### The test drive shows that the two roles have different policies

| Call | Result in the book | Why |
| --- | --- | --- |
| Owner reads the name and changes interests | Allowed | The owner may view and update their own profile |
| Owner calls `setGeekRating(10)` | Denied; the rating remains 7 | An account owner cannot rate themselves |
| Non-owner reads the name | Allowed | Other users may view the example’s public profile fields |
| Non-owner changes interests | Denied | Other users may not edit the profile |
| Non-owner calls `setGeekRating(3)` | Allowed; the average becomes 5 | The initial rating 7 and new rating 3 produce `(7 + 3) / 2` |

The test drive demonstrates more than a handler blocking a method. The same `Person` and interface behave differently depending on which role’s proxy is used. The permission must still be tied to an authenticated caller; a client must not choose its own role and ask the factory for the corresponding proxy.

The solution for the non-owner handler makes the opposite setter decision explicit: forward getters, forward `setGeekRating`, and reject every other setter. It does not grant non-owners permission to edit interests just because both operations use a `set` method.

### A factory returns the proxy through the same interface

Both `getOwnerProxy(person)` and `getNonOwnerProxy(person)` call `Proxy.newProxyInstance` with a class loader, the interfaces implemented by `Person`, and the corresponding handler. The result is cast to `Person`, so the client keeps using the same contract without knowing the generated proxy class. The next exercise asks the reader to extract their common construction into a helper that accepts a handler and a `Person`; the solution later shows `getNonOwnerProxy` using the same class loader and interface list, changing only the handler.

A factory centralizes handler selection and makes the ordinary access path return a proxy instead of `PersonImpl`. It only helps when clients cannot obtain the real object through another path. Code that calls `PersonImpl` directly or retrieves the raw subject from a registry can bypass the handler. In a service/backend, the factory therefore does not replace authorization at the use-case or service boundary.

Current Java SE documentation also makes several restrictions explicit that the chapter only hints at: `newProxyInstance` accepts interfaces, not classes; the interfaces must be visible through the class loader; non-public interfaces must share a package and module; and methods with duplicate signatures need compatible return types. If several interfaces contain the same method signature, interface order can affect which `Method` reaches the handler. These details matter when combining larger APIs; with one small `Person` interface, the main lesson remains that the proxy preserves the contract while the handler decides how to dispatch.

This is Java’s reflection API, not a built-in Go `InvocationHandler` facility. A Go service usually uses a struct that implements the interface consumed by the use case, or middleware at the HTTP/gRPC boundary. Using `reflect` to infer permissions from method names is hard to inspect and can miss a newly added method.

More importantly, a proxy protects an object only if every path to the real object goes through it. If a handler can also fetch the real subject from another registry and call it directly, the protection has been bypassed. In a backend, enforce authorization in the server-side use case/service or another trusted policy boundary. Middleware can authenticate identity; the service checks permission for the particular resource; cache or remote clients run only after that decision.

## A caching proxy stores results, but a cache hit is not permission

The book describes a **caching proxy** as a kind of virtual proxy: it temporarily keeps the result of an expensive operation so a later request can reuse it and reduce computation or network latency. Earlier, `ImageProxy` always creates a new image for a changed URL; the Q&A suggests retaining images that were already loaded.

Cache and authorization answer different questions. Cache asks, “Do we have a result that was computed or fetched earlier?” Authorization asks, “May this caller receive the result now?” If the cache sits before authorization and returns a hit immediately, a revoked permission may never be checked. If the cache key is only `documentID`, data from tenant A might also be returned to tenant B when both tenants have an object with the same ID.

For sensitive data, check permission on every request before reading the cache. Separate data scopes in the cache key, such as `(tenantID, documentID)`; if the content also depends on a user’s permissions or identity, include the appropriate visibility scope or do not share that representation. Content freshness is a third question: TTL, invalidation, version checks, or the read-through policy determine how long old content may be used. A cache hit does not prove that permission data is current, and current permission data does not prove that the content itself was just updated.

## A Go flow keeps policy in the service and uses a proxy for I/O

The example below separates two responsibilities. `DocumentService` checks permission for every read; `CachedReader` performs cache-aside and then delegates to the next `DocumentReader`. A `RemoteDocumentReader` implementation could call HTTP or gRPC, but only after a cache miss. These interfaces belong on the consumer side; `Document` contains data only.

```go
package documents

import (
	"context"
	"errors"
	"fmt"
)

type DocumentKey struct {
	TenantID string
	ID       string
}

type Document struct {
	TenantID string
	ID       string
	Body     []byte
}

type DocumentReader interface {
	Read(context.Context, DocumentKey) (Document, error)
}

type Authorizer interface {
	CanRead(context.Context, string, DocumentKey) error
}

type DocumentCache interface {
	Get(context.Context, DocumentKey) (Document, bool, error)
	Put(context.Context, DocumentKey, Document) error
}

type DocumentService struct {
	authorizer Authorizer
	reader     DocumentReader
}

func (s *DocumentService) Read(
	ctx context.Context,
	principalID string,
	key DocumentKey,
) (Document, error) {
	if err := s.authorizer.CanRead(ctx, principalID, key); err != nil {
		return Document{}, fmt.Errorf("authorize document read: %w", err)
	}
	return s.reader.Read(ctx, key)
}

type CachedReader struct {
	cache DocumentCache
	next  DocumentReader
}

func (p *CachedReader) Read(
	ctx context.Context,
	key DocumentKey,
) (Document, error) {
	doc, found, err := p.cache.Get(ctx, key)
	if err != nil {
		return Document{}, fmt.Errorf("read document cache: %w", err)
	}
	if found {
		if doc.TenantID != key.TenantID || doc.ID != key.ID {
			return Document{}, errors.New("document cache returned a different key")
		}
		return doc, nil
	}

	doc, err = p.next.Read(ctx, key)
	if err != nil {
		return Document{}, fmt.Errorf("fetch document: %w", err)
	}
	if doc.TenantID != key.TenantID || doc.ID != key.ID {
		return Document{}, errors.New("document source returned a different key")
	}
	if err := p.cache.Put(ctx, key, doc); err != nil {
		return Document{}, fmt.Errorf("write document cache: %w", err)
	}
	return doc, nil
}
```

Assume a request carries principal `user-17` and key `(tenant-4, doc-9)`. `DocumentService` calls the authorizer first. If access is denied, it returns an error and does not call the cache. If access is allowed, `CachedReader` looks up the exact key. Only a miss calls `next.Read`; if the remote source fails or returns a mismatched tenant/ID, the value is not cached. On success, the cache retains the result for the next request.

The example chooses a strict policy: cache read or write errors are returned instead of silently ignored. A system could fall back to the source when the cache fails, but then it needs logging/metrics and a clear decision about whether a remote read remains safe and fast enough. Neither choice is right for every availability target.

An HTTP implementation should pass `ctx` through the adapter to the outgoing request so the caller’s deadline or cancellation can stop I/O that is still in progress. But cancellation does not undo work the server has already completed. A remote call must also check status, close the response body, and limit how much data it reads; a proxy does not make those responsibilities disappear.

## Trace a permission revocation after the cache already holds data

Suppose a user is allowed to read a document at 10:00. That request misses the cache, fetches from the source, and stores the body under `(tenant-4, doc-9)`. At 10:05, an administrator revokes permission. At 10:06, the user calls again:

| Step | Correct path | Leaking path |
| --- | --- | --- |
| Caller invokes `Read` | Service checks current permission | Proxy checks cache first |
| Permission has been revoked | Authorizer denies; the flow stops | Cache hit returns the old body |
| Result | Cache is not read and content is not sent | User still gets the content after policy changed |

In the code, `DocumentService` is before `CachedReader`, so a cache hit occurs only after the authorizer allows the request. However, if the authorizer reads its own stale permission cache, it may still allow the request. For revocation to take effect almost immediately, the system needs a permission source with suitable freshness or an invalidation/version mechanism coordinated with the request; the body cache’s TTL does not fix policy freshness.

Even when policy is read from a sufficiently fresh source, a request that passed authorization before revocation may still be fetching data when the permission changes. The system must define the check’s linearization point: many services authorize at request start; requiring a revocation to take effect atomically for in-flight requests needs a stronger coordination protocol than one call to `CanRead`.

If two users in one tenant have different rights to parts of a document, a tenant/document key is safe only if the cache stores a representation that does not depend on the reader and the service always authorizes before returning it. If the server creates different content per user, cache by the appropriate visibility scope or do not share the result. This is the boundary between **identity**, **authorization freshness**, and **content freshness**.

## Other variants in the Proxy Zoo

At the end of the chapter, the book lists several related forms to show that access control can serve different purposes:

| Variant | What it does | Habitat suggested by the book | What to decide when using it |
| --- | --- | --- | --- |
| Firewall proxy | Filters access to network resources and protects the subject from bad clients | Corporate firewall systems | Which policy allows access, and where are denials logged? |
| Smart reference proxy | Performs an action when a subject is referenced, such as counting references | The book does not name a specific habitat | Who updates the counter and how does reference lifetime work? |
| Caching proxy | Temporarily keeps expensive-operation results so clients can reuse them and reduce computation or network latency | Web-server proxies, content-management, and publishing systems | How are TTL, invalidation, key scope, and authorization handled? |
| Synchronization proxy | Provides safe access to a subject from multiple threads | Synchronized collections | Which state is protected, and how large is the locked region? |
| Copy-on-write proxy | Defers copying an object until a client needs to change it; a Virtual Proxy variant | The book points to Java’s `CopyOnWriteArrayList` | When is a copy made, and who owns it? |
| Complexity-hiding proxy | Hides a complex set of classes and controls the path into it; sometimes called a Facade Proxy | The book gives no specific implementation habitat | Does it really control access, or only provide an alternative interface like a Facade? |

A habitat helps picture where a variant might appear, but it is not the variant’s definition. For example, a synchronization proxy is useful when multiple threads access one subject; the design still has to identify exactly which state is protected and keep the locked region narrow. Copy-on-write defers the cost of copying, while a caching proxy keeps a result already fetched or computed; both defer cost, but solve different problems.

These variants are not a list of components to install together. The book notes that any wrapper increases the number of classes and objects in a design. Add a Proxy when its control point solves a real requirement; if the only need is a simpler interface, an ordinary Facade may be enough.

## Distinguish the intent of Proxy from Decorator, Adapter, and Facade

These patterns can all sit between a client and another object, so structure alone is not enough to classify them. Ask what the middle layer is changing:

| Pattern | Main purpose | Relationship to the subject’s contract |
| --- | --- | --- |
| Proxy | Control when or who can access the subject | Usually preserves the contract so the caller can use it as a representative |
| Decorator | Add behavior around calls | Usually preserves the contract so decorators can be combined |
| Adapter | Make two mismatched interfaces work together | Transforms the interface visible to the client |
| Facade | Provide a simpler interface to a subsystem | Creates an alternative entry point; it need not replace each subject |

For example, an adapter can convert `LegacyStore.Load(id)` to the `DocumentReader.Read(ctx, key)` contract. A decorator can measure time or apply a retry policy around a reader. A proxy can defer a remote call, check permission, or cache a result. A factory is often used to return the proxy instead of the real subject, so the client cannot accidentally skip the intermediate layer.

The book also notes that a Protection Proxy may expose only part of an interface to a caller. In Go, it is often clearer to design interfaces around the use case’s actual needs than to build one large interface and rely on reflection to hide methods. With or without a proxy, security rules still belong at a boundary every trusted request must cross.

The book’s Q&A explains why `ImageProxy` looks like a Decorator but is still a Proxy: the loading message may look like added behavior, but the main purpose is to represent an `ImageIcon` that is not ready yet and control when the caller can reach the real image. A Remote Proxy also represents its subject at a distance; a Virtual Proxy may create its subject; a Protection Proxy decides who has access. A factory often returns the proxy to clients so they do not hold the `RealSubject` and bypass the control point. Proxy and Decorator can have similar structures while serving different purposes. Decorators are often stacked to add behavior; if a design nests many Proxies, the book recommends reviewing the access path and design instead of treating nesting as a goal.

## Put Proxy in the design toolbox

The toolbox section says the chapter adds no new general design principle. It revisits familiar ideas: encapsulate what varies; favor composition over inheritance; program to interfaces rather than implementations; keep interacting objects loosely coupled; allow extension while limiting modification; depend on abstractions; talk only to direct friends; let the framework call you back under the Hollywood Principle; and give each class one reason to change. Proxy connects those ideas by placing a representative with the same contract between the client and subject.

The Proxy card in the pattern deck calls it a representative, surrogate, or placeholder for another object that manages access. Remote, Virtual, and Protection are the main examples; the Proxy Zoo adds more variants. The crossword and answer key that follow reuse the chapter’s terminology, pattern names, and examples as a memory check; they introduce no new mechanism.

## Check your understanding

A user was allowed to read `tenant-4/doc-9` at 10:00. The cache already holds the content. Permission is revoked at 10:05. At 10:06, a request reaches a different application instance. It shares the same cache, but the authorizer times out. Should the instance return cached content, return an error, or try the remote source?

It should not infer “cache hit means allowed.” The cache confirms that content exists; it does not confirm permission. Under a strict policy, if the service cannot obtain a current authorization decision, it does not read the cache and returns the appropriate error. That choice fails closed but reduces availability. If the product permits use of a recent permission decision, specify the maximum stale window, invalidation behavior, and remaining risk. Calling the remote source does not fix the problem because that source must enforce the same access policy.

## Sources and further reading

The pattern, remote proxy/RMI, virtual proxy, protection proxy, Java dynamic proxy, Proxy Zoo, exercises, and Album Viewer code come from *Head First Design Patterns*, 2nd edition, Chapter 11, PDF pp.463–530. The Go examples adapt those ideas to a service/backend; they are not code from the book.

- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): explicit contexts and error handling.
- [Go language specification: interfaces](https://go.dev/ref/spec#Interface_types): how Go determines interface implementation.
- [Go `context` package](https://pkg.go.dev/context): deadlines and cancellation across API boundaries.
- [Go `net/http`](https://pkg.go.dev/net/http#NewRequestWithContext): a context on an outgoing request controls the lifetime of the request and response.
- [Go Style Guide at Google](https://google.github.io/styleguide/go/guide.html): clarity, simplicity, and least mechanism; these are style guidance, not language rules.
- [Oracle Java SE 26 `Proxy` API](https://docs.oracle.com/en/java/javase/26/docs/api/java.base/java/lang/reflect/Proxy.html): runtime proxy creation and interface/class-loader restrictions.
- [Oracle Java SE 26 `InvocationHandler` API](https://docs.oracle.com/en/java/javase/26/docs/api/java.base/java/lang/reflect/InvocationHandler.html): the data passed to `invoke` and the result the handler must return.
- [Go release history](https://go.dev/doc/devel/release): interface, context, and HTTP request contracts were rechecked against Go 1.27.4 documentation on 2026-11-27.
