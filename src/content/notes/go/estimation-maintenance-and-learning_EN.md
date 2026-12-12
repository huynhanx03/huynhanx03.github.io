---
title: "Estimation, Maintenance, and Continuous Improvement"
category: "Go"
tags: ["golang", "estimation", "maintenance", "productivity", "learning"]
description: "Review software after delivery, sustain a workable pace, and communicate honest estimates when important facts are still unknown."
updated: 2026-11-26
translationKey: "go/estimation-maintenance-and-learning"
---

A team needs to add a required field, <code>region_id</code>, to its orders table. The table already contains substantial data; the current Go API creates new orders, but the team is not sure whether a nightly importer also writes directly to the table. Reporting “three days” before finding out who else writes that data may sound precise without helping anyone make a sound decision.

Two kinds of work help here. First, review how the code is shaped, tested, and operated to find what will hinder the next change. Second, express unfinished work through assumptions, time ranges, and concrete investigation. An estimate does not remove uncertainty. It shows where uncertainty remains and what evidence could reduce it.

## 1. Finishing the list does not mean improvement is over

In *Learning Test-Driven Development*, the team finishes the listed features before beginning a retrospective. Yet crossing out every item does not prove the software fits every need. The surrounding environment still changes: new clients appear, data grows, libraries change, deployment procedures evolve, and security requirements are added.

The book’s Money project checklist lists <code>5 USD × 2 = 10 USD</code>, <code>10 EUR × 2 = 20 EUR</code>, <code>4002 KRW ÷ 4 = 1000.5 KRW</code>, <code>5 USD + 10 USD = 15 USD</code>, <code>5 USD + 10 EUR = 17 USD</code>, and <code>1 USD + 1100 KRW = 2200 KRW</code>. The remaining items are removing redundant tests, separating tests from production code, reorganizing tests, selecting exchange rates by currency pair, handling missing rates, improving and making the rate implementation changeable, and continuously integrating the code. This is the book project’s feature list, not a checklist to copy into every service.

To make “the surrounding ecosystem changes” concrete, the author names examples from the book’s publication period: Go 1.17, Node.js 16, Python 3.9/3.10, and newer <code>setup-node</code> and <code>setup-python</code> actions. The chapter also mentions approved COVID-19 vaccines as a broader change to how people live and work. These are historical examples, not current version recommendations.

This does not mean we should keep changing code for its own sake. It means “the work is done” and “we have checked whether our approach still fits” are different questions. A useful review finds a specific change to make: an unhandled failure case, code that is difficult to modify, a slow verification step, or an assumption about the system that no longer holds.

## 2. Review the system from three directions

Chapter 14 of *Learning Test-Driven Development* suggests three directions for inspecting a system after building it:

| View | Main question | Go service example |
| --- | --- | --- |
| **Profile** | How is the code shaped and how do its parts depend on each other? | A method has many branches; one package knows too much about another |
| **Purpose** | Does the code do everything it is meant to do without taking on unrelated work? | Does a state transition belong in a service, or is it scattered across a handler and repository? |
| **Process** | What steps produced the current design, and how did their order matter? | Did we add behavior incrementally and then split packages, or define boundaries first? |

In the chapter’s use, *profile* includes subjective observations such as readability and obviousness as well as measurable signals such as complexity, coupling, and succinctness; other disciplines use *form* for a similar view of shape. Metrics therefore supplement reading the code; they do not replace it.

These views complement one another. Code with few branches may still omit invalid data. A passing test may still hide a dependency that is difficult to replace. And a reasonable design can become tangled when several large changes arrive at the end.

## 3. Count branches to find questions, not to grade quality

**Cyclomatic complexity** estimates the number of independent control-flow paths through a block of code. McCabe published the measure in 1976; he and Arthur Watson later applied it to testing methodology. It models code as a control-flow graph, so it focuses on branching structure rather than line count or syntax differences between languages. A rough calculation is the number of binary decision points plus one; conditions such as if statements and loops are common examples. Code that flows linearly has a baseline value of 1.

McCabe once proposed 10 as a practical upper bound, but the book explicitly presents it as “reasonable, not magical.” A threshold of 10 does not prove that a function below it is easy to understand or that a function above it must be split. A function with important business branches may still be easy to follow when each branch has a clear name and test; a low score can still hide incorrect behavior.

Use the metric to find a place worth reading closely. Which branch expresses a business rule? Is there a state with no test? Could one decision be separated without making the data flow harder to see? Then read the code and tests. The metric points to a question; it does not answer it for us.

## 4. Extracting a function can simplify one part and complicate the whole

Suppose <code>Evaluate</code> has several branches because it converts money, totals the result, and collects failures. In the Go example, extracting error-message construction reduces <code>Evaluate</code>’s score from 5 to 4, but the total for both functions is 6. Chapter 14 uses this example to show that a metric can improve for one function while the total control-flow score increases.

Extraction may still be worthwhile: a name can reveal a concept, a piece of work can be tested independently, or a responsibility can become clearer. But do not extract just to force a number below a threshold. Ask whether the next reader can trace the requirement to its result more easily, and whether the new boundary adds a dependency or hidden state.

## 5. Coupling counts dependencies in two directions

A component with high **afferent coupling** is used by many other components; a change to it may affect many callers. High **efferent coupling** means it depends on many other components; their changes may affect it. Figure 14-1 in the book illustrates the arrows entering and leaving a class. In the chapter’s example, <code>Portfolio</code> depends on <code>Money</code> and <code>Bank</code>, <code>Bank</code> depends on <code>Money</code>, and one test class knows about all three. The author suggests splitting tests into <code>TestMoney</code>, <code>TestPortfolio</code>, and <code>TestBank</code> to reduce what each test group needs to know. This describes the example’s structure; it does not mean every class needs its own test class.

The author offers this formula as a way to discuss instability:

~~~text
instability = efferent / (efferent + afferent)
~~~

