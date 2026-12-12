---
title: "Chain of Responsibility for Request Handling"
category: "Go"
tags: ["golang", "design-patterns", "chain-of-responsibility", "request-policy"]
description: "Trace a request through ordered policies, understand short-circuiting and ownership, and make an unhandled request observable."
updated: 2026-11-27
translationKey: "go/chain-of-responsibility-and-request-policy"
---

A create-order request usually needs several decisions: whether the caller has been authenticated, whether the caller may act on this tenant, whether the input is valid, and only then whether the order can be stored. If one handler contains the whole sequence, every branch accumulates in one place. If each step calls the next directly, the first step must know who comes after it.

Chain of Responsibility gives each handler a chance to examine a request. A handler can decide the outcome or pass the request to the next step. This article uses that structure to make three things explicit: how policy order changes the result, who may change the request, and how to tell whether a request was handled or reached the end of the chain.

You should know [functions](/en/notes/go/functions/), [interfaces](/en/notes/go/interfaces/), and [error handling](/en/notes/go/errors/). The example belongs in an application/use-case package: requests and responses carry data, while decisions and writes belong to the processing steps.

## Each handler receives a request and can decide or forward it

*Head First Design Patterns* illustrates the pattern with an inbox that receives four kinds of email. Praise goes to the CEO, complaints go to legal, requests for machines at new locations go to business development, and spam is deleted. The classifiers already identify the email category; the design problem is how to arrange the recipients.

In the book’s diagram, an email enters the first handler. If that handler takes responsibility, it processes the request; otherwise, it forwards it to its successor. Processing continues in order until a handler accepts the request or the request reaches the end of the chain. The sender does not need to know how the recipient departments are organized.

We can change the handler list or its order when assembling the chain without changing the code that creates a request. The book allows membership and order to change flexibly; the Go example builds a chain with a fixed order and does not address safely replacing a chain while requests are running. Reordering affects more than performance: if multiple handlers could decide, the first one determines the observable result. The book also calls out two limitations to preserve in a design: there is no guarantee that a handler will accept the request, and the flow can be difficult to observe while debugging. It also mentions mouse and keyboard event handling in Windows systems as one use of the pattern.

In Go, a simple representation is an ordered list of steps with a loop that dispatches the request. Each step states one of two outcomes: continue with a request, or return a response. Because a step receives no callback next, it cannot call next twice. This keeps the idea that each handler gets a turn without building objects that point to successor objects.

## Put a policy chain around order creation

Suppose an API accepts a create-order request. Before writing data, the use case must check the caller, normalize a product ID, check access to the tenant, and validate the quantity. If all steps pass, the last step calls the order-writing port.

In this example, Principal has already been created from credentials at the transport boundary. Do not trust a UserID or TenantID from a client-supplied body. The request has only scalar fields, so passing it by value does not silently share a mutable map or slice. Request, Response, and Outcome are data-only structs; decisions live in policy functions and Chain. Comparing the two TenantID values is only the rule for this illustration. A real system must check its actual authorization policy, perhaps through an authorization port at the service layer; string equality is not a complete RBAC or ACL check.

~~~go
package orders

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

var ErrUnhandled = errors.New("request was not handled")

type Principal struct {
	UserID   string
	TenantID string
}

type CreateOrderRequest struct {
	Principal Principal
	TenantID  string
	ProductID string
	Quantity  int
}

type ResponseKind uint8

const (
	ResponseCreated ResponseKind = iota + 1
	ResponseUnauthenticated
	ResponseForbidden
	ResponseInvalid
)

type Response struct {
	Kind    ResponseKind
	Message string
}

type Action uint8

const (
	ActionContinue Action = iota + 1
	ActionRespond
)

type Outcome struct {
	Action   Action
	Request  CreateOrderRequest
	Response Response
}

type StepFunc func(context.Context, CreateOrderRequest) (Outcome, error)

type Step struct {
	Name   string
	Handle StepFunc
}

type DispatchResult struct {
	Response  Response
	HandledBy string
}

type Chain struct {
	steps []Step
}

func NewChain(steps ...Step) Chain {
	return Chain{steps: append([]Step(nil), steps...)}
}

