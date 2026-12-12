---
title: "Software Craftsmanship, Social Responsibility, and the Oath"
category: "Go"
tags: ["golang", "software-craftsmanship", "professional-responsibility", "software-safety", "ethics"]
description: "From software’s history and social influence to ten professional commitments; learn to verify risk, speak up, and make responsible release decisions."
updated: 2026-11-04
translationKey: "go/software-craftsmanship-and-social-responsibility"
---

A team is preparing a new release of a Go payroll service. During testing, they find a known defect: if the bank accepts a transfer but its response is lost, a worker may send the instruction again and pay an employee twice. The release date has already been promised to a customer. The question is no longer only, “Does the code run?” The team must identify who could be affected, what has been demonstrated, how harm could be prevented or detected, and who has authority to accept any remaining risk.

The main analysis follows Part IV, “Craftsmanship,” of *Clean Code, Second Edition*—an abridged and edited excerpt from *Clean Craftsmanship*. To explain the commitment to continued learning, the note also uses the foreword’s study advice and the reproduced first-edition introduction (PDF pp.14, 18–19). These are not Go programming instructions. The author connects the history of programming with software’s growing influence, then proposes a ten-part oath. We will preserve the force of that argument while checking its incident examples and translating its promises into engineering habits we can observe.

The reproduced introduction also draws two doors: the one marked good code has few signs of a reviewer stopping in confusion, while the bad-code door is surrounded by them. Its caption jokes that “WTFs per minute” is the only valid measure of code quality. Read this as a cartoon about reader friction, not a metric for ranking developers or teams. In the payroll example, code that feels easier to read still does not prove that a worker cannot send a duplicate transfer; we need to trace transfer state and the retry boundary.

## 1. Responsibility begins with the people who bear the consequences

Return to the payroll service. A request may have succeeded at the bank even though our program timed out. A timeout says that we did not receive a response in time; it does not prove that the bank failed to transfer the money. If a worker marks the payment “failed” and creates a new instruction, one employee may be paid twice. If the worker marks it “successful” just because it sent the request, the employee may receive nothing.

Before discussing a programmer’s character, describe the behavior and consequences concretely:

- **Who is affected?** Employees receiving their pay, accounting, the bank, the operations team, and the service’s customers.
- **What do we know?** We can reproduce the case where the bank accepts a transfer but the response is lost; the worker does not pass a stable idempotency key.
- **What is still unknown?** Whether a production payment has already been duplicated, how long the provider retains an idempotency key, and how long reconciliation takes to find a discrepancy.
- **How could we limit harm?** Pause unsafe retries, reconcile uncertain transfers, use a stable key for each payment, limit the canary, and assign someone to monitor it.

Professional responsibility is not a vague feeling of guilt. It begins by turning an unclear risk into states, affected people, evidence, and actions that can be checked.

## 2. Turing and the story of where programming began

The author opens by saying that the software profession began in the summer of 1935, when Alan Turing started his paper on the Entscheidungsproblem. This is a way to frame a story of origins, not a universally accepted starting date. The bibliographic record for *Proceedings of the London Mathematical Society* says that “On Computable Numbers” was received on May 28, 1936, presented in November 1936, and published in the 1936–1937 volume. Turing’s design for the Automatic Computing Engine (ACE) was a different, later work.

The excerpt then says that Turing wrote programs for ACE in 1945 using machine language; the author describes the notation as binary with base-32 numbers. With almost nobody else having written programs like these, Turing had to develop ideas such as subroutines, stacks, and floating-point numbers to solve problems. This detail shows that early programmers were not merely writing instructions for a finished machine: they also had to invent ways to organize and represent computation.

The point the author wants us to keep is not an anniversary date. In his report on ACE, Turing identified two needs: many capable people would be needed for the new computing work, and the team would need to maintain discipline so it did not lose track of what it was doing. The second point matters especially to software teams. As programs grow and more people change them, individual ability cannot replace shared conventions, checks, and an explainable record of decisions.

Here, **discipline** does not mean mechanical obedience to rules regardless of context. It means making decisions verifiable: state assumptions, keep contracts clear, run suitable checks, record what remains unknown, and correct course when new evidence appears. An engineer may be very capable, but if nobody can explain what the system did after an incident, the team can still repeat the failure.

## 3. “Perpetual inexperience” is a hypothesis, not a census

