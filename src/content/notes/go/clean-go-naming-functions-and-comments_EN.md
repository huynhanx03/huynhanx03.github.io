---
title: "Write Go So Readers Can Follow It"
category: "Go"
tags: ["golang", "readability", "naming", "functions", "comments", "gofmt"]
description: "Use names, functions, comments, and formatting to make Go code reveal intent, preserve its contract, and guide readers through its control flow."
updated: 2026-11-28
translationKey: "go/clean-go-naming-functions-and-comments"
---

We open a handler that creates an order. In one function, it checks the method, reads JSON, validates input, calls the database, and writes a response. Every statement might be correct, yet a reader has to keep many details in mind just to understand the main path.

Clean Code puts the reader at the center. Code is often written once and then read, changed, and investigated many times; names, function boundaries, and the placement of detail therefore affect the cost of change. These are principles to weigh, not rules that every function must have exactly a certain number of lines or that every `if` must become a type. At the start of Chapter 3, Martin says that grasping its principles gets a reader “90%” of the way there; read that as rhetorical emphasis, not a measured result. He immediately calls them guidelines and says they must be applied in context. He summarizes them as keeping things small, well named, organized, and ordered, and warns that authors who already understand their code can underestimate what a new reader will find confusing. When reviewing names and structure, try reading as someone who does not yet know the algorithm.

At the chapter opening, Jeff Langr describes unclean code as code that makes an average developer spend more effort understanding or maintaining it. The programmers Martin quotes offer different lenses: code that does one thing well, reads like prose, shows care for the next person, or behaves as the reader expects. These are not independent metrics; their shared concern is whether another person can recover the intent without fumbling through the code. “Average developer” is the source’s framing, not a measured percentile.

On page 28, Mark Seemann summarizes clean code as code that “fits in your head”: peers can understand it years later; it has good names and only a handful of moving parts; it minimizes surprises, composes well, and is easy to delete. Treat this as a useful lens on reading and change cost, not a checklist every function must satisfy in the same way.

We will start with what a reader can see: do names express intent, does a function stay at one level of abstraction, does a comment add trustworthy information, and does the layout make related code easy to find? The handler example below preserves its branches and HTTP results so we can see exactly what changes in the reading path.

## Code is written once but read many times

Variable, function, package, and file names are explanations embedded in the code’s structure. If a reader has to trace an entire function to learn that `d` means elapsed days, or to find out what `getThem` returns, the code is holding back information a name could have conveyed.

The book stresses that “clean” does not mean perfect or never needing a change. Good code lets another person predict what it does, follow a path from the main idea to the details, and avoid memorizing the author’s private conventions. Once behavior is understood, we can improve it in small steps; each change should make the code easier to understand without silently changing its contract.

Page 32 adds an important boundary: clean code is code we can live with, maintain, extend, and change; the goal is not polished perfection that nobody dares to touch. A little evidence of work in progress does not make code “dirty” if it does not obstruct others or accumulate into a tangle. Keep the structure clear and cared for enough for the next change instead of polishing every detail toward an absolute ideal.

Writers often spend more time reading existing code to find where a new change belongs. Before changing a function, follow the relevant callers and dependencies to learn the conventions already in use. Once the behavior is clear, leave that part of the code easier to read instead of only adding another branch to the old tangle.

The author illustrates this with a replay of an editing session: much of the time goes to scrolling between functions and checking variable initialization, callers, and overrides before typing. From that experience, he estimates that reading time is well over 10:1 compared with writing time. Keep the ratio as the author’s observation, not a universal measurement; the mechanism is still clear: to make a correct change, we first have to understand the surrounding code.

## Names preserve context

Chapter 4 credits Tim Ottinger’s classic naming document as its starting point and says these principles are its descendant and natural evolution. The first questions for a name are: why does it exist, what does it do, and how will readers use it? If a comment is needed to answer those questions, the name is not revealing its intent.

A useful name tells us what a value or function is for in its current context. A longer name is not automatically clearer; it needs to carry enough information to keep the reader from guessing:

~~~go
elapsedDays := time.Since(createdAt) / (24 * time.Hour)
~~~

Here, `elapsedDays` gives both the quantity and the unit. In a scope of only a few lines, where a loop already makes the unit obvious, a shorter name may be reasonable. In a wider scope, names such as `d` or `x` force readers to look back to recover the meaning.

A declaration such as `d // elapsed time in days` shows that the name `d` is hiding the very information the reader needs. If a comment is required just to explain what a value is for, try putting that meaning in the name; a comment should not patch an unclear identifier.

A name is not only for the person who wrote that line. The readers of a codebase form a changing community; they need to understand a name without learning the author’s private shorthand. *Clean Code* notes that choosing names takes time but can save more time when people read and change the code later. If we find a more accurate name, we should rename it while the change is safe and check its callers. The goal is not to rename everything by preference, but to make the name express the contract other people use.

Names should distinguish real concepts, not merely satisfy the compiler. `source` and `destination` mean different things; `data`, `info`, `value1`, and `value2` usually do not tell us how they differ. The book’s `copyChars(a1, a2)` becomes clearer when the parameters are named `source` and `destination`. If you see a series such as `X1`, `X2`, and `X3`, ask whether the values really belong in an array or another data structure, or whether each has a distinct role; in the copy example, role-based names are enough and no extra structure is needed. If two names in the same area differ only by a vague word such as `ProductInfo` and `ProductData`, ask whether they are truly separate concepts.

Names that differ only by a number or a noise word do not solve the problem either. If a package has `getActiveAccount`, `getActiveAccounts`, and `getActiveAccountInfo`, callers have to guess whether each function returns one or many accounts and what extra information `Info` adds. Different names should reveal different contracts; if two functions do the same thing, use a consistent name instead of making them look different. Names such as `CustomerObject`, `NameString`, or `accountTable` may also repeat a role or representation that the context already provides. Footnote 3 uses `klass` as a spelling workaround for the reserved word `class`; the compiler may accept the altered name, but that spelling does not make two concepts different. If a language reserves a word, choose a name that reflects the value’s distinct role.

Avoid names that suggest false information. `accountList` may lead a reader to expect a specific list type even when the value is a map or slice. Even when it is a `List` today, the domain name `accounts` usually outlasts the current container because it does not tie the code to how values are stored. Also avoid names that look nearly alike but differ by only a few characters: readers can confuse them in review, search, or autocomplete. Write the same concept consistently; spelling differences without a difference in meaning create false signals. Some fonts also make lowercase `l` and uppercase `O` look like `1` and `0`, so avoid names that require readers to tell them apart visually.

Good names can form a system from which readers infer the domain. In the book’s Minesweeper example, `getThem`, `theList`, `list1`, `x[0]`, and the number `4` do not tell us which cells the function filters. Renaming them to `getFlaggedCells`, `gameBoard`, `cell`, and `FLAGGED` tells the reader these are cells marked on the board. The book’s footnote identifies Minesweeper as the 1990s game that shipped with Windows 3.11; that history identifies the example, while the lesson is how names explain the data domain. A `Cell` type can also replace an integer array with meaningful data and hide the status value behind a check. We can express that idea in Go with domain names:

~~~go
type cellStatus uint8

const (
    cellCovered cellStatus = iota
    cellFlagged
)

type cell struct {
    status cellStatus
}

func flaggedCells(gameBoard []cell) []cell {
    var flagged []cell
    for _, cell := range gameBoard {
        if cell.status == cellFlagged {
            flagged = append(flagged, cell)
        }
    }
    return flagged
}
~~~

Here, `cell` holds data only; filtering lives in a separate function, consistent with this system’s rule that models do not contain business logic. The number of operations and loops has not changed much, but the names now tell us what `4` meant and what the result is for. If several callers need the same rule, we could move the check into a function such as `isFlagged`; there is no need for another abstraction if it only adds a jump without exposing meaning.

Names can come from the problem domain or the solution domain. `invoice`, `tenant`, and `subscription` describe the business; `queue`, `parser`, `Visitor`, and `FIFO` describe technical ideas familiar to programmers. In code expressing business policy, use domain language and ask an expert when its meaning is unclear; in an algorithm’s implementation, use standard computer-science terms so colleagues do not have to translate a project-specific name for a concept they already know. Do not force every name into business prose or technical jargon.

Names should be easy to say and search for in a codebase. A joke may amuse its author and still confuse a new teammate; the book uses `genymdhms` for a timestamp containing generation and modification time. The team had to learn how to pronounce an abbreviation instead of talking about `generated`, `modified`, and `recordID`. Names such as `generatedAt`, `modifiedAt`, and `recordID` use meaningful words teammates can read, say, and find. A character such as `e` or a constant such as `7` is often harder to find than a descriptive name such as `maxRetries`. Single-letter names can still work inside a short loop or for a familiar error, as long as the context stays narrow.

Searchability also helps distinguish an intentional number from other places that happen to use the same value. If `5` means the number of work days in a week, searching for `5` may find data, calculations, and unrelated examples. Naming the quantity helps us find the right use and understand its unit:

~~~go
const (
    realDaysPerIdealDay = 4
    workDaysPerWeek     = 5
)

estimatedDays := 10
realWeeks := estimatedDays * realDaysPerIdealDay / workDaysPerWeek
fmt.Println(realWeeks) // 8
~~~

Here, the names say which units 4 and 5 convert. A name such as `sum` still says little about the domain, but at least it can be found consistently; in a wider scope, choose a name tied to the result’s meaning. Appropriate length depends on how many places can see a value: a short name may be enough for a few lines, while a value used in many places usually needs a distinct searchable name.

