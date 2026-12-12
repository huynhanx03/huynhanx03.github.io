---
title: "Factories in Go: construct the right dependencies and close resources safely"
category: "Go"
tags: ["golang", "design-patterns", "factory", "functional-options", "resource-lifecycle"]
description: "Distinguish Simple Factory, Factory Method, and Abstract Factory; choose configuration clearly; open resources in order, clean up partial construction, and transfer ownership on success."
updated: 2026-11-28
translationKey: "go/factories-and-resource-construction"
---

When a service starts, it may need to choose a database driver, create repositories, and open an object store and cache. Endpoints need those dependencies, but they should not decide whether the application is using PostgreSQL or an in-memory fake. They should not open and close a connection on every request either. If choices about concrete types are scattered throughout the program, adding a backend means editing many places and risks creating inconsistent configuration combinations.

Factories move object-creation decisions to an intentional boundary. They do not remove the need to create concrete types; they gather that knowledge in one place. In Go, that boundary may be a function, a factory object, or a set of constructors selected at the composition root. Once a resource has been opened, we also need to answer a second question: who owns it, and who closes it if the next construction step fails?

This note moves from the three factory forms in *Head First Design Patterns* to configuration APIs in Go, then traces a storage adapter that opens three dependencies. At every step, we will identify exactly who owns the resources. You should already understand [functions](/en/notes/go/functions/), [interfaces](/en/notes/go/interfaces/), and [error handling](/en/notes/go/errors/) in Go.

The Go fragments below are reasoned design examples and have not been run; imports are omitted. Resource types are shortened to make the open/close contract visible; they are not a complete database driver.

## When a program has many places that know concrete types

The **new** keyword does not make a design bad by itself. Chapter 4 begins with a practical question: at some point, a program has to create a concrete object. The problem appears when multiple places contain decisions like “if the request is A, create class A; if it is B, create class B.” When the list changes, every conditional branch becomes a place someone must remember to update.

The book uses a pizza store. The stable work always prepares the dough and sauce, bakes, cuts, and boxes the pizza. The changing part is the menu. If both responsibilities live in one method, adding a pizza forces us to edit the same method that holds the stable workflow. The exercise counts eight concrete pizza classes that the store depends on directly; adding the California group raises that count to twelve.

We want to keep the shared workflow and separate the decision about which product to create. A factory does not make concrete classes disappear. It places knowledge about them in a location that is easier to find and change, while the client depends on the contract it actually needs.

This is different from “everywhere must use an interface.” Java’s `new` keyword creates an instance, but the chapter’s concern is that it names the concrete class being created. For example, `Duck duck = new MallardDuck()` uses the Duck type on the left but still depends directly on MallardDuck on the right. If a conditional chooses MallardDuck, DecoyDuck, or RubberDuck based on the situation, adding or removing a duck type means changing that branch.

A factory does not mean we never write `new`. Somewhere, concrete objects still have to be instantiated. The design question is which place should know that choice and which parts should not be affected every time the implementation list changes. The chapter does not say to hide every construction; it warns that letting clients choose concrete classes can couple them to details that change easily. If a type is stable, created at one composition root, and does not need replacement for configuration or tests, adding a factory only to avoid the keyword `new` makes the code indirect. Find a real change point before introducing another abstraction.

The duck example on the next page makes the choice branch concrete:

| Situation | Type instantiated |
| --- | --- |
| Going on a picnic | `MallardDuck` |
| Going hunting | `DecoyDuck` |
| Playing in the bathtub | `RubberDuck` |

The variable may use the shared `Duck` type, but the construction statement still names one of the concrete classes. When that decision is scattered across clients, changing a condition or adding a duck type means editing each client.

## A Simple Factory gathers one object-creation decision

A Simple Factory accepts a request, selects the appropriate concrete type, and returns a product through a shared contract. The client can then use the product without writing the selection branches again. One factory may serve several clients: an order flow, a menu that displays pizza types, and a delivery flow can all ask the same factory.

The book calls Simple Factory a useful idiom, not an official GoF design pattern. Some codebases use a static method for the creation function; that is convenient when no factory object is needed, but it does not let us replace behavior by swapping an instance or subclass. In Go, a function is often enough for one local decision:

~~~go
type BackendKind string

const (
    BackendPostgres BackendKind = "postgres"
    BackendMemory   BackendKind = "memory"
)

type StorageAdapter interface {
    io.Closer
}

type BackendConstructor func(StorageConfig) (StorageAdapter, error)

func newStorageAdapter(kind BackendKind, cfg StorageConfig) (StorageAdapter, error) {
    var constructor BackendConstructor
    switch kind {
    case BackendPostgres:
        constructor = newPostgresStorage
    case BackendMemory:
        constructor = newMemoryStorage
    default:
        return nil, fmt.Errorf("unsupported storage backend %q", kind)
    }
    return constructor(cfg)
}
~~~

This illustrates where a concrete backend is selected and created; it does not require using exactly these types. The factory returns a product through a shared contract, and an unsupported choice returns a meaningful error instead of nil, which would make the failure appear later on the first use. The factory still knows the concrete constructors, but its clients do not need to repeat the same selection branch.