To explain why the profession kept needing more people, the author sketches a timeline from machines and programming languages to the size of the workforce. These are his order-of-magnitude estimates, not official statistics:

| Point in the story | Author’s estimate | What is changing |
|---|---:|---|
| Around 1945 | Computers and programmers are both O(1) | A very small group builds programs along with much of the infrastructure that is still missing. |
| Around 1960 | O(100) computers and O(1,000) programmers | Computers are still large, expensive, and mostly limited to the military, government, and major companies; higher-level languages and compilers begin to broaden programming. |
| Around 1965 | O(10,000) computers; if each needs about ten staff, O(100,000) programmers | Transistor machines and the minicomputer market make computers accessible to more businesses. |
| Around 1975 | O(1,000,000) computers and programmers | Demand exceeds the number of people with mathematics, science, or engineering backgrounds; companies recruit from other professions. |

The technological milestones help explain some of that expansion. At first there were no operating systems, frameworks, or function libraries as we know them; a single machine could require a dozen or more programmers just to keep it running. The author describes improvements in vacuum tubes that made larger computers possible; Grace Hopper’s work on higher-level languages and compilers; and the appearance of languages such as COBOL, FORTRAN, ALGOL, and LISP. Transistors made computers smaller and less expensive; integrated circuits helped enable minicomputers. Meanwhile, SIMULA 67, structured programming, C, and Unix changed how programs were organized. Each new layer of tools made new work possible, but also made computers accessible to more organizations and people.

A few figures show the scale of change in the author’s account. By 1960, IBM had sold 140 machines in its 700 series; by 1965 it had produced more than 10,000 transistor-based IBM 1401 computers, renting them for about $2,500 a month and bringing computers within reach of more medium-sized businesses. In 1966, IBM was producing 1,000 System/360s each month; a Model 30 could address 64 KB of memory and execute 35,000 instructions per second. In the late 1960s and early 1970s, DEC sold 50,000 PDP-8 systems and hundreds of thousands of PDP-11s; by the mid-1970s, dozens of companies were selling minicomputers. The author uses these milestones to illustrate a growing market; they are not a unified census of the whole industry.

The author also rejects the prediction that new technology would reduce the demand for programmers. He lists FORTRAN, C, Unix, object-oriented programming, C++, Java, C#, Ruby, functional programming, and AI among technologies expected to slow that growth; in his account, each new layer instead let more people and organizations participate, so demand did not fall. This is the author’s general thesis, not a comparative causal study; the excerpt does not test its prediction about AI with data.

In the author’s account, early programmers were often scientists, mathematicians, or engineers who already had professional experience. As demand grew faster than the number of computer-science graduates, companies recruited accountants, clerks, planners, and others with technical aptitude. He also recalls from his own U.S. experience that the next generation of programmers, mostly men, grew quickly; the proportion of women he encountered fell between two jobs. This is a personal account of workplaces he knew, not data that describes every country or the whole profession.

He gives two specific observations behind that account: his first programming job in 1969 had a couple dozen programmers, roughly one-third to one-half of them women; ten years later, another company had about fifty programmers but perhaps three women. He says women did not begin leaving the field in large numbers until the mid-1980s. These are his recollections of a few U.S. workplaces; they cannot establish the cause or a profession-wide trend. He also recalls a starting salary of $7,200 a year in 1969 to illustrate his claim that programmers were relatively inexpensive then; this is not a salary comparison adjusted for inflation.

The author estimates that the number of programmers grew at least a millionfold from 1945 to 1975. If there were roughly one hundred million people programming in 2025, going from 1 to 100 million in 80 years would mean about 27 doublings, or nearly one every three years. But the author says the rate had slowed and chooses to guess at about one doubling every five years. From that growth model, he infers that if the rate continues, roughly half of the workforce will have fewer than five years of experience. He calls this condition “perpetual inexperience.”

Read the claim within its stated scope: the author explicitly calls it his guess, especially when counting people who write VBA. It is not a global census of the profession, and it does not prove that every team or company lacks experienced people. The “half have under five years” conclusion follows only if growth is steady and the definition of a programmer stays consistent. The excerpt does not establish those conditions as measured data. The author also estimates that there are about 63 programmers who need to learn from each person with 30 years’ experience, including about 32 new programmers; that, too, follows from his chosen growth model rather than from measured mentor ratios at companies.