Names should also be easy to discuss aloud and search for in the repository. Avoid encoding a type or scope in prefixes such as `strName`, `m_count`, or `pCustomer`; Go’s type system and declaration site already provide that information. Such names become stale when the type or structure changes.

Choose parts of speech to match the role: types are usually nouns (`Customer`), while functions and methods are usually verbs (`Save`, `DeletePage`). In Go, a getter is usually `Owner()` rather than `GetOwner()`; a setter, when one is needed, may be `SetOwner`. One-method interfaces often use agent names such as `Reader` or `Writer`. These conventions help call sites read naturally; they are not templates to apply in every case.

In Go, the package name appears before an exported identifier: users see `json.Decoder`, `http.Handler`, or `bytes.Buffer`. A package should therefore usually have a short, singular name that describes what it provides; the type does not need to repeat the package name. Go uses `MixedCaps`/`mixedCaps`, and an initial capital also determines whether a name is exported. Very short names belong in short scopes; consistent receiver names help a type’s methods read as a group.

A Go package name is usually one lowercase word, without underscores or `camelCase`; `http`, `json`, and `bytes` show how the package qualifier supplies context for the names inside it. Avoid generic names such as `util`, `common`, or `misc` when a more specific name can say what the package provides. The book uses the hierarchical namespace `spacewar.ui.tactical-scan` to show that a fully qualified name may be long; an alias can be short, such as `ts`, in a tiny scope and more descriptive in a wider one. In Go, keep the default import name when it is clear; add an alias when it avoids a collision or makes the call easier to read, and do not copy another language’s alias syntax. Function names also depend on scope: `New` may be enough in `json.NewDecoder`, while a file-local helper named `new` may need to say what it creates.

### Let scope guide name length

For variables, a wider scope usually calls for more information in the name. `i` may be enough in a loop that lasts a few lines because its declaration and uses are in view; a package-level variable called `n` forces readers to search for what it counts. Parameters and local variables can often be shorter because they live inside one function; a field used across a type or a variable used across a package needs a name that stays meaningful in more places. For languages where property syntax looks like a variable but calls a function, the book applies the same scope rule; in Go, distinguish fields and methods using the language’s conventions. Treat this as a judgment based on how much context the reader can see, not a length quota.

Function and type names face different pressure from variable names. The book’s guidance runs the other way: a broad-scope function is often shorter because it has more callers and a more general job; the author contrasts `open` with `openFileAndThrowExceptionIfNotFound`. A narrow private helper may need a longer name for its specialized step. Public types or classes also tend to need concise names, while private or nested types can carry more context. Test names can be longer to state the scenario they describe. In Go, the package qualifier already supplies context in a call such as `json.NewDecoder`; still, do not shorten a name until callers can no longer tell its action or result. `decodeCreateOrderBody` may make sense for a narrow private step, while a widely called function needs a shorter but still accurate name. Treat this as a balance based on scope and callers, not a length formula.

### Do not encode type or scope in names

Prefixes such as `str`, `p`, `m_`, or `I` make readers decode a second naming language. The book notes that Fortran once used an initial letter to encode type, while early BASIC limited names to one letter and one digit. Hungarian notation developed this encoding further; footnote 5 attributes its name to Charles Simonyi, a Hungarian-born architect at Microsoft during the DOS era. Such notation could help in the old Windows C API, where values included integer handles, pointers, and several string types that the C compiler did not check. Go has a type system and compiler checks, while an editor can show fields and methods, so that encoding usually adds decoding work. If `phoneString` later becomes a `PhoneNumber` but the name stays the same, the identifier starts to mislead. Use `phoneNumber` for the meaning and let the declaration provide the type. Likewise, a receiver and its type already give context for a field, so `description` is usually clearer than `m_dsc`.

Interfaces do not need an `I` prefix either. The book’s `ShapeFactory` example comes from the Abstract Factory pattern: users need to know the shape-creation capability, not be told again that the contract is an interface. A concrete type can say where or how it implements the capability. If you need to distinguish an abstraction from an implementation, choose a name that describes its real role, such as `httpShapeFactory`, instead of automatically writing `IShapeFactory` and `ShapeFactoryImp`; footnote 6 points to *Design Patterns*. The implementation’s behavior changes with its name; the suffix `Imp` does not explain it.

### Choose parts of speech and a consistent vocabulary

Types are usually singular nouns (`Customer`, `AddressParser`); a variable holding several values is usually plural (`customers`). Functions and methods usually begin with an action verb (`save`, `deletePage`, `sort`). Accessor conventions depend on the language: JavaBeans uses `get`, `set`, and `is` prefixes, while Go usually writes a getter as `Owner()` instead of `GetOwner`; a setter, when needed, may be `SetOwner`. If a team already has a stable convention, follow it instead of renaming only to satisfy an author’s preference. Go does not overload constructors by parameter list as Java does; if there are multiple construction paths, a name such as `NewFromReader` can explain the difference at the call site instead of making readers compare positional values.

Go does not have keyword arguments. The book illustrates them with `sort(iterable, *, key=None, reverse=False)`, so callers can name `key` or `reverse` instead of remembering each flag’s position. In Go, a struct with named option fields or separate action-oriented functions may make the call clearer; add them only when they help callers, not to imitate another language’s syntax. The [function-contract note](/en/notes/go/functions/) discusses how to choose inputs and signatures.

Avoid names that are funny only to their author. `HolyHandGrenade` may amuse the current team but does not explain that a function deletes data; `deleteItems` tells the caller what happens. The book also warns against slang such as `whack` for “kill” or `eatMyShorts` for “abort”: teammates from another culture may not infer the intent. Likewise, a concept should keep one stable name across the codebase: if the same amount is called `amount` in one module, `fee` in another, and `cost` in a third, readers must guess whether it is one concept or three. Agree on the vocabulary with the team and review names with an IDE outline view, which can show method names without opening each body. Domain-Driven Design calls a shared vocabulary between the technical team and the domain *Ubiquitous Language*; keep names consistent with the people who use and maintain the system.

Do not repeat context in every name. In package `payment`, a type called `payment.Invoice` usually does not need “Payment” repeated in its name; by contrast, a variable named `state` on its own can be ambiguous. Do not prefix every type with the project name just to group it: if every type starts with `GSD`, typing G in an IDE returns a long list instead of useful context. In the example, the 17-character name `GSDAccountAddress` contains 10 characters the author considers redundant or irrelevant; `Address` is a clearer type name, while `accountAddress` or `customerAddress` may describe a variable holding an instance. If address kinds must be distinguished, add the actual distinction, such as `PostalAddress`, `MAC`, or `URI`, instead of an unnecessary namespace. Add context when it distinguishes concepts; remove it when the package, type, or function already says the same thing.

We can group address data in a type that contains only fields:

~~~go
type address struct {
    firstName, lastName       string
    street, houseNumber       string
    city, state, postalCode   string
}
~~~

When a function receives an `address`, the `state` and `city` fields belong to the same concept; alone in a long function, `state` might mean a region or the state of a state machine. A named context helps both the reader and the compiler keep that relationship. This groups data; it does not put behavior into a model.

The book gives the same warning for geographic coordinates: instead of scattering latitude, longitude, and their hour/minute/second components among many similar numbers, a `location` type can group them as one meaningful place. This is *Primitive Obsession*, a code smell named in *Refactoring*: keeping separate values for too long even though they are usually understood and passed together.

Pages 110–111 show the same problem in a function that formats guess statistics. The variables `number`, `verb`, and `pluralModifier` become clear only after reading the whole function; they are all parts of one `GuessStatisticsMessage`. Giving the count-dependent decision a name and grouping those parts in a data type can make the relationship visible. In Go, the struct can remain data while a formatter or service handles the work; the struct does not need business-logic methods. Split the code only when the shared context and responsibility help readers follow it, not by turning each variable into its own type.

There is a small editorial mismatch in the source: the introduction calls the listing “Python code,” but the snippet uses Java-like syntax (`private`, `String`, and semicolons). We use it only to understand how context clarifies names; it is not Python or Go syntax.

The book’s example has three branches: a count of 0 produces “no / are / s,” a count of 1 produces “1 / is / no suffix,” and a count above 1 uses the actual number, “are,” and a plural suffix. These strings are not three independent concepts; they work together to form one message. The table makes their relationship visible before we choose how to organize the code:

| `count` | `number` | `verb` | `pluralModifier` |
| --- | --- | --- | --- |
| `0` | `no` | `are` | `s` |
| `1` | `1` | `is` | *(empty)* |
| Greater than `1` | Actual number | `are` | `s` |

### Choose names for the people who will read them

There is no list of names or formula that can be applied automatically to every codebase. We need vocabulary and an understanding of the people who will read the code. When joining a new project, check again: who is the audience, which terms does this group already understand, and which terms sound unfamiliar or mean something different here? For business terminology, speak with users or a domain expert; for technical concepts, use the shared vocabulary of programmers. A name that fits one group may not fit another.

Choosing names is iterative. We may temporarily use a poor name while exploring, then change it after we understand the concept better. The book cites Josh Kerievsky’s reminder that good writing is based on revision; names can be treated as drafts to improve, not decisions that are immutable on the first attempt. Use the IDE or search to update references instead of making everyone memorize the old name. In an internal codebase, do not let fear of objections stop a useful rename; if the name belongs to a public API used externally, account for its compatibility contract and how callers will migrate.

Readers do not need to memorize every name when the codebase has good search, navigation, and completion tools. Help them see the main idea as they would in a paragraph, equation, or table: a clear name opens a path to meaning, while tools can find the details.

