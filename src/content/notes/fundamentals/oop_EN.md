---
title: "OOP: organizing state, behavior, and contracts"
category: "Fundamentals"
tags: ["oop", "programming", "fundamentals", "design-patterns"]
description: "Understand encapsulation, inheritance, abstraction, and polymorphism, then compare Java objects with Go interfaces, composition, and this repository's plain-model convention."
updated: 2026-11-28
translationKey: "fundamentals/oop"
---

A bank account has a balance. If every part of a program can assign it directly, each caller must remember the rules for valid deposits. One missing check can leave the object in an invalid state.

Object-oriented programming (OOP) organizes data together with behavior responsible for keeping that data valid. First, Java examples show how objects hide data and expose behavior. Then we compare that approach with Go’s interfaces and composition. This repository requires models, entities, and DTOs to hold data only; business rules belong in a service or use case. That is this project’s architectural choice, not a requirement imposed by Go.

The Java and Go snippets are separate examples, each showing only what is needed for the design decision being discussed. For Java, put class/interface declarations at the top level, methods inside a containing class, and statements such as `vehicle.honk()` inside `main`. The Go fragments assume an appropriate application package; they illustrate mechanisms and have not been run.

## An object takes responsibility for its state

An object has state, such as its current balance, and behavior, such as accepting a deposit. A **class** describes a type of object; an **instance** is a particular object created from that class. Two instances can share behavior while holding different state.

OOP still uses statements and sequences of operations. The distinction concerns responsibility: instead of having callers manipulate all data directly, an object exposes operations meaningful to the problem domain.

```java
final class BankAccount {
    private long balance;

    public void deposit(long amount) {
        if (amount <= 0) {
            throw new IllegalArgumentException("amount must be positive");
        }
        balance = Math.addExact(balance, amount);
    }

    public long getBalance() {
        return balance;
    }
}
```

The example uses integers in an agreed currency unit rather than `double`. `deposit(100)` changes an initial balance of 0 to 100; `deposit(-5)` throws before changing it. `Math.addExact` also rejects overflow of `long`. This illustrative class does not implement multithreaded synchronization or banking persistence.

A `private` field prevents arbitrary assignments by callers. More importantly, the method preserves an **invariant**: a property that must hold at valid object states. In an order where `total = price * quantity`, changing either input must preserve that relationship.

This is **encapsulation**: keeping data and responsibility for its updates behind a boundary. Getters and setters alone do not make a good design; an unrestricted balance setter still defeats that boundary. Business methods such as `deposit` express intent more clearly. Reducing dependencies on internal fields also makes representation changes easier when the public contract remains intact.

## Inheritance needs a meaningful substitution contract

```java
class Vehicle {
    public void honk() {
        System.out.println("Beep");
    }
}

class Car extends Vehicle {}

Vehicle vehicle = new Car();
vehicle.honk(); // Beep
```

`Car` inherits `honk`, avoiding a duplicate implementation. Java also permits a `Car` to be held through a `Vehicle` variable. **Inheritance** establishes a type relationship and can share implementation; reuse comes with dependency on the superclass.

An everyday “is-a” relationship does not prove a software contract is appropriate. If `Bird` promises every instance can fly, `Ostrich` cannot honor that promise. A separate capability contract may be a better fit. If the goal is simply to reuse a component, consider composition: hold it in a field and delegate instead of becoming its subtype.

## Abstraction defines what the caller needs to know

```java
interface Flyable {
    void fly();
}

abstract class Bird {
    abstract void sing();
}
```

**Abstraction** selects the characteristics relevant to a purpose and hides implementation details the caller does not need. A caller using `Flyable` needs flight behavior without knowing whether the object is a bird or aircraft.

Interfaces and abstract classes are tools for expressing abstraction, not its entire definition. An abstract class can share state and implementation with subclasses; an interface commonly expresses a shared contract. Do not decide solely by the slogan “abstract classes are ancestry, interfaces are skills”: consider the contract, type relationship, and dependency. Abstraction also exists in functions, modules, and APIs outside OOP.

## Polymorphism lets one call use different implementations