In the pizza example, the first version of `orderPizza` both chooses the pizza and runs the `prepare → bake → cut → box` workflow. The book tries `new Pizza()`, but Pizza is intended as an abstract class and cannot be instantiated directly. Replacing it with branches that create CheesePizza, GreekPizza, or PepperoniPizza gives the method concrete products, but every menu change now edits the same method. When Greek is not selling well, the store removes it; when competitors add Clam and Veggie, it adds those branches. Product selection changes, while the preparation and serving sequence stays the same.

SimplePizzaFactory moves those creation branches out of `PizzaStore.orderPizza`. The factory has one responsibility: create the pizza requested. The store keeps the factory, passes the pizza kind to `createPizza`, receives an object through the `Pizza` contract, and then calls `prepare`, `bake`, `cut`, and `box`. One factory can serve several clients, while the product mapping changes in one place. But a simple factory only gathers object creation; it does not force every store to follow the same workflow if each store handles the returned pizza differently.

The page 155 diagram makes the roles explicit: PizzaStore is the client; it calls `SimplePizzaFactory.createPizza()` and receives a product through the `Pizza` abstraction. The factory is the part of the application that knows the concrete pizza classes; each cheese, veggie, clam, or pepperoni pizza provides the `prepare`, `bake`, `cut`, and `box` contract. The book also uses “implements an interface” broadly here: a concrete class can implement the contract of an abstract superclass even when Java would not use the `implements` keyword for that relationship.

The franchise example adds regional variation. New York prefers thin crust, flavorful sauce, and less cheese; Chicago uses thick crust, richer sauce, and more cheese; California has its own style, including crisp thin crust and toppings such as fruit or nuts. We can compose a store with the regional factory that creates the right pizza while reusing the store’s order flow.

That still leaves a quality-control problem: Simple Factory controls which pizza is created, not what the store does afterward. A franchise owner could change the baking, skip cutting, or use a different box. If every store must follow the same process while each region creates its own products, creation must sit inside a framework that controls the workflow. That leads to Factory Method. A static factory method avoids creating a factory instance, but cannot be replaced by swapping a factory object; the composition question is about choosing that boundary, not an automatic plugin system.

## Factory Method keeps the workflow and delegates product creation to a creator

Factory Method encapsulates object creation in a creator method and lets subclasses decide which concrete product to create. The creator keeps the stable workflow, calls the factory method, and uses its result through an abstract type. In the pizza example, `PizzaStore` keeps `orderPizza`; `NYPizzaStore` and `ChicagoPizzaStore` implement `createPizza` to choose regional products. A factory method may accept a pizza kind, or take no parameter when its creator always makes one kind.

The important point is that a subclass does not wake up and decide on its own at runtime. The application has already selected a concrete creator, such as NYPizzaStore, before calling orderPizza. From the shared workflow’s perspective, the factory method supplies a product that satisfies the contract without making orderPizza know which concrete class was created.

The call path in the book’s example is:

1. The client chooses and creates `NYPizzaStore` or `ChicagoPizzaStore` first. Ethan chooses the New York store; Joel chooses the Chicago store.
2. Each person calls the same `orderPizza("cheese")` method on the selected store.
3. `orderPizza` calls `createPizza`; Java dispatches to the selected store subclass’s implementation, which returns its regional pizza.
4. The store holds the result as a `Pizza` and runs the same `prepare`, `bake`, `cut`, and `box` sequence. `orderPizza` does not need to know which concrete pizza class it received.

The product classes show where shared and changing behavior live. The abstract `Pizza` class stores a name, dough, sauce, and topping list; `prepare` adds ingredients in order, while the default `bake` cooks for 25 minutes at 350 degrees and `box` uses the official store box. The default cut is diagonal. `NYStyleCheesePizza` uses thin-crust dough, marinara sauce, and grated Reggiano; `ChicagoStyleCheesePizza` uses extra-thick dough, plum tomato sauce, and shredded mozzarella, and overrides `cut` to make square slices. The same cheese order therefore follows the shared workflow but gets the recipe and cutting behavior of its selected store.

| Role | Example class | Responsibility |
| --- | --- | --- |
| Creator | `PizzaStore` | Keeps `orderPizza` and declares the `createPizza` extension point. |
| Concrete creator | `NYPizzaStore`, `ChicagoPizzaStore` | Chooses concrete pizzas for its region. |
| Product | `Pizza` | Shared contract used by the order workflow. |
| Concrete product | `NYStyle...Pizza`, `ChicagoStyle...Pizza` | Provides its recipe and behavior, such as Chicago’s square cut. |

The test drive on page 168 creates both stores and orders the same cheese pizza from each. Its earlier output shows the same preparation, baking, cutting, and boxing sequence; the final names confirm that each store returned its own product:

~~~text
Ethan ordered a NY Style Sauce and Cheese Pizza
Joel ordered a Chicago Style Deep Dish Cheese Pizza
~~~

