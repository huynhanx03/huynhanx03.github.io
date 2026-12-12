---
title: "Iterator and Composite: traversing flat and tree-shaped data"
category: "Go"
tags: ["golang", "iterators", "composite", "design-patterns"]
description: "Separate traversal from storage, represent nested structures, and trace early stopping, errors, cancellation, and traversal cost."
updated: 2026-11-27
translationKey: "go/iterator-composite-and-data-traversal"
---

An application displays a breakfast menu stored in an array, a lunch menu stored in an `ArrayList`, and a new cafe menu stored in a `HashMap`. The waiter needs to print every item. If callers must retrieve elements differently for each menu, the same loop gets rewritten and must know how each menu stores its data.

Chapter 9 of *Head First Design Patterns* starts with that problem and then encounters another: a dessert menu may contain a submenu. A nested structure needs a different representation from a flat list. The two patterns in the chapter address different dimensions: **Iterator** separates traversal from how a collection stores its elements; **Composite** represents a part–whole structure so an operation can apply recursively from the root to the leaves.

This note moves from duplicated loops to iterators, from lists to trees, and then uses a Go configuration tree as a worked example. We will follow each emitted value, change a node to see an error arrive partway through traversal, and pin down what happens when `break`, an error, or cancellation ends the work. You should know [functions](/en/notes/go/functions/), [errors](/en/notes/go/errors/), and [interfaces](/en/notes/go/interfaces/). The Go example uses the iterator API available since Go 1.23; the code is reasoned illustration and has not been run.

## Three representations, one traversal need

In the book, the first two menus use different collection types. One stores `MenuItem[]`; the other uses `ArrayList<MenuItem>`. The waiter's loop must know whether to read `length` or call `size()`. Index-based access may suit an array, but it is not the natural way to traverse every collection.

The problem is not just that the methods have different names. If business code traverses a concrete collection itself, it depends on that collection's organization. When the restaurant adds a third menu, the waiter must change or another loop must be added. Once the cafe menu uses a `HashMap`, there is no contiguous sequence of indexes for the old loop to reuse.

We want the caller to state its need at a higher level: “give me each item in turn.” The collection should take responsibility for advancing to the next element, whether it stores an array, list, or map. That is the boundary Iterator begins to solve.


The opening page notes that arrays, stacks, lists, and hash maps are all ways to store a collection, each with its own trade-offs. After the merger, the immediate problem centers on two restaurants: the Pancake House stores its items in an `ArrayList<MenuItem>`, while the Diner uses a fixed-capacity array. Both store the same kind of `MenuItem`—a name, description, vegetarian flag, and price. The collection around those items is what differs.

| Menu | Representation in the book | What the client must know to retrieve items |
| --- | --- | --- |
| Pancake House | `ArrayList<MenuItem>` | Call `size()` and `get(i)`; the getter returns `ArrayList<MenuItem>` |
| Diner | `MenuItem[6]` and `numberOfItems` | Read `length` and access `menuItems[i]`; the getter returns the array |

`PancakeHouseMenu` adds four breakfast items to its `ArrayList` in the constructor. `DinerMenu` sets `MAX_ITEMS = 6`, increments `numberOfItems` as it adds items, and refuses an addition when full. That limit is a representation choice, not a menu requirement. Yet `getMenuItems()` exposes the concrete collection type, so callers inherit that choice.

The Java-enabled waitress specification asks the client to print both menus, print breakfast only, print lunch only, print vegetarian items, and answer whether a named item is vegetarian. The first `printMenu()` implementation retrieves an `ArrayList` from `PancakeHouseMenu` and an array from `DinerMenu`, then writes two loops with different syntax. Both loops print each item's name, price, and description:

```java
for (int i = 0; i < breakfastItems.size(); i++) {
    MenuItem item = breakfastItems.get(i);
    // print the item's name, price, and description
}
for (int i = 0; i < lunchItems.length; i++) {
    MenuItem item = lunchItems[i];
    // print the item's name, price, and description
}
```

This is a shortened form of the two loops on page 361. Change one restaurant's storage and the waitress must change with it; add a third restaurant and a third loop appears. The page 362 question invites readers to identify those consequences: dependency on concrete classes, exposed representation, and duplicated traversal logic (A, C, D, E). The choices about a standard Java API or XML are not supported by the code shown. “What now?” ends with the goal, not the solution: give both menus a common way to be traversed so the client knows less about their internals and needs fewer loops.

## The iterator takes control of stepping through elements

In Java, `Iterator` provides a small contract: `hasNext()` says whether another element exists, and `next()` returns that element. The pattern lets a client access an aggregate sequentially without seeing how the aggregate stores its data. In the example, `DinerMenuIterator` holds a reference to the array and a `position` starting at 0. `hasNext()` returns false when the position reaches the array end or the current slot is `null`; `next()` returns the current slot and then increments the position. The implementation assumes that the client calls `hasNext()` before `next()`; traversal state now belongs to the iterator instead of the client loop.

