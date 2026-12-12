---
title: "Generics in Go: choosing type parameters well"
category: "Go"
tags: ["golang", "generics", "type-parameters", "constraints"]
description: "Follow one algorithm across data types to understand type parameters, constraints, inference, comparable, and when an interface is clearer."
updated: 2026-11-28
translationKey: "go/generics-type-parameters-and-constraints"
---

We may have two nearly identical search functions: one finds an integer and the other finds a string. If the algorithm differs only in the element type, copying it for every new type creates another place to update when the algorithm changes. Generics let us write the algorithm once while keeping type checking at compile time.

That does not mean every function should accept every type. A type parameter only permits the operations described by its constraint. We will trace one search operation, see how a constraint changes its contract, and compare the design with an interface to decide which abstraction makes the code clearer.

The examples use Go 1.18 or later syntax. Generic methods and function-type inference are described as they work in Go 1.27; those examples require a Go 1.27 or later toolchain. Each code block is an independent snippet: declare functions and types at package scope, and put calls inside main. Examples use fmt and io where needed.

If you are new to how interfaces describe behavior in Go, read the [Interfaces note](/en/notes/go/interfaces/) first.

## Two searches, one algorithm

Suppose we need to find an identifier in a list:

~~~go
func indexOfInt(values []int, target int) int {
    for i, value := range values {
        if value == target {
            return i
        }
    }
    return -1
}
~~~

Later, we need to find a name in a list of strings. The loop and stopping condition do not change; only the data type does. We could write a parallel version, but every copy creates another place to edit if the algorithm changes.

The search needs two things: the list and target must have the same element type, and the two values must support equality comparison. A type parameter gives that unknown type a name:

~~~go
func IndexOf[T comparable](values []T, target T) int {
    for i, value := range values {
        if value == target {
            return i
        }
    }
    return -1
}

func main() {
    ids := []int{41, 52, 63}
    names := []string{"Mai", "An", "Linh"}

    fmt.Println(IndexOf(ids, 52))       // 1
    fmt.Println(IndexOf(names, "Linh")) // 2
    fmt.Println(IndexOf(ids, 99))       // -1
}
~~~

At the first call, the compiler infers `T` as `int`; at the second, it infers `T` as `string`. The same function body is checked for each concrete type. The result `-1` means no match; the input slice is unchanged.

`comparable` permits `value == target` for the accepted types. If we remove the constraint or replace it with `any`, the function body is no longer allowed to compare two values of type `T`. The compiler reports the problem instead of waiting until runtime to guess what we meant.

## A type parameter preserves a relationship between types

In `IndexOf[T comparable]`, `T` is a **type parameter**. It is neither a concrete type nor a variable that holds several types at once. When the function is called, Go chooses one concrete type as the **type argument** for `T`.

In `IndexOf(ids, 52)`, `T` is `int` for that call. In `IndexOf(names, "Linh")`, `T` is `string`. Each instantiation has one type for `T`; a generic function does not automatically become a loop that handles elements of unrelated types.

A type parameter also connects several parts of a contract: both `values` and `target` use the same `T`. So an `int` list goes with an `int` target, while a string target does not match:

~~~go
func main() {
    IndexOf([]int{1, 2}, 2)   // valid: T is int
    IndexOf([]int{1, 2}, "2") // compile error: arguments do not share one T
}
~~~

If the input is `[]any`, then `T` can be `any`. Each element has the static type `any`, even though its dynamic value may have a different type. That is an explicit choice by the caller; a generic function does not merge different element types into a union automatically.

## A constraint determines which operations are valid

A **constraint** describes which types may replace a type parameter and which operations the function body may perform. In Go, a constraint is an interface. An interface that lists methods describes behavior; a constraint can also describe a set of types through type terms.

`any` is equivalent to `interface{}` and requires no method or particular operation. It fits when a function only stores, forwards, or returns a value:

~~~go
func First[T any](values []T) (T, bool) {
    if len(values) == 0 {
        var zero T
        return zero, false
    }
    return values[0], true
}
~~~

The function can retrieve and return an element or create `T`'s zero value. But it cannot write `values[0] < values[1]` because `any` does not guarantee that the elements support `<`.

If an algorithm needs a behavior, a constraint can require a method:

~~~go
type Stringer interface {
    String() string
}