The New York implementation handles cheese, veggie, clam, and pepperoni requests; its default branch returns Java `null`. If an unsupported kind reaches `orderPizza`, a later call to `prepare()` can fail on that null value. In Go, returning `(Pizza, error)` from `createPizza` makes the unsupported choice explicit, so the workflow can stop before using a missing product.

The closing diagram places the creator and product hierarchies side by side: each concrete creator knows how to make a regional set of products, while the shared creator depends only on `Pizza`. They are parallel class hierarchies because each concrete store corresponds to the products it can make; the factory method keeps that mapping in the subclass. A method may take a parameter to select among products, or no parameter when it creates just one kind. If we pass an arbitrary string such as “CalmPizza,” the error is only detected at runtime; an enum, typed constants, or a dedicated type can make valid choices clearer.

Go does not have Java-style class inheritance, so we do not need to force Factory Method into a subclass tree. The same goal can be expressed with an interface consumed by the client, a function passed in, or a concrete constructor selected at the composition root. What matters is the boundary: the workflow uses the product contract; the place responsible for creation knows the concrete implementation.

The chapter’s Q&A adds three details. Factory Method can still help with one concrete creator when we want to change a product implementation without changing the workflow that uses it; a creator may also provide a default factory method instead of always requiring a subclass. The method can accept a product kind or take no parameter. If we pass a string such as `"CalmPizza"`, a typo appears only at runtime; an enum, typed constants, or a dedicated type can constrain the valid choices. The difference from Simple Factory is not the shape of a `switch`: Simple Factory is an object composed into the client, while Factory Method is a creation point inside a shared creator workflow, supplied by the concrete creator already selected by the application.

The regional exercise solutions use the same structure: `ChicagoPizzaStore` and `CaliforniaPizzaStore` each have a creator, and `createPizza` maps cheese, veggie, clam, and pepperoni requests to regional concrete pizzas, returning `null` for an unsupported kind. The California drawing asks for a parallel creator/product set. Its playful topping suggestions are mashed potatoes with roasted garlic, BBQ sauce, artichoke hearts, M&M's, and peanuts; these are answers to a creative exercise, not a canonical pizza recipe.

The dependency-count exercise uses `DependentPizzaStore` to show the cost of direct creation: four New York pizza classes plus four Chicago classes give the store eight concrete dependencies; adding four California classes raises the count to twelve. All regional branches live in one method, so adding a region makes the coordinator larger. For an unrecognized style, the code prints an error and returns `null`. For an unrecognized kind inside a supported style, `pizza` remains `null` while the code continues to call `prepare()`; the creation contract has not represented failure safely.

The `ChicagoPizzaIngredientFactory` answer returns one compatible family: `ThickCrustDough`, `PlumTomatoSauce`, `MozzarellaCheese`, vegetables `BlackOlives`, `Spinach`, and `EggPlant`, plus `SlicedPepperoni` and `FrozenClams`. The chapter crossword gathers its vocabulary: **Concrete Creator**, **Object Composition**, **Family**, **Subclass**, **Simple Factory**, **Creator**, **Reggiano**, **Concrete Factory**, **Implementation**, **NY Style**, **Factory Method**, **Chicago Style**, **Pizza**, **Dependent**, and **Encapsulate**. This is a recall exercise, not another pattern.

## Dependency Inversion is guidance about dependency arrows

In the “very dependent” version, PizzaStore directly instantiates every pizza type. The store coordinates the workflow, but it also has to know each concrete product. A product change therefore reaches a place that does not need to know its recipe.

The book summarizes the principle as depending on abstractions instead of concrete classes. It is close to “program to an interface,” but it makes a stronger claim: a high-level module should not depend on a low-level module; both should depend on an abstraction. After applying Factory Method, `PizzaStore` uses the `Pizza` contract, and concrete pizzas implement that same contract. The dependency arrows change from one store knowing every pizza class to both sides knowing `Pizza`:

~~~text
Before: PizzaStore → concrete pizza classes
After:  PizzaStore → Pizza ← concrete pizza classes
~~~

Factory Method moves creation branches out of `orderPizza`; Dependency Inversion explains the direction of the remaining arrows. Factory Method is one way to apply the principle, not the only way. The store no longer needs to import every product class just to coordinate the order.

The book’s “invert your thinking” exercise starts with the products: `CheesePizza`, `VeggiePizza`, and `ClamPizza` are all pizzas, so what `Pizza` abstraction can they share? Once that contract is clear, design the store around it instead of starting with a store that already knows every concrete class. A factory still has to instantiate real products; it gathers that decision in the part responsible for creation.

This is a principle for examining coupling, not a rule that forbids every concrete type. If a type is stable and very unlikely to change, instantiating it directly may be simpler. A useful question is: when we add a new type, which exact place should change? If we have to open many clients to update the same branch, the creation decision is in the wrong boundary.

The book’s guidelines such as “do not hold a reference to a concrete class” are reminders to reduce dependencies, not literal rules for every program. A factory still calls concrete constructors. It gathers and isolates that decision; it does not make the program immune to change or remove all dependencies.

