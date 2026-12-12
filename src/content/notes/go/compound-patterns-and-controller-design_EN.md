---
title: "Combining Patterns and the Controller’s Role"
category: "Go"
tags: ["golang", "design-patterns", "mvc", "backend-architecture"]
description: "Follow how patterns cooperate, understand MVC’s flow, then map its controller role to handlers, services, and plain data in Go."
updated: 2026-11-27
translationKey: "go/compound-patterns-and-controller-design"
---

A screen for managing orders might receive a user action, check inventory, calculate a total, save data, and build JSON for the response. If all of that lives in one handler, a small change can affect several unrelated jobs. If we split the code by pattern name before understanding the flow, we may create extra handoffs without knowing what problem they solve.

Chapter 12 of *Head First Design Patterns, Second Edition* moves from a duck simulator to Model–View–Controller (MVC). The first half shows patterns cooperating around a problem; the second half explains MVC as a composition with a clear purpose. This note keeps both parts, then maps their ideas to a Go request that creates an order.

You should know [functions and return values](/en/notes/go/functions/), [error handling](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). The Go examples below are explained by following their data flow; they have not been run.

## Several patterns help only when they solve one problem together

In the book’s simulator, anything that can make a sound is represented by the same contract, `Quackable`. A real duck, a rubber duck, and a duck call can produce different sounds, but the simulator only needs to call one shared behavior. From that starting point, new needs appear one at a time:

| Need | Pattern added | What it does in the simulator |
| --- | --- | --- |
| Let a goose participate even though it honks instead of quacking | Adapter | Translates a call through the Quackable contract into Goose.honk |
| Count quacks without editing every species | Decorator | Wraps a Quackable, delegates quack, then increments a counter |
| Make sure every duck that should be counted is wrapped | Abstract Factory | Creates a family of objects with or without the decorator |
| Manage a flock and nested flocks as a group | Composite and Iterator | A Flock also behaves as a Quackable; it visits each child |
| Track when one duck or a whole flock makes a sound | Observer | Observers register for notifications when quacking occurs |

The simulator starts with a `Quackable` interface that contains only `quack()`. `MallardDuck` and `RedheadDuck` print `Quack`, `DuckCall` prints `Kwak`, and `RubberDuck` prints `Squeak`. The `simulate(Quackable)` method only calls `duck.quack()`; it does not branch on the concrete class. Its first output is `Quack`, `Quack`, `Kwak`, `Squeak`. This is polymorphism letting one simulator work with different sounds through one contract.

A goose has `honk()` instead of `quack()`, so it cannot be passed directly to the simulator. `GooseAdapter` implements the target `Quackable` contract, holds a `Goose`, and translates `quack()` into `goose.honk()`. The simulator adds a `gooseDuck` whose type is `Quackable`; `simulate()` stays unchanged, while the next run adds `Honk`. The adapter makes the two APIs compatible at this boundary; it does not turn a honk into a quack.

On page 538, `QuackCounter` begins the Decorator implementation: it also implements `Quackable`, holds the wrapped duck, and when it receives `quack()` it calls the duck first and then increments a static counter. A static getter reads the total. The next page manually wraps each duck type in the simulator; that run counts 4 quacks. `GooseAdapter` is still created separately, so its `Honk` is not counted. This demonstrates the decorator, but every place that creates a duck must remember to wrap it.

The book centralizes creation and wrapping in `AbstractDuckFactory`, with one creation method for each duck type. `DuckFactory` returns ordinary objects; `CountingDuckFactory` returns each object wrapped in `QuackCounter`. `DuckSimulator` receives a factory as an argument, calls its creation methods, then still passes the results to `simulate(Quackable)`. The simulator therefore does not know which product family it uses, while the factory ensures that ducks created through it are counted. Goose is still constructed directly through its adapter, so this factory does not count honks. The chapter’s answer offers two extensions: add `createGooseDuck()` to the existing factory or create a separate factory for the Goose family. Choose according to whether Goose belongs in the same product family and needs the same creation policy.