Names should also keep pace with how we understand the problem. In Chapter 3’s rental example, the author renames `ItemList` to `RentalReceipt` because it no longer represents only a list; it represents the order’s final state. He renames `Statement` to `RentalOrder` so the name matches its new role. As a system gains concepts, accurate names help readers keep them distinct. The [package and dependency note](/en/notes/go/packages-cohesion-and-dependencies/) follows how those boundaries emerge.

### Keep variables from hiding packages

Go allows a local variable to have the same name as an imported package. In the example below, the right-hand expression is evaluated before the new variable takes effect; after that line, `redis` is the variable and the package name is no longer accessible within its scope:

~~~go
redis := redis.NewClient()
value, err := redis.Get("session:42")
~~~

This is mistake #14 in *100 Go Mistakes*. A name such as `redisClient` preserves the variable’s role without hiding the package qualifier:

~~~go
redisClient := redis.NewClient()
value, err := redisClient.Get("session:42")
~~~

If the variable needs to keep its name, give the import a meaningful alias, such as `redisapi "example.com/cache/redis"`, and call `redisapi.NewClient()`. An alias handles a specific collision; do not rename every import when the original package name is already clear. A dot import often obscures where names come from, so it is not the default escape hatch.

The same principle applies to Go’s predeclared names. A local variable named `copy` can hide the built-in `copy` within its scope, making a call such as `copy(dst, src)` unavailable. Go permits this shadowing, but a role-based name such as `copyCount` or `copyFn` helps readers identify the value. Use an import alias only when it makes the package name clearer at the call site; a dot import makes readers search for the origin of names that should otherwise have a qualifier.


A practical check is to read a call as a package user would: does the qualifier refer to a package, a variable, or a receiver? If you have to stop to tell, choose a meaningful name instead of adding a number or an `Info` suffix.

## A function should tell one meaningful step

The chapter opens with the history of a program’s organizing unit: programmers first wrote useful routines in notebooks and copied them into programs; machines later gained subroutine-call instructions; by the Fortran and PL/1 era, functions with arguments and return values had become the main organizing form. Martin calls functions the first line of organization in a modern program.

An easy-to-read function has a name that describes an action, and its body implements one level of abstraction. When the name is `createOrder`, its statements should describe larger steps such as reading the request, validating it, storing it, and returning a result; JSON decoding detail can live in a clearly named helper. Martin opens with “Small!”, but the chapter’s numbers are the author’s experience, not a quota. He recalls moving from functions thousands of lines long to a few hundred, then a few dozen, and eventually around a dozen lines. His “screenful” is based on a 24-line terminal with four lines reserved for administration; Kent Beck is cited as an example of 2–4-line functions in the 1999 test-first Sparkle program. What impressed Martin was not only their size: each function had a descriptive name, was transparently obvious, told a story, and led naturally to the next. Those numbers help illustrate focus; they are not Go rules. Ask whether a function expresses one clear step and whether a reader can follow it instead of counting lines.
When nested conditions make the successful path hard to see, handling an exit case early can leave the main path straighter. But a guard clause helps only when it makes the decision order easier to understand; extracting every condition can make readers follow too many places. After changing the structure, recheck the cases and observable results instead of assuming that less indentation means fewer defects.

Martin calls small functions “well-written prose” when a conditional block mainly calls a clearly named operation, such as `if employee.shouldBePaidToday() { employee.pay() }`: the name beside `if` states the decision and the action. Such blocks are often one or two lines, and the function’s indentation is seldom deeper than one or two levels. This is a useful tendency, not a hard limit; the author also warns that some functions read better when they are not split into many four-line helpers.

The book uses the image of a story read from top to bottom: the outer function says what happens, and the next call opens one level of detail. Function names are usually verbs or verb phrases. Names at package scope can be short because the qualifier provides context (`http.NewRequest`); a private helper inside a type may need a more specific name to say what it checks.

Small functions help when they reveal a concept, name a decision, or keep one layer of work together. But if every line is wrapped in a helper that only forwards to the next line, readers have to jump around without learning more. John Ousterhout and Martin disagree about how much tight coupling is acceptable: Ousterhout leans toward merging functions when understanding one requires understanding the other; Martin accepts some such entanglement when the functions still step down one level and appear in a readable order. This is a trade-off between extra jumps and clear steps, not a rule to always split or always merge.

Chapter 3 illustrates this with the Java function `getPreviousDayOfWeek`: after moving weekday validation into `checkWeekdayArgument` and date arithmetic into `daysBefore`, the main function reads almost like a sentence—validate, then go back the required number of days. On the next page, “Future Bob” suggests replacing the negative sign with a function named `subtractDays`. This is a small example of how a name can expose intent, not a requirement to wrap every subtraction. Go code benefits in the same way when a name explains a rule or prevents confusion; a helper that merely hides an obvious operator can make the reading path longer.

### One level of abstraction makes the flow easier to follow

Imagine a function that mixes three jobs: iterating over rentals, calculating each price, and adding reward points. The loop is the main idea; the pricing formula and points rule are lower-level details. When these levels are interleaved, readers may not know which idea is essential and which is implementation detail; more details can then accumulate in the same function, like one “broken window” inviting another.

Naming the steps makes the path clearer:

~~~go
func (s *Statement) makeStatement() string {
    s.clearTotals()
    return s.makeHeader() + s.makeDetails() + s.makeFooter()
}
~~~

The reader now knows the structure of the statement without first studying the total calculation. To inspect a detail, they can follow `makeDetails` and then the function that handles one rental. That ordering gives the reader a guided path; Go does not require functions to be declared in this order, so choose an organization that helps package users find the next step. The author describes working depth-first first: make a functioning version, then refactor until the high-level flow is visible and each function descends one level. “Make it work, then make it right” is a way to discover boundaries during development; it is not a reason to leave tangled code in the final version. After each extraction, preserve the intended behavior and recheck the branches that moved.
### A module is a cohesive group, not a file or a class

In Chapter 11, a “module” is a bounded group of functions and variables. It can consist of one class, several classes, or no classes; it can span one source file or several. The author emphasizes cohesion among functions and data, not the lines separating files. “Component” is another name for a module. Public functions form the surface callers use; private functions hold implementation details. Martin borrows from John Ousterhout’s *A Philosophy of Software Design* the idea of a “narrow interface and deep implementation”: callers need few operations to use a module, while the module handles the complicated details inside.

When applying this to Go, do not equate a book’s module with a class or one file. A package is often a useful source-code boundary: uppercase identifiers are accessible from other packages, while lowercase identifiers remain usable across files in the same package. Splitting files does not itself create encapsulation; cohesion and the package API matter. The [packages and cohesion note](/en/notes/go/packages-cohesion-and-dependencies/) examines boundary choices in more detail. If `Statement` is a model in this repository, do not put business methods on it; let a service/use case or a dedicated formatter own orchestration while the model remains plain data.

### Each call takes the reader down one step

The name `makeStatement` in the RentalStatement example says what needs doing without exposing how; its body tells the high-level procedure: clear the old totals, then compose the header, details, and footer. `makeDetails` descends one level: iterate over rentals and call `makeDetail`. Only `makeDetail` calculates the amount and points and formats the display line. `clearTotals`, by contrast, has reached the bottom: two assignments show exactly what clearing totals means. The functions form a call tree from the public entry point down to helpers; each helper should speak at one consistent level of meaning.

That is the Stepdown Rule: generally descend one abstraction level at a time instead of mixing high-level coordination with a low-level switch and formulas in the same block. In 1970s–1980s structured programming, this was called *functional decomposition*: a high-level function is decomposed into a call tree of lower-level functions. Martin admits that he sometimes leaves two levels in one function and presents this as his default, not a mandatory law. Use judgment: if an extraction has a meaningful name and makes the flow easier to inspect, try it and reread the result; if the name merely restates syntax or forces readers to open many places, the boundary is not helping.

### The newspaper explains why the flow is “polite”

A newspaper headline tells readers the topic, the opening paragraph summarizes the story, and detail increases as they continue. Martin describes the reading pattern as `while (interested) readMore;`: continue while interested and stop once the reader has enough. He wants a module to work similarly: its name tells readers whether they are in the right place; the top presents high-level policy and algorithms; moving downward reveals dates, formulas, and low-level details. A module mixing two subjects resembles one article combining two stories and can hide its responsibility. The book’s footnote connects this single-topic idea to the Single Responsibility Principle; it is a link to the principle, not an automatic test.

“Polite” also describes the effort needed to answer a small question. If a caller invokes `makeStatement()` and we only want to know whether the footer is included, a few named calls can answer quickly; we can return to the previous flow with little interruption. With a roughly 30-line `statement()` function, we first have to infer what a noun means as an action, then read initialization, a loop, switch, formatting, and aggregation before we know where the footer is produced. The author calls this rude because the code makes readers process all details before revealing intent. He contrasts about two seconds to check the extracted call with one or two minutes for tracing the original; those are his illustrations of losing a train of thought, not benchmark timings. This is an argument about traceability and context switching, not proof that long functions are always slow or wrong.

### Avoid the abstraction roller coaster

The author calls repeated shifts between levels an “abstraction roller coaster.” In the original `statement()`, initializing two totals is low-level detail; next we have to infer the high-level header, begin a loop, drop into a switch and each movie formula, then return to formatting and aggregation. Each jump asks readers to hold their original question while solving another detail. The “roller coaster” is Martin’s image for losing the reading thread, not a quantitative measure.