The chapter gives three specific reminders: avoid variables that hold direct references to concrete classes; avoid deriving from concrete classes; and avoid overriding an implemented base method when the base is meant to be a shared abstraction. These are conditional guidelines, not mechanical checks: the book uses `String` as an example of a stable type that is fine to instantiate directly. When a type changes often, a factory can contain that change; when it is unlikely to change, another abstraction may only add complexity.

## Abstract Factory creates a consistent family of products

A New York pizza uses thin dough, marinara sauce, Reggiano cheese, and fresh clams; a Chicago pizza uses thick dough, a different tomato sauce, mozzarella, and frozen clams. The story is also about quality control: some franchisees replace ingredients with cheaper options to improve margins, weakening the product and the brand. We need to supply the right related ingredient family to each region, not just create one product or accidentally combine New York dough with Chicago sauce.

Abstract Factory defines an interface for creating a family of related products without requiring the client to know the concrete classes. Each concrete factory creates versions of the same product set for a particular context. The `PizzaIngredientFactory` in the book has methods for creating dough, sauce, cheese, vegetables, pepperoni, and clams. `NYPizzaIngredientFactory` and `ChicagoPizzaIngredientFactory` return different versions of those products.

The book gives a clear implementation order: create one factory subclass per region and implement each method; create concrete ingredient classes, sharing a class where regions use the same ingredient; then wire the regional factories into the existing PizzaStore code. Each factory supplies a complete family for its region’s pizzas, so a region must be selected before preparation begins.

In the refactor, the abstract `Pizza` class stores each instance’s ingredients in fields and makes `prepare` abstract: each pizza kind requests the ingredients it needs. Shared methods such as `bake`, `cut`, `box`, and getting the name remain on Pizza.

The client receives the factory through composition. Specifically, `PizzaStore.createPizza` chooses a regional ingredient factory and creates `CheesePizza(factory)`; `CheesePizza` stores that factory in a field and asks it for dough, sauce, and cheese when `prepare` runs. `ClamPizza` also asks the factory for clams. A pizza knows which ingredients it needs, but not which regional factory supplies them. This moves New York/Chicago differences into the family factory, so we no longer need separate `NYStyleCheesePizza` and `ChicagoStyleCheesePizza` classes when their preparation behavior is otherwise the same.

The two patterns work together while keeping different responsibilities: Factory Method in `PizzaStore` chooses the pizza type and region; Abstract Factory inside the pizza creates that region’s ingredients. After `prepare`, `orderPizza` still runs the shared `bake`, `cut`, and `box` steps. We can therefore change the ingredient family without rewriting the order flow or pizza preparation algorithm.

In the generic diagram, each ConcreteFactory supplies products from the same family; for example, one factory returns ProductA and ProductB for a given context. The client is written against AbstractFactory and each product abstraction; composition provides the appropriate ConcreteFactory at runtime. In the pizza example, `PizzaIngredientFactory` is the AbstractFactory, regional factories are ConcreteFactories, and dough, sauce, cheese, and clams are products. `Pizza` asks the factory for them; `PizzaStore` chooses the regional factory and passes it into the pizza.

The next diagram expands the example to three families. New York uses thin dough, marinara, Reggiano, and fresh clams; Chicago uses thick dough, plum tomato sauce, mozzarella, and frozen clams. California is sketched with very thin dough, bruschetta sauce, goat cheese, and fresh clams. The source says additional ingredients such as vegetables and spices are not all shown, so we should not invent unconfirmed values for them.

Consistency is the reason to group factory methods into an Abstract Factory. It does not mean every constructor with many dependencies should become a large factory interface. If cache, database, and object store are implemented, configured, and changed independently, grouping them into one “family” just to reduce lines creates the wrong abstraction. Group products only when they truly need to be selected together or must remain compatible.

The chapter’s implementations show how concrete a “family” can be:

| Ingredient | New York | Chicago |
| --- | --- | --- |
| Dough | Thin crust | Thick crust |
| Sauce | Marinara | Plum tomato |
| Main cheese | Reggiano | Mozzarella |
| Example vegetables | Garlic, onion, mushroom, red pepper | Eggplant, spinach, black olives |
| Pepperoni | Sliced pepperoni | Shared sliced pepperoni |
| Clams | Fresh clams | Frozen clams |

Each factory implements methods for dough, sauce, cheese, vegetables, pepperoni, and clams. The New York implementation returns `ThinCrustDough`, `MarinaraSauce`, `ReggianoCheese`, a vegetable list of garlic, onion, mushroom, and red pepper, shared `SlicedPepperoni`, and `FreshClams`. The vegetable method returns a list; regional factories can still share a concrete ingredient class such as pepperoni when the product is the same. The pizza store selects a regional factory and passes it into a pizza; each pizza asks that factory for the right ingredients during preparation. This gathers quality and supply choices in one place while leaving the baking workflow in the store. The exercise at the end of this block asks the reader to write `ChicagoPizzaIngredientFactory`; the worked answer uses thick dough, plum tomato sauce, mozzarella, eggplant, spinach, black olives, sliced pepperoni, and frozen clams for the Chicago family.