func Describe[T Stringer](value T) string {
    return value.String()
}
~~~

The compiler permits the call to `String` because every valid type for `T` must provide that method. A constraint does not add methods to a type; the supplied type must already satisfy the contract.

In the first search, `comparable` permits `==` and `!=`. It does not permit `<`, arithmetic, or every other operation. If an operation needs ordering, we must describe ordered types or accept a comparison function; equality does not imply other operations.

### One key-extraction function for many map types

The book uses key extraction to show that constraints should come from the operations a function actually needs:

~~~go
func Keys[K comparable, V any](values map[K]V) []K {
    keys := make([]K, 0, len(values))
    for key := range values {
        keys = append(keys, key)
    }
    return keys
}

func main() {
    counts := map[string]int{"tea": 2, "coffee": 1}
    keys := Keys(counts) // K is inferred as string; V as int.
    fmt.Println(len(keys)) // 2
}
~~~

`K` must be comparable because Go only permits comparable map-key types; `V` is only carried through the map, so it needs no methods and `any` is enough. The caller does not need to convert keys to `any`, check their types itself, or wait for a runtime error when the function encounters an unsupported key. The result is not sorted: Go does not guarantee map iteration order. If a caller needs a stable order, sort the keys using an appropriate comparison rule.

## Type sets and the ~ symbol

A constraint can list type terms. This one allows types whose underlying type is `int` or `int64`:

~~~go
type Integer interface {
    ~int | ~int64
}

func Add[T Integer](left, right T) T {
    return left + right
}

type UserID int

func main() {
    total := Add(UserID(20), UserID(22)) // 42, with type UserID
    _ = total
}
~~~

The `|` is the union of the listed type sets. `~int` includes `int` and defined types whose **underlying type** is `int`, such as `UserID`. If we omitted `~` and wrote `int | int64`, `UserID` would not belong to that set because it is a defined type of its own.

Type terms also constrain which operations are valid. Every type accepted by `Add` supports `+` and produces the same type `T`. If the constraint included a type without that operation, the compiler could not validate the body for the entire type set.

We can declare multiple type parameters to preserve the relationship between a container and its elements. This is a common shape in the standard library:

~~~go
func Contains[S ~[]E, E comparable](values S, target E) bool {
    for _, value := range values {
        if value == target {
            return true
        }
    }
    return false
}

type Names []string

func main() {
    fmt.Println(Contains(Names{"Mai", "An"}, "An")) // true
}
~~~

`S` is a slice type whose element type is `E`; `~[]E` also accepts a defined slice type such as `Names`. `E comparable` permits element comparison. The standard library uses the same idea in `slices.Contains` and `slices.Index`: the slice type and element type are constrained separately, so the API accepts a named slice while preserving its type.

## How Go infers type arguments

We can write a type argument explicitly:

~~~go
func main() {
    IndexOf[int]([]int{10, 20, 30}, 20) // explicitly sets T = int
}
~~~

In an ordinary call, the compiler can often infer the type argument from the argument types:

~~~go
func main() {
    IndexOf([]int{10, 20, 30}, 20) // compiler infers T = int
}
~~~

Inference succeeds only if the type relationships and constraints agree. When there is no argument from which to infer the type, provide the type argument, as in `Zero[int]()` for a generic function with no parameters. Do not rely on the compiler guessing a type from the function body.

Starting with Go 1.27, function-type inference also applies when a generic function is converted or assigned to a known function type. This example infers `T` as `int` from the target signature:

~~~go
func Format[T any](value T) string {
    return fmt.Sprint(value)
}

type IntFormatter func(int) string

func main() {
    formatInt := IntFormatter(Format) // Go 1.27: infers T = int
    fmt.Println(formatInt(42))        // "42"
}
~~~

This is inference from a target function type. It is different from asking the compiler to guess an arbitrary type argument only from the desired result of a function call.

## Generic types reuse data structures

Generics apply to data types as well as functions. For example, a stack only needs to store and retrieve elements:

~~~go
type Stack[T any] struct {
    items []T
}

func (s *Stack[T]) Push(value T) {
    s.items = append(s.items, value)
}

func (s *Stack[T]) Pop() (T, bool) {
    if len(s.items) == 0 {
        var zero T
        return zero, false
    }

    last := len(s.items) - 1
    value := s.items[last]
    var zero T
    s.items[last] = zero
    s.items = s.items[:last]
    return value, true
}
~~~