The practical question is still useful: if the industry keeps bringing in new people and technologies keep changing, how does experience become a team asset instead of staying in a few people’s heads? “Hire mentors” is not enough. Code review, operating instructions, test examples, decision records, onboarding, and pairing help knowledge travel in repeatable ways. They do not replace experience; they help newer engineers reach it without waiting for one particular person to be free.

## 4. Social images change along with software’s influence

In the excerpt, the author uses films, advertisements, memories from his career, and an encounter with a fan at Mojang to describe programmers’ changing image. In the early 1970s, in the films and advertisements he remembers, computers were prominent while programmers were little known; the “nerd” image began to spread. *WarGames* (1983) made a computer-savvy teenager the person who prevents catastrophe; *Short Circuit* (1986) showed a robot’s creator helping it learn wisdom; *Jurassic Park* (1993) cast a programmer as a villain; and *The Matrix* (1999) turned the ability to read and understand code into a power to save the world. The author summarizes this changing role as a shift from villain to hero. These are his recollections and cultural interpretation, not a representative survey of society’s view of the profession.

He adds that in 2014 a boy at the Mojang office recognized Jens Bergensten, asked for his autograph, and asked about programming. To the author, working programmers had become role models for children. The following year, during testimony to the U.S. Congress about Volkswagen emissions-test cheating, Volkswagen North America CEO Michael Horn attributed the software to “a couple of software engineers.” The author sees that statement as an attempt to shift organizational responsibility onto a few individuals; at the same time, he acknowledges that programmers wrote the deceptive code. This example is the author’s argument about responsibility on both sides. It does not by itself prove each person’s intent or replace the Volkswagen investigation record.

The anecdotes still point to a meaningful change: software authors are no longer invisible behind the machine. Users may depend on a system without knowing who designed its retry policy, access rules, fraud detection, or recovery process. When a technical decision has harmful consequences, an organization may try to blame “one programmer.” Conversely, the person who wrote the code cannot assume that every consequence belongs only to management.

We need to hold both ideas together: the person who writes or reviews a change is responsible for their own choices; the organization is responsible for the authority, requirements, schedule, reviews, alerts, and safety mechanisms it creates. Identifying a specific defect helps us fix it. Turning one person into a scapegoat often hides the conditions that let the defect escape and recur.

## 5. Software has become part of ordinary life

The author says programmers “rule the world” because software coordinates ordinary activities such as reminders, calendars, messages, photos, and calls, as well as less visible systems: car engines, brakes, and steering; cooking, laundry, and heating; bank records, bill payments, deliveries, electricity, water, and gas. He opens this argument by claiming that there are more computers in the world than people, then says many people in the Western world interact with software every waking minute, sometimes while asleep. The excerpt provides no counting method for the number of computers, so treat it as the author’s rhetorical premise rather than a statistic that can be reproduced from these pages. His claims that nothing happens in society without software and that programmers rule the world are also deliberately exaggerated. Programmers do not set society’s laws or control every system; they implement human decisions in systems built by many teams, businesses, and public bodies.

What we should keep is the **degree of dependence**. A backend defect can corrupt an account balance; an embedded-software defect can affect machinery; a deployment failure can prevent a public service from reaching people. The closer a system is to essential infrastructure, health, finance, or basic access, the more carefully we need to trace how faulty behavior can spread and how to stop it.

“Harm” also includes more than injury or a crash. A data leak, an account wrongly locked, money held longer than promised, a missed case, an unchallengeable decision, or an operator being unable to see the true state can all cause harm. The ACM Code of Ethics describes avoiding harm as a responsibility to affected people, including mitigating and remedying unintended harm. It is ACM’s professional code, not a law that applies to everyone or a certificate that proves a system is safe.

In Chapter 1, Martin warns that if software professionals do not take responsibility for quality and consequences, society may respond with increasingly strict laws and limits. He doubts that writing more rules alone will solve the problem, and puts the emphasis on professional responsibility. This is the author’s prediction and argument, not an established conclusion about the effectiveness of law in every industry. For a backend team, an actionable step is to make the risk, evidence, mitigations, and decision authority clear; the specific legal obligations still depend on the system and where it operates.

## 6. Read catastrophe stories through their mechanisms and evidence