When managing individual ducks becomes difficult, `Flock` groups `Quackable` objects in a list. `Flock` also implements `Quackable`; `add()` adds a duck or child flock, while `quack()` uses an `Iterator` to call each member. The simulator can keep calling `simulate(Quackable)` without distinguishing one duck from a group. The test drive creates a main flock containing a Redhead, duck call, rubber duck, and GooseAdapter; it creates a Mallard flock with four ducks and adds that child flock to the main one. Simulating the main flock produces seven counted quacks; simulating the Mallard flock separately adds four more. The total is 11 counted calls, not 11 distinct ducks. Goose says `Honk` but does not increment the counter.

To follow each quack without making the simulator know a concrete observer, the book adds `QuackObservable` with `registerObserver(...)` and `notifyObservers()`. `Quackable` extends that contract, so an object can both quack and let clients subscribe to it. The `Observable` helper stores the observer list and the `QuackObservable` that is emitting the event. When notified, it passes that object to each observer through `observer.update(subject)`. Each duck creates the helper with itself and delegates both operations to it, keeping the list and notification loop in one place.

`Quackologist` implements `Observer`; `update(duck)` receives the object that just quacked so it can report its name. `DuckSimulator` creates a quackologist and registers it with the root flock. `Flock.registerObserver` visits each member and registers the observer there; if a member is a child flock, registration continues through that group. `QuackCounter` forwards registration and notification to the duck it wraps. During simulation, each duck sends its own notification after quacking; the flock only coordinates those calls and does not emit a second event on the duck’s behalf. The page 554 output records the ducks and the GooseAdapter (shown as a goose pretending to be a duck); the counter reads 7 quacks because the goose’s honk is not counted by the decorator.

Page 552 poses the exercise of making observer registration on a flock reach its nested flocks; the later test drive demonstrates that registration path. Observer records an event and its source, while `QuackCounter` counts quack calls: these responsibilities cooperate but are not interchangeable.

The class diagram on pages 556–557 brings the relationships together by responsibility. `DuckSimulator` depends on `AbstractDuckFactory`; `DuckFactory` and `CountingDuckFactory` create the same product family, but only the latter wraps each duck in `QuackCounter`. `Quackable` requires the `quack()` behavior, while `QuackObservable` adds registration and notification. The ducks, `GooseAdapter`, `Flock`, and `QuackCounter` all keep the `Quackable` contract: the adapter wraps a `Goose`, the flock wraps a list of children, and the decorator wraps one duck. `Observable` centralizes the observer list; `Quackologist` is one concrete observer. The diagram also shows that `GooseAdapter`, `Flock`, and `QuackCounter` provide the observer operations needed to preserve the extended `Quackable` contract, though each connects that behavior differently. Read the diagram to trace creation, wrapping, and delegation; it is not a class list to copy into every system.

The patterns are not placed next to each other for decoration. Each one solves an obstacle exposed by the previous design. The decorator makes it possible to forget to wrap a duck, so a factory centralizes creation and wrapping. When flocks contain nested flocks, Flock.quack uses an iterator to visit each child; observer registration on a flock is forwarded to its members. A shared contract lets a client call one duck and a whole flock through the same point.

The page 554 Q&A makes the distinction explicit: these patterns are working together, but they do not form a compound pattern. A **compound pattern** combines two or more patterns into a general solution reusable for a recurring problem; the book names MVC as a compound pattern used repeatedly. The Duck Simulator is mainly an exercise for seeing how patterns fit together. Do not add patterns just for the sake of using patterns: if the problem does not need those intermediate classes, the design can become excessive.

## Composite shows how safety and transparency can trade places

Flock implements the same contract as an individual duck, so a client can call quack without knowing whether it holds one duck or a whole flock. That is Composite’s transparency. But the book puts add on Flock alone, not on every Quackable. A client therefore cannot accidentally ask a leaf duck to add another duck inside itself.

The tradeoff is that the code assembling a flock must know it has a Flock in order to call add. If child management is put on the shared contract, clients use the same surface with every node, but can call an operation that makes no sense on a leaf. If that operation is kept off the shared contract, the design is safer but callers must know which object is the composite. Neither choice is free: decide how uniformly the call site needs to treat objects and which mistake should be prevented at compile time.

In Go, this lesson often leads to small interfaces that describe the behavior a consumer needs. An interface consumed by a service should name the operations that service actually uses. Do not add AddChild to a shared contract just to give every component the same surface. Go determines interface implementation from method sets, but using an interface remains a design decision: it creates another contract a reader must understand.