If a class is used by one other component and itself depends on two components, the example in the figure gives 2 / (2 + 1) = 2/3. A value of 0 means no outgoing dependencies; in general-purpose code, that ideal is rarely literal because code still relies on language-provided types or components. A value of 1 means outgoing dependencies but no other component depends on this one. Values near the endpoints express those tendencies; neither endpoint alone says whether the design is good.

This is a way to look at topology, not a good-or-bad score. A central component may need to remain stable, but a component that everyone depends on can also become a bottleneck when its contract must change. The result depends on which boundary we count. Before comparing two numbers, agree on the scope and inspect the actual arrows.

## 6. Lines of code are not a fair comparison between languages

Chapter 14 places “Hello World” programs in C# and Go side by side to show that the same behavior can take a different number of lines because syntax, formatting conventions, libraries, and program structure differ. A chapter footnote explains that Go’s opening brace stays on the statement line because of the language’s semicolon-insertion rule, not merely aesthetics; [the Go control-flow note](/en/notes/go/flow/) explains the mechanism. Dividing the number of C# lines by the number of Go lines does not tell us much about the complexity of the requirement.

The author suggests comparing test-code lines with production-code lines in the same language to reduce syntax differences. Even that ratio is an observation, not a target: a long test may protect useful behavior, while a short test may execute code without checking its result. Do not optimize the number of test or production lines as if less were always better.

The book’s examples use <code>gocyclo</code>, <code>go vet</code>, <code>JSHint</code>, and <code>Flake8</code> in their respective ecosystems and publication context. The Go <code>gocyclo</code> output on p.232 reports 5 for <code>Portfolio.Evaluate</code>, 3 for <code>Bank.Convert</code>, 3 for the test helper <code>assertNil</code>, and 2 for <code>assertEqual</code>. The tool includes test functions too; the scores are still signals about branch structure, not quality verdicts. The book runs <code>go vet ./...</code> and gets no warnings; the author describes this tool as finding certain suspicious patterns, such as useless assignments, unreachable code, and common mistakes in Go constructs. It answers that static-analysis question, not cyclomatic complexity; an empty result does not prove that code is simple or correct. The chapter sets the complexity threshold to 1 in its JSHint and Flake8 examples to make the tools list every function above the lowest value; the author says this is not a target, mentions 10 as more typical, and notes Flake8’s default threshold is also 10. Choose a tool for the question you are asking, check its current documentation, and do not turn a diagnostic setting in an example into a universal quality bar.

In the JavaScript section, JSHint with <code>maxcomplexity: 1</code> lists six functions: one with a score of 3, two <code>Portfolio</code> methods with scores of 2, and three tests with scores of 2, 2, and 3. The author reads this distribution as an example of how incremental TDD can avoid concentrating every branch in a few “superman” methods. That is an observation about the book’s code, not a guarantee that TDD always creates a uniform profile. For Python, Flake8 combines several static-analysis tools and uses the <code>mccabe</code> module for cyclomatic complexity; <code>--select=C</code> filters that class of warnings.

The Python output on p.241 reports a score of 5 for <code>Portfolio.evaluate</code>, 3 for <code>Bank.convert</code>, and 2 for a branch in <code>test_money</code>. The first two methods have the highest scores in that program but remain below the heuristic limit of 10 that the author cites. He treats this as support for the claim that TDD yields lower-complexity code; keep it in context as his reading of one sample project, not a causal study or a guarantee for another project.

## 7. A tidy shape does not prove that the code does enough

**Cohesion** describes how strongly the parts of a module serve one purpose. Functional cohesion is high when those parts contribute to one task we can name. By contrast, grouping unrelated functions just because they are “utilities” creates weak cohesion.

In the JavaScript example, the author treats <code>Money</code>, <code>Portfolio</code>, and <code>Bank</code> as three key concepts, each represented by a class with its own purpose. In the Python implementation, he likewise says that each of the three main classes does one thing reasonably well. These are assessments of focus in the examples; they do not establish that the classes cover every required behavior. A focused responsibility does not settle every question about abstractions and which data should cross a boundary.

A module with a focused responsibility can still be incomplete. **Completeness** asks whether the code covers everything its contract requires. In the book’s <code>Money</code> example, **overflow** occurs when a value exceeds what its numeric type can store; adding money values or multiplying one by a number can cause it. **Underflow** occurs when a value is so small, near zero, that the type cannot preserve enough significant digits; dividing money by a large number or using a very small exchange rate can lead to it. The chapter also says that dividing a nonzero value by zero yields infinity, while <code>0 / 0</code> is undefined. These are descriptions in the book’s example; a Go program’s behavior must be specified for its actual numeric type and contract. We may have finished the feature list while important boundaries are still unexplored.

During a review, compare the contract with possible cases: invalid input, boundary values, a dependency that returns no result, a canceled operation, or old data. Choose boundaries based on real consequences; not every function needs every imaginable case.

## 8. Development order can take the design down a different path

A team that starts with money multiplication and division may not need addition in <code>Money</code> yet. If it later totals a portfolio, it may add the amounts inside <code>Portfolio</code>. If adding different currencies had been implemented earlier, the team might have put an addition operation in <code>Money</code> from the beginning.

Both sequences can produce a working program, but they can lead to different responsibility boundaries. The book suggests judging a process by the results it produces; in TDD, pace is an important lever. The process is not a neutral schedule: it affects which concepts appear first, which dependencies become visible, and which abstractions get selected.

The book’s history shows this in Go, JavaScript, and Python. Go’s <code>Money</code> and <code>Portfolio</code> began in one file; once the two abstractions were visible by the end of Chapter 3, the author split them into files in the <code>stocks</code> package and added <code>Bank</code> later. The JavaScript project also began in one file, then separated concerns, moved into modules, and added <code>Bank</code> in later chapters. In Python, the first tests and production code shared one file; by Chapter 7 the project had separate classes for <code>Money</code>, <code>Portfolio</code>, and tests, and <code>Bank</code> arrived in Chapter 11. The author offers another path: tests might be separated from production code as soon as the first test turns green, making dependencies and module exports explicit and potentially improving encapsulation. This is an option to judge by its results, not a required milestone for every project.