Code often takes shape through the same undulation: we write one step, realize another variable must be initialized, then return to change a loop or add points. Martin borrows Kent Beck’s “First, make it work. Then, make it right” to say that running code is not the stopping point; next, extract and arrange the call tree around the path readers need. He does not apply these rules mechanically, but treats them as a useful default when there is no reason to do otherwise. In Go, keep tests and behavior contracts intact during refactoring; improving the reading flow does not permit unintended output changes.

Declaration order also depends on the language. A footnote gives Clojure as an example that requires declarations before use, so low-level details may appear above higher-level policy. Stepdown describes how readers follow levels of meaning; it does not require every language to arrange source text in the same order.

Clean Code groups several function traits into five prompts: *nameable*, *insulated*, *homogeneous*, *contextual*, and *pure*. Reversing the order spells PINCH; this is a memory aid, while the book’s presentation moves from naming and boundaries to behavior and then context and purity.

| Prompt | Question to ask while reading Go |
| --- | --- |
| Nameable | Does the name describe the action without exposing unnecessary algorithm detail? |
| Insulated | Does the function receive what it needs through parameters/receiver, with clear outputs and side effects? |
| Homogeneous | Do the statements express the same level of meaning, or mix coordination with details? |
| Contextual | Which package, type, or flow does the function belong to; what is API and what is implementation? |
| Pure to an observer | Does the result depend on inputs, and can the caller observe an external state change? |

“Insulated” does not mean every function must be pure. A handler that stores an order or a repository that updates a database has the side effect its job requires. The boundary is easier to understand when pure calculations, such as summing a group of values, do not also read a clock, make a network call, or change shared state.

A pure function is defined from the outside: its result depends on its inputs, and calling it does not change state that another caller can observe. It can still use local variables and update an accumulator; local assignment does not by itself make it impure. Purity often makes a function easier to read, combine, and test, but it is not a reason to force every I/O operation into an abstraction.

### Purity depends on what a caller can observe

A pure function maps its inputs to a result without changing external state that a caller or another goroutine can observe. That makes results easier to combine, test, and compute in parallel; if every dependency is explicit in the inputs, we can also cache results to trade execution time for memory. The cost is memory, and caching is valid only when dependencies such as time, configuration, database state, or data version are not hidden from the inputs. The book also cautions that pure functions are less prone to races from shared updates, not perfectly immune: a stateful system can still be modeled through pure transformations.

Purity does not forbid local assignment. Summing into an accumulator, initializing `mean`, or mutating a temporary object can remain pure if callers cannot observe those changes. In Go, watch for aliasing: a slice, map, or pointer parameter is passed by value but may still refer to data the caller uses. If a function changes shared data or alters what a later call returns, the effect crossed the local boundary. The [Go function note](/en/notes/go/functions/) explains value passing and those observation points in Go.

The book treats purity as a property relative to an observer and illustrates this with `fopen`: opening a file leaves state that can make a later call depend on whether the file was closed. A wrapper that opens a file, invokes a callback, and closes it may hide the open/closed resource state from a particular observer; if the callback prints output or changes file contents, an observer who sees that output or content still sees a side effect. Likewise, `defer file.Close()` in Go manages resource lifetime but does not erase reads or writes. State the observation boundary instead of calling every cleaned-up operation pure.

Chapter 8 treats signature design separately: parameter counts, boolean flags, output arguments, and grouping values. That material is developed in the [function contracts note](/en/notes/go/functions/). Here the reader-level question is whether inputs and side effects are clear enough to follow the flow.

### `switch` is a tool; repeated decisions are the signal to investigate

A `switch` is often easy to read when it selects an action from a stable set of cases. The risk grows when the same set of cases is repeated across several functions: adding a type may require changing pricing, points, coupons, and reports in several places. Decisions that change together are then scattered apart.

The book traces this progression through its rental catalog. When adding `NotePads` could require changing the same decision in as many as five places, the author first moves stable prices and tax rates into Java `enum` data, reducing the edits to two places: the enum and possibly `getItems`. He then moves the enum out of the `Statement` module. These steps reduce repeated decisions; they do not prove that every `switch` should become an interface. A module split still has dependency and navigation costs; the [package-boundary note](/en/notes/go/packages-cohesion-and-dependencies/) and [consumer-interface note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) examine those trade-offs further. The example uses Java, so its edit and recompilation counts are not Go rules.

The book also illustrates moving per-type behavior into polymorphic types and keeping a factory at a boundary. That is an architectural option, not an instruction to replace every Go `switch` with an interface. For a few stable cases, a local `switch` is more transparent. When several behaviors truly need to vary together by type and that change is likely enough to justify it, consider a small type or interface; the cost is more types, files, and jumps while reading.

Chapter 7 tests the idea with `determineAmount`, a switch over movie type. Martin lists four costs: it is already larger than he wants and grows with new types; it mixes more than one responsibility; it has multiple reasons to change (his SRP argument); and adding a type requires editing it (his OCP argument). He says the deeper risk is repetition: `determinePoints`, `applyCoupon`, or `getAgeRestriction` may grow the same switch. His proposed boundary is an abstract factory that contains the switch, creates the appropriate polymorphic type, and hides that decision behind an interface. His personal rule allows a switch when it appears once in a concrete module such as `main`, creates polymorphic objects, and is hidden from the rest of the system. In footnote 4, he includes long `if/else` chains in the same concern. Treat that as a design option for repeated variation, not a ban on clear Go switches. The [SOLID note](/en/notes/fundamentals/solid/) explains SRP and OCP separately; in Go, keep policy in a service/use case or dedicated behavior type rather than adding business logic to a model.

### Context: which boundary does a function belong to?

Modularity was not obvious from the start. The book traces it from sequences of code that Grace Hopper wrote in notebooks while programming the Harvard Mark I in the late 1940s, through reusable subroutines, callable subroutines, and finally functions. In the 1960s, modular programming encouraged programs to be decomposed into modules; Dahl and Nygaard advanced the idea through object-oriented programming, and David Parnas later emphasized information hiding. A footnote clarifies that Alan Kay coined “object-oriented” a few years after Dahl and Nygaard’s work.

A *context* is a cooperating group of functions and data structures with an external interface and an internal implementation. Callers rely on the interface; the implementation can change without forcing every caller to change. A useful boundary tends to keep higher-level concepts, which change less often, in the interface and lower-level details, which change more often, in the implementation. The book contrasts `public` methods and `private` data in Java, `.h`/`.c` files in C, and languages that rely on filenames, directories, or comments to express the boundary.