## MVC separates receiving an action from deciding what happens to data

The book introduces three roles with a music player:

- The **Model** holds state, data, and application logic; it exposes ways to read or change that state.
- The **View** presents state to the user and forwards user actions.
- The **Controller** interprets what an action means for the application, calls the model, and may ask the view to change its interface state.

The book places MVC in a graphical-interface setting: a view is often a set of controls for displaying or editing data, while the model holds data and logic that can serve multiple presentations. The controller connects user actions to the model and view; if every screen must hand-write data synchronization, this glue can become repetitive and tightly coupled to the interface. Data binding can connect a model property to a view property and reduce manual wiring. It automates part of synchronization; it does not erase the responsibility boundaries among the three roles.

The book’s example is a music player: a user can add songs, manage playlists, rename tracks, and play music; the model keeps the catalog and playback state such as the current song and duration, while the interface presents it. The next diagram reduces the interaction to five arrows so we can follow an action through the view, controller, and model and back to presentation.

Follow the Play button. The user presses it in the view; the view sends the action to the controller; the controller interprets it as a request to play a song; the model starts playback and changes state; the model reports that the state changed; the view reads the state it needs and updates the screen. The controller may ask the view to enable or disable a button, but it does not take ownership of the model’s data.

Each arrow in this flow answers a concrete question:

| Step | Who calls whom? | Why? |
| --- | --- | --- |
| 1 | The user interacts with the view | The view is where displayed actions are received |
| 2 | The view reports the action to the controller | The view does not decide the action’s rules |
| 3 | The controller asks the model to change | The controller translates input into a meaningful command |
| 4 | The model reports changed state | Observer lets the model avoid a concrete dependency on one view |
| 5 | The view reads state from the model and presents it | The view gets the data it needs to display |

### Common questions clarify MVC’s boundaries

The controller handles **view-specific behavior**: it interprets a user action and chooses the corresponding model operation. It does not replace the model as the owner of application data and logic. In the DJ example, the controller can interpret “increase BPM” as reading the current value and setting a new one; application logic still determines which BPM values are valid. Here, *state* means state in general; it does not mean the State Pattern.

The book also admits that **Model** is a broad, slightly awkward word in the MVC name. It stuck because the pattern needed an M-word for the part that owns data, state, and application logic.

A controller can look somewhat like a Mediator because it coordinates the view and model, but the book presents this only as a loose analogy: the view does not write state directly; it sends an action through the controller, and it may still query the model when it needs to read state. Typically, each view has one controller instance, while the same controller class can serve multiple views. The DJ example gives the view a broad model reference for simplicity; a real design can pass a read-only contract or an adapter exposing only the API the view needs.

Composite is easier to see in a desktop GUI, where panels, frames, and buttons form a component tree. The book notes that GUI toolkits such as Swing can hide this internal structure; on the web, browsers also build interfaces from markup, while frameworks divide MVC differently across browser/server boundaries. Do not force every web application into one MVC diagram.

The DJ interface is split into two windows: one displays the current BPM and a beat bar; the other contains a BPM field, Set button, increase/decrease buttons, and a Start/Stop/Quit menu. In the complete listing, both windows still belong to one `DJView` class; the book separates view creation and control creation into two excerpts for readability. Initially, the label reads `offline`, the beat bar is at 0, Start is enabled, and Stop is disabled. Start/Stop and BPM controls send actions to the controller; Quit exits the process. This split makes the difference between observing state and issuing state-changing commands visible.

In the book’s beat example, the BPM is 119 and the user clicks increase to reach 120. The view calls the controller. The controller reads the current BPM and asks the model to set it to 120. The model notifies BPM observers; the view reads the value again and updates its label. A separate observer receives a notification for each beat to pulse a beat bar; at 120 BPM, a beat arrives every half second. The notifications differ because one view cares about the beat that just occurred while the other cares about the BPM value. The broader DJ scenario moves from 95 to 140 and finishes at 80 BPM; the 119-to-120 example isolates one action to show the MVC path.