The Python <code>Portfolio.evaluate</code> also records the effect of sequencing on one design choice: a lambda was introduced in Chapter 3 and removed in Chapter 10. That is the history of this example, not a reason for every team to wait for a particular chapter or milestone before splitting a file or module.

We cannot know that an alternative path would be better by speculation alone. Describe the problem with the current path, build a small variant with tests protecting the contract, and compare its readability, changeability, and verification. Then decide based on observed impact rather than a preference for a particular shape.

The chapter also explores bringing a lambda expression back into <code>Portfolio.evaluate</code> with <code>map</code>, <code>functools.reduce</code>, and <code>operator.add</code>, applying <code>Bank.convert</code> to each item and adding the results. The difficulty is that the lambda cannot express the conditional path for a missing exchange rate. One alternative is to change <code>Bank.convert</code> to return both the converted <code>Money</code> and error information, then define addition for a <code>(Money, string)</code> pair to accumulate both kinds of result. It is possible, but it changes the signature and adds an abstraction. The author does not claim that a lambda or an explicit loop always wins: code is read more often than written, so we can try both and judge readability; even then, complexity, cohesion, and coupling cannot determine a universally better style.

## 9. A new abstraction may clean up code, but it has a cost

In the book’s example, <code>Portfolio</code> reads the <code>amount</code> field from each converted <code>Money</code> value and adds it itself. An alternative is to give <code>Money</code> an addition operation that accepts only the same currency. Then <code>Portfolio</code> can add <code>Money</code> values without unpacking and rebuilding each object.

The new design encapsulates addition closer to the data, but it also adds a method, tests, and an error rule for mismatched currencies. We might call this a reduction in a leaky abstraction; we might also conclude that <code>Bank</code> still needs to inspect money and the new method has not reduced coupling enough. No cohesion or complexity number can determine the right boundary by itself.

In the JavaScript example, <code>Portfolio</code> accepts a “bank-like” object that only needs a <code>convert</code> method; a fake object that always returns the same result can test accumulation. This is a valid test double for the contract question, but it does not model a bank’s business behavior. At the same time, <code>Portfolio</code> constructs <code>Money</code> internally, making that dependency harder to replace: when a class constructs a concrete dependency itself, its caller has less room to supply a different one. Accepting a dependency through an interface gives the caller a seam to inject an implementation for a test; this is a benefit of interface dependency, not a reason to create an interface for every type.

A **test double** is replacement code for a production method, class, or module so a test can run the system with that substitute dependency. The book’s example creates ten <code>Money</code> values with arbitrary amounts and currencies, then supplies a fake <code>Bank</code> that always returns <code>π Kalganid</code>. Since every <code>convert</code> call returns the same value, the test expects ten times that amount; it checks how <code>Portfolio</code> accumulates results, not currency-conversion business rules. Use real code when it is easier; use a double when it is simpler and still checks the right contract. A double can hide real side effects or introduce side effects absent from production. A method with no state and behavior determined by explicit parameters is usually easier to replace than one that relies on global or surrounding mutable state. [Testing fakes, mocks, and real adapters](/en/notes/go/testing-fakes-mocks-and-real-adapters/).

The chapter uses the **Law of Demeter** as a reminder for modules to “not talk to strangers”: do not let one module probe deeply into objects outside its direct responsibility. The book associates this with looser coupling and higher cohesion. The **principle of least surprise** favors behavior and code that match a user’s expectations; here “users” also include developers maintaining the code and our future selves who will read it months later. The Python example writes <code>if not failures</code> because an empty string is false; it follows a Python idiom and is familiar to Python readers, but does not reduce cyclomatic complexity by itself. Both principles are design heuristics, not absolute prohibitions. For <code>Money</code>, the book compares adding a new addition method with having <code>Portfolio</code> add the <code>amount</code> fields itself; the better choice depends on where the rule belongs and which coupling is actually reduced.

The examples also expose different error contracts for money addition. Go tests adding values in one currency and requires a choice for a mismatch; the book suggests returning <code>nil</code> or panicking, and considers a panic defensible only when callers reach the operation after conversion has guaranteed matching currencies. JavaScript throws when currencies differ; the book’s tests expect <code>Cannot add USD to EUR</code> or <code>Cannot add EUR to USD</code> depending on operand order. Python defines <code>Money.__add__(self, a)</code>: if <code>a</code> is present and has the same currency, it returns a new <code>Money</code> with the two amounts added; if the currency differs or <code>a</code> is <code>None</code>, it returns <code>None</code>. Tests expect 5 USD + 10 USD and the reverse order to produce 15 USD, then check that USD + EUR and USD + None both produce <code>None</code>. These are choices in the book’s examples and exercise, not required behavior for every API or for models in this project.

The Python section then changes <code>Bank.convert</code> to return two values: when a rate exists, it returns <code>(Money, None)</code>; when a rate is missing, it returns <code>(None, missingKey)</code> instead of raising an exception. A test uses 10 EUR to show that a 1.2 rate produces 12 USD and a later 1.3 rate produces 13 USD; the missing EUR-to-Kalganid rate returns the key <code>EUR-&gt;Kalganid</code>. <code>Portfolio.evaluate</code> initializes the total as <code>Money(0, currency)</code>, adds each successful conversion, and joins missing keys with commas. It returns the total if there are no missing keys; otherwise it raises an exception containing the missing-rate list. The error is no longer raised separately by each <code>Bank.convert</code> call; the portfolio evaluation collects the failures. The author says this version is shorter and has lower cyclomatic complexity, then gives <code>flake8 --max-complexity=1 --select=C</code> to inspect the example; this low threshold lists the functions in the book and is not a target for quality.

