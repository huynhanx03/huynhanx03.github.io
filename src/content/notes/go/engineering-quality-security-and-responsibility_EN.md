---
title: "Code Quality and Engineering Responsibility"
category: "Go"
tags: ["golang", "software-quality", "security", "privacy", "professional-responsibility"]
description: "Connect system effects on people with behavioral and structural defects; learn to reason about data, risk, verification, and responsibility when shipping changes."
updated: 2026-11-27
translationKey: "go/engineering-quality-security-and-responsibility"
---

A program can pass its tests and still expose data, wrongly exclude someone from an essential service, or leave a team unable to repair a safety problem. Software quality is therefore more than code behaving correctly in one example. We also need to ask what the system does with people's data, what happens when its parts and users interact, and whether its structure helps the team understand, control, and change that behavior.

The assigned chapters approach the same responsibility from two directions. Chapter 14 of *Designing Data-Intensive Applications, Second Edition* focuses on the social effects of data and decision-making systems. Chapters 28–29 of *Clean Code, Second Edition* focus on the developer's responsibility for behavior and structure. We will connect both levels with a Go example involving logs that expose credentials.

## 1. Two chapters examine responsibility at different levels

DDIA asks how a data decision affects users, people inferred about by the data, communities, and organizational power. Clean Code opens Chapter 28 with a promise not to produce code that harms users, employers, managers, or fellow programmers. The author asks developers to understand what their code does, know that it works, and keep its structure clean enough to recognize consequences. This responsibility depends on knowledge, role, and risk; it is not a promise that a person can foresee every outcome.

These views complement one another. An algorithm can meet a business goal while harming the people it evaluates; a feature can honor product intent but have harmful consequences because of a bug; a workaround can solve today's incident while leaving structure that makes tomorrow's defect harder to detect. Responsibility does not stop at one line of code or one engineering team.

## 2. Start with purpose and consequences

Every system is built to achieve a purpose. It might search, rank, predict, detect fraud, or sell a product. But beyond the intended result, a system can have unintended effects: data is reused, one group is repeatedly excluded, logs are shared more widely than necessary, or an operator trusts a stale observation.

The DDIA author reminds us that technology does not carry a simple moral label by itself; its use and impact need evaluation. That does not make technical design entirely neutral: choices about retention, access, signals used to deny someone, and appeal paths all shape the system's distribution of power.

## 3. “Harm” is broader than a crash