The model can notify views of changes without knowing which views are listening. A view often reads state after the notification (a pull model); the model can also send the state an observer cares about in the notification (a push model). Push avoids an additional read but requires choosing a payload and handling the fact that different views may need different data. Pull keeps notifications small, but the view must read again and may see state newer than the event that triggered it. The chapter notes that web environments vary, so this choice depends on the event contract and how the application handles several changes; there is no universal rule.

### BeatModel separates commands, queries, and two event types

The `BeatModelInterface` gives the controller the commands `initialize()`, `on()`, `off()`, and `setBPM(int)`. The view or controller can read state through `getBPM()`. Separate observer registrations—`BeatObserver.updateBeat()` and `BPMObserver.updateBPM()`—represent two different changes: the first receives every beat; the second receives only BPM changes. The beat bar therefore does not need to infer pulses from the tempo label, and the label does not need an update for every audio pulse.

`BeatModel` implements this contract and `Runnable`. It keeps two observer lists, a default BPM of 90, an audio clip, a thread, and a `stop` flag. `initialize()` opens `clap.wav` relative to the current working directory; if loading fails, the listing only prints an error and continues. `on()` resets BPM to 90, notifies BPM observers, creates a thread, clears the stop flag, and starts it. Each `run()` iteration starts the clip from the beginning, notifies `BeatObserver`, and sleeps for about `60,000 / BPM` milliseconds. `setBPM()` stores the supplied number and notifies BPM observers; it does not validate the value. `off()` rewinds and stops the clip, then sets the flag so the loop can exit. `getBPM()` simply returns the `bpm` field.

Registering an observer appends it to an `ArrayList`; removal finds it with `indexOf()` and removes one entry if present. Because the list permits duplicates, registering the same observer more than once can produce repeated callbacks, and one removal removes only one registration. The model sends notifications by iterating each list, so callbacks run synchronously inside the notification call.

There is an inconsistency within the example: a note beside `BeatModelInterface` on p.569 says `getBPM()` returns 0 when the generator is off, but the complete code on p.589 only returns `bpm`, and `off()` does not set it to 0. According to the listing, the last BPM is still returned after stopping, so the view’s “offline” branch is not activated by a normal `off()`. Treat this as a difference between the prose and code, rather than assuming both passages describe the same behavior.

### Read the sample as a role example, not as a production worker

The code sets no BPM limits. If the entered string is nonempty but not numeric, `Integer.parseInt` fails in the listener; an empty field defaults to 90. If the model receives BPM zero, the division in `60,000 / BPM` throws; an empty `catch (Exception)` swallows it and the loop continues. A negative BPM also does not produce a valid sleep duration. This is why input must be validated and the BPM invariant enforced in the model/use case, not delegated to the interface.

The worker reads `stop` in `run()` while the UI thread writes it in `off()`; the listing uses no `volatile`, lock, interrupt, or join to synchronize and wait for that worker. The observer `ArrayList`s are not protected against concurrent access either. Beat callbacks run on the worker and update Swing components directly instead of returning to the event-dispatch thread. If loading `clap.wav` fails, the code only prints a message and may later reach `playBeat()` with no usable clip. These details do not undermine the MVC/Observer illustration, but they mean this is pattern-teaching code, not a concurrency, failure-handling, or resource-lifecycle guarantee.

### The view observes state and forwards controls

`DJView` holds references to both the model and controller, and implements `ActionListener`, `BeatObserver`, and `BPMObserver`. When BPM changes, `updateBPM()` reads `model.getBPM()` and updates the label; when a beat arrives, `updateBeat()` sets the beat bar to 100 so the animation can pulse. This is **pull**: the model reports that relevant state changed, then the view reads the value it needs to present. The view does not generate the beat or calculate the BPM itself.

The two windows in the figure are not separate view classes. The book splits the code into two parts for readability, but the BPM/beat display and the controls still belong to the same `DJView` class.

In the complete listing, `createView()` builds the window with the beat bar and BPM label; `createControls()` builds the other window with the text field, Set/increase/decrease buttons, and Start/Stop/Quit menu. Listeners forward actions to the controller, and closing either window exits the process because both use `EXIT_ON_CLOSE`.

The controls also live in `DJView`. When a user clicks Set, the view parses the text and calls `controller.setBPM(bpm)`; an empty field defaults to BPM 90. A nonempty malformed string is not caught, and the code has no minimum or maximum BPM validation. The increase and decrease buttons call `increaseBPM()` and `decreaseBPM()`. The menu enable/disable methods only change control state. The controller decides when to call them based on whether the beat is running or stopped.

