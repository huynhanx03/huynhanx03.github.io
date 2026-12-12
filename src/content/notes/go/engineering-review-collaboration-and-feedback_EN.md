---
title: "Purposeful Review and Collaboration"
category: "Go"
tags: ["golang", "code-review", "collaboration", "teamwork", "maintainability"]
description: "Review changes through behavior, risk, and evidence; give useful feedback, work through disagreement, and share understanding across a team."
updated: 2026-11-27
translationKey: "go/engineering-review-collaboration-and-feedback"
---

A pull request can make a payment flow look cleaner: a few functions have moved, the names read better, and the tests still pass. But if the balance check has moved outside the transaction, two concurrent requests may spend the same funds. A reviewer may also request a different function name simply because they prefer it. Those comments do not carry the same weight.

Useful review starts by understanding which behavior the change is meant to protect. Then we follow the data and state, distinguish a defect from a tradeoff or preference, and write feedback specific enough that the author knows what needs attention and why.

## 1. Review helps a team share an understanding of a change

A review can catch a defect before it reaches users. It can also help others understand a workflow, its data conditions, and the decisions embedded in code. When the author and reviewer examine a change together, knowledge about the system becomes less dependent on one person.

That does not make the reviewer a gatekeeper who can impose every preference. Reviewers have responsibility for the code they inspect; authors are responsible for explaining and completing their changes. Both are trying to produce a good result for users and the codebase.

## 2. The assigned chapters offer two perspectives

Chapter 34 of *Clean Code, Second Edition* warns against knowledge silos and recommends collaborative programming as a way for people to understand one another’s work. Chapter 36 emphasizes respecting colleagues for their professional ethics, standards, discipline, and skill; personal characteristics are not a basis for discrimination.

These are the author’s views and recommendations. The teamwork chapter was first written in 2021 and uses personal experience in its argument. Suggestions such as sharing a room, keeping cameras on, or maintaining six overlapping work hours are therefore not proven laws for every team. We should understand the goal the author wants to protect, then choose a form that fits our team.

## 3. Why are knowledge silos risky?

Suppose only one person knows how to reverse a stuck payment. When that person is away, leaves the team, or is handling another incident, the rest of the team may not know which record is authoritative, which operation can be retried, or what has already committed.

Missing context can also make two people use the same word for different behavior. One person says “the payment is complete” to mean that a request was accepted; another understands it to mean that the money has been posted. Their discussion can go in circles because they have not agreed on which state they mean.

Reviews, pairing, documentation, and design discussions can all expose gaps in shared understanding. The goal is for the team to have enough context to continue safely, not for everyone to know every detail.

## 4. Pairing and mobbing share knowledge by working together

In pairing, two people work on part of a task together; in mob programming, several people solve a change together. As they move from requirements to code, they can discuss why a condition exists, which test protects it, and which choices are still under debate.

This can help when a problem is new, boundaries are unclear, or knowledge is concentrated in one person. The author calls working together—pairing or mobbing—the best way to spread knowledge, because people who understand the connections among one another’s work can coordinate better than a set of silos. This is the author’s argument, not evidence that every change should be done collaboratively. Pairing uses several people’s focus, and a shared session does not replace recording an important decision. Choose the amount of collaboration that fits the uncertainty and risk.

## 5. Being able to cover for one another does not mean everyone must know everything

The author uses a soccer team as an image: when a player falls, teammates fill the gap so the ball can keep moving toward the goal. He compares this with sailors on a warship: each has a job, but also knows how to do some of another person’s work so the ship can keep operating if someone is unable to work. On a software team, the aim is for teammates to take over enough of the uncovered work to keep the project moving. The author warns that losing one person can mean losing an entire segment of knowledge and paralyze the team or organization.

This recommendation does not require every engineer to become an expert in every service. A practical approach is to spread enough knowledge for someone else to continue: knowing where to find information, who owns each area, and how to follow a recovery procedure, supported by short documentation, rotating pairs, and reviews across code areas. Areas with greater impact need more knowledge redundancy.