The author’s examples create urgency, but they are not all the same kind of failure. Some involve sensors and control; some involve an interface between two teams using different units; some involve tests that did not represent the real environment; some show the consequences of uncontrolled deployment. His blanket statement that these disasters were “caused by programmers” is a moral warning, not the investigations’ shared root-cause classification. Reducing every case to “programmers caused it” removes the technical lesson.

### 737 MAX: more than hardware exposing a software weakness

The Lion Air Flight 610 and Ethiopian Airlines Flight 302 crashes killed 346 people aboard the aircraft. The U.S. House investigation identified a chain involving technical design flaws, faulty assumptions about pilot responses, and management failures at both Boeing and the FAA. MCAS could receive a high angle-of-attack reading from a single sensor; a faulty input could lead to repeated nose-down stabilizer trim commands. Pilots faced multiple alerts and a situation about which they had not been adequately informed.

The book’s phrase “a software weakness exposed by a hardware failure” is therefore too compressed to serve as a complete explanation. A bad sensor reading was one part of the path, but the outcome also depended on design choices, hazard analysis, pilot information, certification, and organizational change management. A sensor fault becomes catastrophic only when other layers fail to stop it.

### Schiaparelli: a saturated measurement became a false attitude

During its 2016 descent to Mars, Schiaparelli’s inertial measurement unit briefly encountered a rotation rate outside its measurement range. While the saturation flag remained active, the guidance, navigation, and control software integrated a rate assumed to equal the saturation threshold. According to ESA’s inquiry, the estimated attitude error reached about 165 degrees. Combined with later radar data, this led the computer to estimate the wrong altitude and enter landing states too early. The parachute and backshell were released, the thrusters ran for about three seconds instead of 30, and the lander fell from roughly 3.7 km.

This was not simply a computer that “thought it had landed.” The chain involved an out-of-range signal, how the software interpreted the saturation period, sensor fusion, and mode transitions based on a faulty estimate. The lesson is to test mode boundaries, error states, and transition sequences—not only each module when its inputs are normal.

### Mars Climate Orbiter: two teams understood the same number differently

NASA’s 1999 Mars Climate Orbiter investigation identified a ground program that produced thruster data in pound-seconds while the interface specification required newton-seconds. Navigation software used the data as if the units were correct and underestimated the trajectory effect by a factor of 4.45. The spacecraft entered the Martian atmosphere on the wrong trajectory and was lost.

This was a contract failure between components and teams, not “English units” somehow travelling into the spacecraft by themselves. A `float64` may store a number precisely and still give it the wrong meaning. Units, timing, valid ranges, and field semantics need to be written into schemas or contracts, checked at boundaries, and tested end to end.

### Ariane 5: testing parts in isolation was not enough

Ariane 5’s maiden flight lost guidance about 37 seconds after the main engine ignition sequence began—roughly 30 seconds after liftoff. The ESA/CNES inquiry board attributed the failure to specification and design errors in the inertial reference system software, together with analysis and testing that did not adequately represent the real flight-control system. An alignment function that was needed before flight continued running after liftoff; an out-of-range value caused a numeric-conversion error and processor shutdown, while the redundant system running the same software did not restore guidance.

This example is often shortened to “a 64-bit float overflowed when converted to a 16-bit integer.” The numeric type is the nearest mechanism, but we should also ask: Why was a function no longer needed still running in flight? Why was an assumption from an earlier trajectory carried forward? Why were two machines running identical software treated as independent backups? Which test should have driven Ariane 5 data through the whole system? These questions turn one defect into lessons about assumptions, reuse, and system testing.

### Therac-25: a race condition was one part of a safety chain

Nancy Leveson and Clark Turner’s study records six severe radiation overdoses involving Therac-25 between 1985 and 1987; the report says some people died and others were seriously injured. Attribution of individual deaths requires care: one patient in the report died of cancer, although the overdose could have caused serious injury; other patients died after receiving excessive doses. A software race condition was one of the mechanisms involved, not one bug that explains all six incidents. The study also examines software design, the interface and error messages, the lack of independent hardware protection, overly optimistic risk estimates, and how the manufacturer responded when clinics reported incidents.

So we should not treat “one race condition killed three and injured three” as a complete explanation. We must distinguish the number of incidents, the mechanism involved in each incident, and the system factors around them. In a product that can injure people, a software interlock should not be the only protective layer when an independent mechanism can prevent the hazardous state.