Abstract Factory has a cost that is easy to miss: adding a product type often means adding a method to the factory interface and implementing it in every concrete factory. The book shows how adding an ingredient changes both the contract and the regional factories. Consistency comes with more places to update when the product family’s shape changes.

## The three factory forms package different decisions

| Approach | Where is the decision gathered? | Useful when | Cost to remember |
| --- | --- | --- | --- |
| Simple Factory | A function or object maps a request to one concrete product. | Several clients share one object-selection branch. | A product change still edits the factory; it does not enforce a workflow. |
| Factory Method | A concrete creator overrides or implements the creation point inside a shared workflow. | The process should stay fixed while the product varies by the selected creator. | More creators and products can grow the type hierarchy; Go does not need to imitate inheritance. |
| Abstract Factory | One factory object creates several products from the same family. | Products must remain compatible by region, provider, or environment. | Adding a product type widens the interface and every concrete factory. |

Factory Method often relies on inheritance to select product-creation behavior; Abstract Factory often relies on composition to pass an object with multiple product-creation methods. An Abstract Factory may implement each method with a Factory Method; the ideas can appear together, but their intents differ.

Factory Method usually answers “who creates the product this workflow uses?” Abstract Factory answers “create a compatible family of products.” Simple Factory only says “gather this concrete type selection in one place.” Using the right name helps us discuss trade-offs; an ordinary constructor function does not need a pattern label.

The chapter’s Design Toolbox summarizes the same direction: factories encapsulate object creation and reduce client dependencies on concrete classes. Simple Factory is a small idiom for separating one type-selection branch. Factory Method relies on inheritance and delegates its creation point to a subclass. Abstract Factory relies on composition and an interface with several methods for creating a related family. Both official patterns support loose coupling and abstract dependencies; that is a design goal, not a promise that no concrete dependency remains anywhere.

The chapter’s final crossword recalls the same vocabulary: concrete creator, subclass, creator, Reggiano, concrete factory, implementation, Factory Method, Chicago style, the Pizza abstraction, dependent, encapsulate, object composition, product family, Simple Factory, and NY style. It reviews the roles and terms just introduced; it is not another pattern.

## In Go, the composition root usually makes the choice

The composition root is where the application connects dependencies during startup: it reads configuration, selects implementations, opens resources, and passes ready adapters into services. This is an appropriate place for a switch that selects PostgreSQL or an in-memory adapter, or for choosing a concrete factory for a product family.

A service does not need to read environment variables and create a connection inside each method. It should receive the contract it uses; the composition root is responsible for selecting an implementation. If there is one stable implementation, passing a concrete constructor or function directly may be enough. When several variants must be selected together, a factory interface can make that choice explicit.

Creating an object and owning its resource are related but different responsibilities. A factory decides which object to create. A resource owner is responsible for closing an opened handle. If a factory returns an io.Closer without saying who owns it, the client may close a shared resource by mistake or no one may close it at all. The constructor contract should say who owns the resource after success and who cleans up what was opened before a failure.

## Choose a Config struct, Builder, or functional options

An API that creates a server or storage adapter should distinguish required parameters from optional settings. An address or driver is needed to know what to create, so it usually belongs in required parameters. A timeout, pool size, or supplemental policy can be optional configuration.

A Config struct works when there are only a few options and the zero value has a clear meaning. It keeps the API compact and lets us add fields without changing every call’s parameter list. But a struct does not distinguish “the caller omitted this” from “the caller deliberately chose zero.” In the port example from *100 Go Mistakes*, a missing port uses a default while port zero asks the system to choose a random port. A plain int cannot represent both states; we need a pointer, a set flag, or an option function.

A Builder separates configuration from the result struct. It is useful when construction has multiple stages, those stages have relationships, or we want to collect a stateful setup process. In exchange, it adds a type and methods. If a builder method cannot return an error because the caller wants to chain methods, validation may be delayed until Build; errors then appear later and several invalid options must be combined.

Functional options let callers pass functions describing what should change. The constructor keeps its defaults, applies options, validates the configuration, and only then creates resources. *100 Go Mistakes* uses an Option function that accepts a pointer to an internal configuration and returns an error. This function type is valid Go; a function literal can retain its input through a closure. A variadic parameter lets callers pass no options when they want the default configuration.

### A port example: omission and an explicit `0` mean different things

Suppose the API documents `8080` as its default port. With no option, the constructor keeps that default. With `WithPort(0)`, the caller has not omitted the setting: the request is for the operating system to choose an available port. A positive value requests that exact port; a negative port should be rejected before opening a listener.

| Call | Configuration after applying options | Expected result |
| --- | --- | --- |
| `NewServer()` | The documented default, for example `8080` | Listen on the documented default port |
| `NewServer(WithPort(0))` | Preserve `0` | The operating system selects an available port; read the actual port from `listener.Addr()` |
| `NewServer(WithPort(9000))` | `9000` | Bind to port `9000`, or return an error if binding fails |
| `NewServer(WithPort(-1))` | No valid configuration | Return an error before creating a listener |