## 6. Remote collaboration: keep the purpose, choose a suitable form

The author recalls that, during Agile consulting engagements in the early 2000s, he asked managers to put team members in the same room. Some teams said their productivity had improved before coaching even began, simply because they were working together. From that experience, he argues that remote work cannot be quite as productive as working in the same room. This is the author’s recollection and opinion; the passage does not provide a comparative study establishing that claim for every team.

For remote teams, the author recommends creating a “virtual team room”: use collaboration tools, share screens while pairing or mobbing, keep people’s faces visible, and leave audio open as far as practical so the interaction feels more like a shared room. He advises teammates to keep similar working hours, limit the number of time zones, and aim for at least six contiguous hours each day when everyone can work together. To reduce the “windscreen effect”—the tendency to see someone behind a screen as distant or even as an adversary—he recommends meeting in person several times a year; his specific suggestion is one week each quarter.

These are the author’s recommendations, not a standard for every team. What can carry over is reducing delay when discussion is needed, creating shared time for decisions that benefit from interaction, and giving teammates ways to see one another’s work context. Cameras that are always on or six overlapping hours should not become blanket obligations regardless of time zones, disability, privacy, connectivity, or the need for focused work. Teams can use remote pairing, written decisions, asynchronous discussion, or an in-person cadence suited to their circumstances.

## 7. Respect people while challenging their work

Pledge 9 says to respect fellow programmers for their professional ethics, standards, disciplines, and skill; no other attribute or characteristic should affect that regard. The author names differences in gender, sexual orientation, skin color, political affiliation, religious belief, and atheism; he describes software professionals as a community grounded in mutual respect and says that, within the profession, we are programmers first. This is the professional norm the author advocates, not a description of a particular legal rule. During review, evaluate arguments, professional conduct, and changes using evidence; do not infer competence or character from a colleague’s identity.

“The code may record a payment twice when a request is retried because the idempotency key is outside the transaction” describes behavior that can be checked. “You don’t understand transactions” attacks a person and does not help locate the condition that fails. Respect does not require silence about risk; it helps us discuss risk directly without turning the exchange into a personal attack.

## 8. What should a review protect?

A review often needs to examine three layers:

| Layer | Question | Example |
| --- | --- | --- |
| Behavior | Does the change preserve the result users and the system expect? | Can a payment be charged twice when a request is retried? |
| Risk and design | Where can state, access, errors, or a transaction go wrong? | Is the balance check still in the same transaction as the debit? |
| Understandability and change | Can the next person follow the rationale and change behavior safely? | Does a helper name hide the idempotency condition? |

Style and consistency matter too, but a difference that is only a preference is not automatically a defect. Google describes its own code review standard as improving code health over time while balancing quality with continued progress. That is a useful reference for reasoning, not automatically the policy of another repository.

## 9. Read the context before reading every line

Before commenting, find answers to a few questions: What problem is the pull request trying to solve? Where is the existing contract? Does the change touch transactions, APIs, data, or permissions? What evidence did the author add or update? Which parts are pure refactoring, and which parts change behavior?

A good description helps reviewers understand the purpose, choices, and limits of a change. If it is incomplete, ask for the missing context before assuming. A single diff line may not reveal the intent when the call site, transaction, or migration is elsewhere.

## 10. Follow the whole path of behavior

Trace a request from the handler through the use case, adapter, database, and related side effects. See what data is read, when state changes, which errors can be returned, and what the caller can observe.

For Go, this repository’s rule still applies: model/entity/DTO types hold data and trivial accessors; business rules belong in services or use cases. If a pull request moves the decision “is the balance sufficient?” into a model method that also accesses a logger or database, a reviewer should identify which boundary has changed and what follows from it. A plausible function name does not prove that responsibility is in the right place.