To integrate it into `DinerMenu`, the book removes the getter that exposed `MenuItem[]` and adds `createIterator()`. `PancakeHouseMenu` also needs its own iterator; that is an exercise in this block. `Waitress` creates an iterator from each menu and passes it to one `printMenu(Iterator)` method. That method calls `hasNext()`, retrieves `next()`, and prints the item, so the same loop works for a list and an array; the test drive prints the breakfast and lunch menus as before.

One dependency remains after this improvement: `Waitress` no longer knows each menu's internal representation, but its constructor still accepts the concrete `PancakeHouseMenu` and `DinerMenu` classes. Iterator removes the two traversal loops and the raw collection getters; it does not yet introduce one common interface for the menus themselves. The chapter points out that this coupling still needs work.

The next diagram clarifies the limit of the first improvement: each menu creates an iterator suited to its representation, and `Waitress` uses only `Iterator` to traverse items. At this stage, however, `Waitress` still has fields typed as `PancakeHouseMenu` and `DinerMenu`. Extracting traversal removes the array/list dependency and duplicated loops, but not the dependency on the two concrete menu classes.

The book then completes that boundary with a small `Menu` interface:

```java
public interface Menu {
    Iterator<MenuItem> createIterator();
}
```

Both menus implement `Menu`, and `Waitress` fields and constructor accept that type. The caller asks for an iterator; the concrete menu chooses the appropriate one. This is also why `PancakeHouseMenu` can discard its custom iterator and return `menuItems.iterator()` from its `ArrayList`, while `DinerMenu` still needs `DinerMenuIterator` for its array. The book first defines its own interface so readers can see the mechanism, then switches to `java.util.Iterator` to use the standard contract and reuse library iterators.

Java's `Iterator.remove()` is optional. If a design does not allow removal through an iterator, an implementation may throw `UnsupportedOperationException`; the waitress should not remove menu items, so DinerMenuIterator does exactly that. The book also warns that if a collection changes while multiple iterators use it, the behavior of `remove()` is unspecified; it is not a thread-synchronization mechanism.

The pattern definition emphasizes two things: access aggregate elements sequentially without exposing the representation, and place traversal responsibility on the iterator instead of the aggregate. The aggregate can keep a smaller API and focus on its primary data/task; the iterator owns the current position and the next-step logic. This applies the **Single Responsibility Principle**: a class should have one main reason to change. It is related to cohesion—operations in a class should serve a common purpose—but the terms are not identical.

In the pattern diagram, `Aggregate` declares `createIterator()`, `ConcreteAggregate` creates the matching iterator, `Iterator` defines traversal operations, and `ConcreteIterator` manages the position. `createIterator()` also acts as a factory method: a concrete implementation chooses which iterator object to return. The aggregate is the part that knows its internal structure and can make that choice.

The **Single Responsibility Principle** exercise asks readers to look for multiple reasons to change in `Game`, `Person`, `Phone`, `GumballMachine`, `DeckOfCards`, and `ShoppingCart`; for example, a class that both manages its data and owns storage/load behavior, or that both manages a collection and traversal logic, may combine responsibilities. The next exercise groups methods by purpose to discuss cohesion: `GameSession` for login/signup, `PlayerActions` for move/fire/rest, and `Player` for name/high score are shown as separate candidates. This is a design diagnosis exercise, not a rule that every list of methods must be split into separate classes.

When the cafe menu is added, `Waitress` receives `CafeMenu` as a `Menu`, creates an iterator through `createIterator()`, and calls the same `printMenu(Iterator)` helper it used for the other restaurants. The test drive prints four breakfast items, six lunch items, and three cafe dinner items; each uses the same name, price, and description format. The recap diagram highlights the improvement: each collection keeps its own way to retrieve elements, while `Waitress` no longer needs to know whether an array, `ArrayList`, or `HashMap` stores them.

The Java Collections Framework also includes `Vector`, `LinkedList`, `Stack`, and `PriorityQueue`. Most collection types provide an iterator; if a type has no suitable traversal, an adapter can supply one. A common contract does not make the collections' semantics or ordering identical. `HashMap` does not provide an iterator directly like a `Collection`: to traverse dishes, `CafeMenu` first obtains the collection of values and then asks that collection for an iterator.

In Java, `Iterator.remove()` is optional; an iterator for a given representation may not support it and can throw `UnsupportedOperationException`. A uniform traversal contract does not mean every type supports every mutation. The chapter also places `Enumeration` beside `Iterator`: they use differently named traversal pairs (`hasMoreElements`/`nextElement` versus `hasNext`/`next`), so an adapter can bridge an older API to a newer interface when needed. Go `range` iterators only emit values; mutation should be an explicit operation on the collection.

The iterator moves traversal responsibility closer to the code that best understands the collection's structure. That improves cohesion: the logic for getting the next element is designed alongside the way elements are stored. The caller is shielded from the representation, but the iterator does not make the collection disappear. It provides a contract for stepping through its elements.