Figure 2.10 on page 63 shows the mechanism: an option is a function that closes over a caller-provided value; when the constructor invokes it, the function changes private configuration. The flow is therefore `default → apply each option in order → validate → open listener`. For example, `net.Listen("tcp", ":0")` returns a `net.Listener`; `listener.Addr()` reports the port selected by the operating system. `8080` in the table is illustrative; the concrete default is part of the API contract.

Option order is behavior too. In the book’s example, passing `WithPort(8000)` and then `WithPort(9000)` leaves `9000` because the later option is applied last. The `maxOpen` parser below chooses a different policy: it rejects duplicate settings. Either can be reasonable; the API should choose and explain one rule because callers can accidentally supply two options that change the same field.

~~~go
type options struct {
    maxOpen    int
    maxOpenSet bool
}

type Option func(*options) error

func WithMaxOpenConnections(n int) Option {
    return func(o *options) error {
        if n < 1 {
            return fmt.Errorf("max open connections must be positive")
        }
        if o.maxOpenSet {
            return fmt.Errorf("max open connections specified more than once")
        }

        o.maxOpen = n
        o.maxOpenSet = true
        return nil
    }
}

func parseOptions(opts []Option) (options, error) {
    result := options{maxOpen: 20}
    for i, opt := range opts {
        if opt == nil {
            return options{}, fmt.Errorf("option %d is nil", i+1)
        }
        if err := opt(&result); err != nil {
            return options{}, fmt.Errorf("apply option %d: %w", i+1, err)
        }
    }
    return result, nil
}
~~~

The option here is illustrative: it rejects a pool size of zero and rejects duplicate settings. Another API may choose “last value wins,” but it should state that rule. If zero is a valid choice, as with an automatically assigned port in the book’s example, the maxOpenSet flag shows whether a value was provided; a pointer can also represent that distinction but requires callers to create a variable and pass its address.

Functional options are not the default answer for every constructor. A simple Config struct is easier to read when it has a few fields and the zero value is unambiguous. A Builder fits a staged process. Functional options help keep default calls short, grow optional settings, and validate input in each option. The Google Go Style Guide emphasizes clarity, simplicity, and least mechanism; the API should make calls easy to understand, not merely make the signature look flexible.

## Validate configuration before opening resources

Before opening a database, cache, or file, the constructor should apply options and check anything it can know immediately: whether the driver is supported, whether a DSN is missing, whether the pool size is valid, and whether two options conflict. If configuration is invalid, return an error before owning any resource; there is nothing to roll back.

Configuration can remain plain data:

~~~go
type StorageConfig struct {
    Backend            BackendKind
    Database           string
    Bucket             string
    CacheURL           string
    MaxOpenConnections int
}
~~~

Validation belongs to the construction flow, so keep it in a service/composition function rather than turning the configuration struct into a place for business behavior:

~~~go
func validateStorageConfig(cfg StorageConfig) error {
    if cfg.Database == "" {
        return errors.New("database connection is required")
    }
    if cfg.Bucket == "" {
        return errors.New("object bucket is required")
    }
    if cfg.CacheURL == "" {
        return errors.New("cache endpoint is required")
    }
    if cfg.MaxOpenConnections < 1 {
        return errors.New("max open connections must be positive")
    }
    return nil
}
~~~

The startup flow connects the pieces: parse options, apply an explicit override to Config, use the constructor default only when Config leaves the value unspecified, validate, then call the factory selected by the composition root. The first steps own no resources; ownership starts only when openStorage begins:

~~~go
func NewStorage(
    ctx context.Context,
    cfg StorageConfig,
    factory StorageFactory,
    opts ...Option,
) (*Storage, error) {
    configured, err := parseOptions(opts)
    if err != nil {
        return nil, err
    }

    if configured.maxOpenSet {
        cfg.MaxOpenConnections = configured.maxOpen
    } else if cfg.MaxOpenConnections == 0 {
        cfg.MaxOpenConnections = configured.maxOpen // default is 20
    }
    if err := validateStorageConfig(cfg); err != nil {
        return nil, err
    }
    if factory == nil {
        return nil, errors.New("storage factory is required")
    }
    return openStorage(ctx, cfg, factory)
}
~~~

Here, `MaxOpenConnections` in Config is the caller’s value; an option overrides it only when one is supplied. If both are absent, the default of 20 from `parseOptions` is used. Thus, `0` in Config means “let the constructor use its default.” If callers must represent a meaningful zero value, the API needs a pointer, a presence flag, or an explicit option like the one above.

The `factory == nil` check detects only a nil interface. It does not detect an interface that contains a nil concrete pointer. The composition root must not pass a typed-nil factory; if an API accepts untrusted values, validate the concrete value according to its contract instead of assuming an interface nil comparison is sufficient.