## 11. Distinguish a defect, a policy, a tradeoff, and a preference

A **behavioral defect** violates a contract or invariant, such as letting two payments spend the same balance. A **project policy** is something the team has agreed to, such as keeping models data-only. A **design tradeoff** may allow more than one valid solution; explain its conditions and costs. A **preference** says “I like this better” without a concrete effect.

This classification helps the author see which comment blocks the change, which needs discussion, and which can wait. If a reviewer treats every opinion as blocking, the author cannot tell which issue is a real safety condition.

## 12. A useful comment connects the diff to a consequence

A clear comment usually has four parts:

1. **Location and condition:** which code matters, and under what situation?
2. **Consequence:** what can happen to state or the contract?
3. **Basis:** which invariant, data, previous behavior, project rule, or source supports the claim?
4. **Action:** what needs to change or be demonstrated, or is this only a suggestion?

Not every comment needs four sentences. But the author should be able to follow the reasoning instead of guessing what the reviewer is concerned about.

## 13. Ask openly or make a direct suggestion?

If there is a clear fix and the reviewer understands the context, state the suggestion. If evidence is missing or several options may be valid, describe the risk and ask about the author’s choice. A question should not disguise a command.

A comment such as “Could we keep the balance check inside the transaction? If it happens beforehand, two concurrent requests may read the same old balance” offers a direction and explains why. The author can still point to a database constraint that protects the invariant.

## 14. Say what changes the meaning of the diff

Anchor a comment to a specific change. Instead of “this code is hard to read,” say which condition is hidden: “Both branches move the payment to <code>authorized</code>, but the retry path does not check the idempotency key; the second retry may create another event.”

Also distinguish “I don’t understand this yet” from “this is wrong.” If the reviewer cannot see why a branch exists, first ask the author to explain; perhaps the code does not make its reason visible to the next reader. Google’s review guidance likewise recommends courteous comments, explaining the reason, and balancing pointing out a problem with imposing a particular fix.

## 15. Make the required level clear

A review can use simple labels:

- **Blocking:** an invariant or contract is violated; resolve it before merge.
- **Decision needed:** a product or operational tradeoff needs an owner to choose and record.
- **Optional/Nit:** a suggestion that does not change current behavior or risk.
- **FYI:** information for learning or a later improvement.

These labels help prevent misunderstanding, but the team should agree on what they mean. Do not call a security defect a “nit,” and do not mark a comment “blocking” merely because the reviewer prefers a personal style.

## 16. Example comments: same line, different quality

**Unhelpful:** “Don’t do this. Transactions belong in the service.”

The comment does not identify a broken contract and can imply that every transaction must live in one particular kind of service.

**More useful:** “Blocking if this use case allows two payments to use the same balance: the check runs before the transaction, so two concurrent requests may both read 100 and approve an 80 payment. The existing contract serializes the availability check and debit in one transaction boundary. Could we keep that ordering? If a database constraint is the intended authority, please point to it and show how the constraint error is returned to the caller.”

The second comment ties its concern to a condition, state, impact, and next step. It also leaves room for new evidence rather than deciding in advance.

## 17. Not every naming difference should block a pull request

Suppose a reviewer prefers <code>paymentNextStatus</code>, while the author uses <code>nextPaymentStatus</code>. If both are clear, neither breaks an agreed convention, and neither changes an API, this may be only a preference. “Optional: I find A easier to search for in this package; if we do not have a convention, the current name is fine” is enough.

But “style” can sometimes hide a real design issue. If a function called “check” also reads a database and debits money, a reader may miss its side effect. Explain what is hidden; do not label every issue “style” to avoid analyzing it.

## 18. Worked example: review a payment use case refactor

Suppose an account has 100 units available. The system contract says not to approve a payment larger than the available balance. The current use case locks or conditionally updates within a transaction, checks the available amount, records the payment, and writes an outbox event within the same transaction boundary.