An iterator also does not turn a tree into a collection or combine multiple collections into one logical structure. An iterator can traverse a flat list well, but it does not say which menu contains which submenu. Composite addresses that part.

## Java iterators in the book and Go iterators

The book uses Java's `Iterator` and `Iterable`. Its Q&A distinguishes an **external** iterator—the client calls `next()` and controls each step, as in the chapter—from an **internal** iterator, where the collection calls a callback for each element. The classic diagram uses `first()`, `currentItem()`, `next()`, and `isDone()`. Java combines reading the current element with advancing in `next()`, uses `hasNext()` to ask whether another element remains, and has no need for `first()` because a new iterator usually starts each traversal. `remove()` is an optional extension. `ListIterator` adds backward movement through operations such as `previous()`. An iterator does not promise an order by itself; order depends on the underlying collection and the iterator it provides. A method that accepts `Iterator` can process different aggregates through the same traversal code.

`Iterable` is a different interface from `Iterator`: `iterator()` creates an iterator, while `forEach(...)` and `spliterator()` provide other traversal operations; `Collection` extends `Iterable`, so `ArrayList` satisfies that contract. The `Collection` diagram also lists operations for adding/removing elements (`add`, `addAll`, `remove`, `removeAll`, `retainAll`, `clear`), membership checks (`contains`, `containsAll`), size and array conversion (`isEmpty`, `size`, `toArray`), and object contracts (`equals`, `hashCode`). These operations do not change the traversal boundary provided by `Iterator`. An enhanced `for` loop over a collection uses an iterator implicitly, while `ArrayList.forEach(...)` lets the collection perform traversal and invoke a callback. Java also supports enhanced `for` syntax directly over arrays, but an array is **not** an `Iterable`; therefore `printMenu(Iterable<MenuItem>)` still cannot accept a `MenuItem[]`. Changing the waitress to this method would work for the Pancake House but not the Diner. The loops are unified only when both sources satisfy the same abstraction.

The Cafe Menu adds another representation: a `HashMap<String, MenuItem>` uses the item name as its key and the `MenuItem` as its value. `addItem` accepts a name, description, vegetarian flag, and price, creates a `MenuItem`, then stores it with `menuItems.put(name, menuItem)`. The initial constructor adds these three items:

| Map key | Description | Vegetarian | Price |
| --- | --- | --- | ---: |
| `Veggie Burger and Air Fries` | Veggie burger on a whole-wheat bun with lettuce, tomato, and fries | Yes | 3.99 |
| `Soup of the day` | A cup of the soup of the day with a small side salad | No | 3.69 |
| `Burrito` | A large burrito with whole pinto beans, salsa, and guacamole | Yes | 4.29 |

Initially, `CafeMenu` exposes the map through a getter; when integrated into the framework, it implements `Menu`, removes that getter, and returns an iterator over the values:

```java
public Iterator<MenuItem> createIterator() {
    return menuItems.values().iterator();
}
```

It traverses `values()` because the client needs `MenuItem` objects, not key names. The **Principle of Least Knowledge** question points to the chained call. A useful reading here is that `Waitress` calls only `createIterator()` on `Menu`; the `values().iterator()` detail stays inside `CafeMenu`, which owns the map. If that chain leaked into the caller, the abstraction boundary would be weaker. This is a design interpretation of the example, not a rule that forbids every method chain.

The question “Is the Waitress ready for prime time?” reveals that three fields and three separate calls still force the class to change whenever a menu is added—a sign that it does not yet meet the Open–Closed Principle well. The first redesign stores the menus in a `List<Menu>`; `Waitress` loops over that list and calls `printMenu(menu.createIterator())` for each menu. A new menu can then be added to the list instead of requiring another field and call branch. The trade-off is that the menu names disappear unless each menu carries its name; and traversal still has two levels: one iterator over menus, then one item iterator per menu. This groups the menu list for easier extension, but it does not create one iterator that emits every item from every menu.

These are Java details, not rules that apply to every language.