The Go contract sketched in the book has <code>Money.Add</code> accept one other <code>*Money</code> and return a <code>*Money</code>; it adds only matching currencies. The JavaScript tests spell out both sides of the contract: adding 5 and 10 in the same currency returns 15 in either order; adding EUR to USD or USD to EUR reports the corresponding error. With addition available, <code>Portfolio.evaluate</code> can start with <code>Money(0, currency)</code>, add each converted <code>Money</code>, and return the total object instead of unpacking it into a number and rebuilding it. The book leaves the <code>Money.add</code> implementation as an exercise and points curious readers to the repository for one solution.

Two JavaScript footnotes also help explain the test double: its <code>convert</code> function declares no parameters because it ignores all input, while JavaScript still permits calls with a different number of arguments than declared. The next footnote says methods that depend on global state are hard to replace with test doubles; hidden state therefore makes verification more difficult. The parameter-count detail is JavaScript-specific, while the design concern applies more broadly; neither describes Go’s language semantics.

## 10. TDD is a way to discover design and get feedback, not a test-writing contest

Chapter 14 applies the profile-purpose-process views to the Go, JavaScript, and Python code developed in the book. The author notes articles and talks declaring TDD obsolete, then states his view that reports of its death are premature and exaggerated. This is not a call to perform TDD as a ritual. Its goal, as he describes it, is to design simpler code and increase confidence; unit tests are a means to that end, not the finished product. If we could create perfect production code without TDD, he says we should; since we do not know how to guarantee that, he treats TDD as a traversable path toward simple, robust, high-quality code.

Keep tests in CI while production code continues to evolve. Tests are like scaffolding used to construct a building, but software in active use keeps changing, so that scaffolding must remain and be maintained. Tests do not only help build the code initially; they also help reveal broken behavior during a refactor or feature change. That does not mean every line needs its own test. As Kent Beck’s answer quoted in the chapter explains, write only enough tests to reach the confidence needed. He says he rarely makes some kinds of mistakes, such as passing constructor arguments in the wrong order, so he generally does not write tests specifically for them; he is more careful about mistakes in test assertions and code with complicated conditionals. When working with a team, he adjusts to the mistakes the team tends to make collectively. He also acknowledges that his confidence may be higher than industry norms and could reflect hubris. This is one person’s strategy, not a universal formula.

The chapter says that a complete universal theory for choosing every test to write or omit is still lacking, and therefore favors empirical and theoretical evidence plus continued experimentation. Looking back after more than a decade since Beck’s statement, the author speculates that a theory approaching universality might take another seven or eight years, while explicitly admitting he cannot know whether that will happen. Treat this as a dated speculation, not a current forecast. A footnote points readers to the test pyramid for further discussion of test layers; it is a discussion model, not a required shape for every system.

The book’s closing section separates the end of its own TDD walkthrough from the end of learning. The author suggests checking the accompanying repository for updates and topics the book did not cover in depth, and talking with other readers about alternate solutions and extensions. The book ends here; building a lasting TDD habit in day-to-day work is only beginning.

## 11. Coverage says where tests executed; it does not say what they proved

Chapter 32’s fifth pledge echoes Robert Baden-Powell’s message to leave what we create better and never degrade it. The “Boy Scout Rule” follows from that idea: each time we check code out, leave it a little cleaner. The author calls increasing test coverage one possible random act of kindness we can make along the way.

Coverage reports which lines or branches executed; it does not say which result a test asserted. A test can execute code without checking its return value or resulting state. The chapter gives a deliberately provocative example: removing assertions from failing tests can let them run further and raise coverage even though the suite has lost its ability to detect defects. That is why coverage should not become a management KPI or a punitive build threshold.