### The controller connects interface commands to state changes

`ControllerInterface` defines five commands the view can send: `start()`, `stop()`, `increaseBPM()`, `decreaseBPM()`, and `setBPM(int)`. `BeatController` implements this contract and holds the model and view. It creates both interface parts, disables Stop, enables Start, and calls `model.initialize()`. On Start, the controller turns on the model and changes the two menu states; on Stop, it turns off the model and reverses those states. For an increase or decrease, it reads the current BPM, adds or subtracts one, then asks the model to set the new value. Set passes the entered value directly to the model.

The important boundary is that the view knows only the controller contract, while the controller coordinates the model and control state. In this example, the controller is the Strategy the view calls through an interface; another controller can change action handling without rewriting presentation. The test driver creates a `BeatModel` and passes it to `BeatController`; the controller creates the view. The example also needs `clap.wav` in the code folder’s top level to play beats. The listing sets no minimum or maximum BPM, so we should not invent that rule for the controller.

The book’s test run checks the whole event path: choose Start and confirm that the controller disables Start and enables Stop; enter a BPM or use the increase/decrease controls and watch the label change; see the beat bar follow `BeatObserver` notifications; try matching a favorite song by adjusting the tempo; then choose Stop and confirm that the menu states switch back. This is a way to observe View, Controller, Model, and Observer working together, not a test of BPM limits.

## Observer, Strategy, and Composite cooperate in MVC

The book explains MVC as a compound pattern made from three familiar patterns:

1. **Observer** connects the model to objects interested in its changes. The model sends notifications without depending on specific views.
2. **Strategy** connects the view to a controller. The view delegates interpretation of user actions to the controller; another controller can be substituted to change control behavior without rewriting presentation.
3. **Composite** organizes the interface as a tree of components. A top-level view can update a group of panels, buttons, and labels as a structure; its caller need not visit each widget itself.

This is why MVC can reuse one model with multiple presentations. The model need not know whether a view is a window, a chart, or another interface. A controller defines each view’s actions; Observer reports changes; each view reads the state it needs.

Page 571 suggests two other views for the same BeatModel: a light show that reacts to each beat, and a text label that infers a music genre from BPM, such as ambient, downbeat, or techno. The first view cares about BeatObserver; the second can read BPM after a BPMObserver notification. The model emits events through its contract, while each view chooses a suitable presentation.

### An adapter enables view reuse without inventing unsupported model behavior

An Adapter may appear beside MVC when a new model has a different contract. `HeartModel` exposes its rate through `getHeartRate()`, while `DJView` expects `getBPM()`. `HeartAdapter` implements `BeatModelInterface`, holds the `HeartModel`, translates `getBPM()` into `getHeartRate()`, and forwards registration/removal for both observer types. `HeartController` then passes the adapter to the existing view. The view can be reused because the contract it sees is still the beat contract; the adapter does not make the two models the same kind of thing.

A heart does not have the beat generator’s commands to turn on/off or set BPM. So the adapter leaves `initialize()`, `on()`, `off()`, and `setBPM()` as no-ops; the corresponding `HeartController` methods do nothing too. `HeartModel` still sends both BPM and beat notifications as the heart rate naturally changes, so the view can display about 68 BPM and pulse its beat bar through the observers. Start/Stop are disabled, but Set and increase/decrease remain visible even though clicking them changes nothing. The book uses this to point out that the view can be adjusted. This is a deliberate limitation used to illustrate view reuse, not good product behavior: hide or disable an invalid action, or return a clear error, instead of letting the user think the request succeeded.

### HeartModel generates variation; the adapter does not add control

`HeartTestDrive` creates a `HeartModel` and passes it to `HeartController`. The heart model’s contract exposes `getHeartRate()` and registration/removal for the two observer types. Its constructor sets `time` to 1,000 milliseconds, initializes a random-number generator, creates a thread, and starts it immediately. The listing also declares `bpm=90`, but the getter does not read that field: `getHeartRate()` computes `60,000 / time`. So a read before the loop changes `time` returns 60 BPM; the `bpm=90` field is not the value returned by the getter.