A pull request refactors the code to “make it cleaner” by calling <code>CanPay</code> before starting the transaction, then opening a transaction to debit the funds. The author includes a test for one request, and it passes. The reviewer needs to ask whether concurrent requests still have the same behavior.

## 19. Trace two requests to find the risky condition

Suppose requests A and B both ask to spend 80 units. If both read a balance of 100 before either starts a transaction, both may see “sufficient funds.” A then debits 80. When B continues, the database might allow the balance to become -60, reject the update with a constraint, or produce a different result depending on the design.

The review point is not to claim that the database will definitely allow a negative balance. The point to verify is what serializes the read and write, which invariant the database actually protects, and how B’s failure is represented. A single-request test does not answer what happens when operations interleave.

## 20. A review path that can be checked

The reviewer follows the use case and records:

1. Is the balance read inside the transaction or before it?
2. Is there a row lock, serializable rule, conditional update, or constraint that preserves the invariant?
3. Do the payment record and outbox event commit together?
4. If the transaction fails, does the handler return an error rather than success?
5. If two concurrent requests spend the final funds, which outcome does the contract allow?

If the answer is not visible in the diff or repository, ask the author for it. Do not infer that a transaction protects the invariant just because a function is named <code>WithTx</code>.

## 21. Write a comment that blocks the right risk

A comment could read:

> **Blocking —** <code>CanPay</code> runs before the transaction. With 100 available units and two concurrent requests for 80, both may see “sufficient funds” before either debit is written. The contract needs to prevent total payments from exceeding the balance. Could we move the check into the same transaction or conditional update? If the database constraint is the protection point, please identify it and show how the use case maps its error to a caller-visible result.

This comment does not require the reviewer to own the solution. It makes the safety condition clear and invites the author to demonstrate their choice.

## 22. Changing one condition can change the review conclusion

Suppose the service uses PostgreSQL at <code>READ COMMITTED</code> and performs the debit with a conditional update: <code>UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1</code>. If both transactions target the same row, the later updater waits for the first; after the row changes, PostgreSQL rechecks the <code>WHERE</code> condition against the updated version. With a balance of 100 and each request asking for 80, the first request can reduce the balance to 20; the second no longer satisfies <code>balance >= 80</code>. The use case must check the affected row count and map “insufficient funds” according to its contract.