## 7. Some catastrophes begin at an interface or in a process

### Knight Capital: old code, inconsistent deployment, and missing safeguards

On August 1, 2012, Knight Capital’s order router sent millions of erroneous orders over about 45 minutes, costing the company more than $460 million. The SEC found that old Power Peg code remained on servers; a flag was reused for new code; one of eight servers did not receive the new code; there was no adequate second-person deployment check; and automatic controls were not strong enough to stop the erroneous orders from continuing to reach the market.

Thus, “reusing a flag activated dead code” describes one link, not the whole cause. Deployment consistency, output controls, risk limits, and incident response all mattered. A correct build on seven servers does not make the eighth correct; an alert nobody acts on is not an effective operational alert.

### Healthcare.gov: a failed launch was not one bug

GAO reported that users faced widespread performance problems when Healthcare.gov and its supporting systems launched. CMS had not planned enough capacity, known coding errors were not adequately corrected before launch, some functionality was missing, and program oversight needed improvement. After capacity increases, additional quality reviews, and system completion work, performance problems were significantly reduced.

The book describes the software failure as nearly overturning a controversial U.S. healthcare law. That is the author’s rhetorical framing; the GAO report identifies the technical and management problems above, not a conclusion that the website nearly caused the law to be repealed. When citing a historical example, state what the investigation establishes and keep the storyteller’s interpretation separate.

### Toyota: a claim in the book that the official investigation did not confirm

The excerpt says a Toyota stack-overflow bug caused unintended acceleration and may have killed 89 people. This is a claim to verify, not a fact to copy. In the NHTSA–NASA investigation of unintended acceleration, NASA found no electronic flaw capable of producing the large throttle opening needed for dangerous high-speed acceleration; NHTSA identified mechanical causes involving sticking accelerator pedals and floor-mat entrapment. This does not prove that every Toyota crash has been explained, but it does not support presenting an electronic throttle stack overflow as a proven cause of the cited deaths.

The professional lesson is direct: a plausible story is not a substitute for an investigation. Record the claim, confidence, supporting source, and source limits. If the evidence does not confirm it, say so instead of forcing it into a lesson that was already chosen.

## 8. Different failures require us to inspect different layers

After describing the incidents, the author warns that a small mistake could one day harm tens of thousands of people and that society will demand an explanation from the profession. This is a rhetorical warning about risk, not a probability estimate or a data-based timeline. He also recalls the joy of a beginner writing an infinite loop that prints their name once—an anecdote about the feeling of discovering programming’s power, not a claim about every programmer. The point to keep is that the profession needs standards, evidence, and safeguards it can explain before harm occurs. The questions below turn that warning into work we can do:

These examples raise at least six questions when a system can cause harm:

1. **Can an input be wrong or out of range?** Sensors, files, user data, and external responses may violate assumptions.
2. **Do components agree on their contract?** Both sides need the same understanding of units, schemas, ordering, deadlines, and failure states.
3. **Do modes transition correctly?** Saturation, timeout, and unknown state are real states; do not translate them into a false success or failure.
4. **Does testing represent the real system?** Module tests cannot prove the combined behavior of sensors, networks, hardware, and real procedures.
5. **Is deployment consistent and stoppable?** Verify the version on every instance, limit blast radius, observe it, and provide an appropriate kill switch.
6. **Who receives a signal and has authority to act?** An alert, escalation path, or stop-ship rule only helps when it has an owner and someone can act on it.

A code defect may start an incident. The scale of harm often depends on other layers: design, review, testing, operations, management, documentation, training, and governance. A programmer’s responsibility does not disappear when we look more broadly; it becomes more concrete because we can identify which links need to change.

## 9. The oath is a professional proposal, not a law

The author presents the ten commitments as a starting point for defining the ethics of programming. Read them as an ideal and proposal from the author. His warning that programmers would be found “guilty” without standards and discipline predicts a social response; it is not a legal finding. The oath is not a law, a safety certification standard, or a code adopted by every professional organization. It cannot replace hazard analysis, independent protective mechanisms, audits, or decisions by accountable authorities.

Some commitments are written in absolute terms—such as “never decrease productivity” or “never degrade code.” In real projects, changes involve trade-offs; sometimes we should accept lower performance to improve safety or controllability. Read these statements as a direction: do not weaken the team deliberately, do not hide costs, and when a trade-off is necessary, state what is lost, what is gained, and how to compensate.