In Go, a package is usually the main boundary: names beginning with an uppercase letter are exported for other packages, while lowercase names are available only inside the package. Go has no `public` or `private` keyword; the initial capitalization determines whether an identifier declared at package level, a field, or a method is exported. So use packages, services, and use cases as places for contracts and helpers instead of translating a Java class model directly into Go. In this system, entities/models/DTOs hold data only; business flows and state transitions belong in the service/usecase/handler layer. The [Go specification on exported identifiers](https://go.dev/ref/spec#Exported_identifiers) defines the visibility boundary; [Effective Go on names](https://go.dev/doc/effective_go#names) explains how a package qualifier supplies context.

### Nameable: describe the responsibility without exposing the formula

A function name must balance two goals: describe behavior in context and remain convenient to call. The book recommends a verb, verb phrase, or implicit verb such as `Math.sign(x)`. A name should be a little more abstract than the implementation. `addAtoBandDivideBy2` recites the calculation; `average` names what the result means without locking in how it is computed. If `average` later accepts a variable-length list, the name still fits.

The right amount of detail also depends on where a function lives. `addSalesReceipt` can fit a `CommissionedEmployee` context, where simply calling it `add` would be vague. Martin recalls Ward Cunningham’s principle that clean routines tend to do what readers expect; clear names help readers make that prediction. A long descriptive name is often more useful than an enigmatic name or a long comment explaining it. Try several names at the call site: modern IDEs make renaming inexpensive, and finding the right name can reveal that a module should be reorganized.

Convenience also depends on call frequency. A function used in many places benefits from a short, memorable name; a one-off helper can use a longer name to explain its decision. The book summarizes this with a heuristic: names tend to be shorter and more general in a wider scope, and longer and more specific in a narrower one. This balances competing needs; it is not a naming formula. Multiword names should also follow the language’s convention so they remain readable; in Go, do not copy Java’s capitalization style mechanically. In Go, `json.NewDecoder` already gets context from the `json` package; avoid repeating that context, but do not shorten a name until callers can no longer infer its behavior.

### Insulated: make coupling visible and keep state behind a boundary

Each input and output connects a function to its caller; more independent values mean more things both sides must understand. Martin prefers keeping a function to three arguments where feasible, but that is the author’s judgment, not a Go limit; Chapter 8 discusses signatures in more detail. With more than three values, consider whether they form one data concept, belong to another context, or indicate that the function has too much responsibility. Do not bundle unrelated values into a struct just to lower the count. A function with no explicit arguments is not necessarily dependency-free: `service.Coin()` still relies on its receiver’s state and dependencies.

The book’s turnstile example shows how a prepared state-machine context can let the caller send only events:

| State before | Event | State after | Action |
| --- | --- | --- | --- |
| `Locked` | `Coin` | `Unlocked` | Turn the alarm off; unlock the gate |
| `Locked` | `Pass` | `Locked` | Turn the alarm on |
| `Unlocked` | `Coin` | `Unlocked` | Show a thank-you message |
| `Unlocked` | `Pass` | `Locked` | Lock the gate |

The book separates three responsibilities: `TurnstileEvents` is the interface the outside system calls to send `Coin` or `Pass`; `TurnstileFSM` keeps the current state and transition logic inside; and `TurnstileActions` describes effects such as sounding the alarm, locking, or unlocking the gate. Footnote 9 suggests that `thankyou` might light a small sign or speak through a speaker. The action implementation can vary with the hardware without making callers understand the state machine. This is a Java illustration of isolation, not a class structure to copy wholesale into Go.

In Go, a service/use case can own the state machine, expose clear event operations to callers, and receive a small dependency for external actions. That keeps transition rules near the coordinating behavior and places device or system interaction behind an appropriate boundary. Argument count is only one signal: if a signature is difficult to read, ask whether the values share a meaning or whether the responsibility belongs in another context. The [Go function-contract note](/en/notes/go/functions/) covers arguments, results, option structs, and side effects in more detail; the turnstile example here illustrates the boundary around the logic.

### Homogeneous: keep each line at one level of meaning

The book uses `orientation(a, b, c)` as an example: the name states a general geometric question, the cross-product calculation is one level below it, and the branch that classifies the sign is lower-level detail. Extracting that sign decision into `sign` makes each function tell a clearer level of the story. On the next page, the author makes the example more communicative with a `Chirality` result containing `left`, `right`, and `none`, plus named `crossProduct` and `chirality` steps; callers no longer need to remember what `-1`, `0`, or `+1` means. The split nearly doubles the lines and costs a few cycles in the book’s example, but the author favors maintainability unless there is a concrete performance need. That is the source’s trade-off, not a measurement for every Go program. We do not need to learn the geometry to see the structural point: a helper is useful when it names a distinct decision; if it only hides a few already-clear lines without adding a concept, it makes the reading path longer. This is the book’s abstraction example, not a lesson on computational-geometry algorithms.

## A comment is good only when it adds trustworthy information

A comment is not code translated into English or Vietnamese. `// increment count` above `count++` repeats what the statement already says. It adds text without helping the reader predict behavior, understand a decision, or use an API correctly.

A comment helps when the code cannot show an important fact on its own: why a branch must exist, which protocol imposes a limit, which order must be preserved, or what a caller needs to know before using an API. Keep the comment near what it explains. If the code changes but the comment does not, it may become a source of false information.

Clean Code describes comments as compensation for what code has failed to express. Treat that as a prompt to improve a name or structure first, not as a ban on comments. Sometimes a language cannot express an intent compactly, an API name is already a contract that cannot be changed safely, or a reader needs a constraint that the code cannot show.

Useful comments also need to be easy to notice. The book points out that IDEs often mute comments or collapse the first comment in a file because it is commonly a license block that adds little to understanding the module. The author chooses a vivid red so he will read each comment and edit or remove it immediately if it no longer helps. The lesson for a Go team is not that everyone must change their editor theme; it is that important comments should not disappear among repetitive lines. Keep them near the code they explain, make them concrete, and revisit them when that code changes.

Appendix APP19 shows why this sentence should not become a comment ban. Ousterhout worries that the chapter’s rhetoric can discourage junior developers; Martin emphasizes that he objects to gratuitous comments, not to comments that state rationale or constraints the code cannot readily express. They agree that incorrect comments can mislead but report different experiences with the cost of missing and inaccurate comments. Their time estimates are personal accounts, not measured data. A practical Go balance is to let code and names express exact behavior, while comments add rationale, invariants, or caller contracts; review them along with the code. [The refactoring and safe-change note](/en/notes/go/refactoring-behavior-and-change-safety/) preserves both sides of the debate in full.

In APP19’s closing remarks (PDF pp.645–646), Ousterhout further argues that interface comments can complete a contract that a signature does not express, while implementation comments preserve rationale and knowledge that readers would otherwise have to reconstruct. He uses strong language to predict confusion and bugs when comments are missing; that is his position in the debate, not an independently verified result. Martin says he considered the arguments and incorporated several ideas, along with the entire exchange, into the second edition, but disagrees with Ousterhout’s conclusion. In Go, document what callers need to use an API correctly and why code cannot make an important constraint obvious; then keep the comment near the code and revise it when the contract or implementation changes.

Write for the person who will read the code, not only for the author who already knows how it works. A note that makes sense only after tracing the whole implementation does not give a new maintainer the missing context. State the reason or condition, place the comment beside the relevant code, and make it easy to notice during a normal read. When code moves or fields are inserted between a comment and its subject, the old note can become detached; recheck both its wording and position during a refactor.

A good comment can explain the reason for a choice, warn about a consequence of misuse, highlight an unusual constraint, or preserve required legal information. For example, if trimming a string looks trivial but omitting it would make a parser mistake the input for another item, a comment can name that consequence; it does not need to narrate the call to `TrimSpace`. On p.122, `.trim()` removes leading spaces so an item is not mistaken for a new list; the comment emphasizes a step that must not be removed just because the call looks ordinary. Public API documentation is especially useful to callers, but it can still be wrong, remote from where it is needed, or overstate a contract; a generated documentation page does not make its comments trustworthy by itself. Keep a copyright notice when the license or project policy requires it; if a reference to the standard license is enough, do not paste a block of legal terms into every file.

An informative comment can also help when a name is constrained by a contract or convention. The book uses a Singleton accessor ending in `Instance`; a comment beside `responderInstance` says it returns the Responder under test because changing the name could break the pattern’s canonical form. This is a Java example, not a reason for Go to adopt Singleton or mechanically copy its names. In Go, use this approach only when an interface, compatibility promise, or real convention fixes the name; otherwise prefer a name that states the result.

Comments in error-handling branches can turn into the author’s reassurance. The book’s example says that missing a configuration file loads defaults, but the empty `catch` does not show who loads them or when. Trace the code before trusting the explanation. If a missing file should trigger a fallback, represent that branch and call the default-loading action in code; a comment can explain why absence is normal, but it cannot replace the action.

When a low-level condition hides a business decision, consider naming the decision instead of annotating each comparison. For example, a bit-flag and age check could become `isEligibleForFullBenefits(employee)` if that name accurately describes the rule and the function lives where the rule belongs. A comment still helps when a contract cannot be changed or a special assumption needs explanation. In the book’s race-test example, a comment explains the intent to create contention among many workers; the margin note warns that starting many threads does not guarantee they will actually race. The comment explains the intention, but it does not prove that the test created the condition it claims to check.

Distinguish API documentation from implementation comments. Go doc comments for packages, types, functions, and exported names should begin with the name being described, use complete sentences, and explain what a caller needs to know: what a function does or returns, which special cases apply, whether the zero value is usable, or whether a type is safe for concurrent use. A package comment starts with `Package` and the package name. API documentation describes the contract; the current algorithm belongs in code or in a comment near the detail it explains.

For example, AddSongToLibrary(title, authors, durationSeconds) is not a complete contract if callers must still guess the author-name format, whether ordering matters, how duplicate titles are handled, or whether the call mutates state. Public API documentation should state those details when they affect use; if the package already defines storage or a shared policy elsewhere, point to that documentation instead of repeating it. This is the practical point in the APP19 debate: a signature shows the shape of a call but may not explain how to use it safely.

An API may also have a precondition or side effect that its signature does not reveal. In the APP19 example, callers need to know that the check may mutate a list and is valid only when candidates increase monotonically; if a Go helper retains a constraint like this, record it in the contract where callers look. Also consider whether the mutation or call order can be made explicit instead. Writing a precondition in a comment does not turn a hard-to-use API into a good design.

APP19 shows that a comment can capture the intended role yet still use an inaccurate word: the loop checks current multiples of a prime; it does not directly divide the candidate by that prime. When reviewing Go comments, compare each noun and condition with the code. If the goal is to describe the abstraction, choose wording that remains accurate about the concrete behavior.

To see whether a comment actually helps, ask someone unfamiliar with the code to explain what they understood, then ask which words forced them to guess. Revise from that feedback and have another person review it; do not assume an unclear comment is the reader’s fault.

On pp.635–636, Ousterhout identifies another boundary: “predicting the next composite number and skipping over it” can remain cryptic even when the author understands the code; the joke “prime the pump” does not explain an invariant either. He wants a comment to help readers understand why a prime’s square is used, and defends labeled `continue` as a clear exit from nested loops. This is his reading of the example, not a Go rule. In Go, state the invariant or rationale that names and code do not yet show, then ask someone else to read it. Tests and comments serve different purposes: tests execute selected cases; comments record reasoning or state that is hard to infer. See [the TDD note](/en/notes/go/tdd-small-cycles-and-service-design/) for the debate about tests as documentation.

For example, `ComputePath` may need to say which cost it minimizes, what happens when no path exists, or whether it modifies its input. A comment that only says `// ComputePath computes a path.` mostly repeats the function name. For an old name kept for compatibility, a `Deprecated:` comment can tell callers which API to use instead.

A comment does not become useful just because a tool renders it in documentation. Go’s documentation convention calls for doc comments on exported names, but that does not mean every local variable or private helper needs prose. For a public API, explain the contract callers need; do not turn a field or function name into a sentence and repeat that sentence in its comment.

### Put package and declaration documentation where Go finds it

Go recognizes a documentation comment when it appears immediately before a top-level package, `const`, `func`, `type`, or `var` declaration, with no blank line in between. Every exported name should have a doc comment because callers encounter it in source, through `go doc`, or on a package documentation page. It commonly starts with the name being described and tells callers what they need to know, rather than narrating obvious syntax. For example, documentation for `Open` should state which resource it opens, which errors it returns, or who closes the result when that is part of the contract.

A package comment commonly starts with `Package catalog ...`, so its opening sentence summarizes what the package provides. A package with several source files needs only one package comment; it can appear before the `package` clause in any Go file. A dedicated `doc.go` is a convention that makes documentation easier to find, not a compiler or `go doc` requirement. Figure 2.11 in the book shows a standard-library package description on its documentation page: source comments become information for package users, so the first sentence should be concise and accurate about the package’s role.

Exported `const`, `var`, and fields need explanation when their purpose is not clear from the name or type; a nearby comment can clarify what a value represents. For an older API, a paragraph beginning with `Deprecated:` can explain why it should no longer be used and recommend a replacement. Do not put a blank line between a comment and the declaration it describes: Go treats the separated comment as standalone text, not as documentation for the following name.

Comments also need to be accurate about certainty. In the book’s example, a comment says the regular expression targets `kk:mm:ss EEE, MMM dd, yyyy`, but its `\d*` and `\w*` groups allow empty fields, so the expression also accepts a string such as `":: , , "`. The comment still communicates the intended format; the expression is broader than that description, so the fix is to tighten the expression rather than discard useful context. Likewise, do not claim that a regex validates timestamps if it only approximates the format. The book’s Java `waitForClose(timeout)` checks state, waits once, and checks again; a comment that implies it will keep waiting until the state changes overstates its behavior. In the book’s comparison example, one comment reverses the result shown by its assertion; the mismatch becomes visible only when a reader traces the assertions. Check both the explanation and the condition beside it. A vague or outdated comment is more dangerous than no comment because it makes readers trust a false contract.

The example at the end of p.121, explained on p.122, uses Java’s `SimpleDateFormat` to illustrate a thread-safety warning. That is a Java-specific detail; in Go, check the concurrency contract of the actual Go type and library instead of copying a guarantee or limitation across languages. A Go doc comment can state a guarantee the API really provides, but verify it first.

Before adding a comment to explain a hard-to-follow function, try naming the decision or extracting a meaningful step. Still, do not use “the code should explain itself” as a reason to omit public documentation, an obscure business rule, or the rationale for an unusual choice.

The examples that follow are signals to inspect, not an absolute list of forbidden comments. The question is still whether a comment adds accurate information in the right place or forces the reader to guess.

## Recognize noisy comments by the guesses they force on readers

A noisy comment may repeat the name of a field, getter, or constructor without adding meaning. The book gives examples such as `Default constructor`, `The day of the month` beside `dayOfMonth`, and “Returns the day of the month” followed by an `@return` line that repeats the same sentence. Likewise, Tomcat Javadocs restate names such as `backgroundProcessorDelay`; switching between `component` and `container` without explaining a difference adds questions as well as clutter. Enough of these comments teach readers to skip comment-heavy areas; a useful comment among them can then be missed as well. Worse, code changes while the sentence stays put, making an explanation look trustworthy after it has become false. Read the comment beside its statement and ask: if it disappeared, would the reader lose information about behavior, rationale, a constraint, or a contract? If not, removing it usually makes the code easier to read.

The book also examines a rule that requires Javadocs for every function: its `addCD` example only repeats each parameter’s name and unit, so the generated HTML is almost unchanged when the comments are removed. For Go, this is not a reason to omit useful documentation for a public API. Follow Go’s documentation convention for exported names and explain what callers need to know; do not turn that convention into a sentence that repeats names, types, or parameters already visible in the declaration. The Go compiler does not require doc comments, and comments for every local variable or private helper usually add noise.

A complaint such as “give me a break” does not tell the reader what the system should do. In the book’s example, frustration appears around nested error handling; the author suggests extracting the reporting-and-closing work into its own function so the main flow is less tangled. By contrast, the comment in the `SocketException` branch—“normal. someone stopped the request.”—explains why one specific error is expected: the request was stopped. The lesson is not to delete every comment in an error branch; keep useful rationale, while other errors still need to be returned, recorded, or handled according to the contract. In Go, ignore cancellation only when the control flow confirms that it is an accepted case; removing a complaint must not turn into silently swallowing an error.

Copied comments deserve the same scrutiny as copied code. A line such as `// The version.` beside a `licenceName` field neither explains the field nor may even refer to it; it can signal a copy-paste mistake. Confirm what the field means before polishing the sentence. When the name is already clear, remove the repetition; when it is ambiguous, improve the name or add useful information instead of keeping a different label.

## Treat a TODO as an unresolved decision

In the book’s first edition, the author favored TODO comments as reminders in code. In this edition, he has changed his mind and says he does not check TODOs into committed changes. His concern is that TODO can turn into “don’t do”: unfinished work remains in the source without anyone responsible for it. He suggests completing the work, removing the reason it is needed, or moving it to a task list.

That is the author’s experience and convention, not Go syntax that forbids TODO. In a team, a TODO can still help when it states what remains, why it remains, who or which process will handle it, and when it should be revisited. If it is actual work, link it to an issue or backlog using the repository’s convention; do not let an indefinite source comment replace work tracking. Before deleting a TODO, verify that it is obsolete or has moved to the right tracking system.

Go doc comments also have a form for notes such as `TODO(user): work to do`, which some tools can recognize and collect. A tool finding a TODO only makes it visible; it does not assign an owner, set a deadline, or create a path to resolution. The team still needs a convention for reviewing and completing these notes.

## Let names and structure explain the operation

When a comment must explain a long condition, try naming the intermediate data or decision. For example, instead of annotating whether a global module list depends on the current subsystem, retrieve the dependency list, name the current subsystem, and write the condition with those names. Readers can see what the condition asks at the point where it is used.

Extract a variable only when it adds context; use a function when the decision has its own meaning, is reused, or needs a clear point of inspection. Do not create a one-line helper for every expression, and do not rename a condition as a function only to hide the rule somewhere hard to find. The goal is to put the explanation where readers can follow the behavior with the least effort.

Banners such as `// --- Actions ---` can sometimes divide a long file into groups the team actually uses for navigation. But a row of slashes or dashes does not create structure by itself. If banners are everywhere, they blend into the background and readers skip them. First consider grouping functions by responsibility, choosing clearer names, or splitting a file or package when the boundary carries meaning. Keep a banner only when its concrete navigation benefit is greater than the noise it adds.

## Keep history where it can be tracked

Comments such as “Added by …”, author names, pull request numbers, and ticket IDs can become stale when code moves or ownership changes. Git already records who changed a line and when; the issue tracker records work status. Use those sources instead of a handwritten change log in the file. This is not a reason to remove copyright notices or attribution required by a license or project policy.

Commented-out code is also an ambiguous history record: readers cannot tell whether it is still important, waiting for a change, or simply forgotten. Remove code that does not run and use Git to recover it when needed. Temporarily commenting code while debugging can be useful, but do not include that version in a committed change. If you find commented-out code, check its history and current behavior before deleting it; do not keep it only out of fear of losing a copy.

## Put information in the right place and at the right depth

Handwritten HTML or markup inside a source comment makes the content harder to read exactly where authors need to read it. If a documentation tool needs formatted output, use the doc-comment syntax supported by the ecosystem and let the tool format the result. Go doc comments have lightweight syntax for paragraphs, headings, lists, links, and code blocks; there is no need to paste an escaped HTML page into source. The Go documentation describes the supported syntax in detail.

A local comment should explain what the nearby code owns. For example, a setter that only assigns `fitnessePort` does not control the default port chosen by system configuration; saying “defaults to 8082” there may send readers to the wrong place when they need to change it. Put the default beside the configuration that actually chooses it, and mention it in the API only if callers need that contract. If the function does not control a fact, do not write as if it guarantees it.

Do not copy a whole standard or a long history into a comment just because a function uses it. In the book’s example, a Base64 test depends on RFC 2045 §6.8; the section number helps readers find the standard, while copying a long explanation of bit groups, bytes, and the alphabet does not help them understand this particular test. Cite the source and explain the part that affects the code; otherwise, leave the full material in a reference document. The longer the comment, the harder it is for readers to see which part explains this code and which part is merely background.

The link between a comment and its code should be visible. The book’s example says space is needed for pixels, filter bytes, and 200 bytes of header, then allocates `((width + 1) * height * 3) + 200`; readers cannot tell which part `+1`, `*3`, or `+200` represents, and must even guess whether “filter” means “filler.” Split the expression into named constants or steps when the names accurately explain the relationship; if a decision still cannot be inferred, state it beside the relevant line. A comment that needs another comment to explain it often signals that the original connection is unclear.

At the end of this block, the book begins discussing function headers: a short function that does one thing and has a clear name and signature often does not need a description that repeats them. This advice concerns implementation comments; it does not remove API documentation. In Go, exported names still need doc comments that tell callers about behavior, results, special cases, or important limits. The example below follows the source’s illustration from physical PDF p.138 through the chapter’s conclusion.

## Example: a module can have many comments and still be hard to read

Clean Code uses a prime-number generator to show that “a lot of documentation” does not automatically mean “easy to understand.” The first version opens with a biography of Eratosthenes and author/version details, then comments nearly every step: declarations, initialization, counting, and copying the result. Some sentences merely repeat the statement; another even gets the contract wrong: the code returns an empty array for invalid input, but the comment says it returns a `null` array. A comment like that is not just decoration; it can make a caller believe the wrong thing about the result. Lengthy documentation for a private helper in a small team can also add formality without information, especially when the team does not generate separate API docs. But “private” is not a ban on explanation: a hard-to-follow helper may still need a comment about its algorithm or assumptions.

The refactoring groups the work into named steps: initialize the candidate set, cross out multiples, determine the iteration limit, and collect the unmarked numbers. Good names do not prove that an algorithm is correct, but they give readers a map before they open the details of each step. In Go, the same idea can be expressed with private functions named for their responsibilities; there is no need to copy the Java class or its use of static methods.

The book still keeps two explanations. The opening sketches the sieve so readers have a way into the algorithm, even though it partly overlaps with the main function; the author finds that summary useful as orientation. The other comment explains why it is enough to test factors through the square root: every composite number up to the limit has a prime factor no greater than its square root. The name `determineIterationLimit` says that the function returns a limit; it does not explain why that limit is correct. This is a reason worth preserving because it connects an algorithmic decision to correctness.

The example gives us a practical way to choose comments: remove sentences that merely repeat a statement, correct or delete false ones, use names and functions to organize the flow, and keep explanations that help another person understand the algorithm or the reason for a constraint that a name cannot show. For an exported Go API, caller-facing documentation remains a separate responsibility.

The chapter’s conclusion avoids both extremes: a comment is not automatically good just because it explains something, but code cannot always express the writer’s intent and decisions. When natural language fills in what the code cannot say, its benefit must justify the risks of ambiguity, drift, and error. Write only what is needed, then check it alongside the code whenever behavior changes.

## Formatting is the team’s shared map

When someone opens a file, they need to see quickly where one idea ends, which parts are related, and where to read next. Clean Code treats formatting as workplace communication: code may change in the next release, while the reading habits and presentation patterns a team establishes will influence later changes. Formatting matters enough for a team to agree on and apply consistently, but it should not become a rigid ritual for its own sake. The author also stresses that simple rules applied by an automated tool let people spend attention on the code rather than arguing about whitespace.

In Go, `gofmt` standardizes mechanical presentation such as indentation and spacing. Let it handle that work. `gofmt` cannot decide whether two statements express one idea, how many steps a function should contain, or whether a comment misleads the reader. Those decisions still need judgment from the author and team.

### File size is an observation, not a quota

On page 146, the book compares seven Java projects: JUnit, FitNesse, TestNG, Time and Money, JDepend, Ant, and Tomcat. The chart uses a logarithmic scale for lines per file; thin lines show each project’s minimum and maximum, while the box describes roughly one-third of the files around the mean. Its footnote cautions that file lengths are not normally distributed, so using standard deviation this way is only an aid to intuition, not precise statistics. At the chapter’s opening, the author also says the analysis was conducted nearly two decades earlier and that the sampled projects were then in their third, approaching fourth, decade. He considered adding measurements from other languages but decided they might change the numbers slightly without changing the main message. Read the chart as limited historical evidence, not a measurement of current Go projects.

At the time, FitNesse had about 50,000 lines of code; its average file was about 65 lines, roughly one-third of its files ranged from 40 to over 100 lines, its smallest file had about 6 lines, and its largest about 400. JUnit, FitNesse, and Time and Money had no files over 500 lines, and most were below 200; Ant and Tomcat had some files several thousand lines long, with close to half exceeding 200. These are samples from specific projects and a specific period, not Go data or a standard for every repository.

From those observations, the author argues that a substantial system can be made of files typically around 200 lines, with about 500 as a desirable upper bound; he explicitly says this is not a hard-and-fast rule. Small files are usually easier to understand and maintain because the scope a reader must hold is narrower. But splitting one file into many pieces without meaningful boundaries can make the reader visit more places. Use the figures as a prompt to review file organization, not as a quota.

### Blank lines separate ideas; proximity preserves relationships

Code is usually read from top to bottom. Each line is an expression or clause; several nearby lines may form one complete thought. A blank line between thoughts helps the eye see a transition, much like a paragraph break in prose. In the `BoldWidget` example, the book separates the package, imports, and functions; removing those gaps makes the same code harder to scan and its groups less visible.

A blank line helps only when it marks a meaningful boundary. In the other direction, closely related lines should stay close. The `ReporterConfig` example has two instance variables separated by comments that merely repeat their names and roles; removing the comments lets the reader see immediately that both fields belong to one configuration. A redundant comment between declarations adds words and makes the fields appear less related than they are.

Keep both signals in mind: whitespace suggests “a new idea begins here,” while density suggests “these lines belong to the same work.” Do not remove all spacing to make a file shorter, and do not insert comments or blank lines between details that should be understood together.

### Keep related concepts within the reader’s reach

When understanding one function requires scrolling among functions, files, or inheritance layers, the reader spends attention locating code instead of following its behavior. The book recommends keeping related concepts vertically close; distance should reflect how much one concept depends on another for its meaning. Move concepts to separate files only for a good reason. The book’s example about `protected` state and inheritance belongs to Java/C++; Go has no class inheritance or `protected` fields, but the underlying navigation problem still appears when behavior and state are scattered across packages or helpers that require many jumps.

Declare local variables as close as practical to their use. A loop counter usually belongs in the `for` header, where its scope and lifetime are visible. Only in a long function is there a reason to declare a variable at the top of a block or just before the loop that uses it. Avoid moving every declaration to the top of a function by habit if that makes readers hold unrelated variables in mind too early.

An object’s fields are often read by many methods, so the book recommends keeping them in one well-known place, usually at the top or bottom of a class, rather than hiding them among methods as in the `TestSuite` example. C++ once used the “scissors rule” to put fields at the bottom; Java and C# commonly put private fields at the top. The author recognizes the logic behind the bottom placement but argues that a consistent, widely understood convention is often easier for a team than moving fields to satisfy an abstract argument. This is a debate about classes in those languages, not Go syntax.

In Go, fields are already declared together in a `struct`, rather than being interleaved with methods as in the Java example. Keep related state in that easy-to-find declaration and use a consistent package convention; do not scatter data into globals or extra helpers just to imitate the class layout in the book.

### From caller to callee

When one function calls another, the book suggests placing them close together and, when practical, putting the caller before the callee. Readers see a step in the flow and can find its implementation shortly below; helpers ordered by the sequence of calls make a module read more like a narrative. This is a file-layout convention, not a condition for Go to compile. If that order hides a conceptual group or conflicts with a package convention, choose the arrangement the team reads naturally.

For example, `makeResponse` chooses the default page name `FrontPage` and passes it to `getPageNameOrDefault`. Keeping the constant where its meaning is known gives readers the context; hiding it inside a low-level helper can make an expected default look like an incidental implementation detail. A constant is most useful when it lives at the level of the decision it represents.

The book calls pieces that belong near one another **conceptually affine**. That relationship can come from a direct call, shared data, or similar work. Its `assertTrue` and `assertFalse` functions are grouped because their names and responsibilities form one family, even though calling one another is only part of the reason. When ordering code, consider the relationships a reader needs to understand, not only the call graph.

**Check your understanding:** A handler calls `loadPage`, `renderPage`, and `writeResponse` in sequence. If the helpers are short and belong to the same package, which layout usually makes the flow easier to follow? Put `handleRequest` first, then place the helpers nearby in call order. If the package has a different established convention or the helpers form a clearer group of their own, keep that convention consistent; source order is not a language rule.

### Line width depends on context

The chart is introduced on physical PDF page 155 and displayed on page 156; it also samples the seven Java projects. Its horizontal axis is line width and its vertical axis is the percentage of lines, on a logarithmic scale. The author observes a high concentration around 45 characters; each width from 20 to 60 accounts for about 1% of all lines, roughly 40% combined, while another 30% or so are shorter than 10 characters. Because the scale is logarithmic, the visually gradual drop above 80 characters actually represents a substantial fall in frequency. This is a distribution in a historical sample, not a Go rule.

The author calls the 80-character Hollerith limit arbitrary, accepts lines edging out to 100 or 120, and considers going much beyond that careless. He does not want readers to scroll horizontally and places a soft guide at column 120 in his own IDE. That is his personal limit for the displays he uses; Go has no fixed line-length limit. If a line is hard to read, try naming an expression or changing the structure. If it remains one clear expression, do not wrap it only to satisfy a column count.

### Horizontal whitespace shows what belongs together

Whitespace between elements can make them appear more closely related or more separate. In the `measureLine` example, spaces around assignment distinguish the left and right sides; the function name stays next to `(` because both make one call; a comma and following space help show that arguments are separate values. These are visual cues to structure, not additional program data.

Whitespace can also suggest precedence. In the quadratic formula, multiplication happens before addition or subtraction, so the book uses tight grouping for factors and gaps to separate terms. But do not rely on unusual spacing to replace knowledge of syntax: a language formatter may apply its own convention. In Go, let `gofmt` maintain standard presentation; if `a*b-c` is hard to read, use parentheses or name an intermediate value instead of relying on custom whitespace.

### Do not hand-align columns to hide a long list

The author recalls aligning variable names or assignment values into columns, then abandoning the practice because the eye can follow names or values downward without reading their types or the assignment operators. In the `FitNesseExpediter` example, the long field list prompts him to question the class boundary and suggest splitting it; the issue is structure, not missing spaces. In Go, let `gofmt` format declaration groups according to its conventions and do not add manual padding across statements. If a struct has many fields, check whether they describe one coherent data concept or whether the type is collecting unrelated responsibilities; field count alone does not prove it should be split. Keep domain structs as plain data under this repository’s rules.

### Indentation exposes scope

A file can be read like an outline: the package, type, function, and nested blocks form levels of scope. Indenting each level lets the eye use the left edge to see which scope owns a line, then skip blocks that are irrelevant. On pages 160–161, the book places two functionally identical versions side by side: the unindented version is almost impossible to scan, while the indented one lets a reader spot variables, constructors, methods, and the flow within seconds. The author says the listings are syntactically and semantically equivalent; the difference is the cost of reading. In Go, `gofmt` handles mechanical indentation, while the author still needs to keep block structure readable.

### Do not erase scope just to save lines

The book advises against collapsing short `if`, `while`, or function bodies onto one line merely because they fit. The author says that after trying it, he usually returned to expanded braces and indentation because the scope was easier to see. This is not a ban on every one-line statement: on page 162 he admits that a simple getter such as `getCount` can look better than a pair of dangling braces. Keep a block explicit when that makes its condition and flow visible; when a short expression is genuinely clearer and the language formatter permits it, do not expand it just to meet a line-count quota.

### Team convention matters more than individual taste

Developers may prefer different brace placement, indentation, or naming styles. For a shared project, the book recommends that the team agree on one style and use it consistently. The FitNesse team spent about ten minutes agreeing on brace placement, indentation size, and naming, encoded the choices in its IDE formatter, and followed them; the author says these were not necessarily his personal favorite rules. The benefit is consistency: readers can trust that a formatting cue means the same thing across files.

The “Uncle Bob’s Formatting Rules” section is introduced as the author’s personal rules, illustrated by code so the code itself acts as a style document. The example groups state in one place, arranges the constructor and functions in a predictable order, and uses consistent braces and whitespace. Read it as one author’s way of recording a convention, not as a Go standard that replaces `gofmt` or requires every team to copy the Java method order. In Go, the formatter standardizes mechanical presentation; the team still chooses a consistent way to organize content.

Likewise, a function’s line count does not directly measure cleanliness. An 8-line function can contain three levels of meaning; a 30-line function can present one continuous transformation more clearly than a web of helpers. First look at how a reader follows the flow and finds related details, then decide whether to split or keep it together.

## The same handler, two reading paths

Assume the types `CreateOrderRequest`, `Order`, `OrderStore`, and `Handler` are declared in the package; `Handler` has `orders OrderStore` and `logger *slog.Logger`. The handler below implements the same branches: accept only POST, decode JSON, require `customer_id`, store the order, and write the response. It needs imports for `encoding/json`, `log/slog`, `net/http`, and `strings`.

~~~go
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) {
    if r.Method != http.MethodPost {
        http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
        return
    }

    var input CreateOrderRequest
    if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
        http.Error(w, "invalid request body", http.StatusBadRequest)
        return
    }
    if strings.TrimSpace(input.CustomerID) == "" {
        http.Error(w, "customer_id is required", http.StatusBadRequest)
        return
    }

    order, err := h.orders.Create(r.Context(), input)
    if err != nil {
        http.Error(w, "could not create order", http.StatusInternalServerError)
        return
    }

    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(http.StatusCreated)
    if err := json.NewEncoder(w).Encode(order); err != nil {
        h.logger.Error("write order response", "error", err)
    }
}
~~~