Some failures appear only when we actually connect to a provider. Static validation cannot prove that a database is running. The constructor must check a resource at the appropriate boundary, return an error with context, and close already-opened resources if a later step fails.

Pass Context explicitly to an operation that may wait on network or I/O. Context carries deadlines and cancellation to the dependency; it does not close resources the constructor already opened. If the context expires during the third step, the constructor still has to clean up the first two. Do not store Context inside the Config struct; pass it to the function performing the operation.

## While construction is in progress, the constructor temporarily owns opened resources

Suppose a StorageFactory creates a database, object store, and cache. Each successful step gives the constructor responsibility for that handle. Until a complete Storage is returned, ownership stays with the constructor; if the next step fails, no caller receives a Storage that it could clean up.

We record resources in the order they were opened:

~~~go
type namedCloser struct {
    name   string
    closer io.Closer
}

type StorageFactory interface {
    OpenDatabase(context.Context, StorageConfig) (io.Closer, error)
    OpenObjectStore(context.Context, StorageConfig) (io.Closer, error)
    OpenCache(context.Context, StorageConfig) (io.Closer, error)
}

func closeReverse(opened []namedCloser) error {
    var closeErrors []error
    for i := len(opened) - 1; i >= 0; i-- {
        if err := opened[i].closer.Close(); err != nil {
            closeErrors = append(
                closeErrors,
                fmt.Errorf("close %s: %w", opened[i].name, err),
            )
        }
    }
    return errors.Join(closeErrors...)
}
~~~

Closing in reverse order often fits how dependencies were assembled: the cache may use the database, an adapter may hold an object store, or an outer layer may reference an inner one. But this is not a magical rule for every resource; the factory must know which resource depends on which. For independent steps, the order should still be fixed and documented so that we know what was closed when reading an error.

io.Closer only specifies a Close method that returns an error. The Go documentation says behavior after the first Close call is not generally specified; individual implementations may document their own behavior. So do not let several owners call Close freely. Storage will be the sole owner after construction succeeds.

## If the third dependency fails, clean up what it returned too

In the main example, we open the database, object store, then cache. If OpenCache returns an error together with a closer it partially created, the contract says that closer also transfers back to the constructor for cleanup. The constructor then closes the partial cache, the object store, and the database. If OpenCache returns nil, nil, that violates the contract and the constructor turns it into a clear error.

~~~go
func rollback(cause error, opened []namedCloser) error {
    closeErr := closeReverse(opened)
    return errors.Join(cause, closeErr)
}

func openStorage(
    ctx context.Context,
    cfg StorageConfig,
    factory StorageFactory,
) (*Storage, error) {
    opened := make([]namedCloser, 0, 3)

    database, err := factory.OpenDatabase(ctx, cfg)
    if database != nil {
        opened = append(opened, namedCloser{"database", database})
    }
    if err != nil {
        return nil, rollback(fmt.Errorf("open database: %w", err), opened)
    }
    if database == nil {
        return nil, rollback(errors.New("database factory returned nil"), opened)
    }

    objectStore, err := factory.OpenObjectStore(ctx, cfg)
    if objectStore != nil {
        opened = append(opened, namedCloser{"object store", objectStore})
    }
    if err != nil {
        return nil, rollback(fmt.Errorf("open object store: %w", err), opened)
    }
    if objectStore == nil {
        return nil, rollback(errors.New("object store factory returned nil"), opened)
    }

    cache, err := factory.OpenCache(ctx, cfg)
    if cache != nil {
        opened = append(opened, namedCloser{"cache", cache})
    }
    if err != nil {
        return nil, rollback(fmt.Errorf("open cache: %w", err), opened)
    }
    if cache == nil {
        return nil, rollback(errors.New("cache factory returned nil"), opened)
    }

    return &Storage{resources: opened}, nil
}
~~~

Given valid database and object-store settings, suppose the cache returns ErrDial. The constructor does not return a Storage. It still owns the first two resources, closes them in object-store → database order, then returns an error. If the cache created a partial handle before failing, that handle is appended last and closed before both earlier resources.

The only changed condition in this trace is that OpenCache now returns a partially opened handle with ErrDial. The result is not “a Storage with no cache”; the constructor returns a nil Storage and an error tree containing the cache-open error and any cleanup errors. errors.Join preserves both the primary error and close errors so callers can still check them with errors.Is/errors.As. This function requires Go 1.20 or later. If the module must support older Go versions, use a different compatibility policy that does not discard cleanup errors.

The factory contract must define what a resource returned alongside an error means. This example says that if a closer is non-nil despite an error, ownership of that handle transfers to the constructor for closing; typed-nil closers must not be returned. If a third-party API cleans up its partial resource itself, do not close it a second time. Resource cleanup also does not undo remote side effects such as a migration, bucket creation, or record write; irreversible work during opening needs its own compensation process.

## When construction succeeds, ownership transfers to Storage

If all three steps succeed, Storage receives the closer list and the constructor transfers ownership to the returned object. The composition root becomes the next owner: it retains Storage for the application’s lifetime and calls Close during shutdown. Handlers and repositories use the adapter through its work contract; they do not close part of a connection pool that several components share.