## 10. Ten commitments and how to apply them in Go work

### 1. Do not produce harmful code

In a Go backend, this can start with a threat model, least-privilege access, secrets removed from logs, bounded access, and review of how an endpoint affects users. If you find a change that intentionally abuses data or bypasses a control, do not quietly legitimize it. State the behavior, impact, evidence, and an appropriate escalation path. “Avoid harm” does not mean every system is risk-free; it means recognizing and reducing foreseeable risks.

### 2. Do your best work and do not let known behavioral or structural defects accumulate silently

“Best” does not mean perfect code. It means the team understands the scope, can verify important behavior, and records what remains unresolved. A known defect may be behavioral or structural. If it cannot be fixed immediately, create an issue with an owner, impact, detection path, and review date. Do not rename “known” as “accepted” unless someone has actually accepted the decision.

### 3. Provide repeatable evidence for every release

The oath asks for a quick, sure, repeatable demonstration with each release that every part of the code works as it should. In a Go project, a pipeline might run formatting, `go test`, the race detector where appropriate, static analysis, migration checks, smoke tests, and health checks. The checks should match the change’s risks. A green CI run does not prove every behavior is correct; it proves that specific checks passed for a specific revision. Keep the version, configuration, and results so someone else can repeat the verification.

### 4. Ship small, controllable changes

A data migration, worker change, and API change may be released in compatible steps instead of all at once; small, frequent steps can also keep one large release from blocking other people’s work for long. Feature flags, canaries, and limited rollouts help us identify which change caused a problem and limit exposure. “Small” does not mean deploying continuously regardless of safety; each step still needs a reason, observable signals, and a way to stop.

### 5. Improve the code continuously without quietly reducing quality

A bug fix can be an opportunity to remove a dead branch, rename an ambiguous state, or add a test for a missed invariant. Refactoring can also create regressions, so separate changes, verify behavior, and state trade-offs. If you reduce precision or remove a check to meet a performance goal, measure the effect and provide another safeguard. “Never go backward” is a professional direction, not a promise that every metric always rises.

### 6. Preserve sustainable productivity for yourself and the team

Team productivity is not lines of code or hours online. A flaky test suite, hard-to-run build, blocked review, or outdated runbook slows everyone down. In a Go project, keep local commands consistent, fixtures understandable, dependencies justified, and internal APIs clear. When a workaround speeds up today but makes tomorrow harder, record its cost instead of burying it in the code.

### 7. Make your work supportable by others, and support theirs

Code review, on-call rotation, runbooks, dashboards, decision records, and pairing reduce dependence on one person. For a payroll worker, the runbook should explain how to inspect an “unknown” transfer without blindly sending money again. Sharing knowledge is not just sending a document; check whether another person can use it in a real situation.

### 8. Estimate honestly in both magnitude and precision

If you do not know how long the bank retains an idempotency key, do not promise “done in two days” as a certainty. State what is understood, the assumptions, unanswered questions, ranges, and what could change the forecast. Update the estimate early when new evidence appears. A good estimate helps an organization order work; it is not an absolute promise about a world we have not investigated.

### 9. Respect colleagues through professional conduct and how you treat them

Assess reasoning, evidence, verification, and how someone responds to feedback; do not use gender, age, nationality, disability, or personality as a measure of ability. You can disagree strongly about architecture while leaving room for another person to point out a risk. A safe culture is not one where everyone agrees; it is one where people can raise bad news early without being punished for finding it.

### 10. Keep learning and revising what you know

After an incident, reread the logs and timeline, identify the failed assumption, try to reproduce it, inspect the process response, and record a specific change. Go documentation, investigation reports, peer review, and deliberate practice all help. Do not turn “keep learning” into a requirement for individuals to study after hours when the real cause is lack of time, access, or permission to fix the system.

The second edition’s reading guide advises readers not to rush: keep the book as a reference, follow the code examples instead of skipping to the ending, practice—especially TDD—and have fun while learning. Its reproduced first-edition introduction describes craftsmanship as two things: knowledge and work. Knowing principles or patterns is only a start. Skill grows as we write code, read it again, notice where it fails, revise it in small steps, and learn from how others work. A Go team can make that practice part of the job through code walkthroughs, pairing, small exercises, and specific review feedback. This is a way to develop skill, not a formula that guarantees defect-free code.