This is specific behavior for PostgreSQL <code>READ COMMITTED</code>, not an assumption about every database or isolation level. If the system uses a different engine or isolation level, read its exact documentation. The reviewer still needs to check whether the payment and outbox share a transaction. [PostgreSQL 19: Transaction Isolation](https://www.postgresql.org/docs/19/transaction-iso.html)

The reviewer should still check whether payment and outbox share a transaction and how the caller distinguishes insufficient funds from a database failure. When new evidence resolves a concern, close that comment instead of continuing to debate the old assumption.

## 23. Keep changes focused by meaning, not line count

Google Engineering Practices describes a small change list as one self-contained change, which helps reviewers reason about impact and avoid missing important points. This guidance describes Google’s workflow, so no line count becomes a universal limit for every repository. A 200-line change in one file may be clear; a similarly sized change spread across several boundaries may be harder to review.

For a payment pull request, separate a rename/move from a transaction behavior change if each part can be reviewed and keep the system valid. But do not split files related to one invariant into pull requests that cannot each be understood or operated safely. Smallness is focus of meaning, not a line-count formula.

## 24. The author is responsible for bringing a comment to a clear state

When receiving a comment, the author needs to understand what the reviewer is pointing out. If the code does not reveal intent, clarify the code or add documentation near the part that needs explanation; a reply only in the review tool may not help future readers. If the author disagrees, explain the contract, evidence, and tradeoff, then ask which other risk the reviewer is considering.

The Go Contribution Guide treats each review comment as something to close: change the code or reply with a reason for not changing it. That advice belongs to Go’s contribution process; other projects may use a different workflow. The transferable principle is not to silently ignore feedback and leave the reviewer unsure whether it was understood, disputed, or missed.

## 25. Disagreement does not need to become a contest

If two people understand the contract differently, put a concrete example beside each view: which input, what initial state, in what order requests execute, and which outputs are allowed. If the remaining dispute is a preference and both choices satisfy design principles, the author can keep their approach under the project’s conventions.

When a product or risk decision remains unresolved, involve the person who owns that decision and record the outcome. A reviewer cannot turn a preference into policy by themselves; the author should not accept a user-impacting risk if that responsibility belongs to another role.

## 26. Review should protect quality while letting changes move forward

Perfect code does not exist. Google describes review in its codebase as balancing improved code health with the ability to make progress; comments that only polish should be marked optional, rather than holding a pull request for days over a minor detail.

On the other hand, progress does not justify ignoring a defect that could mischarge money, expose data, or break a contract. Consider impact, likelihood, detectability, and repair cost. The goal is to let good changes move forward while important risks are resolved or explicitly accepted by the person with authority.

## 27. Share knowledge without turning every review into a required lesson

A reviewer can explain why a lock needs to cover both the read and the write, or point to a path through the codebase. That helps the author and future readers. But a review does not always need a long lecture; when one condition is at issue, state the condition and consequence first.

If a pattern recurs across pull requests, improve the team’s documentation, examples, or conventions. A review comment addresses the current change; reusable knowledge needs to live somewhere the next person can find it.

## 28. Check yourself

You review a payment refactor and see that balance is read before the transaction. Two requests each ask for 80 when the balance is 100. The author says “the tests are green,” but the only test sends one request at a time.

**A way to reason about it:** That test shows one request can succeed in the constructed state; it does not prove the invariant under concurrency. Ask which transaction, conditional update, lock, or constraint serializes or limits the debit; follow how insufficient funds travels through the use case; and ask for evidence through the behavior-owning layer if this contract matters. When the author provides the actual constraint and a trace of both requests, update the review based on that evidence instead of holding onto the original conclusion.

## Continue learning

- [Code quality and engineering responsibility](/en/notes/go/engineering-quality-security-and-responsibility/) — consider consequences, data boundaries, and professional responsibility.
- [Ports, adapters, and data boundaries](/en/notes/go/architecture-ports-adapters-and-data-boundaries/) — locate behavior ownership and dependencies.
- [Testing behavior from the layer that owns it](/en/notes/go/testing-behavior-boundaries-and-top-down/) — choose an entry point that protects a real contract.
- [Naming, functions, and comments in Go](/en/notes/go/clean-go-naming-functions-and-comments/) — improve clarity without treating conventions as language rules.

- Robert C. Martin, *Clean Code, Second Edition*, Chapter 34, PDF pp.580–581, and Chapter 36, PDF p.590.

### Official references for verification

- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — common Go review comments; the page describes itself as a supplement, not a complete review guide.
- [Go Contribution Guide](https://go.dev/doc/contribute) — the Go project’s contribution process, including closing review comments through action or reply.
- [Google: How to write code review comments](https://google.github.io/eng-practices/review/reviewer/comments.html) — courteous comments, explanation, and explicit intent.
- [Google: How to handle reviewer comments](https://google.github.io/eng-practices/review/developer/handling-comments.html) — understand the request, clarify code, and resolve disagreement collaboratively.
- [Google: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html) — self-contained change lists; small means focused, not just few lines.
- [Google: The Standard of Code Review](https://google.github.io/eng-practices/review/reviewer/standard.html) — Google’s guidance on code health, progress, and facts versus preferences.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — Go rules for Google’s codebase, adopted by a team when it chooses them.
- [PostgreSQL 19: Transaction Isolation](https://www.postgresql.org/docs/19/transaction-iso.html) — concurrent read/update behavior at `READ COMMITTED`; applies only when the system uses PostgreSQL and that isolation level.