Each loop chooses a time delta from 0 to 9 milliseconds and then chooses whether to add or subtract it. The model converts that delta into an integer rate with `60,000 / (time + change)`, accepts only results strictly between 50 and 120, and updates `time` only for an accepted result. It notifies `BeatObserver` on every accepted iteration; it updates `lastRate` and notifies `BPMObserver` only when the integer BPM differs from the previous notification. A beat and a change in the displayed rate are therefore different events. The demo’s value of about 68 BPM is a state observed while this simulator is running, not a guaranteed value.

The thread starts in the constructor, and its loop has no stop condition. The model may therefore emit events before the view has registered its observers; this is a possible consequence of the assembly order, not a guarantee stated by the book. The observer lists are unsynchronized `ArrayList`s; the thread also sleeps for `time` and swallows exceptions with an empty `catch`. The sample has no way to stop or release this thread. These are code-derived limitations, so a real application needs an explicit lifecycle, cancellation, synchronized state, and a way to marshal Swing updates onto the event-dispatch thread.

The `HeartController` listing on the next page makes the adapter’s limit explicit: its constructor assembles the view, but `start()`, `stop()`, increase/decrease BPM, and `setBPM()` are all empty. The visible Set and increase/decrease controls are therefore unsupported both by `HeartModel` and by this demo controller. The adapter makes the two contracts communicate for reads and event registration; it cannot turn a read-only model into a controllable source.

## MVC’s “Model” does not mean a Go struct must contain business rules

The word **model** is easy to confuse because each architecture uses it with a different scope. In the book’s description of MVC, the model holds state and application logic. In a Go codebase, however, a package named model, entity, or a request/response struct may be plain data. This repository’s rule is that model/entity/DTO structs contain fields, tags, and trivial accessors; validation, transitions, calculations, and service calls belong in the service/use-case/handler layer.

So we do not need to copy the book’s Java class diagram to claim that we have MVC. Map the **roles** by responsibility:

| MVC idea | One way to map it in a Go backend | Responsibility |
| --- | --- | --- |
| Controller | HTTP handler or transport adapter | Read path, query, and body; turn input into a use-case call; map its result to status and response |
| Model in the application sense | Use case/service and its business dependencies | Apply rules, decide outcomes, coordinate repositories and clients |
| Model data | Plain data structs | Carry values across boundaries; do not orchestrate business behavior |
| View | HTML renderer or JSON response builder | Choose the representation returned to the caller |
| Observer | A notification mechanism when multiple consumers truly need to follow state | Update views or consumers that need notifications; not required for simple request-response |

This is a conceptual mapping, not a standard requiring every framework to use the package names in the table. An HTTP handler may be called a controller in one framework and a route handler in another. What matters is knowing which code translates the protocol, which decides business rules, and which creates a representation.

## Follow a request through a handler, service, and plain data

Suppose a client sends:

~~~http
POST /orders
Content-Type: application/json

{"customer_id":"cus-17","items":[{"product_id":"tea-4","quantity":2}]}
~~~

We want to create an order, require at least one item, require a non-empty product ID, and require a positive quantity. The data crosses these boundaries:

~~~text
HTTP request
  -> OrderHandler: decode and map the request
  -> OrderService: check order-creation rules
  -> OrderStore: persist the order
  <- OrderService returns Order data
  <- OrderHandler builds JSON and the HTTP status
HTTP response
~~~

The Go example focuses on the flow. Order and CreateOrderInput are plain data; the rules live in OrderService. The storage interface is declared where the service consumes it.

~~~go
package orders

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
)

var ErrInvalidOrder = errors.New("invalid order")

type OrderItemRequest struct {
	ProductID string `json:"product_id"`
	Quantity  int    `json:"quantity"`
}

type OrderItem struct {
	ProductID string
	Quantity  int
}

type CreateOrderRequest struct {
	CustomerID string             `json:"customer_id"`
	Items      []OrderItemRequest `json:"items"`
}

type CreateOrderInput struct {
	CustomerID string
	Items      []OrderItem
}

type Order struct {
	ID         string      `json:"id"`
	CustomerID string      `json:"customer_id"`
	Items      []OrderItem `json:"items"`
}

type OrderStore interface {
	Create(context.Context, CreateOrderInput) (Order, error)
}