## 11. Apply the commitments to a release decision

We can use the ten commitments to guide a release discussion, but not as a checklist that people sign and forget. For the double-payment defect, the team should produce a short record:

1. **Reproduction:** Which request, bank state, network failure, and evidence show that one payment can be sent twice?
2. **Scope:** Does it occur only after a timeout following provider acceptance, or in other retries too? Which payments and environments are exposed?
3. **Consequence:** Could the system overpay, underpay, expose data, or delay wages? Who would detect and correct it?
4. **Mitigation:** Does the provider support idempotency keys? Can the system record one stable transfer intent, look up uncertain states, and reconcile before retrying?
5. **Verification:** Test a lost response after the provider accepts a request; test concurrent workers; check state after process interruption at each persistence point; independently review the retry path.
6. **Operations:** Is the canary limited? Are duplicate-payment metrics, a dashboard, an on-call owner, a pause procedure, and a remedy for incorrect transfers in place?
7. **Decision:** Who can accept the remaining risk, what evidence have they seen, and when will the decision be revisited?

Given the current evidence, the team should not release a version known to duplicate a payment on retry unless a safeguard prevents or quickly detects it. Keep the safer version in place, disable the unsafe retry path, check whether any production transfer has an unknown outcome, then repair the provider contract and reconciliation process. Only then rerun the cases for timeouts, concurrent workers, process restarts, and late responses.

This is not a rule that says “never release any defect.” A defect that changes a color may carry different impact from a money-transfer defect. Assess severity, likelihood, number of people exposed, detectability, reversibility, and the quality of mitigation. But “the customer wants it Friday” is not evidence that the risk is controlled.

## 12. A changed condition changes the outcome

Suppose the provider confirms it supports an idempotency key per transfer, retains each key longer than the maximum retry window, and the team verifies this through an integration test. The worker stores the same stable key for every attempt of one payment; after a timeout, it looks up the status or retries with that exact key. A reconciliation job detects transfers marked `unknown`; the canary has a limit and alerts before expansion.

That condition changes the decision: the team can propose a staged release if tests and independent review show that a retry cannot create a second transfer, the dashboard can surface discrepancies, and an accountable person accepts the residual risk. The team still monitors the release and can turn it off quickly. If the provider retains keys for only a few hours while workers can retry the next day, or the team does not know which states were committed, there is not enough evidence to say the problem is solved.

The decision changes because the harmful path is now blocked and recovery is stronger—not because the release date is close. That is engineering judgment: state the specific condition that changes the conclusion.

## 13. Individual responsibility inside an organization

Programmers are responsible for understanding the code they change, not hiding known defects, reporting risks with evidence, and proposing ways to reduce harm. Reviewers are responsible for asking about assumptions and test scope. Managers are responsible for deadlines, staffing, authority to stop a release, and how the organization responds to bad news. Companies are responsible for safety mechanisms, production access, audit trails, and support for remediation. A safe system cannot depend on one person being “brave enough” every time.

Chapter 1 also asks programmers to tell managers when requirements, quality, or a release schedule create risk; if we helped plan the work, we cannot stay silent and later blame the deadline for everything. The author’s comparison to a doctor washing hands is an ethical illustration, not an operating procedure. In a Go team, the practical step is to present the risk, evidence, and options with their different consequences, then record the decision made by someone with the authority to accept it.

If a concern is rejected, preserve the technical description, potential impact, evidence, who was notified, and the reason for the decision. Use the organization’s escalation, safety officer, or incident process. If harm is imminent, prioritize protecting users and follow the established emergency stop mechanism. An ethical lesson needs authority and structures that make action possible.

## 14. Check your understanding with new situations

### Does a green test suite prove that a release is safe?

No. It shows that the checks passed on a particular revision and configuration. We still need to ask whether the tests cover retries after timeouts, concurrent workers, unknown commit status, and rollback; whether the test environment resembles the real provider; and whether monitoring and mitigation are available after release.

### Can a known defect be released if it is unlikely to happen?

Sometimes, but the “unlikely” estimate needs evidence, the possible impact needs consideration, exposure should be limited, mitigation should be verified, and an accountable person should accept the decision. If the organization does not know the likelihood or cannot limit the impact, calling the risk low does not make it low.

### If a defect causes harm, is the programmer responsible for everything?