ACM describes harm as negative consequences, especially when they are significant and unjust. Examples include physical or mental injury, unjustified destruction or disclosure of information, damage to property or reputation, and environmental harm. A feature can satisfy its technical specification while causing a different kind of harm that the specification omitted. [ACM Code of Ethics and Professional Conduct](https://acm.org/binaries/content/assets/about/acm-code-of-ethics-and-professional-conduct.pdf)

Harm can be intentional or unintended. If a well-intended action still causes damage, those responsible should mitigate and remedy it where possible. If the system intentionally causes a kind of harm to achieve some goal, the team must state why and consider whether that harm is justified, bounded, and monitored. “The system works” does not answer these questions.

## 4. Ethics is not a checklist to sign

DDIA emphasizes that ethics requires interpretation and rarely has one calculation that settles every situation. The author describes it as a participatory process of reflection that continues through dialogue with affected people and accountability for the result.

A checklist can remind us to ask about sensitive data, affected people, appeal mechanisms, or retention. Checking every box does not prove a decision is fair. We need to hear from people with the least power in the system, examine which records they cannot correct, and reassess after a feature is in use.

## 5. Different predictions have different consequences

A weather forecast can help a community prepare. A prediction that someone may reoffend, default on a loan, be fired, or increase insurance costs can directly affect that person's rights and opportunities. Both may be scores, but who uses the score and which decision depends on it change the risk.

An organization may see a false rejection as cheaper than accepting a risky applicant. The person rejected may lose work, housing, insurance, or financial services. Technical questions therefore include both false positives and false negatives: what happens with each error, who pays its cost, and can the person affected learn about or challenge the result?

## 6. Repeated rejections can become an “algorithmic prison”

A risk label can spread across many decisions. If employers, banks, insurers, and landlords all use the same signal or correlated signals, one wrong prediction can result in rejection after rejection.

Each system may claim it is only optimizing its own costs. In aggregate, however, a person can lose access to multiple parts of social life without a judgment or a proportional appeal process. Reviewing a model should therefore include more than average accuracy; we need to see how decisions travel after the output is reused elsewhere.

## 7. Historical data can encode injustice

A model trained on past data can reproduce patterns in that data. If earlier decisions reflected discrimination, a model can learn and amplify those patterns. Removing a protected field from the inputs may not be enough if the remaining fields are strongly correlated with it.

DDIA's example is that a postal code or IP address can predict demographic characteristics because it reflects where people live and how society is segregated. A feature that looks harmless can still become a proxy. Review its provenance, who is missing or measured incorrectly, how its target labels were created, and how its output affects different groups.

## 8. People affected need ways to respond and correct errors

Algorithms make mistakes too. If a human decision can be appealed but an automated decision cannot, the person affected has less chance to correct a bad record or explain an unusual circumstance.

A responsible system needs to identify who owns the decision, what evidence can explain it, how a user asks to correct data, and what happens while an appeal is reviewed. “The model said so” is not an accountable owner. Even if the system cannot provide a simple reason for every case, it still needs a practical way to review decisions and remedy harm.

DDIA notes that a traditional credit score may rely on concrete borrowing records that a person can ask to correct, although credit agencies do not always make this easy. A machine-learning model may use more inputs that are harder to see, making it harder for the person and reviewer to understand why the score came out as it did. An appeal path needs an accountable owner and a way to inspect and correct relevant records; a form that merely resubmits the same request is not enough.

## 9. A group probability is not an individual's fate

A model can have a certain statistical performance across a dataset and still predict incorrectly for an individual. The questions differ: a credit score often summarizes how one person borrowed and repaid; machine-learning prediction may ask whom that person resembles and how people like them behaved. If the comparison group is a poor fit, its average can be treated as a fact about the individual—a stereotype that may be difficult for that person to challenge.

A country's average life expectancy does not tell us the day a particular person will die; a group's risk rate does not prove that the individual in front of us will behave like the group average.

Read a probability output as an estimate with error, not as certain truth about a person. When a system turns a score into an automatic decision, ask what threshold it uses, what error it accepts, who can review exceptions, and whether users know that the result is only a prediction.

## 10. A feedback loop turns a prediction into a cause

A feedback loop occurs when a system's output changes people's behavior or opportunities, and those changes later become data that the system learns from.

The book's example of credit scores and hiring can be traced like this: financial difficulty lowers a credit score; an employer uses the score to reject a job applicant; unemployment further reduces income and the ability to repay; future data reinforces the original risk label. The model is no longer just observing a situation; it is helping create it.

The author also mentions algorithms reacting to one another in German gas-station pricing, reducing competition. This illustrates how a whole system can behave; it is not a rule that every pricing algorithm colludes. We need to examine the model alongside the people and systems interacting with it.

## 11. Data collection itself needs justification

There is a difference between information a user deliberately provides to receive a service and behavior recorded as a side effect of using that service. In the second case, the organization's goal may differ from the user's.

DDIA analyzes tracking that can help rank search results, recommend products, or improve an interface. Other tracking may serve advertising and long-term profiling. If users are not the paying customers and advertisers provide the revenue, business and user interests no longer automatically align.

## 12. Use “surveillance” as a lens for examination

The author suggests replacing “data” with “surveillance” in a sentence to notice the power and assumptions hidden by technical language. This is an intentionally pointed thought experiment, not a legal definition that every log is surveillance.

That scale is not limited to websites. The book points to connected phones, televisions, voice assistants, baby monitors, and children's toys as devices that can bring sensors into private spaces. It also gives an example in which motion data from a watch or fitness tracker could reveal what its wearer is typing, including a password, at accuracy the chapter describes as fairly good. The example shows how an apparently harmless signal can support a sensitive inference; it does not mean every wearable can read keystrokes.

Use this lens to ask: at what scale is data collected, do affected people know, who actually benefits, how long is it kept, and can it be joined with other data to infer new information? Not all collection is the same; purpose, transparency, necessity, and impact determine the kind of relationship we are examining.

## 13. Consent only matters when people have a real choice

A consent button does not prove that users understand which data is processed or can meaningfully refuse. Users may know little about tracking, find terms difficult to interpret, be unable to negotiate purposes, or lose social opportunities by leaving an essential service. Data inferred from a group can also say something about people who never agreed.

The book's GDPR summary needs current legal precision. The EDPB now describes consent as **one** lawful basis for data processing and lists the conditions for valid consent: freely given, specific, informed, and unambiguous; withdrawal must also be practical. The law provides bases other than consent. We therefore cannot conclude that a feature is lawful just because it has a checkbox, or that consent is the only lawful basis. [EDPB: Consent under GDPR (May 2026)](https://www.edpb.europa.eu/system/files_en?file=2026-11/edpb_guidelines-at-a-glance_consent-regulation_en.pdf), [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)

## 14. Privacy is the right to decide what to disclose

Privacy does not mean keeping everything secret. Someone may willingly share medical data with researchers to help develop a treatment while still wanting to control who can access it, for what purpose, and in which context.

When a company holds the data, some control over disclosure can shift from the individual to the organization. Aggregated data can also reveal sensitive characteristics even when an advertisement targets a group rather than naming a person. Privacy settings are a starting point for controlling visibility; they do not automatically prevent the service from using data internally or making other inferences under its terms.

In the closing pages, the author compares an individual's control over personal data to a shared resource that needs protection: without deliberate care, privacy can erode as many organizations expand collection and surveillance. This does not mean each person must carry the burden alone through a few settings. Widespread surveillance is not an inevitable result of technology; how a system collects and uses data still depends on design, governance, and policy choices.

## 15. Data is an asset, a risk, and a source of power

Calling behavioral data “data exhaust” makes it sound like worthless smoke. DDIA argues that user activity can resemble labor when organizations use it to create revenue; personal data can also be bought, joined with other sources, and used for purposes users did not anticipate.

That value brings risk. Data can be stolen by attackers, leaked by employees, sold when a business fails, compelled by a government, or used by a future government with different values from the present one. “We trust ourselves to use it well” is therefore not enough; consider what happens if the organization, its policies, or the political environment changes.

## 16. Collecting less and keeping data only as long as needed reduces exposure

DDIA recommends collecting only the data needed and deleting it when it is no longer needed. Data that is not retained cannot leak from that storage system, although an organization still needs retention periods appropriate to its purpose, operations, investigations, and legal obligations.

The chapter's closing argument takes this principle one step further: purge data as soon as it is no longer needed, and limit collection from the start. Data that is absent from a system cannot be stolen, leaked, or compelled from that system. This removes one place where harm could arise; it does not replace accounting for other copies, backups, retention duties, or deletion across the full data flow.

The GDPR sets out principles such as purpose limitation, data minimization, accuracy, and not keeping identifiable data longer than necessary for its purpose. These principles give us questions about fields, data flows, copies, backups, access, retention, and deletion; they do not mean “delete all data regardless of obligations.” [GDPR Article 5](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)

## 17. Balance research benefits with people's rights

Medical data can help uncover trends or treatments, while also creating risks of exposing health conditions, discrimination, or re-identification. Saying “the data could save lives” does not settle who may access it, how it must be protected, how long it should be kept, or which secondary purposes are acceptable.

Analytics can also reveal someone's financial or social vulnerability. An organization may use that signal to direct support where it is needed; a predatory business may use it to target people with high-cost loans or low-quality education programs. The same ability to infer can help people or exploit them. Ask who benefits from the decision, who bears the cost of error, and whether the affected person can refuse or correct the profile.

Good design tries to preserve benefits with less data and fewer privileges, defines a specific purpose, protects identity, records changes, and allows audits. If the purpose expands, reassess the legal basis, expectations, and impact rather than assuming that data already collected can be used for anything.

## 18. Law, professional codes, and ethical judgment complement one another

Law sets obligations within its jurisdiction and scope. Professional guidance such as the ACM Code encourages computing professionals to consider social impact, minimize harm, and protect privacy, fairness, and safety. NIST SSDF provides practices for secure software development that can be integrated into an organization's lifecycle; it is not a formula proving that a product is safe.

A system may meet a legal minimum and still create poor choices for users or unanticipated harm. Engineering notes should also not replace legal interpretation. When a decision depends on data law in a particular jurisdiction, bring in someone with legal authority and record the technical assumptions. [ACM Code of Ethics](https://acm.org/binaries/content/assets/about/acm-code-of-ethics-and-professional-conduct.pdf), [NIST SP 800-218, SSDF v1.1](https://csrc.nist.gov/pubs/sp/800/218/final)

## 19. Compare the data era with industrial pollution

DDIA compares the data era with the Industrial Revolution: technology brought large benefits but also pollution, unsafe working conditions, and social harms that were initially poorly controlled. Over time, society built regulations and protections to reduce those harms.

This is an analogy meant to emphasize that data's consequences may require cultural and institutional change; it does not claim the two eras are identical. The practical lesson is not to wait until all harm has happened before asking who should have set limits.

The book connects this analogy to law, self-regulation, and changing social attitudes. Regulation can set boundaries, but an organization should still ask whether it treats every obtainable piece of data as an asset by default. The social impact of technology work is part of professional responsibility; it is not outside the work of people who build systems.

## 20. Code can harm society while benefiting a company

Clean Code recounts that some Volkswagen programmers deliberately wrote code to fool emissions tests, allowing cars to be sold while emitting nitrogen oxides at 20 times the level the EPA considered safe. This is the book's account of the example chosen by the author. He argues that the programmers should be fired and prosecuted, even if they say they did not know the purpose, because they should know what their code does. That is the author's ethical judgment and position, not an independent legal finding about each person's case.

Code can serve an internal target while harming the public; “someone else asked me to do it” does not by itself remove responsibility from a person who knows, or has reason to recognize, its purpose. This is deliberate deception and should not be equated with every bug or difficult decision. The author also asks whether software for weapons systems, gambling, violent games, or pornography can harm society even if it is legal; he offers no formula and leaves the judgment to the developer's conscience. Useful questions are what the code does, what it claims, who bears the consequences, and who can know the truth.

## 21. One unsafe launch can put a public program at risk

Clean Code recounts that the Affordable Care Act required the website to be active on October 1, 2013. The author objects to fixing a launch date in law for a large new system; in his account, Healthcare.gov was activated before it was ready, did not work for months, and its failures nearly put the policy at risk. This is the author's account and causal framing, not proof that every failed launch has comparable political consequences.

The author assigns part of the responsibility to programmers, team leads, managers, and directors who knew the system was not ready but stayed silent. The engineering lesson is that a promised date does not prove readiness: tests, operational capacity, rollback plans, monitoring, and a path for reporting risk all need consideration. We should not infer that one junior engineer can control an entire deployment; responsibility must reflect actual authority, information, and ability to affect the outcome.

## 22. Responsibility grows with authority, but does not disappear for new developers

Clean Code argues that the level of responsibility should reflect experience and authority: mentors and leaders take on added responsibility for the decisions and guidance they own. A new developer does not have the same ability to foresee an entire system as a senior engineer.

Still, “I was just following an instruction” is not enough to ignore clear signs of fraud or harm. Each person is responsible for recognizing what they know, stating what remains uncertain, and raising risks through a suitable channel. People with authority over release or architecture carry greater responsibility because they have more context and power to change the outcome.

## 23. Know enough to make a decision proportional to risk

The author asks programmers to know what their code does and know that it will not cause harm. Read literally as a demand to foresee every consequence, this is impossible for any person. The chapter also acknowledges that a knowledge gap always remains.

The practical lesson is that the evidence required should grow with the severity and reversibility of the consequences. When software can affect lives, money, access, or sensitive data, the team needs more independent checks, smaller rollouts, a limited blast radius, and better ways to stop or roll back. A lower-risk application still needs reasonable checks, but not the same process as a life-critical control system.

## 24. Harm to function: a small error can amplify in a live system

Clean Code recounts that on August 1, 2012, seven of Knight Capital's eight servers were updated while one ran the old software. Eight years earlier, Power-Peg had been replaced by SMARS but was only disabled with a flag, not removed. The new update reused that flag; on the stale server, it enabled Power-Peg and triggered continuous trades. The book gives more than $7 billion in unwanted stock purchases during the first 45 minutes, followed by a $460 million loss when the positions were sold; the author says the company had only $360 million in cash and concludes that “they were bankrupt.” These are the chapter's figures and wording; do not turn “bankrupt” into a verified legal status without checking an independent source.

It took 45 minutes to stop the faulty server. The important chain is: inconsistent deployment + retained old code + changed flag meaning + an assumption that all servers matched → old behavior activated in a new environment. A single flag does not explain the whole risk; deployment state, configuration, mixed versions, and stop mechanisms are all part of the system.

The chapter also invokes Toyota software that could cause unintended acceleration. The author writes that investigators found the software could cause it and “probably had done so”; he cites as many as 89 deaths and additional injuries. Keep this as the book's account rather than turning it into an independently verified investigative conclusion. The engineering point is to consider failure paths and stop mechanisms when consequences are severe, not only the happy path. The author also mentions situations that can look lower risk: a dropped emergency message in a chat app, stolen personal information from a website, or a functional defect that drives customers away. Do not assess possible harm only by a label such as “chat app” or “shopping cart”; ask who depends on it and what is at stake.

## 25. Harm to structure makes systems harder to understand and repair

Knight Capital also illustrates a structural problem: disabled code was not removed, a flag gained a new meaning while still activating old code, and the team assumed servers would match. Clean Code also points to widespread global variables as something that can make a system harder to understand.

Structural harm is anything that makes source code difficult to read, understand, change, or reuse. Tangled code widens the gap between what we think the system does and its actual behavior. It also weakens our ability to know and prevent risk; maintainability is not merely an aesthetic preference of the engineering team.

Clean Code lists refactoring, testing, recognizing bad code, decoupling designs, creating suitable architectural boundaries, and applying both high- and low-level design as disciplines to learn. The author adds that senior developers should help newer developers learn and uphold those disciplines. This is the professional standard he advocates; it does not prove that one particular architecture fits every system.

## 26. An emergency patch may be needed, but it needs an end condition

The author does not forbid a quick fix when a production incident is causing harm. If a small change is the safest way to restore service, it may be right to make it now rather than wait for a large refactor.

But “temporary” needs to mean something. Record the remaining risk, owner, completion condition, and review time; add signals that reveal whether the workaround has side effects. Do not build a pile of new behavior on top of a known hard-to-understand workaround without first fixing it or explicitly accepting its remaining risk.

## 27. “Soft” means easy to change, not undisciplined

Clean Code describes software as having two values: the behavior it provides and its “softness,” which lets people change that behavior at a reasonable cost. If its structure makes each new requirement require a broad rewrite, the system no longer serves the reason we chose software instead of a fixed machine.

The author offers a thought experiment: between a program that works but cannot be changed and one that is wrong but easy to change, the second can be made correct; the first becomes useless when requirements change. He therefore argues for prioritizing changeability except in genuinely urgent situations, illustrated by a production disaster costing the company $10 million per minute. He argues that a startup is not automatically such an emergency: once users see the product, teams often discover that their assumptions were wrong and need to change it.

This is the author's strong argument, not a law that applies identically to every system. Current behavior still has to meet its requirements; softness helps us adjust it as our understanding changes. If an emergency requires accepting poor structure, limit its scope and return to it after containing the harm.

## 28. Rigidity, fragility, and immobility are three kinds of being stuck

Clean Code describes good structure as making a system easy to test, change, and reuse: changing one part should not break another, changing one module should not force massive rebuilds and redeployments, and high-level policy should stay separate from low-level details.

Chapter 29 names three forms of bad structure:

| Form | What it looks like | A review question |
| --- | --- | --- |
| Rigidity | A small change forces most of the system to be recompiled, rebuilt, or redeployed; integration costs more than the change itself. | Why did this change spread beyond its contract? |
| Fragility | Changing one behavior forces changes across many modules; another behavior may then break silently and get deployed. | Which hidden dependencies connect these parts? |
| Immobility | A behavior that should be reusable cannot be separated from its old system. | Which dependencies prevent this logic from standing alone? |

These smells can arise from dependencies between source code and data; the book proposes dependency management through design principles such as SOLID. The p.547 footnote points to *Clean Arch* and *PPP02* for fuller descriptions; Chapter 29 names SOLID and its role but does not teach each principle in full. Nor does that make one architecture right for every team. A system can pass functional tests and provide its features while still having these problems. Tests protect some stated behaviors; they do not automatically prove that the structure is easy to change or a module is truly independent.

The author calls a system that is nearly impossible to manipulate “worthless” and recalls teams proposing a complete rewrite. This emphasizes the cost of poor structure; before deciding to rewrite, a team still needs to identify which dependencies actually block change and compare that with replacement costs.

## 29. Read the urgency/importance matrix as an argument, not a measurement

The figure on page 548 places urgency on the vertical axis, importance on the horizontal axis, and divides the space into important/urgent, important/not urgent, unimportant/urgent, and unimportant/not urgent. The chapter introduces the matrix with a statement attributed to Dwight D. Eisenhower: urgent matters are not important, while important matters are not urgent. The author proposes “the greater the urgency, the less the relevance” as an engineer's motto. He treats urgency as short-term and importance as long-term; from this he puts structure in the important category and behavior in the merely urgent one, then says engineers should keep structure clean while implementing behavior their boss requests. This is the author's prioritization argument, not a measurement produced by the matrix.

|  | Important | Not important |
| --- | --- | --- |
| Urgent | A safety incident is harming users; reduce harm now. | A short deadline with low impact and easy reversibility. |
| Not urgent | Clean module boundaries, reduce deployment risk, improve changeability. | Work with little impact that need not interrupt current priorities. |

The situations in the table are examples created for this note; the book presents the four categories and its urgency/importance argument. The author's framing is not a rule that every behavior bug is merely “urgent” while structure is always “important.” Incorrect behavior harming users can be both urgent and important, and structural work may also have a deadline. Consider actual impact, time, reversibility, and risk instead of using the matrix to delay restoring safety.

## 30. Red–Green–Refactor uses tests as a design step

The author resolves the tension in “make it work, then make it right” with tiny steps. If we begin with a story, get that story working and fix its structure before taking the next one. But a story is still too large; the unit should be one test: make the current test pass, improve the structure of the code that passes it, and only then work on the next test. This avoids waiting until the end of a project to do one large cleanup.

Chapter 28 also names TDD, test-and-commit-or-revert, and small bundles as disciplines for knowing what code does. Chapter 29 treats Red–Green–Refactor as a design technique because tests help define a contract and allow safer structural change, rather than serving only as a final checking step.

This is the author's argument for professional discipline, not a rule that every team must choose the same method. Whatever workflow we use, tests need a trustworthy expected behavior and should go through the layer that owns it. See [testing behavior from the layer that owns it](/en/notes/go/testing-behavior-boundaries-and-top-down/) and [AI-assisted coding with evidence](/en/notes/go/ai-assisted-coding-and-verification/).

The author goes further: he predicts that TDD or a similar discipline will soon become a minimum professional standard because society increasingly depends on software and customers will demand it. This is his forecast and normative position, not data showing that every team already agrees. Tests also increase confidence only within the behaviors and assumptions they check; they do not give absolute knowledge of every situation.

## 31. Do not let known defects become the foundation for new features

The second Clean Code oath promises to do one's best and not knowingly let defects in behavior or structure accumulate. It is not a promise to “never have a bug”; it rejects getting code to work, treating that as done, moving to the next feature, and leaving an increasingly tangled history that becomes harder to change.

The author argues that pressure does not come only from a boss tapping a foot; programmers also tie their self-worth to feature speed. He recounts students rushing to make throwaway class projects work anyway. This is the author's observation and explanation, not a psychological measurement of every team.

In practice, a team may delay a defect because of risk, timing, or an external dependency. In that case, record the impact, reason for delay, risk limits, and the person authorized to accept the decision. Turning a deliberate delay into “nobody knows who owns it” is how defects accumulate silently.

## 32. Engineers are stakeholders too

Developers have a stake in the system's success and expertise to recognize problems in structure, testing, and operations. The author argues that engineers therefore have both the rights of stakeholders and a professional duty to keep behavior and structure from causing harm. He says a boss cannot take that responsibility away; if told to add features while ignoring structure, an engineer should push back. The chapter uses deliberately harsh language about people who only want to be told what to do; read that as the author's rebuke, not as guidance about compensation or personnel decisions.

In a real organization, people do not have equal ability to object; a junior developer, contractor, or someone under financial pressure may not have the authority of a manager. Clean Code treats direct discussion with management as a professional skill to learn; its closing dialogue models explaining that postponing cleanup will slow later feature work. This is the author's teaching scenario, not a guarantee that every manager will agree or every workplace is safe for confrontation. A useful approach is to present a specific risk, observable evidence, possible consequence, harm-reduction options, and the decision needed from someone with authority. If the risk remains unaddressed, use the appropriate escalation or incident policy and record the decision.

## 33. “Do your best” permits tradeoffs, not pretending risk is absent

Chapters 28–29 acknowledge times when structure must bend to a schedule: a quick fix may be needed for a trade show, and a nearly clean but imperfect system may still ship when customers are expecting it tomorrow. Good quality does not mean every system must be perfect before release.

The Chapter 29 promise is to do one's best and not knowingly let behavioral or structural defects accumulate. A tradeoff may temporarily accept imperfect structure, but the author rejects repeatedly adding new behavior on top of known structural defects. The closing dialogue gives a concrete reason: clean up accumulated structural problems first so the next feature is easier and delivery does not continue to slow. In practice, state the remaining risk, who accepts it, when it will be addressed, and how users are protected; that is an application for a team, not a required script.

## 34. Go example: debug logs expose an authorization token

Suppose Go middleware writes complete headers and bodies to centralized logs for debugging. A valid request carries <code>Authorization: Bearer …</code>; the token remains valid for ten more minutes. Logs are retained for 30 days and have more readers than the authentication service. During the normal request, the API still returns the right result, but a secret has crossed into a different boundary and is stored longer than needed.

| Step | What happens |
| --- | --- |
| Input | A request carries a bearer token and personal data. |
| Processing | Middleware records the raw header/body before the handler runs. |
| State change | The logging system retains a copy for 30 days; a larger group can read it. |
| Possible consequence | An unauthorized log reader could use the token while it is valid; the copy also increases damage if logs are exposed. |
| Safer change | Record request ID, route, status, and duration; remove token/cookie values, limit fields, access, and retention. |

Changed condition: the request enters an error path. If redaction occurs only on successful responses while error logging writes the raw body, the token still leaks. A meaningful check goes through middleware/handler on success and failure, confirms the response contract is preserved, and verifies that emitted logs do not contain the token. These are scenarios to design, not tests run here.

The OWASP Logging Cheat Sheet also advises against directly logging access tokens, session identifiers, passwords, and sensitive data. Redaction is only one part of the control: access, storage, retention, and log copies need limits too. [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

## 35. Put business rules and security boundaries in the right place

In Go, deciding whether a request is allowed, which data is stored, which error is returned, and which action is audited belongs in the handler, service, or use case that owns that behavior. A model holds data; it should not call a logger, enforce authorization through side effects, or call another service.

Clear boundaries help us identify which component can read sensitive data, which can emit logs, and where redaction must happen. Service-account permissions, log-reader access, retention, and code boundaries should agree; a function named <code>sanitize</code> is useless if another path still writes raw data.

NIST SSDF recommends integrating secure development practices into the software lifecycle. The ACM Code also emphasizes protecting data from unauthorized access and collecting only the personal information needed. These sources help place controls in process and architecture; they do not prove that a single redaction function completes a security review. [NIST SSDF v1.1](https://csrc.nist.gov/pubs/sp/800/218/final), [ACM Code of Ethics](https://acm.org/binaries/content/assets/about/acm-code-of-ethics-and-professional-conduct.pdf)

## 36. Go review practices are tools, not substitutes for judgment

Go Code Review Comments collects common review comments, while the Google Go Style Guide describes conventions for Google's codebase. They can suggest review questions about clarity, error handling, and maintainability; apply organization-specific rules only if the repository has adopted them. No style guide decides what data a system is allowed to collect.

For this system, keep the agreed rules: model/entity/DTO types hold fields, tags, and trivial accessors; business rules belong in services or use cases; tests start from the layer that owns behavior. These are repository design boundaries, not conclusions derived from every recommendation in a style guide. [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments), [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html)

## 37. DDIA's final chapter places engineering in the whole book

The DDIA summary revisits how earlier chapters moved from system requirements, data models, storage, encoding, replication, sharding, and transactions to distributed failures, consensus, batch, streams, and system integration. The final chapter does not replace those mechanisms; it adds the question of who they serve, who bears their risks, and what power the data creates.

Reading the technical topics through this lens shows why responsibility is not a separate “ethics” chapter detached from design. Retention, backups, replication, analytics, event streams, and access all affect how many copies of data exist and how it can cause harm. Each insight must lead back to a particular design, not stop at a general slogan.

The closing asks engineers to use their skills toward a world that treats people with humanity and respect. This is a direction for professional judgment, not an operational guarantee. It becomes concrete when a team chooses what to collect, who may use it, how long copies remain, and how people can challenge consequential decisions.

## 38. Check yourself: where does a shortcut cause harm?

A debug log records a raw authorization header to investigate a fault. The token remains valid for ten minutes, logs are kept for 30 days, and more people can read them than the original service. The main API behavior still works. Identify who is affected, which state creates risk, what evidence shows that a boundary was crossed, and how to verify that the fix does not remove the ability to diagnose the fault.

**A way to reason about it:** the request moves from the client through middleware; the middleware copies the token into the log store; that store has a different access set and retention period. The risk is therefore not only whether the API crashes, but who can use the copy before expiry and what happens if the logs are exposed. A fix can record a request ID and minimal metadata, redact before every log branch, limit access and retention, and preserve a diagnosis path that does not need the token. Check the handler/middleware on both success and error, confirm the response remains correct and the secret never appears in emitted logs; the final retention policy must match applicable law and policy.

## Continue learning

- [Testing behavior from the layer that owns it](/en/notes/go/testing-behavior-boundaries-and-top-down/) — choose an entry point that checks the contract and side effect.
- [AI-assisted coding with evidence](/en/notes/go/ai-assisted-coding-and-verification/) — separate requirements, test oracles, implementations, and version sources.
- [Service error and recovery policy](/en/notes/go/service-errors-and-recovery-policy/) — put retry and error decisions at the behavior-owning boundary.
- Book sources: Martin Kleppmann, *Designing Data-Intensive Applications, Second Edition*, Chapter 14, PDF pp.609–626; Robert C. Martin, *Clean Code, Second Edition*, Chapter 28, PDF pp.538–544, and Chapter 29, PDF pp.545–551.

### Official references for verification

- [ACM Code of Ethics and Professional Conduct](https://acm.org/binaries/content/assets/about/acm-code-of-ethics-and-professional-conduct.pdf) — harm, privacy, fairness, and professional responsibility.
- [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng) — data-processing principles and lawful bases.
- [EDPB: Consent under GDPR (May 2026)](https://www.edpb.europa.eu/system/files_en?file=2026-11/edpb_guidelines-at-a-glance_consent-regulation_en.pdf) — current guidance on conditions for valid consent.
- [NIST SP 800-218, SSDF v1.1](https://csrc.nist.gov/pubs/sp/800/218/final) — secure development practices that can be integrated into an SDLC.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) — common Go review guidance, not a mandatory standard for every repository.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — a style guide for Google's codebase; use it when the project adopts it.