func (c Chain) Dispatch(
	ctx context.Context,
	request CreateOrderRequest,
) (DispatchResult, error) {
	for _, step := range c.steps {
		if step.Name == "" || step.Handle == nil {
			return DispatchResult{}, errors.New("request chain has an invalid step")
		}

		outcome, err := step.Handle(ctx, request)
		if err != nil {
			return DispatchResult{}, fmt.Errorf("request step %q: %w", step.Name, err)
		}

		switch outcome.Action {
		case ActionContinue:
			request = outcome.Request
		case ActionRespond:
			return DispatchResult{
				Response:  outcome.Response,
				HandledBy: step.Name,
			}, nil
		default:
			return DispatchResult{}, fmt.Errorf(
				"request step %q returned an invalid action",
				step.Name,
			)
		}
	}

	return DispatchResult{}, ErrUnhandled
}

func continueWith(request CreateOrderRequest) Outcome {
	return Outcome{Action: ActionContinue, Request: request}
}

func respondWith(kind ResponseKind, message string) Outcome {
	return Outcome{
		Action: ActionRespond,
		Response: Response{
			Kind:    kind,
			Message: message,
		},
	}
}

func requirePrincipal(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	if request.Principal.UserID == "" {
		return respondWith(ResponseUnauthenticated, "authentication required"), nil
	}
	return continueWith(request), nil
}

func normalizeProductID(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	request.ProductID = strings.TrimSpace(request.ProductID)
	return continueWith(request), nil
}

func requireTenantAccess(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	if request.TenantID != request.Principal.TenantID {
		return respondWith(ResponseForbidden, "tenant access denied"), nil
	}
	return continueWith(request), nil
}

func validateOrder(
	_ context.Context,
	request CreateOrderRequest,
) (Outcome, error) {
	if request.ProductID == "" || request.Quantity <= 0 {
		return respondWith(ResponseInvalid, "product and positive quantity are required"), nil
	}
	return continueWith(request), nil
}

type OrderCreator interface {
	CreateOrder(context.Context, string, string, int) (string, error)
}

func createOrderStep(create OrderCreator) Step {
	return Step{
		Name: "create-order",
		Handle: func(
			ctx context.Context,
			request CreateOrderRequest,
		) (Outcome, error) {
			id, err := create.CreateOrder(
				ctx,
				request.TenantID,
				request.ProductID,
				request.Quantity,
			)
			if err != nil {
				return Outcome{}, err
			}
			return respondWith(ResponseCreated, "created order "+id), nil
		},
	}
}

func newCreateOrderChain(create OrderCreator) Chain {
	return NewChain(
		Step{Name: "require-principal", Handle: requirePrincipal},
		Step{Name: "normalize-product-id", Handle: normalizeProductID},
		Step{Name: "require-tenant-access", Handle: requireTenantAccess},
		Step{Name: "validate-order", Handle: validateOrder},
		createOrderStep(create),
	)
}
~~~

Chain keeps a copy of the supplied Step slice, so the caller cannot change the order by later editing that original slice. This only copies the outer Step values. If a Handle closure captures a mutable dependency, that dependency still needs its own ownership and concurrency rules. In the example, OrderCreator is an interface required by the use-case package; a storage adapter can provide its implementation.

ActionContinue carries the request for the next step. normalizeProductID creates an updated request value and passes it on; it does not overwrite the request held by the caller. ActionRespond ends dispatch at the current step. `Response.Kind` describes a use-case outcome rather than an HTTP code; the transport adapter maps that outcome to an appropriate status and body. The Chain therefore does not need to know which protocol is calling it.

## Trace the request to see short-circuiting and order

A valid request has a Principal for user u-17 in tenant north; the target tenant is also north, the ProductID has whitespace on both sides, and Quantity is 2.

| Step | Check or change | Result |
| --- | --- | --- |
| require-principal | Principal has a UserID | Continue |
| normalize-product-id | Trim whitespace from ProductID | The next request carries the normalized ID |
| require-tenant-access | Target tenant matches the tenant in Principal | Continue |
| validate-order | Product ID is nonempty and quantity is positive | Continue |
| create-order | Calls OrderCreator once in this dispatch | ResponseCreated, HandledBy is create-order |

The last step returns ActionRespond, so the loop ends immediately. No later policy gets a chance to write the order a second time. If CreateOrder returns an error, Chain stops there and adds the step name to the error so the caller can locate the failure. The error is not turned into a successful response, and Chain does not retry a side effect automatically.

Now change only the target tenant to south while Principal remains north. require-tenant-access returns ResponseForbidden; validate-order and create-order do not run. Stopping early both prevents an unauthorized operation and keeps later steps from revealing more information.

If the request also has Quantity equal to 0, order still determines the response. With access checking before validation, the use case returns ResponseForbidden. If validate-order moves earlier, the client receives ResponseInvalid and learns that its quantity is invalid even though it lacks access to the tenant. The adapter may map these outcomes to status codes, but policy order still controls which information is disclosed. This is not only code organization; order is part of the observable policy.