No. The person who wrote the code is responsible for their choices and warnings, but reports on 737 MAX, Knight, and Healthcare.gov show how design, management, process, and oversight can contribute to an incident. Looking across layers helps repair the system instead of just finding someone to punish.

### Which parts of the book’s story should be treated as the author’s interpretation?

The claim that the software profession began with Turing, the global programmer estimates, the stages of social image, and the prediction of a future catastrophe are the author’s framing, recollection, or speculation. They can help us ask questions, but they must remain separate from findings established by an investigation.

## 15. What to take away

The excerpt asks software professionals to take their work seriously because more people depend on systems we create. The oath turns that concern into ten directions for action: reduce harm, do not hide known defects, verify before release, keep changes controllable, preserve team productivity, share responsibility, and keep learning.

To apply those commitments, replace blame with mechanisms and evidence. Identify who is affected, record the system state and what remains unknown, test failure conditions, create an escalation path, and determine which safeguards would make the risk low enough for a different decision. That is how a professional promise becomes daily engineering work.

## Further reading and scope

- *Clean Code, Second Edition*, Chapter 1, “Why Should We Be Clean?” (PDF pp.28–30), “Attitude,” and “The Primal Conundrum” (PDF pp.23–24); Part IV “Craftsmanship”—an abridged excerpt from *Clean Craftsmanship*, pp.520–529; learning advice in the foreword p.14 and reproduced first-edition introduction pp.18–19. Programmer population estimates, recollections about the profession’s image, and predictions about legislation or catastrophe are treated as the author’s account or argument, not independent data or conclusions.
- Alan Turing, [“On Computable Numbers” — publication record from the London Mathematical Society](https://londmathsoc.onlinelibrary.wiley.com/doi/abs/10.1112/plms/s2-42.1.230); [archive catalogue for Turing’s ACE proposal](https://www.alanturing.net/turing_archive/archive/index/aceindex.html).
- [U.S. House investigation into the Boeing 737 MAX](https://www.govinfo.gov/content/pkg/GOVPUB-Y4_T68_2-PURL-gpo144993/pdf/GOVPUB-Y4_T68_2-PURL-gpo144993.pdf)—design, pilot assumptions, certification, and management; the cause is not reduced to one software bug.
- ESA, [Schiaparelli inquiry report](https://sci.esa.int/documents/33431/35950/1567260317467-ESA_ExoMars_2016_Schiaparelli_Anomaly_Inquiry.pdf)—IMU saturation, attitude error, mode transitions, and preparation and testing weaknesses.
- NASA, [Mars Climate Orbiter investigation report](https://discovery.larc.nasa.gov/discovery/PDF_FILES/mars_climate_orbiter_phaseII.pdf)—the units contract between ground software and navigation.
- ESA, [Ariane 501 inquiry-board summary](https://www.esa.int/Newsroom/Press_Releases/Ariane_501_-_Presentation_of_Inquiry_Board_report); [ESA’s lessons and corrective plan](https://www.esa.int/esapub/bulletin/bullet89/dalma89.htm)—specification and design errors and tests that did not represent the system adequately.
- Nancy G. Leveson and Clark S. Turner, [*An Investigation of the Therac-25 Accidents*, UC Irvine Technical Report 92-108 (1992)](https://escholarship.org/content/qt5dr206s3/qt5dr206s3.pdf), the technical report later developed into an article in *IEEE Computer* 26(7), 1993—six overdoses and analysis of software, system, manufacturer, and operational factors.
- SEC, [order concerning Knight Capital](https://www.sec.gov/Archives/edgar/data/1569391/000119312513401173/d613486dex101.htm)—old code, inconsistent deployment, market controls, and incident response.
- U.S. Department of Transportation, [NHTSA–NASA findings on unintended acceleration in Toyota vehicles](https://www.transportation.gov/briefing-room/us-department-transportation-releases-results-nhtsa-nasa-study-unintended-acceleration)—limits of the stack-overflow claim in the excerpt.
- GAO, [Healthcare.gov system and development process](https://www.gao.gov/products/gao-15-238)—capacity, software errors, incomplete functionality, and oversight.
- ACM, [Code of Ethics and Professional Conduct](https://www.acm.org/binaries/content/assets/about/acm-code-of-ethics-booklet.pdf)—social well-being and harm reduction; this is ACM’s code, not a law.
