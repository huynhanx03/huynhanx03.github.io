---
title: "AI-Assisted Coding: Specify Intent and Verify Behavior"
category: "Go"
tags: ["golang", "ai-assisted-coding", "code-review", "testing"]
description: "Turn requirements into verifiable behavior, detect when AI-generated code and tests share the same misunderstanding, and assess a Go change that adds a dependency."
updated: 2026-11-27
translationKey: "go/ai-assisted-coding-and-verification"
---

AI can produce plausible-looking code from a few sentences. The generated code does not prove that it understood the business requirement, preserved existing behavior, or is safe to keep in a system. To use AI well, clarify what you mean, create a way to check it independently of the AI's answer, and remain responsible for the change you accept.

Chapter 17 of *Clean Code, Second Edition* approaches this problem through a small example: ask a model to generate a Markov program from text, then add definitions and test scenarios. We will follow the ambiguity in the first request, see why the next revision creates a different defect, and draw out a workflow that fits Go projects today.

Chapter 1 of the same book adds a boundary: higher-level languages, DSLs, and AI may change how we express requirements, but behavior a machine executes still needs sufficiently precise detail. In the author’s terminology, a formal specification that a machine can execute is also code. This is an argument for precision, not proof that current tools cannot generate or transform code.

## 1. AI moves work to a higher level of abstraction

The author opens with a sequence of examples at different levels of abstraction: punched paper tape and machine code, a Fortran compiler, Algol, Simula-67, then C, Unix, Smalltalk, C++, Java, C#, Ruby/Python, and Clojure. He calls Simula-67 the first object-oriented language. This is the historical sequence he uses to illustrate one point: each new tool changes the work people do, moving from hardware-level mechanics toward expressing intent and structure at a higher level.

The chapter says users of Fortran compilers in the 1950s had been shown machine-code productivity about 45 times higher. The author then estimates that C might be about twice as productive as Fortran; C++ 20% above C; Java/C# 20% above C++; Ruby/Python 20% above Java; and Clojure 10% above Ruby/Python. He hedges several of these figures with words such as “probably” and “perhaps.” Read them as illustrations of the author's argument, not as independently validated measurements for every team or a prediction that AI will produce a particular productivity gain. A tool may reduce typing time while increasing the time needed to read, correct, verify, and maintain its output.

The useful question is therefore not “Can AI write code?” but “Which part of the work has moved to the tool, and what evidence shows that the result still meets its original purpose?” The responsibility for understanding the problem and deciding what to keep remains with the software developer.

## 2. Separate the author's observations from his predictions

The examples come from an early period of prompt-based programming. The prose calls the model Grok2, but a footnote identifies Grok 3 beta from March 19, 2025; the book is inconsistent about the version within this example. The chapter describes the model regenerating a program after the prompt changed, so keep that behavior within the experiment's context instead of generalizing it to every current AI assistant.

The author recalls pessimistic predictions made when programming languages moved to new levels of abstraction, then argues that those predictions did not stop software projects and demand for programmers from growing. From this he predicts that AI will continue the trend and imagines models and specification languages improving. These are the author's historical observation and forecast, not independent evidence about the labor market or a proven AI outcome. The more durable lesson is visible in the examples: an ambiguous request allows multiple interpretations, and the output must be compared with the intended behavior.