Use coverage as a developer tool to find areas that need more verification, then write real tests with assertions for behavior worth protecting. The author treats 100% as an asymptotic goal: most systems never reach it, but that should not stop continued improvement. This goal describes sustained effort; it does not make a percentage evidence that the contract is correct. Go guidance gives concrete suggestions for writing and reviewing code; it is not a numeric quality score. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and the [Google Go Style Guide](https://google.github.io/styleguide/go/)

## 12. Mutation testing looks for specific gaps in a test suite

One hundred percent coverage does not itself create semantic stability. The chapter names TDD, TCR, and, to a lesser extent, Small Bundles as disciplines that can approximate the goal: followed rigorously, they test every line, condition, and branch. In practice that level of discipline is difficult to sustain, so even careful test-driven developers may leave gaps.

Mutation testing looks for some of those gaps through a concrete loop: the tool runs the suite and measures coverage, changes the code semantically, then runs the tests again. It might change <code>&gt;</code> to <code>&lt;</code>, <code>==</code> to <code>!=</code>, or replace an assignment such as <code>x = value</code> with <code>x = null</code>. Each variant is a **mutation**; if the suite still accepts it, it is a **surviving mutation**. The author’s goal is to have none survive: inspect each variant for a missing assertion or case.

A surviving mutation is a lead, not a verdict. Some variants are behaviorally equivalent or change code that is unobservable under the chosen contract; killing a set of mutations does not prove that every real defect will be caught either. The author also warns about cost: even a relatively small system may take hours to process, so he suggests running this kind of check on weekends or at month’s end and says the occasional effort can uncover subtle problems.

The chapter claims that 100% coverage implies every semantic change should fail a test. Do not treat this as a guarantee: coverage measures executed code, while assertion strength is a separate question. Mutation testing probes only a set of changes generated by the tool. **Semantic stability** is a property of the suite: tests fail whenever required behavior is broken. Coverage, mutation testing, and acceptance testing can work together to improve that property toward completeness; no single technique proves that every way of breaking a contract will be caught.

## 13. Clean a small area to learn the code and test its flexibility

The author describes cleaning as refactoring with the goal of improvement. We need not wait for an obvious code smell: we might make a tiny change to a name, structure, or organization. Other people may not notice it or may even think it makes the code less clean. The author still sees value if the work helps him understand and handle the code more comfortably, even when he cannot show an objective improvement to the code’s state.

Each cleanup also “flexes” the code by testing whether it can be changed. If a small adjustment is unexpectedly difficult, we have found an area of inflexibility to investigate and address. This is the author’s observation about learning a system; in practice, difficulty may come from missing knowledge, missing tests, or coupling, so find the cause before widening the refactor.

At the end of the chapter, “creations” explicitly extends beyond code: designs, documents, schedules, and plans should also improve continuously. Change an artifact when there is something concrete to improve, not merely to create cleanup activity.

## 14. Team productivity is not typing speed

Chapter 33 opens with the sixth pledge: do everything possible to keep our own and others’ productivity high, and do nothing that decreases it. Martin says the book is about going fast, but the industry experience he invokes leads to another conclusion: the way to go fast is to go well. Clean code and design, behaviorally stable tests, suitable patterns, small methods, and precise names are indirect ways to reduce the cost of rework.

The chapter turns to the more direct issue of *viscosity*—friction in the working environment. Productivity is not just typing speed: builds, tests, debugging, deployment, requirements, analysis, design, meetings, research, infrastructure, and tools all affect the path from an idea to a result. If code-writing became infinitely fast while everything else stayed slow, overall productivity would improve only slightly.

So look at the path from a small change to trustworthy feedback. What makes the author wait? Which question moves between people? Is a step repeated because its earlier result was not saved? Fixing a recurring bottleneck may help a team more than asking each person to type faster.

## 15. Reduce waiting time without discarding necessary evidence

If a five-minute change requires a half-hour build, investigate the cause: dependencies downloaded repeatedly, a step that need not run after every edit, integration tests that initialize expensive infrastructure, or an incorrect cache. Martin challenges readers to reduce builds to roughly one or two minutes and treat that as a design problem. This is the author’s ambitious target in his publication context, not an SLO for every repository; measure the actual bottleneck and change one step at a time while preserving the evidence the pipeline needs.

Martin illustrates the point with his four-core, 2.8 GHz laptop and an estimate of about ten billion instructions per second; from that, he argues that a system smaller than that should be testable in under a second. This is an argument to reconsider cost, not a benchmark: I/O, databases, synchronization, process startup, and the execution environment make real test time quite different from counting CPU instructions.

The author recommends avoiding repeated expensive setup across tests: one login check is generally enough to verify that flow, while other tests can bypass login with a mock or a dedicated testing API. Similarly, if many tests traverse the same screen/menu chain, consider an API that puts the system directly into the state under test. He sets a goal of a suite under one second, builds around one or two minutes, and recommends mocking databases for most tests so the same query is not run repeatedly. These are strong recommendations in the examples and context of publication, not thresholds or ratios for every codebase. Keep the transferable idea: measure waiting, remove setup that adds no evidence, and retain integration tests that verify real behavior.

Shorter feedback should not become a rule that “every test only runs once” or that realistic paths should disappear. We can have service tests using fakes for business rules, plus a smaller set of integration tests that use a real database, HTTP boundary, or login flow to verify contracts between components.

For a database, a mock does not prove that SQL works with the engine, that a transaction preserves an invariant, or that a constraint behaves as intended. Reduce repeated setup in fast tests while keeping an appropriate integration suite for real behavior. [Testing databases and external boundaries](/en/notes/go/testing-database-and-external-boundaries/).

The author also lists disks, WebSockets, UI screens, and even SSDs as sources of test delay; he recommends mocking or bypassing them to move slow dependencies out of the fast test path. This is advice for shortening feedback, not a reason to remove every check across a real boundary: keep integration tests where they provide necessary evidence.

## 16. Fast builds and tests make mistakes visible near the change that caused them

A fast suite shortens the distance between “I just changed the code” and “I know something is wrong.” When feedback takes a long time, the author may switch to another task and forget the state they had just changed by the time results arrive.

Not every check belongs in the same feedback loop. Separate checks by cost and scope: fast checks run frequently; integration or mutation checks run when their risk and pipeline justify them. Choose thresholds, time budgets, and execution locations from project data rather than from a claim that every system must test in under a second. Runtime depends on I/O, databases, system size, and the CI environment.

## 17. Debugging and deployment can also benefit from repeatable mechanisms

Tests with assertions close to the contract, contextual logs, and a reproducible failure path can shorten debugging. Coverage can identify code not reached; acceptance tests check behavior at a user-facing boundary; mutation tests can probe selected weaknesses in assertions. No tool replaces tracing the data and conditions that produced a defect.

Martin asks why debugging should remain slow when a team uses testing discipline, unit and acceptance tests, coverage, and occasional mutation testing; he argues that using all or even some of these can make debugging time insignificant. This is too optimistic as a guarantee: checks can narrow the search, but cannot eliminate environment failures, weak observability, or behavior outside the contract.

Deployment is also a procedure. The author rejects manual deployment and recommends automating it, testing the procedure, and aiming to redeploy reliably with a single click. Keep the principle of reducing arbitrary manual steps, while checking preconditions, permissions, data state, safe stopping or recovery, and post-deployment behavior; one button does not itself make deployment safe. The path from build to deploy and release is discussed in [CI, change cycles, and release safety](/en/notes/go/continuous-delivery-ci-and-change-safety/).

## 18. Protecting focus is work for individuals and teams

Meetings and notifications can split work that needs thought into fragments. Instead of only counting hours of attendance, ask which group needs to decide, who needs to be present, and what outcome should be recorded. Some meetings are necessary for coordination; others can be shortened or replaced with a written update.

Chapter 33 gives very direct advice: when a meeting becomes boring, wait for a pause, politely say our input is no longer needed, and ask to return to work; decline most invitations, do not attend from fear of missing out, ask the organizer to explain why we are needed, say we may only stay a few minutes, and sit near the door. The author also gives team leaders and managers responsibility for protecting their team’s productivity. This forceful advice is not a meeting ritual that fits every culture or role. Invite the people needed for the decision, and stay when our responsibility genuinely requires it.

## 19. Music, emotion, and “flow” do not affect everyone the same way

The author says he once found song lyrics in comments while reviewing old code; after stopping music while coding, he became happier with his code and felt more attentive to detail. He compares programming and music as arranging elements through sequence, selection, and iteration, then hypothesizes that they may use some of the same attention. He suggests trying a week of coding without music. This is personal experience and a hypothesis, not a scientific conclusion for everyone; compare a long enough period and observe focus, rework, and comfort for yourself.

Footnote 1 on p.578 brings in a line from John Wayne’s character in *The Comancheros* (1961): a couple that once fought fiercely later find that winning no longer matters as time helps them live more peacefully and makes life worthwhile. It is an anecdotal lead-in to the discussion of emotion, not psychological evidence.

He says emotional stress makes it difficult for him to concentrate; instead of trying to code through it or covering the feeling with music or meetings, he recommends acting on its cause. His personal example is calling his partner to try to resolve an argument; sometimes beginning to act is enough to redirect his attention even if the issue remains unresolved. He also says hyperfocus feels powerful but the code he writes in that state tends to be less considered; pairing, turning off music, or stepping away helps him stay grounded and interrupt tunnel vision. These are the author’s experiences, not psychological rules; people need different ways to recover and may need support when a short break is not enough.

## 20. Use Pomodoro as an experiment in work rhythm, not a KPI

The Pomodoro Technique in the chapter alternates focused work with short breaks; the familiar example is 25 minutes of work and 5 minutes of rest. Footnote 2 says *pomodoro* is Italian for tomato; English-speaking teams may use “tomato,” though the author says “Pomodoro Technique” is easier to find in a search. The author says a period between 15 and 45 minutes can also work, provided someone tries one rhythm long enough to learn whether it helps. He calls protecting a focus block “defending the tomato”: tell an interrupter when you will return, then handle the interruption during a break unless it needs an immediate response. If the timer rings when a test is about half a minute from passing, the author is willing to finish but says not to extend the block by more than a minute; this is how he personally keeps the rhythm, not a timing rule for every task. Once someone knows their rhythm, the author suggests allocating blocks to tasks, estimating familiar work in blocks, and planning meetings and lunch around them. Update estimates when a block is interrupted or a task carries substantial uncertainty.

Counting “tomatoes” may help one person plan a day. It does not measure the value of the work, the difficulty of a requirement, or another person’s contribution. Do not compare Pomodoro scores between colleagues or turn a focus block into a commitment to ignore every urgent situation.

## 21. An estimate is a conditional forecast; a commitment is a promise

Pledge 8 opens the chapter: estimates must be honest in both magnitude and precision, and we should not promise without reasonable certainty. An estimate answers, “Given what we know, how long might this work take?” A commitment answers, “By what date am I promising to finish?” They are different statements even though a listener may mistake a specific date for an estimate.

Chapter 35 is specifically about projects and large tasks that take days or weeks; the author distinguishes that scope from Agile estimates for small tasks and stories, which he discusses in *Clean Agile* (cited in the footnote on p.582). The author says estimates are often wrong by factors of two, three, four, or five and that misunderstanding them has damaged trust between programmers and businesses. These are the author’s broad claims, not measurements demonstrated in this chapter.

In the author’s account, many estimates become “lies” because they are constructed backward from a known end date. He cites a legally mandated operating date for Healthcare.gov, a manager who repeated “we really have to make that date” without a way to make it happen, and a wall-sized plan covered in circles, arrows, labels, and tasks that programmers called “The Laugh Track.” These stories illustrate what can happen when the date is imposed first; they do not show that every deadline is unreasonable. A date imposed by someone else does not make the work shorter. Explain what is known, what remains unknown, the forecast range, and how uncertainty can be reduced so that people responsible for scope, resources, or risk can decide.

## 22. Accuracy and narrowness are not the same thing

Accuracy asks whether the estimate’s range is likely to contain the actual outcome; precision asks how narrowly it can locate that outcome. “Sometime between now and ten years from now” may contain the completion time for a Hello World program but is too broad to help choose a plan. “Yesterday at 2:15 a.m.” is very narrow but almost certainly wrong if the work has not started. A good estimate is honest both about the range of outcomes and how narrow the available information allows that range to be.

The stories show that estimates can be far off in either direction. In 1978, the author worked on assembler firmware for a telephone-line tester built around an Intel 8085 processor. The program compiled to a binary smaller than 32 KB and was burned onto thirty-two 1 KB ROM chips across three boards. Even a one-line change shifted later routine addresses; because routines called one another, all 32 chips had to be reburned and sent to field technicians to replace across many telephone offices. Removing and reinserting chips could also bend or break their pins in hard-to-diagnose ways.

To deploy only a changed chip, the author and his manager designed vector tables, indirect calls, and independent program chunks smaller than 1 KB. Footnote 2 calls each chip a “polymorphic object”; this is the author’s analogy for that design, not a description of a Go class. He estimated two weeks; the work took twelve, a factor of six. His manager did not get angry because he saw daily progress, received regular updates, and understood the complexity.

In the second story, CCU-CMU was a rearchitecture of measurement equipment for the telephone company’s digital-switching network, which was replacing copper with coaxial cable and fiber. The general product had been promised and estimated at about one person-year, but development kept being delayed. When a small customer with the minimum digital-switch configuration needed it the next month, the manager pointed out that this configuration removed nearly all of the complexity solved by the full CCU-CMU. The author built a special-purpose, one-off unit for that customer in two weeks and called it the pCCU. The very different outcomes do not make estimates meaningless; they show how scope and assumptions can change the time by a large amount.

Instead of saying “done on Friday,” we might say, “If we find no other writers, this is likely to take 7–12 working days; the inventory on day one will tell us whether that range still applies.” A percentage is useful only if we define the event it describes and how the team calibrates that number from previous results.

## 23. Three-point B/N/W estimates expose what we do not know

One common way to express an estimate is with three points:

- **B — best case:** everything goes right; the author associates it with about a 5% chance of success.
- **N — normal case:** if work goes about as it usually does.
- **W — worst case:** a Murphy’s-law estimate in which everything that can go wrong does; the author associates it with about a 95% chance of finishing by that time.

The chapter associates B/N/W with 5%, 50%, and 95%, then uses PERT formulas for an approximate mean and standard deviation. The author says N is about 50%, B about 5%, and W about 95%; his mean formula is µ = (2N + (B + W) / 2) / 3, equivalent to (B + 4N + W) / 6. One point needs care: if B and W really are the 5th and 95th percentiles of one distribution, the interval between them contains 90% probability; but σ = (W − B) / 6 treats that interval as six sigmas wide. If the interval is symmetric around the mean, that corresponds to about ±3σ and over 99% under a normal curve. These confidence labels and the formula therefore do not define one consistently calibrated normal distribution as written. The book expands PERT as Program Evaluation and Review Technique, connects the method to the Polaris program, and says it has been used on thousands of projects; historical use does not show that our B/N/W inputs are calibrated:

~~~text
µ = (B + 4N + W) / 6
σ = (W - B) / 6
~~~

Three subjective numbers do not by themselves create a validated probability distribution. Before reporting “95%,” the team needs historical evidence or a calibration method showing that W really corresponds to that confidence level. Without it, call the points low, typical, and high scenarios, state the assumptions, and use the formulas as a planning approximation rather than a statistical guarantee. Narrowing a range with evidence costs time: investigate an unknown or complete part of the work; perfect certainty arrives only after the work is done.

## 24. Aggregating estimates requires a known workflow and explicit assumptions

For a sequence of tasks, we can add their expected values µ. If task durations are independent, the standard deviation of their sum is estimated as:

~~~text
σ_project = sqrt(σ_1² + σ_2² + ... + σ_n²)
~~~

This does not mean that adding every task produces an accurate project schedule. Parallel work requires a critical-path view; tasks affected by the same dependency may vary together; and a discrete risk such as “an undiscovered importer exists” is not ordinary duration noise in each task. For a more complex plan, model schedule dependencies, risks, and actual data, then simulate possible outcomes instead of relying on manual addition.

For probabilistic schedule analysis, NASA describes using Monte Carlo simulation; durations may use distributions such as betaPERT and draw on experience, historical data, or actual performance. This is an approach for complex program schedules; a small change does not automatically need that tooling. The transferable principle is to state the evidence and assumptions behind an estimate range. [NASA PP&C Glossary](https://www.nasa.gov/ocfo/ppc-corner/ppc-glossary/)

## 25. Separate an identified risk from variation in known work

“We do not know whether an importer writes directly to this table” is a specific risk: either that writer exists or it does not. “How long will a backfill take on real data?” is uncertainty in the duration of a known task. Combining both into one number hides the work that needs investigation.

A better approach records the assumption, the person responsible for checking it, and when the open question will be answered. If the check finds the risk, update the scope and estimate instead of keeping the old number for appearances. GAO emphasizes that risk and uncertainty analysis needs risk data, documented assumptions, and estimates updated as new information becomes available. This is guidance for program estimating; we use it as a principle about evidence, not as a claim that every Go service needs a government-project process. [GAO Cost Estimating and Assessment Guide](https://www.gao.gov/products/gao-20-195g)

## 26. Example: estimate a migration with an unknown writer

Suppose the system has an orders table with 2.4 million rows. We need to add a non-null <code>region_id</code>. The Go API that creates orders is a known writer; the team has not yet found a complete list of batch jobs or importers that may write to the same table.

Before offering a date, the team breaks the work into an order and records three estimates in **person-days**. These numbers are illustrative and assume that the inventory finds no other writer:

| Step | Work to complete | B | N | W | PERT µ | PERT σ |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | Find every writer and determine how to derive <code>region_id</code> | 0.5 | 1 | 3 | 1.25 | 0.42 |
| B | Add a compatible schema and update the Go code | 1 | 2 | 5 | 2.33 | 0.67 |
| C | Backfill in batches and validate old data | 1 | 3 | 8 | 3.50 | 1.17 |
| D | Rehearse, apply the constraint, and observe the rollout | 1 | 2 | 4 | 2.17 | 0.50 |

The starting state has no column, 2.4 million old rows without <code>region_id</code>, and an API that writes the current contract. In step A, the team finds the source of the value and every writer. If the API is the only writer, step B adds a column that still permits NULL and updates the Go code to read and write compatibly during the transition. The old application version may still run during a rollout, so the team must not apply the required constraint immediately.

In step C, the team backfills old data in batches, checks how many rows remain incomplete, and records how to resume if a batch fails. Only after every writer supplies <code>region_id</code>, existing rows meet the condition, and a rehearsal shows that the constraint can be applied safely for the chosen engine does the team perform step D. This sequence turns “add a column” into states that can be checked; it does not replace checking locks, data size, and the actual deployment method.

The PERT means add to about 9.25 person-days. If we temporarily assume independent durations and a sequential path, the root-sum-of-squares formula gives a combined σ of about 1.49 person-days. This is a reference for the **base case** in which inventory finds no other writer; it is not a calendar date, a promise, or a calibrated completion probability.

Step A answers a question that later work depends on. While waiting, the team can inspect the repository, query the job scheduler, and ask the owners of the import flow. If the search produces no result, report that the estimate is conditional; “we did not find a writer” is not proof that none exists.

## 27. When a condition changes, the estimate must change too

Suppose inventory finds a nightly importer that writes to orders without going through the API. The original plan only updates the API, so it no longer covers every writer. Before applying <code>NOT NULL</code>, the team must find where the importer gets <code>region_id</code>, update that write path or add a compatibility step, and test both routes.

The estimate of 9.25 person-days still describes the base case, but it no longer describes the current work. The team stops before the constraint, records the new dependency, splits the affected tasks again, and gives an updated range. If a rehearsal on a data copy shows that the backfill takes 20 hours rather than a few, update the run plan, maintenance window, and resume strategy as well.

An estimate should carry a timestamp, version of assumptions, and the latest evidence. Keeping the previous estimate beside actual effort helps the team see where it is often optimistic; editing old numbers to make it look as if we predicted the result correctly destroys data needed for the next estimate.

## 28. Answering “Can we finish by Friday?”

The chapter says to accept a commitment only when we believe we can meet it. The author describes a request for a commitment as a manager transferring risk to the implementer; managers may ask, but an engineer should agree only if success is reasonably probable. More certainty costs time because it requires doing part of the work; perfect certainty arrives only when all of it is done. Answer with enough information for a manager to choose:

1. State the range for the known path, including its unit and the date it was updated.
2. List key assumptions, such as “no writer exists outside the API” and “the rehearsal data is representative.”
3. Separate unresolved risks from tasks we can already estimate.
4. Name the investigation step, its cost, its owner, and the condition that would change the estimate.
5. Offer options: reduce scope, assign help for inventory, split the rollout, or keep the date while accepting a specific risk.

If the evidence supports a finish before Friday, we can make a commitment and state its conditions. If we are unsure, the author advises saying no and giving the remaining range—for example, “I can’t promise Friday; it might take until the following Wednesday.” A promise we cannot meet can start a chain of failures for the implementer, manager, and people depending on the date. Saying no does not mean refusing to solve the problem: look for workarounds or a smaller scope; do not be eager to say no, but do not be afraid to say it when needed.

The author warns about pressure such as “be a team player,” comparisons with more committed coworkers, and “will you at least try?” He argues that “I’ll try” is not a plan: the person is already trying, and has not named an action that would make the promised date feasible. We can use gentler wording than the book’s deliberately forceful example while still stating the condition, options, and next update; do not affirm a promise merely to end the conversation.

## 29. Continuous learning needs a question and a rhythm

Pledge 10 is to keep learning and improving one’s craft. Chapter 37 advises programmers to keep exploring languages, frameworks, processes, and design; it specifically warns against dismissing older material because of its publication date. The author points to books from the 1960s, 1970s, and 1980s and says that little in the industry truly goes out of date. This is broad advice: principles such as controlling change, separating responsibilities, and getting feedback from tests may remain useful, while setup commands, versions, configuration, or quotas still need checking.

The author refers to the advice to learn a new language each year and endorses it; he says a good programmer should know about a dozen languages. But the goal is to sample different families rather than a set of nearby variants: statically typed languages such as Java or C#, procedural languages such as C or Pascal, logic languages such as Prolog, stack languages such as Forth, dynamic languages such as Ruby, and functional languages such as Clojure or Haskell. He also recommends several frameworks, design methodologies, and development processes. We need not become experts in all of them, but he argues for exposure that goes beyond a cursory look. He suggests books and articles, videos, conferences, user groups, and training courses. This is the author’s ambitious recommendation, not a hiring requirement or mandatory study schedule for everyone.

We do not need to learn everything at once or become experts in every area. Choose a question from real work: “Is there a writer we missed in this migration?”, “Why are integration tests slow?”, or “How does Go propagate <code>context.Context</code> through a call chain?” Read documentation, try a small example, record its conditions and limits, and then ask whether it changes a decision.

The author stresses that this is one’s career, not solely the employer’s responsibility. If a company buys books or pays for conferences and courses, he says to take full advantage; otherwise, he recommends investing in them personally. He also suggests spending another 10–20 hours each week beyond 35–40 paid work hours to maintain one’s career, then describes the total as 50–60 hours per week. Adding the range endpoints gives 45–60 hours, so treat this as the author’s approximate recommendation rather than an exact calculation or time standard. It is a strong personal perspective, not a moral score or schedule that suits everyone. The more widely useful principle is to choose a learning goal and sustainable rhythm; an organization can also help through learning time, reviews, pairing, and reusable documentation.

## 30. Check yourself: how do we state uncertainty so people can decide?

A migration has three known tasks, but the team has not determined whether another job writes to the table. The team must choose between deploying this weekend or taking more time to investigate.

**Reasoning:** Do not add up the known tasks and report one date. Record the base-case estimate in B/N/W and state that it assumes there is no other writer; treat the unknown job as a risk; assign a time-bounded inventory step and an owner. If a writer is found, update the migration path and estimate before applying the constraint. The decision-maker can then see the cost of investigation, the known work range, and the consequence of ignoring the dependency. A range becomes useful because it is tied to assumptions and an action that reduces uncertainty, not because it contains many digits.

## Sources

- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chapter 14, “Retrospective,” PDF pp.225–248. Go, JavaScript, and Python examples are used to explain the three review dimensions; tool names remain within their actual roles.
- *Clean Code, Second Edition*, Chapter 32 “Relentless Improvement,” pp.571–573; Chapter 33 “Maintain High Productivity,” pp.574–579; Chapter 35 “Estimate Honestly and Fairly,” pp.582–589; Chapter 37 “Never Stop Learning,” pp.591–592. Chapter 35’s two footnotes point to *Clean Agile* and explain the “polymorphic object” analogy; PERT and personal recommendations are presented as a model and the author’s viewpoint, not as statistical guarantees or universal rules.
- [NASA PP&C Glossary](https://www.nasa.gov/ocfo/ppc-corner/ppc-glossary/) — distinguishes uncertainty, discrete risks, and probabilistic schedule analysis.
- [GAO Cost Estimating and Assessment Guide](https://www.gao.gov/products/gao-20-195g) — document assumptions, use risk data, and update estimates as evidence changes.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) and the [Google Go Style Guide](https://google.github.io/styleguide/go/) — used as readability guidance; Google describes its guide as conventions for its own context, not language rules.

## Continue learning

- [CI, change cycles, and release safety](/en/notes/go/continuous-delivery-ci-and-change-safety/) — follow a change from integration to production.
- [Testing databases and external boundaries](/en/notes/go/testing-database-and-external-boundaries/) — decide when to use fakes and when to use a real database.
- [Focused technical review and collaboration](/en/notes/go/engineering-review-collaboration-and-feedback/) — use feedback to improve design without making style a law.