type OrderService struct {
	store OrderStore
}

func NewOrderService(store OrderStore) *OrderService {
	return &OrderService{store: store}
}

func (s *OrderService) Create(
	ctx context.Context,
	input CreateOrderInput,
) (Order, error) {
	if input.CustomerID == "" || len(input.Items) == 0 {
		return Order{}, ErrInvalidOrder
	}
	for _, item := range input.Items {
		if item.ProductID == "" || item.Quantity <= 0 {
			return Order{}, ErrInvalidOrder
		}
	}
	return s.store.Create(ctx, input)
}

type OrderHandler struct {
	service *OrderService
}

func NewOrderHandler(service *OrderService) OrderHandler {
	return OrderHandler{service: service}
}

func (h OrderHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var request CreateOrderRequest
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}

	items := make([]OrderItem, len(request.Items))
	for i, item := range request.Items {
		items[i] = OrderItem{
			ProductID: item.ProductID,
			Quantity:  item.Quantity,
		}
	}
	input := CreateOrderInput{
		CustomerID: request.CustomerID,
		Items:      items,
	}
	order, err := h.service.Create(r.Context(), input)
	if errors.Is(err, ErrInvalidOrder) {
		http.Error(w, "order must contain valid items", http.StatusBadRequest)
		return
	}
	if err != nil {
		http.Error(w, "could not create order", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	if err := json.NewEncoder(w).Encode(order); err != nil {
		log.Printf("encode order response: %v", err)
	}
}
~~~

At startup, the composition root creates an OrderStore implementation, passes it to OrderService, attaches the service to OrderHandler, and registers the handler with the router. The choice of PostgreSQL or another implementation lives at that assembly point. The example lets the handler hold a pointer to the concrete service because there is one stable service today; adding an interface between handler and service just to substitute a fake could make the flow harder to follow without a clear benefit.

This example focuses on MVC boundaries, so it is not a complete production handler. A real API must also decide how to limit body size, whether to reject unknown JSON fields or trailing data, which public error contract to return, and whether it needs authentication, authorization, idempotency, or transaction constraints. Those decisions depend on the API and domain; they do not appear automatically just because the code is split into a handler, service, and store.

Trace a valid request:

1. The handler receives the HTTP request and decodes JSON. Invalid JSON returns 400 Bad Request; the service is not called.
2. The handler maps the transport DTO to input understood by the use case. It does not decide whether an order is valid.
3. The service checks the customer ID, item list, and quantities. If a condition fails, it returns ErrInvalidOrder before calling the store.
4. If the input is valid, the service passes the context and input to the store. The store creates a record and returns Order.
5. The handler maps the result to a 201 Created response with JSON.

Change the quantity from 2 to 0. The JSON is still syntactically valid, so the handler still calls the service. The service sees a non-positive quantity and returns a domain error; the store is not called, and the client gets status 400. If this rule lived in OrderHandler, another transport such as gRPC or a background job could omit it. If we put it in a method on the Order struct, we would mix use-case behavior with a data type, contrary to this repository’s organization.

The code logs an encode error because after the status is sent, the handler cannot turn the response into a new HTTP error status. An application can record response-write failures through a log or metric; a separate response DTO is also useful when internal data should not be public. These jobs belong at the representation boundary; they do not make the handler the place for order rules.

## An HTTP flow is not always desktop MVC

In a desktop interface, a view can live for a long time and register as an observer to receive changes. An HTTP request usually lives for one call: the handler receives input, the use case does the work, and the server sends a response before the request ends. There is no need to add Observer when one caller is simply waiting for that result. If several consumers truly need to react after the request ends, that is a separate event mechanism, not something every handler must contain.

The book also explains that web architectures place Model, View, and Controller differently. In server-rendered or thin-client designs, most control and view generation can stay on the server; in a single-page application, much of the view and controller can live in the browser; hybrid systems divide responsibilities between client and server. The MVC name used by a framework does not guarantee that every framework has the same flow or access between components.

To illustrate that variety, this edition names Spring Web MVC, Django, ASP.NET MVC, AngularJS, EmberJS, JavaScriptMVC, and Backbone. These are examples cited by the book, not a current framework ranking or recommendation.

The controller is also not where all business logic belongs. It may understand that an “increase BPM” button means reading the current BPM and asking the model to set a new value, but application rules that decide which BPM values are valid belong to the model/application logic. In a Go backend, a handler may translate POST into a CreateOrder command, but the service decides which orders may be created. Authentication middleware may establish who the caller is; authorization for a specific order still belongs at a trusted policy/use-case boundary.

A controller can observe the model when it needs to react to state that affects the interface. A view may read state through a read-only API while updates are restricted to a controller or another API. The chapter admits that the DJ example gives the view a broad model reference for simplicity. In a real system, give each participant only the contract it needs; if the view can call every state-changing method, the separation exists only in the diagram.

## MVC belongs to a larger design toolbox

The chapter recap places MVC beside principles that have appeared throughout the book. MVC is called a **compound pattern** because it combines patterns into a reusable solution to a recurring problem: Observer lets the model report changes without depending on views; Strategy lets a view use a replaceable controller; Composite organizes the interface as a component tree. When a model has a different contract, Adapter can let the existing view and controller keep the contract they expect.

The toolbox recalls these design principles: encapsulate what varies; favor composition over inheritance; program to interfaces rather than implementations; keep interacting objects loosely coupled; favor extension without modification; depend on abstractions rather than concrete classes; talk only to the objects you need; let higher-level components call lower-level ones when appropriate; and give each class one main reason to change. These are questions for evaluating boundaries and design costs, not a checklist to apply mechanically.

The page also groups four object-oriented foundations—abstraction, encapsulation, polymorphism, and inheritance—as ideas to recognize while reading patterns. MVC does not replace those foundations; it combines them with Observer, Strategy, Composite, and sometimes Adapter to form a complete interaction.

## Notice when patterns make the design heavier

A design carrying too many patterns often exposes its cost through the effort needed to follow it:

- A simple action crosses several wrappers, each of which only forwards one call.
- A small change forces edits to adapters, factories, interfaces, and handlers that no longer have independent roles.
- A client must understand several concrete types to call operations that belong to one contract.
- Every test must construct a network of objects just to check one rule.
- There are no-op methods, methods that have no meaning in some implementations, or pattern names that hide uncertainty about who owns a decision.

These are signals to ask again: which invariant does this pattern protect? Which responsibilities change for different reasons? Are there genuinely multiple implementations to substitute? If removing an abstraction makes the flow easier to read while preserving the boundaries, that abstraction has not paid for its cost. A concrete function calling a service can be better than a custom MVC framework.

The book deliberately exaggerates the duck exercise so that the pattern interactions are visible. It does not recommend installing Adapter, Decorator, Factory, Composite, and Observer in every application. Start from the requirement and expected changes, choose the right boundary, and add a pattern only when it solves a recurring problem that the current code actually has.

## Check your understanding: how can one class carry too many patterns?

Think about the order handler above. If it decodes JSON, checks inventory, calculates discounts, saves to the database, sends email, emits an event, and builds the response, there are warning signs: it changes for many reasons, business branches are hard to call from another transport, tests must replace many dependencies, and the order of side effects is hard to see. The fix is not to add patterns from a list. First move order-creation rules and repository coordination into a service/use case, keep the handler as an HTTP bridge, and add an event or adapter only when a real need appears.

If a class has one controller, three factories, four decorators, and five interfaces but every request uses one implementation, that is not automatically wrong. Compare reading, change, and verification costs with the benefits. The deciding question is whether the boundaries make changes easier to understand or merely add places to trace.

## Continue learning

- [Interfaces in Go](/en/notes/go/interfaces/)
- [Error handling in Go](/en/notes/go/errors/)
- [Consumer interfaces and dependency wiring](/en/notes/go/consumer-interfaces-and-dependency-wiring/)

### Sources

- *Head First Design Patterns, Second Edition*, Chapter 12, PDF pp. 531–600.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): interfaces generally belong to the consumer package; contexts are passed explicitly; errors should be handled or returned.
- [Go language specification](https://go.dev/ref/spec): interface implementation is determined from method sets.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): prefer clarity, simplicity, and avoiding unnecessary abstractions. This is style guidance, not a language rule.
- [Go release history](https://go.dev/doc/devel/release): interface and method-set claims were rechecked against the Go 1.27.4 specification on 2026-11-27.