~~~go
type Storage struct {
    resources []namedCloser
    closeOnce sync.Once
    closeErr  error
}

func (s *Storage) Close() error {
    s.closeOnce.Do(func() {
        s.closeErr = closeReverse(s.resources)
    })
    return s.closeErr
}
~~~

sync.Once makes Close call each closer only once, even if multiple shutdown paths invoke this method. In exchange, if a closer returns an error, a later call does not try it again; Storage returns the recorded error. If the application needs to retry a failed close operation, that behavior must be designed explicitly instead of assuming a second call is safe, because io.Closer does not guarantee it.

Because `sync.Once` must not be copied after first use, do not copy the Storage value after shutdown starts. Returning and passing `*Storage`, as the example does, helps keep one owner with a stable identity; it does not make multiple owners calling Close a good design.

Shutdown order reverses opening order: cache, object store, database. If several adapters share one database pool, only the pool owner closes the pool; individual repositories must not retain the same closer and close it again. A resource borrowed from the caller does not automatically transfer ownership: the constructor must say whether it borrows the resource or takes responsibility for it. “Who holds the reference?” and “who must close it?” both need explicit answers.

## Choose the smallest mechanism that answers the real question

Use Simple Factory when one concrete choice needs to be gathered. Use Factory Method when a shared workflow must remain stable while a product is deferred to the selected implementation. Use Abstract Factory when multiple products must be created as a consistent family. Choose Config struct, Builder, or functional options based on the actual number, state, and validation requirements of the configuration.

Do not build a factory hierarchy merely because “we might add another backend someday.” If there is only one implementation today, a clear constructor function may be the better design. When another implementation appears, identify the decision that actually changes and choose a factory around that decision. The Google Go Style Guide encourages clarity, simplicity, and avoiding unnecessary mechanisms; this is design guidance, not a language rule.

A meaningful constructor should be evaluated by the behavior of the construction flow, not only by checking that fields received the input values. Useful scenarios at the constructor’s owning layer include: invalid configuration opens no resources; valid options create all dependencies; failure on the third dependency closes the first two in reverse order; cleanup errors do not hide the opening error; success transfers ownership to Storage; and shutdown closes each resource according to the published policy.

## Self-check: who owns the third-step failure?

The constructor has opened a database and an object store. The third cache open returns ErrDial; while cleaning up, the object store also returns ErrClose. The database closes normally. Is a Storage returned, which resource closes first, and what information should the returned error preserve?

**No Storage is returned.** The constructor is still the temporary owner because ownership has not transferred to a complete object. It closes the object store and then the database in reverse order; if the cache returned a partial closer, it closes that first. The final error preserves both ErrDial and ErrClose so callers can see that construction failed and cleanup also had a problem. Resource cleanup does not claim that a remote side effect was rolled back.

## Sources and adaptation scope

The factory material is adapted from *Head First Design Patterns*, 2nd edition, Chapter 4, “The Factory Pattern: Baking with OO Goodness,” PDF pp.147–206 (printed pp.109–168). The note preserves the chapter’s full arc: concrete instantiation and change; Simple Factory and the limit of static factories; franchises and the need for a shared workflow; Factory Method, creator/product, parameterized methods, test drive and parallel hierarchies; the Dependency Inversion Principle and its scoped guidelines; ingredient families and Abstract Factory; the comparison of the two patterns; the design toolbox, Chicago/California exercises, the dependency count from 8 to 12, the Chicago ingredient-factory solution, and the crossword recap.

The comparison of Config struct, Builder, and functional options uses *100 Go Mistakes and How to Avoid Them*, Chapter 2, mistake #11, PDF pp.60–66. The source’s port example distinguishes an omitted value from port zero; discusses pointer and Builder costs; defines functional options as functions applied to internal configuration; covers validation and option order; and keeps the default call free of an empty configuration argument. Figure 2.10 is explained directly. The embedding diagram on p.59 and the port diagram on p.60 both carry the label Figure 2.9, so this note distinguishes them by page and subject. The port example treats zero as a request for the operating system to choose a port; `net.Listen` and address discovery are checked against [net.Listen](https://pkg.go.dev/net@go1.27.4#Listen). This note transfers the mechanism to pool configuration without prescribing functional options for every constructor.

Go rules for function types, function literals, variadic arguments, nil functions, and zero values are checked against the [Go 1.27 specification](https://go.dev/ref/spec). The resource Close contract is checked against [io.Closer](https://pkg.go.dev/io@go1.27.4#Closer); cleanup error aggregation against [errors.Join](https://pkg.go.dev/errors@go1.27.4#Join), available since Go 1.20; and the behavior of `sync.Once` against [sync.Once](https://pkg.go.dev/sync@go1.27.4#Once). Startup deadlines and cancellation are checked against [package context](https://pkg.go.dev/context@go1.27.4). Error and panic handling is checked against [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments); clarity, simplicity, and least mechanism are style guidance from the [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html), not language rules.