The successful path is interrupted by JSON decoding, trimming a string, and writing JSON. We can name those steps so the outer function reads like a workflow:

~~~go
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) {
    if r.Method != http.MethodPost {
        http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
        return
    }

    input, err := decodeCreateOrder(r)
    if err != nil {
        http.Error(w, "invalid request body", http.StatusBadRequest)
        return
    }
    if err := validateCreateOrder(input); err != nil {
        http.Error(w, "customer_id is required", http.StatusBadRequest)
        return
    }

    order, err := h.orders.Create(r.Context(), input)
    if err != nil {
        http.Error(w, "could not create order", http.StatusInternalServerError)
        return
    }
    h.writeCreatedOrder(w, order)
}

func decodeCreateOrder(r *http.Request) (CreateOrderRequest, error) {
    var input CreateOrderRequest
    err := json.NewDecoder(r.Body).Decode(&input)
    return input, err
}

func validateCreateOrder(input CreateOrderRequest) error {
    if strings.TrimSpace(input.CustomerID) == "" {
        return errors.New("customer_id is required")
    }
    return nil
}

func (h *Handler) writeCreatedOrder(w http.ResponseWriter, order Order) {
    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(http.StatusCreated)
    if err := json.NewEncoder(w).Encode(order); err != nil {
        // Status headers are already committed, so log the write failure.
        h.logger.Error("write order response", "error", err)
    }
}
~~~