`Stack[int]` and `Stack[string]` are two different instantiated types that share one definition. Each instance holds elements of its own type argument. `any` is enough because the stack does not compare or order elements; it only stores and returns them.

A generic data structure makes sense when its algorithm and structure truly work the same way for multiple types. It does not make the structure faster by itself. If a structure only makes sense for `UserID`, a concrete type may express the domain better than a general `Stack[T]` used only once.

### Where type parameters commonly fit

The book groups three candidates: data structures that hold different element types; functions reused across slices, maps, or channels; and factoring out a variable behavior such as a comparator. For example, if both input channels carry `T`, a function with the signature `merge[T any](left, right <-chan T) <-chan T` states that it can combine them without knowing whether the element is a number or a string. For sorting, `sort.Interface` lets an algorithm use shared `Len`, `Less`, and `Swap` behavior; for ordinary slices today, [`slices.SortFunc`](https://pkg.go.dev/slices#SortFunc) usually provides a more direct API with an explicit comparator.

These are candidates, not a checklist to genericize. Add type parameters when types truly share an algorithm or type relationship; keep the concrete form when every body only calls a method already described by an interface, when the code needs branches for each type, or when a short duplicate is easier to understand.

## Generic methods in current Go

*100 Go Mistakes* was published before Go supported generic methods, so it describes the rule at the time. Since Go 1.27, a method may declare its own type parameter in addition to the parameters its receiver gets from a generic type:

~~~go
type Box[T any] struct {
    value T
}

func (b Box[T]) Map[U any](convert func(T) U) Box[U] {
    return Box[U]{value: convert(b.value)}
}

func main() {
    box := Box[int]{value: 7}
    textBox := box.Map(func(value int) string {
        return fmt.Sprint(value)
    })
    fmt.Println(textBox.value) // "7"
}
~~~

Here `T` is the type of the value already in `Box`; `U` is the type produced by the conversion function. `Map` accepts a `func(T) U`, so the compiler knows the new result has type `U`.

One limit remains: a method declared inside an interface cannot have its own type parameter, and a generic method cannot satisfy an interface method. Generic methods expand how an API can be organized, but they do not change interface method contracts.

## Choose a generic, an interface, or a concrete type

Start with the operation the caller or algorithm actually needs, then choose the smallest type contract that expresses it.

| Need | Usually clearer contract |
| --- | --- |
| The same algorithm operates on `int`, `string`, or slices with different element types | A type parameter with a narrow constraint |
| The caller only needs a behavior such as `Read` or `Write` | An interface describing that behavior |
| A function handles one domain model | A concrete type |
| Each type needs a different implementation and there is no shared operation | Separate functions; reflection may fit a truly general boundary |

`any` fits an API that genuinely handles different dynamic types, such as `json.Marshal(v any)` or the `...any` query arguments of `database/sql.DB.QueryContext`. A type parameter usually helps preserve a type relationship across one call, such as accepting and returning `[]T`; it does not automatically prevent a caller from choosing an interface such as `any` for `T`. The distinction is in the contract: generics express a shared operation and type relationship, while an `any` signature does not promise how values will be handled; documentation or runtime logic must explain that convention. See [the interfaces note](/en/notes/go/interfaces/) for the difference between a behavioral contract and holding values of many types.

For example, a function that only reads from a data source should accept `io.Reader`:

~~~go
func ReadHeader(reader io.Reader) ([]byte, error) {
    header := make([]byte, 16)
    n, err := io.ReadFull(reader, header)
    return header[:n], err
}
~~~

If we changed the signature to `func ReadHeader[T io.Reader](reader T)`, the body would still only call `Read`. The type parameter adds no operation or type-dependent result; it makes the signature longer without telling the caller anything new. An interface is the right behavioral contract here.

By contrast, `IndexOf` performs the same operation for every comparable type. When several copies differ only by type, a constraint makes the shared requirement visible. If the body starts accumulating type switches, flags, or exceptions for particular types, those types may no longer share one algorithm; separate handling is often easier to read.

Do not use generics merely because we can declare several type parameters, and do not treat them as a performance guarantee. Compiler implementations can change; speed depends on the code and workload. When performance is the reason, benchmark the program we need to improve.

## comparable permits equality, with one edge case

Slices, maps, and functions cannot be compared to each other with `==`. Structs and arrays are comparable only when their components are. So `IndexOf[T comparable]` rejects a type that contains a `[]byte` field:

~~~go
type Person struct {
    Name  string
    Photo []byte
}

func main() {
    people := []Person{{Name: "An"}, {Name: "Mai"}}
    // IndexOf(people, Person{Name: "Mai"}) does not compile:
    // Person contains []byte and is not comparable.
}
~~~

Changing the search condition from “the two values are equal” to “the names are equal” changes the required operation. We do not need to compare the entire `Person`; the caller can provide the matching rule:

~~~go
func FindIndexFunc[T any](values []T, match func(T) bool) int {
    for i, value := range values {
        if match(value) {
            return i
        }
    }
    return -1
}

func main() {
    people := []Person{{Name: "An"}, {Name: "Mai"}}
    index := FindIndexFunc(people, func(person Person) bool {
        return person.Name == "Mai"
    })
    fmt.Println(index) // 1
}
~~~

The `any` constraint is enough because the function only passes each element to the callback. The matching rule belongs in the callback, where we choose the `Name` field; `Photo` no longer matters. The standard library has the same shape in `slices.IndexFunc`.

There is a subtle exception: since Go 1.20, an interface type such as `any` may **satisfy** the `comparable` constraint even though it does not strictly **implement** `comparable`. As a result, `IndexOf[any]` can be accepted. But if two interface values contain the same non-comparable dynamic type, `==` still panics at runtime:

~~~go
func main() {
    values := []any{[]int{1}}
    target := any([]int{1})
    // The call is accepted under the current constraint rule,
    // but comparing two interfaces holding slices panics.
    IndexOf(values, target)
}
~~~

So `comparable` rejects most types that cannot be compared at compile time, but it does not prove that every dynamic value inside an interface is safe for `==`. If an API accepts `any` or an interface as a type argument, define which values may be contained and handle that risk.

## Check yourself: which abstraction describes the work?

1. We have `ContainsInt` and `ContainsString` with the same loop. What must be true to replace them with one generic function?
2. A function only calls `Write` on its parameter. Why is `io.Writer` usually clearer than `T io.Writer`?
3. The list is `[]Person` and `Person` contains `[]byte`. Which constraint fits if we search only by name?

**Answers:** The same algorithm must apply to the selected types, and its constraint must permit the operation used in the body. If we only call `Write`, the caller needs to provide a behavior, so `io.Writer` states the contract without adding a type parameter. If an element is not comparable but we only compare names, use `T any` with a matching callback such as `FindIndexFunc`; do not require `Person` to support whole-value equality.

A generic function makes its contract harder to read when it only forwards to a method, when each type needs its own algorithm, or when its constraints and type parameters ask callers to understand more without enabling a shared operation. Keep the abstraction when it exposes a real common rule; otherwise, a small interface or a concrete parameter communicates the intent more directly.

## References

- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 2, item #9, PDF pp.51–55 — extracting keys from multiple map types, `comparable`/`any` constraints, inference, type sets, linked lists, channel merging, `sort.Interface`, and the generic-method limitation in the Go version available when the book was published; summary pp.74–75.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them*, chapter 2, item #8, PDF pp.48–50 — the difference between intentional heterogeneous values and an `any` signature that hides what data callers expect.
- [The `encoding/json` package: `Marshal`](https://pkg.go.dev/encoding/json#Marshal) and [the `database/sql` package: `DB.QueryContext`](https://pkg.go.dev/database/sql#DB.QueryContext) — standard-library examples of runtime-heterogeneous values and query arguments; checked 2026-11-28.
- [The Go language specification: type parameters, constraints, inference, comparable, and range](https://go.dev/ref/spec), checked on 2026-11-28.
- [When To Use Generics](https://go.dev/blog/when-generics), Go Blog.
- [Official generics tutorial](https://go.dev/doc/tutorial/generics).
- [Go 1.27 Release Notes](https://go.dev/doc/go1.27): generic methods and function-type inference; checked on 2026-11-28.
- [The slices package](https://pkg.go.dev/slices) in Go 1.27.4: `Contains`, `Index`, and predicate-based APIs.