Go has supported `range` over arrays, slices, maps, strings, and channels for a long time. But user-defined types could not provide traversal to `range` merely by implementing an interface. Since Go 1.23, `range` supports certain function iterator types; the standard [`iter`](https://pkg.go.dev/iter) package names two common contracts: [`iter.Seq`](https://pkg.go.dev/iter) and [`iter.Seq2`](https://pkg.go.dev/iter).

`Seq[V]` emits one value per step. `Seq2[K, V]` emits a pair, commonly a key–value or index–value pair. Both are functions that accept a `yield` callback; the iterator calls `yield` when it has the next value. If the callback returns `false`, the consumer wants no more elements and the iterator must stop. The [Go language specification](https://go.dev/ref/spec#For_statements) describes the `range` function syntax; the Go 1.23 release notes introduce it under [range over function types](https://go.dev/doc/go1.23#iterators).

```go
type Seq[V any] func(yield func(V) bool)
type Seq2[K, V any] func(yield func(K, V) bool)
```

We can distinguish two directions of exchange. With an **external/pull** iterator, the caller requests each value by calling `next`—Java's `hasNext`/`next` is a familiar example, and Go's `iter.Pull` provides this form. With an **internal/push** iterator, the iterator calls a `yield` callback to hand values to the caller; `iter.Seq` works this way, and `range` presents it as a loop. The caller still controls the loop body and can stop; `yield(false)` sends that intent back to the iterator.

Do not mistake `Seq2` for a built-in Go iterator that “returns value and error.” `Seq2` only promises to emit two paired values. A specific API may choose the convention `(Entry, error)`, but it must state that contract: a nil error means the entry is valid; a non-nil error is the final error event and the iterator then ends. This is an application API's contract, not a mandatory meaning of `Seq2`.

## How does `range` stop early?

With a push iterator, the iterator calls `yield` to push each value into the `range` loop. If the loop ends with `break`, `return`, or another early exit, Go makes `yield` return `false`; the iterator receives that signal and must return instead of continuing through the tree.

When a caller needs to request one value at a time, the `iter` package provides `Pull` and `Pull2`. They return a `next` function and a `stop` function. If the caller is done before reaching the end, it must call `stop()`; the usual pattern is `defer stop()`. Do not call `next` or `stop` concurrently from multiple goroutines on the same pull iterator.

```go
next, stop := iter.Pull(values)
defer stop()

for {
	value, ok := next()
	if !ok {
		break
	}
	if shouldStop(value) {
		break
	}
	use(value)
}
```

Both `range` and `Pull` can stop early, but they express cleanup responsibility differently. With `range`, the exit path becomes `yield(false)`. With `Pull`, the caller must keep and call `stop`. The following code is a function-body fragment and assumes the package imports `iter`. If an iterator opens a file, holds a lock, or creates a temporary resource, stopping the traversal must trigger cleanup at the resource's owner.

## Alternating between two iterators requires state

The chapter's code magnets ask for values alternating between two iterators. This is not an automatic property of `Iterator`: an adapter must keep track of which iterator should be read next, then request the next value from that iterator. When one iterator is exhausted, the adapter needs an explicit rule: stop the combined sequence or continue with the other iterator's remaining values.

The Java solution in the code magnets makes that state concrete with `AlternatingDinerMenuIterator`. `hasNext()` stops when the index is outside the array or the current slot is `null`; `next()` returns the current item and advances the position by two; `remove()` is unsupported and throws `UnsupportedOperationException`. The solution assumes the caller checks `hasNext()` before calling `next()`, because `next()` does not handle exhaustion itself.

However, the printed initializer is `Calendar.DAY_OF_WEEK % 2`. The `Calendar.DAY_OF_WEEK` constant is a field identifier with value 7; it does not read today's date. The expression therefore always gives `position = 1` instead of selecting a group by weekday. Even if the current day value were read, modulo would produce position 0 on Monday/Wednesday/Friday and position 1 on Sunday/Tuesday/Thursday/Saturday; the exercise text groups Sunday with Monday/Wednesday/Friday. The printed answer therefore illustrates alternating array indices, but its calendar expression does not implement the stated schedule. A correct implementation would read the current day and map each weekday to a group explicitly; `% 2` alone cannot express the described grouping. These constants are documented in the [Java SE 8 Calendar API](https://docs.oracle.com/javase/8/docs/api/java/util/Calendar.html) and [Java SE 8 constant values](https://docs.oracle.com/javase/8/docs/api/constant-values.html#java.util.Calendar.DAY_OF_WEEK).

This is the book's Java Iterator solution; the Go code below adapts the alternating idea with `iter.Pull` and is not the book's code.

In Go, a general approach is to use `iter.Pull` for each `Seq`, call `nextA` and `nextB` in turn, and `defer stopA(); defer stopB()`. If one side ends first, a branch decides whether values from the other side should continue. Calling `next` once per turn is not enough to alternate if the adapter forgets to track whose turn it is; that state is part of the algorithm. If the goal is to concatenate two sequences rather than interleave them, the algorithm is different: emit all of A, then all of B.

## A configuration tree is a Composite

After the three restaurants merge in the story, the Diner needs to place a dessert menu inside its regular menu. A `MenuItem[]` cannot accept a `Menu` as an element: its element type allows dishes, while a submenu contains dishes. This is no longer a difference between arrays, lists, or maps; the current structure cannot represent nested menus.

The book sets three requirements for the redesign: represent menus, submenus, and dishes in a tree; keep traversal at least as convenient as the current iterator; and allow callers to choose the traversal scope—only the dessert menu or the entire Diner menu including its submenu. The design must represent both containment and traversal through the tree.

Composite organizes a part–whole tree: the root and submenus are groups, while a dish is an individual part. The book defines the pattern as composing objects into trees that represent part–whole hierarchies, then letting clients treat individual objects and compositions uniformly. In the book's Java implementation, `MenuComponent` is an **abstract class** used as the common type; `MenuItem` is a **leaf** because it has no children; `Menu` is a **composite** because it contains child components. An operation such as `print()` can start at a parent menu and visit each child; if a child is another menu, it recurses.

```text
Root menu (composite)
├── Breakfast (composite)
│   ├── Pancake (leaf)
│   └── Waffle (leaf)
└── Dessert (composite)
    └── Apple pie (leaf)
```

The client calls an operation on the root instead of writing a loop for every level; the same operation can apply to a leaf or a whole composite. The tree can have many levels, and submenus can be treated as parts of a whole. Composite handles the **shape and containment relationship**; Iterator still handles stepping through elements. They do not transform into one another: a Composite implementation still needs a way to traverse each menu's child components, and an operation over the whole tree can recurse through them using an iterator.

## Representing the tree as plain data in Go

Go has no base class for `Menu` and `MenuItem` to inherit from `MenuComponent`. For configuration data, one recursive struct can represent every node: each node has a name, local values, and child nodes. The node contains no validation or orchestration methods. A function in the package that uses the tree owns traversal; this keeps the model as plain data and puts behavior in the service/use-case layer, as this project requires.

The example below traverses in preorder: process the current node before its children, preserving the order of children in the slice. A map has no stable order, so the function sorts its keys before emitting values. If the context is canceled, the root has an empty name, or a child is nil, the iterator emits an error and ends. The example illustrates these structural errors; business rules for keys and values belong in the service that owns those rules.

```go
package configtree

import (
	"context"
	"errors"
	"fmt"
	"iter"
	"sort"
)

var (
	ErrNilContext = errors.New("nil context")
	ErrNilRoot    = errors.New("nil root or empty root name")
)

type Node struct {
	Name     string
	Values   map[string]string
	Children []*Node
}

type Entry struct {
	Path  string
	Value string
}

type frame struct {
	node *Node
	path string
}

// Entries traverses the tree in preorder and emits an entry or an error.
// Sibling node names must be unique so that Path values do not collide.
func Entries(ctx context.Context, root *Node) iter.Seq2[Entry, error] {
	return func(yield func(Entry, error) bool) {
		if ctx == nil {
			_ = yield(Entry{}, ErrNilContext)
			return
		}
		if root == nil || root.Name == "" {
			_ = yield(Entry{}, ErrNilRoot)
			return
		}

		stack := []frame{{node: root, path: root.Name}}
		for len(stack) > 0 {
			if err := ctx.Err(); err != nil {
				_ = yield(Entry{}, err)
				return
			}

			current := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			if current.node == nil {
				_ = yield(Entry{}, fmt.Errorf("nil child at %s", current.path))
				return
			}
			if current.node.Name == "" {
				_ = yield(Entry{}, fmt.Errorf("empty node name at %s", current.path))
				return
			}

			keys := make([]string, 0, len(current.node.Values))
			for key := range current.node.Values {
				keys = append(keys, key)
			}
			sort.Strings(keys)
			for _, key := range keys {
				if err := ctx.Err(); err != nil {
					_ = yield(Entry{}, err)
					return
				}
				entry := Entry{
					Path:  current.path + "." + key,
					Value: current.node.Values[key],
				}
				if !yield(entry, nil) {
					return
				}
			}

			for i := len(current.node.Children) - 1; i >= 0; i-- {
				child := current.node.Children[i]
				childName := "<nil>"
				if child != nil {
					childName = child.Name
					if childName == "" {
						childName = "<unnamed>"
					}
				}
				stack = append(stack, frame{
					node: child,
					path: current.path + "/" + childName,
				})
			}
		}
	}
}
```

The function does not first build a slice containing every result. It keeps a stack of nodes left to visit, emits an entry, then waits for the caller to request the next step. The caller can stop after finding a desired value; because `yield` returns `false`, the walker stops without processing the remaining nodes.

This iterator uses `Seq2[Entry, error]` according to the convention stated above. An error is emitted as a pair with an empty `Entry` and a non-nil error; the iterator returns after that emission. The consumer must check the error at every step and must not assume the first value is always valid.

```go
func PrintEntries(ctx context.Context, root *Node) error {
	for entry, err := range Entries(ctx, root) {
		if err != nil {
			return fmt.Errorf("walk configuration: %w", err)
		}
		fmt.Printf("%s = %s\n", entry.Path, entry.Value)
	}
	return nil
}
```

`PrintEntries` stops when the iterator reaches the end of the tree or returns an error. The caller can replace printing with validation, streaming over a network, or writing elsewhere. The iterator does not decide those side effects.

## Follow one traversal from the root to a leaf

Assume this input tree:

```go
root := &Node{
	Name:   "app",
	Values: map[string]string{"region": "ap-southeast-1"},
	Children: []*Node{
		&Node{
			Name:   "api",
			Values: map[string]string{"port": "8080", "tls": "true"},
		},
		&Node{
			Name:   "worker",
			Values: map[string]string{"queue": "jobs"},
		},
	},
}
```

```text
app:        region = ap-southeast-1
├── api:    port = 8080, tls = true
└── worker: queue = jobs
```

When `PrintEntries` runs, the traversal proceeds as follows:

| Step | Node or operation | Result |
| --- | --- | --- |
| 1 | Push `app` onto the stack | The stack contains the root |
| 2 | Pop `app`, sort key `region` | Emit `app.region` |
| 3 | Push `worker`, then `api` | LIFO means `api` is popped first |
| 4 | Pop `api`, sort its keys | Emit `app/api.port`, then `app/api.tls` |
| 5 | Pop `worker` | Emit `app/worker.queue` |
| 6 | Stack is empty | Traversal finishes normally |

The output is:

```text
app.region = ap-southeast-1
app/api.port = 8080
app/api.tls = true
app/worker.queue = jobs
```

This order does not come from the map. We sort keys ourselves; child order comes from the `Children` slice. Those are separate decisions. Without `sort.Strings`, map key order is not guaranteed across traversals. Do not rely on it to produce ordered configuration, stable snapshots, or reproducible output.

## Change one node to see an error partway through traversal

Now change the `worker` node's name with `root.Children[1].Name = ""`. The root and `api` are still valid, so their entries have already been emitted. When the walker reaches `worker`, it emits `empty node name at app/worker` and ends. The caller receives the earlier values and then the error; it must not assume that a failed traversal is a transaction that rolled back.

That is appropriate for a stream: the caller may already have observed or written some results before an error appears. If the consumer writes each entry to a database or sends it over a network, it needs its own policy, such as validating everything before writing, a transaction, staging, or idempotency. An iterator describes how values are passed; it does not make side effects atomic.

If the caller `break`s after `app.region`, traversal ends before `api` and `worker`. If `ctx` is canceled between emissions, the next `ctx.Err()` check sends a cancellation error and stops. This is cooperative cancellation: checks happen at points in the code; a blocking operation in between is not interrupted unless it accepts or checks the context. [`context.Context`](https://pkg.go.dev/context) provides `Done`/`Err` signals; it does not undo side effects that already happened.

## Composite: one operation crosses every level

Iterator says how to get the next element, but the tree structure determines which submenus a menu contains. Composite lets the client invoke an operation on the same kind of structure from root to leaf. The operation visits children; it recurses when a child is a composite and handles the work of a leaf before returning to its parent.

The book's Java example uses an abstract `MenuComponent` class as the common type for menus and items. A `MenuItem` is a leaf with a name, description, vegetarian flag, and price; its getters return those fields, while `print()` writes the name, a `(v)` marker when appropriate, the price, and the description. A `Menu` is a composite with a name, description, and a `List<MenuComponent>` that can hold either dishes or submenus. Both override `print()`: an item prints one entry; a menu prints its heading and then loops over its children, calling `print()` on each component.

In `Menu`, `add(component)`, `remove(component)`, and `getChild(index)` operate on the child list. A menu has no price or vegetarian status, so those operations do not make sense for it; if the caller invokes one, the `MenuComponent` default throws `UnsupportedOperationException`. To print the whole tree correctly, `Menu.print()` cannot stop after its own name and description: it loops over its children and calls `print()` on each component. A `MenuItem` prints a dish; a child `Menu` recurses one level deeper. That recursion is what lets one call on the root print the whole tree.

## One shared component type: convenience and risk

The book uses an abstract `MenuComponent` class as the common type. It declares operations for name, description, price, vegetarian status, and `print()`, along with the structural operations `add`, `remove`, and `getChild`. `MenuItem` and `Menu` override the methods that make sense for them. The base class's default methods throw `UnsupportedOperationException`; a leaf therefore does not have to pretend it supports adding, removing, or retrieving children, and a composite does not have to support dish-only operations. The benefit is that a client can use one component type. The risk is that an invalid call is still discovered at runtime.

The test drive builds `allMenus` as the root, then adds Pancake House, Diner, and Cafe in that order. Diner contains its lunch items, followed by Pasta and then `dessertMenu`; the dessert menu contains Apple Pie, Cheesecake, and Sorbet in that order. The Waitress receives only the root as a `MenuComponent`, and `printMenu()` calls `allMenus.print()` once.

The output follows the order of components in each child list: the root heading, four Pancake House items, six direct Diner items, the dessert-menu heading and its three items, then three Cafe items. That is 16 item lines in total. When `Diner.print()` reaches `dessertMenu`, it calls `print()` on the submenu; the submenu prints its heading and items, then control returns so traversal can continue in the parent. Because each `Menu` handles its own child list, the client does not need to know the tree depth or write a loop for every restaurant.

The book also presents this design as a trade-off with the **Single Responsibility Principle**: `MenuComponent` groups menu operations and hierarchy management to gain **transparency**—the client uses one type without asking whether a node is a leaf or a composite. A broad component type makes uniform handling easier but permits calls that have no meaning. Separate small interfaces for child-management capabilities are safer at the type level; a caller can check and cast before calling, but must know the component type and handle more branches.

For an operation a node does not support, possible defaults include doing nothing, returning `null`/`false`, or throwing an exception, provided the contract is clear and callers know how to handle it. `UnsupportedOperationException` makes a wrong call visible, but only at runtime. In Go, we can define interfaces around the behavior a consuming package actually needs; there is no need to combine every behavior into one large interface just to mirror the Java class diagram.

The chapter's Q&A clarifies the terms: a composite contains components, and each child is another composite or a leaf. In a top-down drawing, the composite is at the root and branches lead to leaves. Iterator is not an automatic conversion from several menus into a Composite; the book redesigns the tree and still uses iterators to traverse components inside it. Other choices in the discussion affect the structure too: do we need a parent pointer to remove a node from the child side; does child order matter; should we cache a combined result if repeated traversal is expensive? A parent pointer makes upward removal convenient but adds a link that must remain consistent. A cache can speed later reads, but must be invalidated when the tree changes. Add them for concrete needs, not because every Composite must have them.

## Iterator and Composite can work together

Choose Iterator when a client needs to traverse elements without depending on whether the collection uses an array, list, or map. Choose Composite when data has a containment relationship and operations need to move from parent to child. If the client needs a flat stream of every leaf in the tree, a walker can traverse the Composite and emit each leaf through an iterator.

The patterns are complementary, not interchangeable:

| Design question | Iterator | Composite |
| --- | --- | --- |
| Who knows how to get the next element? | The iterator/collection | Not its main purpose |
| How do we represent a menu that contains a submenu? | Does not solve this | A composite tree and children |
| How can a client traverse different representations uniformly? | Gives traversal a common contract | Only if the tree also needs traversal |
| How can an operation recurse from root to leaf? | Does not do this by itself | Component/composite collaborate recursively |

If all data is already in one slice and there is one consumer, a loop is often clearer than a separate iterator abstraction. If the tree is queried along only one branch, do not force every operation to traverse the whole structure. A pattern is useful when it separates a real variation, not just because its name sounds general.

## Cost, ordering, and traversal lifetime

Let `V` be the number of nodes, `E` the number of parent–child edges, `k_v` the number of map keys in node `v`, and `P` the total number of bytes in the node and entry paths constructed during traversal. The walker visits each node and edge once. Because it sorts every map, total time is:

```text
O(V + E + sum(k_v log k_v) + P)
```

Without key sorting, traversal is `O(V + E + sum(k_v) + P)`, but map order is unstable. Auxiliary space includes pending frames, the total length of their paths, and the current node's key list: roughly `O(W + P_pending + max(k_v))`, where `W` is the maximum number of pending frames and `P_pending` is the total number of path bytes in those frames. Because results are streamed, the code does not keep a slice containing every entry. A recursive version uses call stack proportional to tree depth; it may be a poor fit for an unusually deep tree.

An iterator is not automatically a snapshot or a cache. Ranging over `Entries` a second time creates a new traversal. If another goroutine mutates `Values` or `Children` during traversal, this example provides no snapshot or synchronization. Use immutable data during traversal, copy a snapshot beforehand, or add suitable synchronization. Concurrent map writes must also follow Go's data-race rules.

For a large tree, streaming lets the caller process an entry before the walker reaches the end; the caller can still accumulate everything itself, in which case the memory benefit disappears. If several consumers need the same consistent snapshot, an explicit snapshot may be more appropriate than a lazy iterator over changing data.

## Errors, cancellation, and cleanup need an owner

In the example, an error is emitted as the final iterator element. The consumer must check it. If it ignores `err`, it may treat `Entry{}` as data even though that emission only carries an error. If the consumer returns on the error, `range` ends and the iterator emits nothing further.

`break` differs from an error. When a consumer stops because it found what it needed, `yield(false)` means only “no more values are needed.” It does not become `context.Canceled`, and it does not ensure that the caller has handled an error that occurs after it stopped. Do not use `break` to hide an error the caller needs to know.

If an iterator opens a resource inside itself, put `defer Close` in the scope that owns the file or lock so the generator cleans it up when `yield` returns false. `range` delivers the stop signal when the loop exits early; the generator can clean up as it unwinds. But the `Seq`/`Seq2` protocol has no separate channel for reporting a `Close` error that occurs after the caller has broken out and stopped receiving values. If cleanup errors must reach the caller even after an early stop, use a synchronous traversal API such as `Walk(ctx, root, visit) error`, where `Walk` owns resource closure and returns both traversal and cleanup errors. Another option is for the caller to open the resource and `defer Close` before starting the range loop.

Similarly, `iter.Pull` must be stopped with `stop` if the sequence has not been exhausted. For blocking I/O, checking context between units of work is not enough; pass the context to an I/O operation that supports it or provide a way to close/cancel the blocked operation. A context is a signal for cooperative code, not a command that forces every goroutine or resource to stop.

## Check your pattern choice

1. Three collections use three representations; which part should know how to advance to the next element?
2. Data contains nodes that can contain more nodes; which pattern represents that part–whole relationship?
3. Why does `Seq2[Entry, error]` in the example not mean that every `Seq2` returns errors?
4. When the caller uses `break`, what signal makes the iterator stop? If it uses `iter.Pull`, what must be called?
5. If `Close` may fail after the caller has left the range loop, which API can clearly return the cleanup error?
6. If map keys need stable order, what decision and cost must be added?

Answers: the collection/iterator owns traversal; Composite represents the tree; the meaning of the `Seq2` pair is defined by a particular API contract; `break` makes `yield` return false while a pull iterator requires `stop()`; a `Walk` API can own cleanup and return an error; sorting keys gives deterministic order but adds a cost of `sum(k_v log k_v)`.

## End-of-chapter review

The chapter's final table puts Iterator and Composite beside patterns from earlier chapters so their jobs stay distinct:

| Pattern | Problem it addresses |
| --- | --- |
| Strategy | Encapsulates interchangeable behaviors and delegates to the selected one. |
| Adapter | Changes one or more class interfaces so an existing client can use them. |
| Iterator | Traverses a collection without exposing how it stores its elements. |
| Facade | Provides a simpler interface to a group of classes. |
| Composite | Lets clients treat an individual object and a group uniformly. |
| Observer | Notifies multiple subscribers when state changes. |

The OO toolbox recaps: encapsulate what varies; favor composition over inheritance; program to interfaces, not implementations; keep interacting objects loosely coupled; allow extension while limiting modification; depend on abstractions; talk only to nearby collaborators; let the framework call you; and give each class one main reason to change. The four basic concepts listed alongside these principles are abstraction, encapsulation, polymorphism, and inheritance.

The review also closes earlier exercises. For the original Waitress implementation, A, C, D, and E are correct: the code depends on concrete classes, exposes collection representations, duplicates loops, and must change when another menu is added. To add CafeMenu, the checklist is to implement `Menu`, remove the raw collection getter, and provide `createIterator()` over the `HashMap` values. The code-magnet solution advances `position` by two, stops at the array end or a `null` slot, and rejects `remove()`. Its printed initializer, `Calendar.DAY_OF_WEEK % 2`, uses the field identifier 7 rather than today's weekday, so it always selects index 1; the exercise's Sunday grouping also differs from that parity. See the analysis above before treating it as a working weekday schedule.

The chapter crossword answers, Across then Down, are: `java.util`, `HashMap`, `Factory Method`, `change`, `iteration`, `Composite`, `Single Responsibility`, `dessert`; `leaf`, `Pancake House`, `implementation`, `Iterator`, `Collection`, `Waitress`, `leaf`, `components`, `Cafe`, `ArrayList`. These terms provide one last check on Iterator, Composite, Java Collections, and the chapter's design principles.

## References

- *Head First Design Patterns*, 2nd ed., Chapter 9, “The Iterator and Composite Patterns: Well-Managed Collections,” PDF pages 355–418. The chapter body, code, diagrams, end-of-chapter questions, code magnets, design toolbox, crossword, and solutions were read; unbookmarked exercises and answer pages are routed in the source record.
- [Package `iter`](https://pkg.go.dev/iter): `Seq`, `Seq2`, `Pull`, `Pull2`, early stopping, and the caller's responsibility to call `stop`.
- [Range Over Function Types](https://go.dev/blog/range-functions): how `range` interacts with `yield`, `break`, push/pull iterators, and cleanup.
- [Go 1.23 release notes](https://go.dev/doc/go1.23#iterators) and [Go specification: for statements](https://go.dev/ref/spec#For_statements): version and function signatures accepted by `range`.
- [Package `context`](https://pkg.go.dev/context): cancellation/deadline signals and `Err`.
- [Package `io/fs`: `WalkDir`](https://pkg.go.dev/io/fs#WalkDir): a traversal callback API that returns errors and defines stop/skip behavior.
- [Go release history](https://go.dev/doc/devel/release): the language-spec and standard-library contracts were rechecked against Go 1.27.4 on 2026-11-27; ranging over iterator functions was introduced in Go 1.23 as noted above.
- [Java SE 8 Calendar API](https://docs.oracle.com/javase/8/docs/api/java/util/Calendar.html) and [Java SE 8 constant values](https://docs.oracle.com/javase/8/docs/api/constant-values.html#java.util.Calendar.DAY_OF_WEEK): the meaning of the `DAY_OF_WEEK` field identifier and weekday constants.