The refactored version needs one additional import, `errors`. It preserves the operation order and HTTP results from the first example: a wrong method is still 405, bad JSON or a blank customer ID is still 400, a storage error is still 500, and a created order is still returned with 201 and JSON. A body-write error is still logged after the status has been set; we cannot turn a response already sent into a new 500 error.

`CreateOrder` now shows five decisions at the same level: check the method, read the request, validate it, store it, and return the result. The helpers name each step more specifically. Still, if a helper merely wraps an obvious line and forces the reader to jump to another file, keep that line in place. A helper is worth keeping when its name reveals a useful concept or boundary.

The example deliberately does not add a check for trailing JSON data, change how store errors are mapped, or impose a body-size limit. Those are contract or policy changes; they should not be slipped into a refactor whose purpose is only to make the flow easier to read.

## Do not turn principles into quotas

In the “First Principles” architecture example, the book splits a module into parts to isolate business policy from details likely to change. This can reduce the number of things that need editing or recompilation when a product truly grows. But the new structure also introduces types, files, interfaces, and paths to follow; the book acknowledges the cognitive cost of indirection and a possible small runtime cost.

That example separates reasons to change under SRP, looks for a way to add a catalog item without revising many decisions under OCP, then reverses dependency direction so high-level policy is not tied to low-level detail under DIP. These questions about responsibility and boundaries are explored further in the notes on cohesion and SOLID; here, they show why organization can reduce risk while also asking readers to follow more paths.