## How is the request passed, and who owns the result?

The request in this example contains nested structs whose fields are all scalars. When a function receives the request by value, changing ProductID in the handler’s copy does not change the struct held by the original caller. The handler then returns the updated request in Outcome for Chain to use in the next step.

This changes if the request contains a map, slice, pointer, or another reference-bearing value. Assigning the struct copies its fields, but mutable data underneath may still be shared. If a policy edits a map or a slice element, an earlier step, later step, or caller may observe the same change. Choose an explicit contract: requests are read-only; a policy makes an independent copy of what it will change; or one specific step owns the transformation. Do not let each handler guess.

Chain owns the configured order and is responsible for invoking each step at most once in this sequential dispatch. A step owns its behavior; a dependency captured by a closure has its own lifetime. The order-writing handler owns the side-effect boundary. Chain can ensure it does not dispatch a Step again after that Step has returned, but it cannot ensure that the Step itself calls its dependency only once or make the write exactly-once.

## An unhandled request needs a clear outcome

If every Step returns ActionContinue, Dispatch returns ErrUnhandled instead of a zero-value Response. A router can add a final catch-all step that produces a 404. If a policy chain is expected to end at a use case, ErrUnhandled usually indicates that a final step is missing from the configuration and should be recorded in a log or metric.

HandledBy tells us which Step produced the response; errors include the Step name before they leave the chain. That information can be used in a log, trace, or metric without exposing an internal name or sensitive data to the client. Do not log tokens or entire request bodies just to find the step that stopped the flow. Duplicate step names also make this trace ambiguous, so names should be stable and meaningful.

Debugging should distinguish three cases: an intentional policy denial, an execution error from a handler, and a request no handler accepted. These outcomes need different telemetry and different transport-layer mappings. Grouping all three under “not handled” discards information needed for diagnosis.

## Chain of Responsibility is not the same as every middleware

The book links handlers with successors and sends the same request along until one handler accepts it. The Go example uses a slice and loop to express the same decision while making each step either continue or end. It fits when independent policies need to be reordered or replaced.

HTTP middleware often has the shape of a function that wraps another Handler. Middleware can act before and after the next call, add context, log duration, or stop the request without calling the inner handler. That is a Decorator form with an explicit next flow; see [Decorator, middleware, and instrumentation](/en/notes/go/decorator-middleware-and-instrumentation/). Do not treat the two interfaces as mechanically identical just because both are often arranged in a sequence.

If all logic is four fixed branches used in one place, a clear switch may be easier to read. This pattern is useful when the order or membership of the chain is a real point of change. In exchange, the reader must track chain configuration and investigate which handler stopped a request.

## Check your understanding: what if a policy does not call the next step?

In a callback-based chain that accepts a next function, a handler may fail to call the callback. If it also does not produce a response, the outcome depends on the caller and transport contract; the caller may receive an empty result or no response from downstream steps. We cannot conclude that every such case hangs. If the handler calls the callback twice, downstream side effects may repeat.

In this version, a handler does not receive a next callback. It returns ActionContinue or ActionRespond, and Dispatch runs the slice exactly once. A step that does not return a valid continue or stop result becomes an error; reaching the end without a response becomes ErrUnhandled. This structure cannot stop a handler from calling its own dependency more than once, so writes still need an idempotency rule when appropriate.

## Continue learning

- [Decorator, middleware, and instrumentation](/en/notes/go/decorator-middleware-and-instrumentation/)
- [Adapter, Facade, and external contracts](/en/notes/go/adapter-facade-and-external-contracts/)
- [Bridge and two independent dimensions of change](/en/notes/go/bridge-and-implementation-variation/)
- [Builder, Prototype, and complex configuration](/en/notes/go/builder-and-prototype-data-construction/)
- [Interfaces in Go](/en/notes/go/interfaces/)
- [Error handling](/en/notes/go/errors/)

### References

- *Head First Design Patterns, Second Edition*, Appendix: “Chain of Responsibility,” PDF pp. 640–641. This note reuses the email scenario and trade-offs, then adapts the idea to request policies for order creation.
- [Go language specification](https://go.dev/ref/spec): struct assignment copies fields by value; reference-bearing fields must be considered separately when passing a struct value. As of 27 Nov 2026, the specification identifies Go 1.27 as its language version.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, released on 10 Nov 2026, was the current stable release when checked on 27 Nov 2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): pass Context explicitly through the call chain and handle or return errors explicitly.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): favor clarity and the simplest expression of intent; this is style guidance, not a language guarantee.