Current GitHub documentation emphasizes that Copilot suggestions may be inaccurate or incomplete, so users should review and validate them before use. This guidance is specific to Copilot; it does not establish that every AI tool has the same limitations. The book's example points to a separate risk: if code and tests are generated from the same mistaken interpretation, the tests can confirm that very misunderstanding. Acceptance criteria should therefore come from a contract that a domain-aware person has reviewed, rather than simply copying the AI's answer. [GitHub Copilot: responsible use of inline suggestions](https://docs.github.com/en/copilot/responsible-use/inline-suggestions)

## 3. What does the book's Markov task ask for?

The first prompt asks for a Clojure program that takes a file and a starting string. It finds sentences containing the current string, chooses one at random, takes the next word, and appends it; when the string exceeds three words, it removes the oldest word to keep a window of at most three. The process stops when the string ends in a period or exceeds 50 words, then returns the initial string plus the accumulated words. “The next word in the substring” and the relationship between the sliding window and the accumulated output are not fully defined, so the request sounds concrete while still allowing different interpretations.

The idea is clear enough to imagine an output. But to write a program with defined behavior, we still need to know exactly what “sentence,” “word,” “contains,” “next,” “random,” and “accumulate” mean. Each word in the request hides a rule that two people may interpret differently.

When reading this example, do not focus on Clojure being different from Go. The lesson is that the same natural-language request can become different algorithms, and one favorable run does not show that every interpretation is correct.

## 4. “It runs” does not mean “it meets the requirement”

The first version can produce an output that looks like continued text. That only shows that the program ran for one particular attempt. It does not tell us whether it split sentences correctly, chose the right word, preserved punctuation, handled a missing substring, or stopped under the right condition.

Keep these claims separate:

- **It runs:** the program did not stop with an error during this run.
- **It matches one example:** this example's output is what we expected.
- **It meets a contract:** the inputs and errors within the defined scope have the specified outcomes.

Only the last claim speaks to a range of behavior. A successful run cannot replace deliberately chosen scenarios.

## 5. Ambiguous nouns change the algorithm

In the first request, the author asks what counts as a sentence, what counts as a word, whether punctuation is part of the word being searched for, and what should be accumulated. These are not minor wording issues. They determine which data is accepted and what happens next.

For example, if a “word” contains only letters, <code>can't</code> may become two pieces; if a hyphen is included, <code>real-time</code> becomes a different unit. If “the substring occurs in a sentence” means a character substring, <code>he</code> may match inside a longer word; if it means a sequence of words, token boundaries must match. If the next word follows the whole phrase, looking up only the phrase's last word is not enough.

The request also needs decisions about case, apostrophes, commas, repeated whitespace, blank lines, consecutive punctuation, empty input, and what to return when nothing matches. A small exercise does not have to handle every form of natural language, but it should state the scope it does handle.

## 6. The first version is “partly right” because its semantics are missing

The chapter describes the generated program as working “after a fashion,” but not being production-ready. That phrase reminds us that completing a narrow happy path does not prove that boundary cases are correct.

For the Markov task, choices such as whether commas split a sentence, whether matching is by substring or whole words, whether output preserves initial capitalization, and whether a missing next word stops or appends a period all change the result. When the request leaves these choices open, the code represents one interpretation chosen by the model.

That is also why reviewing only the AI's own prose explanation is not enough. The explanation may sound consistent while repeating the same mistaken interpretation used to generate the code.

## 7. Patching a visible prompt failure can create another failure

The sample run in the book contains two consecutive spaces. We could add a sentence saying that words must be separated by exactly one space. That targets one visible symptom, but it does not explain why the double spaces appeared, whether the joining logic matches the intent, or whether earlier behavior is still preserved.

Without knowing the cause, the new prompt can become a patch for the symptom. The output may look better on the example we just saw while failing on another case. Before asking for a fix, identify:

1. Which behavior is wrong compared with the requirement?
2. Under what condition does it fail?
3. Which rules must stay unchanged after the fix?
4. Which example distinguishes a correct fix from a lucky patch?

The goal is not to make the prompt as long as possible. It is to turn “this looks wrong” into a condition another person can check.

## 8. Regenerating the whole program can make behavior drift

In the book's experiment, Grok generated a new program from scratch after the prompt changed. The new version fixed spacing but introduced a different issue at sentence endings and still mishandled capitalization. The two versions also had different structures, as if two programmers had chosen different designs.

This is an observation about that example, not a required property of every tool today. Some modes edit a bounded diff, some may rewrite many files, and the result depends on the model, context, tools, and request. The lesson still applies: when a change is broader than requested, read the diff to see what else moved and check whether old behavior may have been affected.

Do not inspect only newly added code. Look at deletions, new dependencies, configuration changes, function signatures, error handling, and callers. A refactor may leave existing tests green while changing a contract that those tests never covered.

## 9. Precision is not enough if the specification describes the wrong intent

The author argues for a form of expression that is precise and difficult to misinterpret. But a sentence can be precise in wording and still describe the wrong user need. For example, we could clearly specify “always choose the first sentence,” even though the actual requirement is to choose evenly among matching sentences.

These are two different tasks:

- **Clarify what we are saying:** reduce the number of possible readings.
- **Check that what we say matches the goal:** compare it with business examples, users, and real constraints.

AI can help turn an ambiguous sentence into a clearer specification. It cannot know whether that specification matches the actual need unless we supply evidence and criteria for judging it.

## 10. “Overloading” means describing the same intent through multiple checks

The chapter uses the term <em>overloading</em> for expressing intent in at least two ways so that one can reveal an error in the other. The author relates it to double-entry bookkeeping and testing: relying on a single set of instructions is irresponsible when misunderstanding them has a significant cost.

In practice, the two descriptions should complement each other. A definition says “find a consecutive word sequence, ignoring case”; a concrete scenario confirms that <code>hello there</code> matches in <code>Hello there, Sam.</code> but <code>he there</code> does not. The definition gives the general rule; the scenario anchors it to data a reader can understand.

If the prompt and tests both come from the same ambiguous sentence, they are not necessarily independent. Overloading helps when the checks really differ and the responsible person has confirmed that they express the same intent.

## 11. Given–When–Then makes input and outcome explicit

The author sketches a specification language with definitions, constraints, a functional description, and Given–When–Then-style scenarios. The structure helps us ask questions in order:

- **Given:** what data and initial state exist?
- **When:** which action or query occurs?
- **Then:** what observable output or state change must follow?

In the book, the sample prompt is labeled “A SWAG,” the author's playful expansion of <em>Scientific Wild-Axx Guess</em>. He proposes definitions, constraints, and behavior described with BDD-style Given–When–Then; a footnote points to RSpec, while the example tests use speclj. The scenarios specify that an absent query returns a period; searching for <code>hello</code> returns <code>there</code>; searching for <code>are well</code> at the end of a sentence returns a period; and searching for <code>hello there</code> may return Bob, Bill, or John with a uniform distribution after 100 attempts.

This structure makes the needed data and observable outcomes visible. The Given–When–Then labels alone do not make a scenario correct, complete, or independent from the implementation.

## 12. Concrete examples can contradict the definitions

The book defines a word as a string of alphabetic characters; a sentence consists of one or more words separated by spaces and ends with a period, question mark, or exclamation mark. Yet its example text contains commas and apostrophes in forms such as <code>I'm</code> and <code>How's</code>. The definition does not say how internal commas or apostrophes in a word should be handled. The query is called a string, while the expected result depends on whether it must match a whole consecutive phrase or any substring.

This is a good opportunity to review the specification before reviewing code. Ask whether the general rule explains each example. If a definition says one thing while an example requires another, decide whether to change the definition, change the example, or state an explicit exception before handing the work to AI.

In real systems, similar contradictions often hide in date formats, currency, identity, authorization, event ordering, or the meaning of “success.” Putting two opposing but valid scenarios into the specification can reveal these issues earlier.

## 13. Tests generated by the same model can share its misunderstanding

The model in the chapter generates both code and tests from the scenarios. That adds a comparison, but it does not guarantee two independent sources of confirmation. If the code and tests both interpret “search string” as the final word rather than the entire phrase, the tests may reproduce the same misunderstanding.

Keep three things separate:

- **Requirement:** what the user actually needs.
- **Test oracle:** a responsible person confirms the expected outcome from the requirement and data.
- **Implementation:** how the code performs the behavior.

A test is useful when its oracle is reviewed independently from the implementation. AI can suggest a test, but the reviewer must validate its expectation against the contract instead of treating the newly generated test as the definition of correctness.

A second example in the Chapter 2 postscript of *Clean Code* shows the same risk. Grok 3 groups Roman-numeral tests clearly, but Martin says they still rely heavily on a regular expression and omit invalid input such as `IM`. Good organization makes tests easier to read; it does not prove that invalid cases are covered. The reviewer still needs to derive cases from the contract and compare each test with that list. Martin likens AI to an autopilot: it reduces work, while the user must supervise it and maintain the skill needed to evaluate its output. The example and the printed `M` discrepancy are discussed in the [safe refactoring note](/en/notes/go/refactoring-behavior-and-change-safety/).

At the end of p.69, Martin begins another trial: he asks Grok 3 to improve the conference-room program and says its first solution is nearly identical to the way he had just extracted the functions. This is only the author’s opening report; the comparison and subsequent changes appear on later pages.

On page 95, in the “Future Bob” note, Martin says Grok 3 did not take the design to the same depth: it did not invert the dependencies or separate high-level policy from low-level detail. This is the author’s assessment of this attempt, not an independent benchmark or a claim that every model always misses architecture. It reminds us that an answer can complete the requested code while missing a broader design goal. When asking AI to make a change, state the architectural boundary it must preserve, then inspect imports, dependencies, and policy placement in the diff. [The consumer-interface note](/en/notes/go/consumer-interfaces-and-dependency-wiring/) explains that boundary in detail.

## 14. “More scenarios” does not make a test correct by itself

In the chapter, a query for <code>hello</code> should find the following word in a sentence. A query for <code>are well</code> at the end of a sentence should have no following word. A query for <code>hello there</code> can lead to one of the next names, with an equal-probability requirement after repeated attempts.

Writing these expectations down is useful: disagreement appears as specific results instead of a vague sense that the code “doesn't seem right.” Still, we must check whether every expectation agrees with the definitions and data we settled on. Many scenarios do not automatically mean good coverage.

The book reports that all three scenarios fail:

| Query | Expected result | Result reported in the book | What the test exposes |
| --- | --- | --- | --- |
| <code>hello</code> | <code>there</code> | <code>.</code> | The text containing the search word is lost when the sentence parser encounters a comma. |
| <code>are well</code> | <code>.</code> | <code>i</code> | The lookup and next-word selection do not preserve the phrase/sentence boundary described by the contract. |
| <code>hello there</code> | The three following names can appear | Only one distinct result after 100 attempts | The set of sentences chosen by the code does not expose the three choices the scenario describes. |

These are the expected and actual outcomes reported by the chapter, not results we just ran. The table shows precisely what failed; the root cause still needs to be traced through parsing and phrase matching, rather than changing assertions to fit the current output.

From this example Martin argues that LLMs produce responses statistically rather than re-evaluating a requirement through inference at runtime; he goes further and concludes that without active inference, an LLM does not “reason.” That is the author's broad conclusion from this experiment, not something the three failing tests prove about every model. The narrower observable result is that the generated code did not satisfy the “word” definition and case-insensitive constraint as Martin intended, even though the model had also generated tests for those requirements.

## 15. One defect is in sentence splitting; another is in phrase matching

The generated version in the book uses a regular expression that permits letters and whitespace before ending punctuation, while the sample text contains commas. Text before a comma is therefore not retained as a complete matching sentence; a query that occurs in that part can become “not found.” This explains why a test expecting a result for <code>hello</code> receives a period.

Another issue lies in how the code finds the word following a query. It takes the query's final word and uses <code>.indexOf</code> to locate that word alone instead of verifying the entire consecutive phrase. When no exact token is found, <code>.indexOf</code> returns <code>-1</code>, but the guard only treats an index below <code>-1</code> as failure; the code can therefore return the first word of the sentence by mistake. For the query <code>are well</code>, the sentence token is <code>well.</code>, which does not exactly match <code>well</code>; the <code>-1</code> index passes the guard and the result becomes <code>i</code>. The author also says Grok did not follow the “word” definition or the case-insensitivity constraint correctly. This is Martin's diagnosis of this listing, not evidence that every model will make the same mistake.

These are different defects: the tokenizer loses sentence context, the algorithm fails to verify the whole phrase, and the case policy changes presentation. Fixing one does not automatically fix the other two.

## 16. Tests for random distributions need careful design

One scenario requires an even random choice among three results over 100 attempts. The generated test counts occurrences, requires all three results to appear, then sets a lower and upper threshold for each. That is better than testing once, but random samples still vary; arbitrary thresholds can make tests flaky while also missing a real bias.

If we are checking business branches, a simpler option is often to inject a controllable choice source in the test and force each valid outcome in turn. If the requirement is truly statistical, define the distribution, margin of error, sample size, and acceptance probability first; a probabilistic check cannot prove perfect uniformity.

The book's 100 attempts are part of its example about specification. Do not copy that number as a universal standard for random tests.

## 17. A useful structured specification contains several kinds of constraints

The sample specification names Clojure as the language, Markov as the program, and two command-line arguments (file <code>f</code> and string <code>s</code>). It defines Word and Sentence, says to ignore case, describes choosing a matching sentence with equal probability and returning the word immediately after <code>s</code> or a period if none follows, and then lists scenarios. Martin notes that this format looks like COBOL and says the resemblance might give us pause. Having all these fields does not make the specification correct by itself; its definitions, examples, and goal still need to agree.

We can turn that idea into a short requirement sheet before asking AI:

| Part | Question to answer |
| --- | --- |
| Goal | What result does the user need? |
| Data | What are the inputs, initial state, and units? |
| Definitions | What do important domain terms mean exactly? |
| Behavior | For each input, what changes and what is returned? |
| Invariants | What must stay true, including when errors occur? |
| Exceptions | What happens with missing, repeated, invalid, or absent data? |
| Scope | Which files, packages, APIs, or dependencies may change? |
| Evidence | Which scenarios distinguish correct behavior from incorrect behavior? |

This format helps the requester notice what is missing. It does not turn a model into a formal-language interpreter or replace review.

## 18. Use structure without turning prompts into a ritual

There is no need to repeat the entire project history in every prompt. Provide the relevant context, describe one bounded change, identify behaviors that must remain, and ask the tool to report assumptions it cannot resolve. When an important rule is unclear, pause to clarify it instead of letting AI choose an interpretation and treating that choice as a business decision.

A clear prompt can make the exchange more effective; it is not a technical safety barrier. The model can still miss a constraint, misunderstand an example, or produce weak tests. The real safeguards are a contract reviewed by its owner, a reviewable diff, and verification appropriate to the risk.

## 19. Write the expected behavior before asking for code

Before assigning the work, write down the results the system must preserve. For example, if an endpoint creates a task from JSON, decide at least:

- Valid data creates exactly one task and returns its identity according to the existing contract.
- Invalid data does not create a task and then report an error.
- A persistence failure is not presented as success.
- The HTTP status, response body, and logs continue to follow the existing contract.
- Creating a task is not described as task completion if processing is asynchronous.

These are behavioral criteria, not a predesigned API for every service. If the product has a <code>Location</code> header, idempotency key, status, or error code of its own, record the real contract instead of imposing a generic template.

## 20. Bound the task and keep the diff understandable

Assign a change with a purpose, boundary, and completion condition. You can ask AI to first state a plan and the files it intends to edit, then produce a patch. When it responds, read the entire diff: did an out-of-scope file change, did old behavior disappear, or did it add a dependency or configuration the prompt never requested?

If the tool supports incremental edits, use a small diff to reduce the amount of change that must be reviewed. If it returns whole files, compare them against the baseline before accepting. In either case, do not infer “AI says it preserved behavior” from “behavior has been proven.”

## 21. Go example: an AI refactors a handler and adds a dependency

Suppose AI proposes moving task creation into a new function and adding an external module to generate IDs. The change looks reasonable: the code is shorter and the IDs have a familiar format. But two separate questions determine whether to keep it.

**Behavior:** Does a valid request still create exactly one record? When persistence fails, does the handler return an error instead of a success response? Does the response keep the fields and status that clients already use? If task creation only begins background processing, does the message still distinguish “created” from “completed”?

**Technical change:** Which problem does the dependency solve that the current code does not? Which API and version does it use? Is the package compatible with the module's Go version and repository conventions? Does it add transitive dependencies, configuration, or import changes? If the benefit is small and the standard library is enough, the added dependency may increase maintenance cost without improving behavior.

The review question is not “Did AI pick a famous library?” It is whether the library is necessary and fits the project's contract, environment, and maintenance cost.

## 22. Read go.mod and go.sum, and understand their limits

In Go, direct dependencies are declared in <code>go.mod</code>; module commands update that file and <code>go.sum</code>. The checksums in <code>go.sum</code> help verify that downloaded module content matches the recorded content. They do not prove that the package fits the business need, is safe in every use, is maintained, or is allowed under an organization's license policy.

The Go documentation explains how to locate packages, manage versions, and keep <code>go.mod</code>/<code>go.sum</code> with the repository. So when AI adds a dependency, review the module path, version, transitive changes, and reason for adding it; read the package's official documentation for the version the project intends to use. Do not accept a dependency change just because the current tests compile. [Managing Go dependencies](https://go.dev/doc/modules/managing-dependencies)

## 23. Build the test oracle from the contract, not from AI's answer

Create the behavior table before looking at the implementation. For the handler above, it might include a valid request, invalid payload, a repository error, and successful persistence while the task is still waiting. Each row states the input, resulting state, client response, and what must not happen.

Only then ask AI to suggest tests. Compare every test with the table: which case is missing? Which expected result came from the code instead of the requirement? Does the test only inspect an internal helper, or does it go through the handler/use case that owns the behavior? The existing Go testing guidance for this project also treats code and tests as part of quality, but the application's own contract determines the architecture rules. See [testing behavior from the layer that owns it](/en/notes/go/testing-behavior-boundaries-and-top-down/).

## 24. Choose the test layer that proves the behavior in question

If we need to protect an HTTP contract and its task-creation side effect, a meaningful test usually goes through the handler or use case that owns that contract, then checks the response and state observed by the dependency. A test that only checks whether a constructor returns the ID it was given says nothing about business behavior.

A useful refactor review might include:

1. A valid request returns the expected contract and creates a task with an identity that can be used later.
2. An invalid payload does not leave partial data behind.
3. A storage error becomes an error response; the command does not report false success.
4. The change is checked at a real interaction boundary that matters, such as an API client or database when a fake cannot represent the semantics.

These are scenarios to design, not test results obtained for this article. Run checks only when requested by the person responsible, and record the actual environment, command, and outcome.

## 25. Tests are evidence with a scope, not an absolute guarantee

A passing test tells us that the scenarios which ran met their written expectations. It does not prove that coverage is complete, that requirements are consistent, or that security is sound. Conversely, a failing test may indicate a code defect, a bad test, a different environment, or an unresolved assumption; trace the cause instead of changing things solely to make the test green.

Build confidence with several appropriate forms of evidence: review the contract and diff, check behavior at the owning layer, verify the dependency and version, run relevant checks, and inspect unintended changes. Never report a command as run if it was not.

## 26. Review both how the code reads and why it exists

When reviewing a patch, do not stop at “the tests pass.” Check whether future readers can understand it, whether names reflect responsibilities, whether errors retain their cause and are handled at the right boundary, whether context and cancellation pass through the necessary call chain, and whether business rules have been placed in a service or use case rather than a model.

Go Code Review Comments collects common review guidance; it is not the complete design standard for every organization. Google's Go Style Guide describes the principles of Google's codebase; apply a specific rule only if the project has adopted it. Both can suggest questions about clarity, simplicity, and error handling, but the repository's actual contract and conventions are decisive. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html)

## 27. Do not let AI's explanation replace the reviewer's decision

AI can summarize a diff, state assumptions, write tests, or point out areas worth inspecting. Use those capabilities to broaden your view, then check the result against the code and requirement. If AI generates the code, tests, and explanation for why both are correct, all three outputs may still share one misunderstanding.

An assistant can also help by looking for counterexamples or explaining why a change does not violate each constraint. That criticism is still a proposal. A responsible person must confirm the logic, decide how to handle the risk, and choose whether to keep the patch.

## 28. People remain responsible for meaning and consequences

The chapter concludes that programmers will continue to define precise requirements and ensure that systems reflect what clients need. Its image of programmers as “lawyers of AI” describes the role of arguing for clear, grounded specifications; it is the author's metaphor. It connects to his earlier claim that LLMs do not actively reason, but that claim is Martin's argument based on this example and his viewpoint, not proof that AI cannot support reasoning in any form.

What we can apply now does not depend on settling whether AI “reasons” in a philosophical sense: a model can produce incorrect or incomplete output. Decisions about release, data risk, and promises to users must not be delegated to a confident-sounding answer.

## 29. Before keeping an AI-proposed patch

Ask yourself:

- Does the requirement describe data, outcomes, and errors with concrete examples?
- Does any rule say one thing while an example contradicts it?
- Did I confirm the expected results myself instead of accepting AI-written tests as authoritative?
- Is the diff within scope, and did it remove old behavior or add an unexpected dependency?
- Is there a reason for the dependency and version, and are they compatible with project policy?
- Which behavior do the existing tests prove, and what remains unchecked?
- Can I explain each change without relying on the AI's explanation?

If you cannot answer an important question, the patch does not yet have enough evidence to keep. The next step is to clarify the contract or gather the right evidence, not to ask AI again until it gives the answer you want.

## 30. Check yourself: when is a refactor equivalent?

An AI refactors a task-creation handler, adds an ID package, and creates a test claiming the response is unchanged. Before trusting that behavior was preserved, what evidence would you inspect? What should you do if an AI-generated test asserts an outcome that never appeared in the old contract?

**A way to reason about it:** start with the pre-change contract and behavior; inspect the diff and the callers that depend on it; verify the module, version, and changes in <code>go.mod</code>/<code>go.sum</code>; define expected results independently; then check them at the layer that owns the behavior, including errors and side effects. If the new test conflicts with the contract, do not silently change the contract to accommodate the implementation. Determine whether the requirement truly changed, then update the contract and tests based on a human-confirmed decision.

## 31. Generating modules from examples requires design and verification at the same level

At the end of Chapter 13 of *Clean Code*, Martin predicts that AI may move from generating code fragments to generating a module and its tests. He recommends supplying examples and favoring small, single-purpose modules/functions with little state or side effect and clear wording. When a requirement changes, a team can update the intended examples and use them to regenerate tests and implementation; reviewers must confirm the examples, check that the tests preserve intent, and run them. In that workflow, understanding architecture, boundaries, and how modules fit together matters more than editing each line; individual lines matter less than whether a module fits the system design. This is the book's forecast about how tools may develop, not a guaranteed description of every AI system's current capability.

This does not remove review: input examples must match the requirement, generated tests need a fidelity check, and code must still be reviewed in the real architecture. Tests and implementation from the same AI can share one misunderstanding. Start from an independent contract, compare each case with a confirmed expected result, and only then use AI to propose code or tests. The top-down test layer and independent oracle are explained in [the behavior-testing note](/en/notes/go/testing-behavior-boundaries-and-top-down/).

Martin opens this section by saying that, during the 90 years before the book was written, technological progress had advanced by orders of magnitude about every five to ten years; he predicts that trend will continue and lead to a “singularity” in the 2040s. This is the author's interpretation of technological history and a forecast, not a proven cycle across every field or a certain AI milestone. He also estimates that an LLM may write about 80% of code correctly and infers risk in the remainder. He further predicts that AI will soon generate more code than humans had produced in total; in that scenario, even a 20% defect share would be alarming at enormous scale. This is Martin's forecast in the book, not a measurement or a certain outcome. These figures and dates are not standard measurements for every model, task, or development team. We can apply the practical lesson without relying on the forecast: partially correct output can still contain important defects; small module boundaries, clear examples, tests with an oracle, and accountable human review make errors easier to localize.

He says that a style of small, clear code with little state and side effect has broad support and few serious detractors. Treat this as Martin's assessment, not a survey of all programmers. When a defect is isolated in one method, he suggests that one possible extraction is a **method object**: a new object that gathers the operation and the data it needs. This is a refactoring option, not a requirement to create a class for every function. In Go, start with a small, clearly named function or helper; consider an unexported struct and method only if the operation needs to retain state or dependencies. Under this system's convention, business policy still belongs in a service/use case, while domain models remain plain data.

The patterns the author lists—Functional Pipeline, Command, Factory, Decorator, Strategy, Composite, Chain of Responsibility, and Bridge—are structures that may help compose modules. The list is not a recommendation to apply every pattern to every system. See [the Strategy functions and composition note](/en/notes/go/strategy-functions-and-composition/) for how a real point of variation can justify a pattern and when a function is simpler than an interface.

## Continue learning

- [Testing behavior from the layer that owns it](/en/notes/go/testing-behavior-boundaries-and-top-down/) — choose the handler, use case, or service that owns a behavior.
- [Errors in Go](/en/notes/go/errors/) — return errors, preserve causes, and make decisions at the right layer.
- Primary book source: Robert C. Martin, *Clean Code, Second Edition*, Chapter 1, “There Will Be Code,” PDF pp.21–22; the opening of the Chapter 3 Grok 3 example, PDF p.69, and the “Future Bob” comment on architectural goals on p.95; Chapter 2 postscript, PDF pp.60–61; Chapter 17, PDF pp.355–368; Chapter 13, “Enter AI; It Will Be Wrong,” pp.326–327.

### Official references for verification

- [GitHub Copilot inline suggestions: responsible use](https://docs.github.com/en/copilot/responsible-use/inline-suggestions) — the stated scope and limitations of Copilot's feature; it does not represent every AI tool.
- [Managing dependencies](https://go.dev/doc/modules/managing-dependencies) — Go module, version, and checksum management.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — common review guidance, not mandatory rules for every codebase.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — a guide for Google's codebase; use as a project standard only if adopted.