Therefore, a small system does not need an abstract factory just because it has a `switch`. Do not extract functions to hit a line-count quota, add an interface to demonstrate architecture, or place a comment on every statement. Start from a change that is actually likely, ask who will read and change the code, and decide whether a new boundary clarifies the path or only moves detail somewhere else.

Check your understanding: in the handler above, should we move the method check into an `isAllowedMethod(r)` helper if it only compares one constant? The answer depends on whether this is a shared rule, whether it names a domain concept, or whether it hides a detail that distracts from the flow. If there is one caller and the new call makes readers open another place to understand a simple comparison, keeping the condition in the handler is usually clearer.

## Check your understanding

A Go function named `loadData` reads from a database, applies access rules, converts the data to a DTO, and writes to a cache. A reader needs to know what `loadData` returns, which errors it can produce, and when the cache is updated.

Choose one change that would make the function easier to understand without changing behavior. Then name one change that might look “clean” but could make the reader jump somewhere else without learning anything new.

**One possible answer:** Rename it according to its observable contract, such as `loadAuthorizedCustomerDTO`, if that phrase accurately describes its responsibility. If the steps really have separate policies or errors, extract helpers in the same package with names such as `loadCustomer`, `authorizeCustomer`, and `mapCustomerDTO`; make clear where the cache is updated. But there is no need to create a helper for every statement or an interface for a single dependency if neither creates a useful seam. Refactoring changes organization only, so the business result and observable errors must remain the same.

## Sources and scope

- Robert C. Martin, *Clean Code, Second Edition* (2025): Ch.1, PDF pp.20–35, on code as communication and reading code; Ch.3, PDF pp.62–95, on first principles and the benefits and costs of structure; Ch.4, pp.96–113, on names; Ch.5, pp.114–143, on comments; Ch.6, pp.144–165, on formatting; Ch.7, pp.166–187, on functions; Ch.11, pp.281–287, on writing modules that respect the reader’s path; selected passages from Appendix APP19, PDF pp.611–621, 625–632, 635, and 645–646, on comment accuracy, API contracts, reader feedback, and interface/implementation comments. W035 retains the full debate and PrimeGenerator rewrites.
- Robert C. Martin, [“Too Clean?”](https://blog.cleancoder.com/uncle-bob/2018/08/13/TooClean.html) (2018), cited in Clean Code 2e Ch.1, p.32, for the idea that code should be livable rather than perfect.
- Teiva Harsanyi, *100 Go Mistakes and How to Avoid Them* (2022): #14–#15, PDF pp.70–73, on variables hiding package or built-in names, import aliases and dot imports; and doc comments for packages, declarations, exported content, and deprecations. Figure 2.11 on p.72 shows a package comment rendered in standard-library documentation.
- [Effective Go: Names and Commentary](https://go.dev/doc/effective_go) — package names, qualifiers, MixedCaps, getters, and comments; checked 2026-11-28.
- [Go Language Specification: Calls](https://go.dev/ref/spec#Calls) and the [Go FAQ: overloading](https://go.dev/doc/faq#overloading) — positional call arguments and why Go does not overload methods by signature; checked 2026-11-28.
- [Go Language Specification: Exported identifiers](https://go.dev/ref/spec#Exported_identifiers) — the current package-visibility rule; checked 2026-11-28.
- [Effective Go: Names](https://go.dev/doc/effective_go#names) — package-qualified names, brevity, and exported names; checked 2026-11-28.
- [Go Doc Comments](https://go.dev/doc/comment) — current doc-comment structure for packages, types, functions, methods, and fields; checked 2026-11-28.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — gofmt, declaration comments, package names, and receiver names; checked 2026-11-28.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — reader-focused clarity, comments that explain rationale, and the absence of a fixed line-length limit; checked 2026-11-28.

Chapter 10, “One Thing,” is in W035’s scope. W035 also retains all of Appendix 19 and its PrimeGenerator rewrites; this note applies only the separately mapped passages on accurate comments, caller contracts, and reader feedback, using five already-read APP19 source tasks shared with W035. W030 therefore does not claim coverage of the full appendix. The HTTP behavior in the example is reasoned from the code but was not run; the note does not claim to have executed tests.