```java
interface Animal {
    void makeSound();
}
class Dog implements Animal {
    public void makeSound() { System.out.println("Woof"); }
}
class Cat implements Animal {
    public void makeSound() { System.out.println("Meow"); }
}

static void performSound(Animal animal) {
    animal.makeSound();
}
```

Declare `performSound` inside a class. Calling it with `new Dog()` prints `Woof`; with `new Cat()`, it prints `Meow`. The caller uses the same `Animal` contract, while method implementation is selected from the actual object.

This is subtype polymorphism through Java instance methods. Abstraction explains why callers need only the contract; polymorphism explains how different implementations answer the same call. This does not mean every form of polymorphism happens at runtime; the term has a broader scope. [Oracle describes this method-dispatch behavior](https://docs.oracle.com/javase/tutorial/java/IandI/polymorphism.html).

A **behavioral contract** is broader than a list of methods. Callers may depend on allowed input, returned results, errors, and side effects. Declaring `Animal.makeSound()` gives a signature, but it does not prove a new class follows every assumption of its callers. When adding a subtype, check that it can really substitute wherever the parent contract is expected; the phrase “is-a” is not enough.

## Object or data structure: which changes are more likely?

The chapter opens with Niklaus Wirth’s book title *Algorithms + Data Structures = Programs* (footnote 1 abbreviates it as `[A+DS=P]`), then treats the relationship between functions and the data they manipulate as a foundation of object-oriented programming. Martin sketches the history through Simula: Ole-Johan Dahl and Kristen Nygaard gradually evolved the language into Simula 67; Bjarne Stroustrup and Alan Kay used Simula 67 in the early 1970s and extended its ideas in C++ and Smalltalk, respectively. Footnote 2 points to *We Programmers* for the fuller story. The book then sketches two lines of influence—C++ to Java, C#, and Go; Smalltalk to Objective-C, Ruby, and Python—and cross-pollination between them. Martin concludes that most current languages are object-oriented in some sense; treat that as the chapter’s broad observation, not an official taxonomy or a complete language history.

An object usually hides its representation and lets callers invoke behavior. A data structure exposes data for functions or services to process. *Clean Code* Chapter 12 uses geometric shapes to show that these approaches make different kinds of changes easier in opposite directions:

Martin describes an object as a bundle of data manipulated by dedicated functions; from the outside, callers see only its public functions while its internal structure stays hidden. Footnote 3 notes that some languages enforce visibility with keywords such as `public` and `protected`, while others rely on conventions. In Alan Kay’s biological-cell analogy, cells emit “messages” for other cells to detect and respond to without needing to know exactly which cell receives them; they do not ask one another questions or expect answers. If we only tell an object what to do, its internal data matters less to the caller. Software cannot avoid all queries, but it can minimize them so designs focus more on behavior and depend less on representation. This is a direction for reducing coupling, not a rule that forbids every query.

The chapter contrasts this with the relational model published by Edgar Codd in 1970 and developed through the work of Codd, Raymond Boyce, and Chris Date: a database schema is a visible data structure that the programs using it must follow and organize around, because those programs are defined in terms of that structure. In Martin’s contrast, an object exposes public functions with data hidden inside; a database is a published set of data structures without intrinsic functions, with programs around it operating on that data. This comparison highlights two emphases—behavior in objects, structure in databases—not a claim that every OOP program hides all data or that databases have no behavior.

| Organization | Adding a new data type | Adding new behavior to existing types |
| --- | --- | --- |
| Polymorphic objects | Often add a new implementation of the shared contract without changing existing behaviors | May require adding an operation to each relevant object type |
| Data structures and procedures | May require updating each procedure that branches on the data type | Often add a procedure without changing existing data structures |

This is a tradeoff, not a conclusion that “OOP is always better than a `switch`.” If a program often adds data types while its set of behaviors remains stable, objects or interfaces may group how each type fulfills a common contract. If the set of types is stable but operations keep arriving, data plus functions may make each new operation more local. Look at why the parts change; an abstraction can become a cost when the expected direction of change was wrong.

### Geometry makes the two change directions concrete

In the chapter’s procedural design, `Square`, `Rectangle`, and `Circle` are data structures; a `Geometry` class computes `area` by checking each shape type. Adding `perimeter` can add an operation to `Geometry` without changing the data structures. Adding a new shape, however, requires each procedure with a type branch to recognize it. In the object-oriented design, each shape implements `area`: a new shape leaves existing shapes alone, while adding `perimeter` requires adding behavior to every shape class.

Visitor or double dispatch can group some operations to reduce edits across many classes, but the mechanism has its own cost and can move the design back toward a procedural structure. The lesson is not “remove every `switch`”; predict which kind of change is more frequent and place behavior along that axis.

### Volatility determines what to hide

Martin adds two examples to make the tradeoff a question about actual change. The schema of a large enterprise database often changes slowly while the business rules using it change frequently; records are still added, updated, and deleted, but the data structure is comparatively stable. Keeping the schema stable while procedures or services evolve can make sense. Conversely, an IDE’s core behavior—editing text—may remain stable while support for new languages continually adds new data structures; users expect it to behave consistently whether they program in Ruby, Python, Java, or Clojure. A stable abstraction can let those new language types fulfill the contract. The author’s principle is to hide the volatile part so changes do not spread into the stable part. These are examples, not a rule that every database is stable or every IDE must use classes.

A large system can contain both regions: some where data is stable and behavior changes often, and others where behavior is stable and data types change often. Do not choose one architecture for the whole system by labeling it OOP or procedural; choose boundaries by component and by what is expected to change.

### A switch can spread one change across many modules

The next example uses `ShapeType` and `ShapeManager.renderShapes`: `ShapeManager` reads a type tag and calls `renderCircle` or `renderSquare`. Martin notes that the listing may look odd to Java programmers but familiar to C programmers. Adding `Triangle` means more than adding a struct; the enum must grow and the branch must be added. If `drag`, `erase`, `rotate`, or `scale` also branch on shape type, the same requirement spreads across more procedures. Some branches may differ because of logical optimizations—for example, a circle does not need a rotation case—so finding and updating all of them becomes easier to get wrong. The author calls this rigid and fragile: a small change requires edits in many places, making the design hard to change and easy to break.

In the ShapeManager story, the wish to distribute the manager separately from Circle and Square also exposes deployment coupling: the shape types are woven into many switches, so they cannot easily be distributed independently. Martin introduces the OO solution with a satirical “seagull consultant” who flies in, makes noise, and leaves; footnote 10 gives that caricature its name. The OO version makes `render()` part of the `Shape` contract; each shape implements it, and the manager only calls `shape.render()`. A new shape can be added without changing `Shape`, the existing shapes, or `ShapeManager`; at most, the main program may need an update. The example also allows `ShapeManager`, `Circle`, and `Square` to live in separate JAR files and be distributed independently—a consequence of the module boundaries, not an automatic guarantee from declaring an interface. But adding a new behavior such as `renderDropShadow()` requires a method on each shape and an updated caller; with a switch, a new procedure can be centralized without changing the shape structures.

OCP/SRP/DIP here describe consequences of the example’s boundaries: adding `Triangle` forces many modules to change, while type dependencies prevent shapes from being deployed independently. Do not infer that every switch violates these principles or that every interface automatically enables independent deployment. Martin says his own preference is to interpret changes as new types and use OO where possible. He connects this to enterprise applications often being written against an existing schema, while new capabilities in an application are often encapsulated as new types. He recommends putting switches at the system periphery, at most one per switchable type, with each case creating the polymorphic objects used by the rest of the system. This is a default preference, not a law: when behavior changes more than data, a procedure or switch may fit better; do not force either paradigm where it does not fit.

### Performance is a local tradeoff to measure

At the end of the chapter, Martin says a compiler can use the local nature of a `switch` and processor architecture to generate code that runs somewhat faster than polymorphic dispatch; OO can therefore carry a small dispatch cost. This is the author’s general observation based on Java examples, not a measurement of Go or a recommendation to replace every interface with a `switch`. Most programs need not worry about stray nanoseconds; if a loop is genuinely latency-critical, he says to concentrate optimization there rather than abandon OO across the system. He accepts giving up OCP/DIP locally in that hot loop and using a `switch`, while leaving the rest of the system with its OO design. Optimize only where measurement shows it is needed.

For Go, keep that tradeoff as a hypothesis until benchmarking the workload and compiler the application actually uses. If measurement confirms that a dispatch is on a hot path and a switch materially improves it, optimize that location; otherwise keep the abstraction that makes changes easier to understand and safer.

### Conclusion: choose for each component’s changes

The chapter closes with the two directions: objects hide data and expose behavior, making new object types easier to add but new behavior across objects harder; data structures expose data for procedures, making new behavior easier to add but new types that procedures must recognize harder. A system may need objects where new types are common and procedures where new operations are common. Choose for the specific job rather than favoring a paradigm out of prejudice.

### Abstraction must hide representation

The `Point` examples separate three ideas that are easy to conflate. With public `x` and `y` fields, callers can see that the point uses Cartesian coordinates and change each coordinate independently. A more abstract interface can provide `getX`, `getY`, `getR`, `getTheta`, plus `setCartesian(x, y)` and `setPolar(r, theta)`: callers cannot tell whether the implementation stores Cartesian coordinates, polar coordinates, or something else; each setter also changes a pair as one operation. But private fields or one-variable getters and setters do not create abstraction by themselves—`getX()` and `setX()` still make callers think in the Cartesian representation.

The `Vehicle` example contrasts two interfaces: one returns gallons in the tank and tank capacity; the other returns the percentage of fuel remaining. The latter says what the caller needs without binding it to units or storage. That is the design question for an abstraction: what does a caller need to do or know, rather than how many getters can we add?

### Law of Demeter: classify the links before rewriting a chain

The Law of Demeter is a heuristic about a module knowing too much of the internal structure of the objects it uses. In the chapter’s formulation, a method of `C` should call methods on: `C` itself; an object it creates; an object passed as an argument; or an object held in a field of `C`. It should not keep calling methods on objects returned by another call.

For example, `ctxt.getOptions().getScratchDir().getAbsolutePath()` traverses three objects and tells the caller that a context contains options, options contain a scratch directory, and that directory has an absolute path. Splitting the chain into three local variables makes the steps easier to see, but does not remove this knowledge of the structure. If the links are behavior-bearing objects whose internals should be hidden, the chain may show that the caller depends on too many details. If they are data structures or DTOs with no behavior, reading `ctxt.options.scratchDir.absolutePath` is data navigation; the Law of Demeter does not automatically apply. Accessors make the cases look alike, so judge the contract and ownership rather than counting dots. Footnote 7 says the example was found somewhere in the Apache framework but gives no component or version.

“Train wreck” is a prompt to investigate, not independent proof that code is wrong. Do not add getters or forwarding methods for every link by reflex. If a collaborator should own a behavior, expose a meaningful contract at the right boundary. In this codebase, that contract belongs to a service, use case, or collaborator; do not use the Law of Demeter to move business rules into a Go model. [The model-and-business-rules note](/en/notes/go/plain-models-and-service-rules/) applies this distinction to DTOs and services.

### Tell the other object to do the work it owns

The chapter is not merely asking us to shorten a call chain. If `ctxt`, `options`, and `scratchDir` are behavior-bearing objects, `ctxt.getAbsolutePathOfScratchDirectoryOption()` could make the context API grow without limit; `ctx.getScratchDirectoryOption().getAbsolutePath()` instead assumes that the returned value is a data structure, not an object. Ask what the caller actually needs. In the later example, it wants to create a scratch file for a class name, but instead it assembles the directory, slashes, `.class` suffix, and output streams itself. Give that action to the object that owns it—such as `ctxt.createScratchFileStream(classFileName)`—so the object hides file creation and the caller states its intent.

Martin calls this **Tell the Other Guy**: send a request to the owner of the behavior instead of traversing objects to collect data and doing the work in the caller. He places it beside “DRY, Shy, Tell the Other Guy”: DRY means avoid repetition; “Shy” recalls the Law of Demeter; and “Tell the Other Guy” connects to message passing and command/query separation. Footnote 9 cites Dave Thomas and Andy Hunt’s “OO in One Sentence: Keep it DRY, Shy, and Tell the Other Guy,” *IEEE Software* 21, no. 3 (May/June 2004), pp. 101–103. This is a way to remember how the ideas relate, not a rule to turn every access chain into forwarding methods. Under this repository’s Go convention, business actions belong in a service, use case, or collaborator; the model remains plain data.

A **hybrid** deserves a closer look: a type may promise that its methods preserve state while also letting callers read or change the same state through public fields or accessors. A caller can bypass those methods, and the design can make both adding operations and adding data types harder. That differs from a plain DTO with public fields that does not promise to enforce business invariants by itself; the model/service note distinguishes the two cases with examples.

Chapter footnote 8 says this kind of hybrid is sometimes called **feature envy** in *Refactoring*. Treat the label as a prompt to inspect ownership and behavior placement; it does not make every DTO with public fields a design problem.

## A pattern catalog is a design map, not a classification law

The GoF catalog groups patterns by purpose so readers can find, compare, and name a solution consistently. Its three main groups and examples are:

| Group | What the group addresses | GoF examples |
| --- | --- | --- |
| Creational | Creating objects without binding clients to a concrete class. | Abstract Factory, Builder, Factory Method, Prototype, Singleton |
| Behavioral | How objects interact and distribute responsibility. | Chain of Responsibility, Command, Interpreter, Iterator, Mediator, Memento, Observer, State, Strategy, Template Method, Visitor |
| Structural | Composing classes or objects into larger structures. | Adapter, Bridge, Composite, Decorator, Facade, Flyweight, Proxy |

The diagram on PDF p.614 shades some patterns that the book introduces later in the Appendix; the gray marks reading order, not another classification group.

These groups classify purpose; a pattern does not always fit neatly into one box. A catalog may use another scheme or add subgroups. If a label does not help us understand or find a pattern, we do not need to force the example into it. For instance, **Decorator** is classified as Structural even though it adds behavior: its focus is composing objects into an extensible structure; Behavioral patterns more often focus on how objects interact and divide responsibility. Classify by primary intent and mechanism, not by one visible effect.

A catalog also uses another axis: **class patterns** rely on inheritance relationships fixed at compile time; **object patterns** mostly use composition at runtime and are more flexible. The GoF catalog has more object patterns than class patterns. Examples of class patterns in this discussion include Template Method, Factory Method, Adapter, and Interpreter. This describes how a pattern organizes relationships in an object-oriented model; it does not require Go to have classes or to reproduce a Java diagram. GoF is one catalog, not the whole world of patterns: Chapter 13 also names application architecture such as MVC, domain-specific, business-process, organizational, and user-interface patterns. The [pattern-selection note](/en/notes/go/refactoring-behavior-and-change-safety/) explains how to check context, need, and cost before applying one. The next section maps those responsibilities to Go methods, interfaces, and composition.

### Answer key for the pattern-matching exercise

Page 612 asks readers to match pattern names with descriptions; only the Decorator line is drawn on that page. The complete answer appears on p.634. The table records each pair so readers can check their work. These are quick recognition descriptions from the exercise, not a substitute for learning each pattern’s context, mechanism, trade-offs, and limits.

| Pattern | Exercise description |
| --- | --- |
| Adapter | Wraps an object to provide a different interface to it. |
| Abstract Factory | Lets a client create families of objects without specifying their concrete classes. |
| Command | Encapsulates a request as an object. |
| Composite | Lets clients treat collections and individual objects uniformly. |
| Decorator | Wraps an object to provide new behavior. |
| Facade | Simplifies the interface of a set of classes. |
| Factory Method | Lets subclasses decide which concrete class to create. |
| Iterator | Provides a way to traverse a collection without exposing its implementation. |
| Observer | Allows objects to be notified when state changes. |
| Proxy | Wraps an object to control access to it. |
| Singleton | Ensures that one and only one object is created. |
| State | Encapsulates state-based behavior and uses delegation to switch between behaviors. |
| Strategy | Encapsulates interchangeable behaviors and uses delegation to choose which one to use. |
| Template Method | Lets subclasses decide how to implement steps in an algorithm. |

These descriptions identify the main intent; they are not enough by themselves to choose a pattern in a Go application. For example, “wrapping an object” can suggest Adapter, Decorator, or Proxy. Look at whether the goal is to change an interface, add behavior, or control access. The dedicated note for each pattern covers those differences.

## How Go expresses methods, interfaces, and composition

Go does not have Java-style class inheritance. A package can declare methods on a defined type it owns; an interface is satisfied implicitly when a type’s method set provides the required methods. An interface therefore commonly describes a capability the caller needs, rather than a list of classes that must inherit from it:

```go
type Sounder interface {
	Sound() string
}

type Dog struct{}

func (Dog) Sound() string { return "woof" }

func describe(sounder Sounder) string {
	return sounder.Sound()
}
```

`Dog` does not need an `implements Sounder` declaration; when `Dog{}` is passed to a `Sounder` parameter, the compiler checks whether its method set matches. However, the compiler checks signatures only. It does not prove that `Sound` has appropriate side effects, handles every input the caller allows, or satisfies a business expectation. Those matters belong to the contract described and verified at the application level.

The receiver affects which type satisfies an interface. In this example, `Sound` has a value receiver, so both `Dog` and `*Dog` have `Sound` in their method sets. If the receiver changes to `*Dog`, `Sound` is no longer in `Dog`'s method set, while it remains in `*Dog`'s. Only `*Dog` therefore satisfies `Sounder`:

| Method declaration | Does `Dog` have `Sound` in its method set? | Does `*Dog` have `Sound` in its method set? | Types that satisfy `Sounder` |
| --- | --- | --- | --- |
| `func (Dog) Sound() string` | Yes | Yes | `Dog` and `*Dog` |
| `func (*Dog) Sound() string` | No | Yes | `*Dog` only |

An addressable `dog` variable can call `dog.Sound()` when the method has a pointer receiver; Go can rewrite the call as `(&dog).Sound()`. That call convenience does not change the method set: passing the `dog` value to `Sounder` still requires the `Dog` type itself to satisfy the interface.

**Composition** combines capabilities by storing a dependency in a field and calling it. A struct can embed another struct and promote its methods, but embedding does not make the outer type a Java subtype. A promoted method still has the receiver of the type on which it was originally declared; embedding can also expose API that users of the outer type do not need. Use a named field when it clarifies collaboration; embed only when the promoted methods genuinely belong to the outer type’s contract. [Effective Go explains how embedding differs from subclassing](https://go.dev/doc/effective_go#embedding); the [Go specification defines method sets and interfaces](https://go.dev/ref/spec#Interface_types).

A named field makes composition explicit:

Assume `Order` and `CreateOrderInput` are already declared as application contract types; the fragment below only shows a handler holding a capability through a named field.

```go
type OrderCreator interface {
	Execute(context.Context, CreateOrderInput) (Order, error)
}

type OrderHandler struct {
	createOrder OrderCreator
}
```

`OrderHandler` holds a capability for creating orders and can call it when a request arrives. It does not become an `OrderCreator` merely by holding that dependency; it satisfies the interface only if its own method set provides the required methods. Keeping those relationships separate prevents us from confusing “has a dependency” with “is a subtype.”

### Keep invariants in the service under this repository’s convention

The Java `BankAccount.deposit` example above shows an object preserving its own invariant. Do not copy that rule placement directly onto a Go model in this codebase. The same rule—confirm only an order that is pending—can be enforced by a service or use case operating on a plain-data struct:

```go
package orders

import "errors"

type OrderStatus string

const (
	OrderPending   OrderStatus = "pending"
	OrderConfirmed OrderStatus = "confirmed"
	OrderCancelled OrderStatus = "cancelled"
)

type Order struct {
	ID     string
	Status OrderStatus
}

var ErrInvalidTransition = errors.New("order is not pending")

// This function belongs to the service/use-case package; Order remains data only.
func ConfirmOrder(order *Order) error {
	if order.Status != OrderPending {
		return ErrInvalidTransition
	}
	order.Status = OrderConfirmed
	return nil
}
```

Given `Order{ID: "O-17", Status: OrderPending}`, calling `ConfirmOrder` changes the status to `confirmed`. With the same ID but status `cancelled`, the function returns `ErrInvalidTransition` before changing the data. The rule is the same in both models; what changes is where responsibility lives. This fragment demonstrates the boundary, not a complete service: a real application also loads and saves through a repository, maps errors, and protects competing writes with a suitable transaction or conditional update. HTTP, worker, and command handlers should call the same use case instead of changing fields independently.

Go permits methods on defined types and permits methods on model structs; the repository convention is the reason business methods do not belong on `Order`. So encapsulation here is a boundary in the call flow: adapters do not change state while bypassing the service. A plain struct cannot prevent every other piece of code from assigning a field, so review, package visibility, and call architecture matter too. The [model-and-service note](/en/notes/go/plain-models-and-service-rules/) covers invariants, validation, and concurrent updates in more depth.

The choice between interface dispatch and a `switch` should not be based on a guess that one is always faster. The book discusses dispatch costs in a Java example; it is not a measurement of Go. If performance truly determines a design boundary, identify the hot path and workload, measure the Go program, and then weigh the tradeoff; do not complicate the whole system for assumed nanoseconds.

## Check your understanding with a design change

An order `O-17` is initially `pending`. Another request cancels it and changes its status to `cancelled`. When the confirmation request arrives, which invariant must hold, and what should happen?

The use case may confirm only when the current status is still `pending`. After loading the latest status, it returns `ErrInvalidTransition` and does not save a change to `confirmed`. If two requests both read `pending` before either saves, an in-memory check is not enough; the repository needs a transaction, version, or conditional update so only one valid transition wins. This concurrency condition is additional; a method on an object or an interface alone does not solve it.

Continue with [SOLID](/en/notes/fundamentals/solid/) for how these boundaries affect change. The [model/service note](/en/notes/go/plain-models-and-service-rules/) contains a fuller transaction and invariant example; this article focuses on the OOP model and how Go expresses it.

## References

- Robert C. Martin, *Clean Code, Second Edition*, Chapter 12, “Objects and Data Structures,” PDF pp. 288–305. This article keeps the object/data tradeoff, abstraction, Law of Demeter, hybrids, and the different costs of adding types and behaviors; the model/service note explains DTOs, ORM, and business-rule placement in more depth.
- [Oracle Java: Interfaces and Inheritance](https://docs.oracle.com/javase/tutorial/java/IandI/index.html) and [Polymorphism](https://docs.oracle.com/javase/tutorial/java/IandI/polymorphism.html): Java syntax and dispatch reference for the Java examples. Oracle labels this tutorial set as JDK 8-era; this article uses it only for stable syntax and semantics, not as current Java-version guidance.
- Eric Freeman and Elisabeth Robson, *Head First Design Patterns*, 2nd edition, Chapter 13, physical PDF pp.609–616: catalog fields, the Creational/Behavioral/Structural groups, and the class/object-pattern axis. Pattern labels are used here as search and comparison aids, not as a universal classification rule.
- Eric Freeman and Elisabeth Robson, *Head First Design Patterns*, 2nd edition, Chapter 13, physical PDF pp.625–632: the GoF catalog’s history, pattern families beyond that catalog, the Patterns Zoo, anti-patterns, and the Design Toolbox recap.
- Eric Freeman and Elisabeth Robson, *Head First Design Patterns*, 2nd edition, Chapter 13, physical PDF pp.633–634: the chapter close and complete answer key for the pattern-matching exercise on p.612.
- [Go specification: interface types](https://go.dev/ref/spec#Interface_types) and [method sets](https://go.dev/ref/spec#Method_sets): language rules for interfaces, method sets, and methods.
- [Effective Go: Interfaces and methods](https://go.dev/doc/effective_go#interfaces_and_methods) and [Embedding](https://go.dev/doc/effective_go#embedding): interfaces as capabilities, method promotion, and the difference between embedding and subclassing. The document was written for Go's 2009 release and is not actively updated; this article uses it for idiom context. Language guarantees come from the specification.
- Repository convention applied to the Go example: model/entity/DTO types hold plain data; business rules and state transitions belong in a service/use case.
