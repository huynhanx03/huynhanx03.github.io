---
title: "CI, Change Cycles, and Release Safety"
category: "Go"
tags: ["golang", "ci", "continuous-delivery", "release", "feature-flags"]
description: "Follow a change from integration and checks through deployment, feature exposure, observation, and recovery."
updated: 2026-11-27
translationKey: "go/continuous-delivery-ci-and-change-safety"
---

A team has just added a new validation rule to a payment API. The tests pass on the author’s machine. But older applications still send the previous request shape; if the next deployment starts rejecting those requests, a green build can still prevent customers from making payments.

To reason about this safely, follow the whole path: how the change joins the team’s code, which checks run, which artifact is produced, where that artifact is deployed, and who can use the new behavior. CI, deployment, and release are related steps, but each answers a different question.

## 1. What problem does continuous integration solve?

When each developer keeps a change private for too long, their code drifts away from the team’s code. During that time, an API may change, a shared file may be edited, or a design decision may be revised. Combining the changes later means resolving many differences at once. Without reliable tests, it is difficult to tell which change introduced a failure.

**Continuous integration** (CI) is the discipline of bringing changes into the shared flow frequently and automatically checking the integrated version. A CI server automates repeatable work, but installing a CI product does not make a team integrate well by itself. The team still needs changes small enough to combine, frequent integration, and a response to the checks’ results. Chapter 13 uses at least daily integration as a common cadence; treat it as the book’s recommendation for shortening how long changes live separately, not as a schedule that fits every team. The chapter also emphasizes that without automated tests, CI loses its feedback foundation: the team cannot regularly integrate changes and quickly learn whether the combined version still preserves the intended behavior.

The opening frames gradual disorder in software as **software entropy** and presents continuous delivery as one defense against that decay. CI is a related, earlier practice and the first maturity step toward continuous delivery; the two terms are not synonyms. The book credits Grady Booch with introducing CI, then Kent Beck, Martin Fowler, Jez Humble, and David Farley with developing the practice further. Its footnote points to Fowler’s description of team members integrating their work frequently, usually at least daily. This is the author’s historical framing; the practical lesson is to shorten the time changes remain isolated and keep test feedback trustworthy.

## 2. CI does not mean “there is a workflow”

A workflow could run a build every night while developers leave branches apart from `main` for weeks. The tool has automated a late check; it has not shortened the time that two lines of code live separately.

CI matters when each integration gives the team early feedback about the combined version. That usually involves checking out the intended revision, preparing an environment, building, running appropriate checks, and reporting their results. If a step is missing, disabled after a failure, or run against a different commit than the one intended for deployment, a green indicator does not answer the question people think it answers. In the chapter’s argument, automated tests are what make frequent integration useful feedback: a workflow that only compiles and turns green does not tell the team whether behavior was broken.

## 3. Follow one change from code to a user

A common path looks like this:

```text
small change → integrate with shared code → CI checks → produce an artifact
             → deploy that artifact to a test environment
             → deploy to production → expose the feature → observe the result
```

Each arrow changes the state of the work. CI tells us that a defined set of checks completed on a particular revision and environment. The artifact is the output of that build. Deployment puts an artifact into an environment. Release makes its behavior available to selected users. If we use “release” for all of these steps, it becomes hard to see which step needs approval, evidence, or recovery.

Figure 13-1 in *Learning Test-Driven Development* also shows CI, non-production, and production as successive stages. The chapter uses the labels continuous deployment and continuous delivery in the figure’s own framing; section 19 separates the terms as they are commonly distinguished here. Read the figure as a mental model for moving an artifact through verification, not as a required blueprint for every pipeline.

We can follow its stages in order:

| Stage | What happens | What to keep track of |
| --- | --- | --- |
| Watch for changes | The build server detects an update in version control and assigns work to an agent | The agent must check out the revision being verified |
| Build and CI | The agent gets the source, compiles it, runs tests, creates the needed binaries/documentation/data, and reports success or failure at each step | Tie the result to the revision and environment that ran it |
| Store the artifact | Keep the output in a suitable repository for later stages to retrieve | Do not confuse source code with the product built from it |
| Deploy to a non-production environment | Check the environment and artifact, deploy it, update data if the procedure requires it, run post-deployment checks, and report each step | Passing on a runner does not by itself prove the target environment is ready |
| Deliver to production | Check and approve the environment/artifact, deploy it, update data, test in production, then switch users according to a plan such as blue-green or canary | Know when an artifact is merely deployed and when its behavior is released |

Stage names and automation vary by system. The figure helps us follow how revisions, artifacts, and evidence move between steps; it does not require every organization to operate exactly five separate services.

## 4. Short feedback cycles narrow the search for a defect

Suppose a change contains 40 commits from several weeks of work and touches an API, a schema, and deployment. If a check fails, we have a wide search area. If the work is divided into a few self-describing changes, each checked at integration, we can often narrow down when the failure appeared.

Short cycles also let others see the direction earlier. They can notice an API contract mismatch, a missing requirement, or two teams changing the same boundary before dependent work piles up. CI shortens the feedback loop; it does not replace a design discussion when the team has not agreed on what to build.

In Chapter 31, the author calls frequent integration—at one point he describes committing every few minutes—**continuous integration**. That pace is safe only when the team has a reliable unit-test suite: without it, a merge error can break someone else’s code without being noticed. Frequent commits and integration make the differences to review smaller; they do not eliminate merges, defects, or the need for testing. The author extends “do not impede the progress of others” to every cycle: edit/compile/test, commits, iterations, and sprints, not only production releases.

## 5. Source-control history illustrates the cost of long cycles

Chapter 31 of *Clean Code, Second Edition* traces how teams managed source code as more people needed to edit the same system. This is the author’s high-level timeline, not a complete technical history or a recommendation to use one particular tool.

Chapter 13 also gives a checklist for evaluating a version-control system. The book treats seven capabilities as a minimum: store and reconstruct an arbitrary file tree; let the team share a repository; retain file history after deletion, movement, or renaming; create discrete versions in chronological order; decide consistently whether a push is accepted; query recent changes; and provide a CLI for push, pull, and queries. Four capabilities are desirable: independent branches; conflict resolution; CLI access to every core feature for automation; and an optional GUI that helps people get started.

This is a design checklist from the book, not a certification standard for modern VCS products. It helps a team ask concrete questions: can the system preserve history and shared state, report push outcomes clearly, and put repeated operations into scripts? A GUI may help adoption, but it cannot replace automation when a pipeline must perform the same operation repeatedly.

**Punch cards and tape.** In the 1950s and 1960s, as the chapter tells it, source code sat in a deck that one person held or kept in a desk drawer/cabinet. Two people could hardly edit the same module at once, so there was no merge in the modern sense; in return, one person could keep the whole source deck until the project was done. The photo on p.561 shows someone holding a deck. When source moved to magnetic tape in the 1970s, teams used an edit deck—cards that added, changed, or deleted lines—to produce a new tape. The old tape remained on the rack, so someone might use the wrong version as the master. The first remedy was for the editor to keep the master tape until editing and testing were done. Version control then relied on possession and human convention, before dedicated software.

**Bulletin board and modules.** Once programs were split into multiple source files/modules and more programmers needed to work in parallel, holding the entire master tape stopped being convenient. In the author’s story, the team put module labels on a board and gave each programmer a pin color to show who was editing which part. One person took the master, copied it to a separate tape, edited only the assigned module, compiled and tested it, then made a new master with that module replaced and removed the pin. The photos on pp.563–564 show module labels and blue, red, yellow, and white pins. This let people work on different modules, but it worked because everyone shared a lab, talked often, and knew the code’s status; the pin was only a reminder within that communication system. Merges were still unpleasant, and early conversations helped the group avoid some of them. Once disks stayed online, PDP-11/VAX machines, screen editors, and multiple terminals enabled simultaneous editing; a team of 20–30 people and hundreds of modules outgrew the board’s pins and space.

**File locks, then concurrent merging.** In the chapter’s timeline, Marc Rochkind wrote SCCS in 1972, first in SNOBOL and later in C; the C version became part of Unix on PDP-11s. SCCS locked one file so no one else could edit it until the lock holder finished. Walter Tichy’s RCS followed in 1982 and still worked file by file rather than understanding a whole project; the author says it was considered an improvement and quickly became the standard system of the day. Both illustrate **pessimistic locking**: avoid simultaneous edits by making others wait. CVS arrived in 1986, extended version control to whole projects, and introduced **optimistic locking**: several people could check out and change the same file; the system merged nonconflicting changes and reported cases it could not merge. Waiting decreased, but real conflicts still needed to be resolved. Later, hundreds of systems appeared, and the choice of locking strategy sometimes became almost a religious divide. The book’s footnote describes SNOBOL as a string-processing language from the 1960s; the dates and tool judgments here remain the author’s compressed account.

**Central repositories and distributed Git.** The author presents Subversion, created in 2000, as an improvement on CVS and a force that moved the industry away from pessimistic locking; he also describes it as the first source-control system used in the “cloud,” then points to SourceForge as a familiar example from that era. Keep this as the book’s historical account, not as a definition of current SCM services. The centralized model still has one master repository: checking out, committing, reverting, or merging requires a connection to it. The Git discussion is set in 2005; the author mentions BitKeeper and Monotone as predecessors. Git keeps the full history on each user’s machine, allowing local commits, branches, and inspection of older versions without contacting a central server. Git does not choose the authoritative location for production releases; the team chooses which repository is official. Peers can push changes to one another or pull changes from them, and the official repository is simply a peer the team has selected.

In the author’s example, Git allows very small commits—even after each passing unit test or every 30 seconds—before pushing when needed. This illustrates what the tool allows; it does not require every project to commit on a timer. Small commits create recovery points, but if they remain on a private branch, the team still has not integrated them and others may still have to wait. The next part of the chapter looks back at the cycle from checkout to commit: with cards, the cycle could last an entire project; pessimistic locks kept others away from a module; optimistic locks reduced waiting but made merges more common. Large merges take time and become risky, especially without unit tests. The throughline is to reduce how long changes stay invisible to the team, so integration remains small enough to reason about.

## 6. A commit, a push, and integration are different milestones

A **commit** records a state in a repository’s history. With Git, a commit can exist on a developer’s machine without being shared. A **push** transfers commits to a remote. In the team’s working sense, **integration** happens when a change joins the shared flow that other developers and the pipeline rely on.

So “I commit continuously” does not necessarily reduce the time the team waits if the commits stay on a private branch for days. On the other hand, there is no need to force every line of code into its own commit. What matters is how often a change is shared and checked, while keeping the history clear enough to understand and recover.

The chapter’s examples—committing every 30 seconds or after each passing unit test—show how Git separates recording a local checkpoint from sending changes to other people. They illustrate what the tool allows; they are not a required cadence. A team still needs to agree when a commit is ready to push, join the shared branch, and trigger the checks that protect the shared flow.

The author illustrates this distinction with FitNesse, the open-source project he managed with about a dozen contributors. After moving its repository from Subversion on SourceForge to GitHub, he saw many “branches” and thought the team had abandoned continuous integration. He then realized that many of them were streams of a developer’s commits between pushes, not named branches kept isolated for weeks. Git was recording each developer’s work between integration cycles. In that team’s workflow, the sharing boundary therefore changed from “commit back to main immediately” to “push to main frequently”; that was the author’s workflow decision, not Git’s definition of a push as integration.

When the GitHub repository is empty and the code already exists in a local repository, the book illustrates setting up a remote and pushing the local `main` branch:

```sh
git remote add origin <remote-url>
git branch -M main
git push -u origin main
```

`git remote add` gives the remote address the name `origin`; it does not upload code. `git branch -M main` renames the current local branch to `main`, so use it only if that is the branch name the project intends to keep. `git push -u origin main` sends that branch’s commits to the remote and records its upstream so later pushes can use the default. This is a pattern for a local repository with history and a new, empty remote. If the remote was initialized with a README or license while the local repository already has its own history, the two ends may not share history; inspect and integrate them deliberately instead of repeating a push command and guessing.

After the first push, checking that the remote has the expected branch and files confirms that the code was shared. It only proves that GitHub received the commit; it does not prove that a CI workflow has been created or run.

## 7. A small change is small in meaning, not just in line count

A change is easier to review when it addresses a clear objective: for example, validating one field without also restructuring modules, changing log formats, and replacing the deployment process. The same number of lines can be easy or difficult to reason about depending on how many independent decisions are mixed together.

It is not always safe to split every change into independently deployable pieces. If a behavior works only when a data boundary and a business rule change together, releasing those pieces separately can increase risk. Split work when each step leaves the system valid. When that is impossible, narrow the scope around the changes that must travel together and make their verification explicit.

Google describes a small CL as a focused, self-contained change in its own process. This is guidance for helping reviewers focus on the important parts, not a universal line limit for every repository. [Google Engineering Practices: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html)

## 8. Long-lived branches and short-lived integration branches have different trade-offs

A short-lived branch isolates work in progress while the team continues checking and integrating other changes. The cost grows when a branch stays far from the shared branch: contracts may change, the merge may grow, and tests may stop describing the current environment.
A longer-lived branch can still make sense when the work is genuinely isolated and cannot be divided into smaller valid steps. The Clean Code chapter gives a parser rewrite as an example: the team isolated it, then merged it later; the outcome was manageable because the boundaries overlapped little and the tests were comprehensive. For most features that can be sliced, integrating each valid step into the shared flow and using a temporary toggle to keep new behavior closed often reduces integration distance. The conditions matter more than an absolute “never branch” rule.

The parser story is not a claim that long branches are always safe: the author says the rewrite took a few person-weeks, could not be divided incrementally in that case, was well isolated, and merged acceptably because it had comprehensive unit and acceptance tests. He recounts being dogmatic about banning branches under CVS/Subversion; Git led him to distinguish a stream of commits between pushes from an isolated feature branch. The story suggests a better question: can each valid intermediate state reach mainline, and if not, what isolation and test boundaries will keep the later merge manageable?

## 9. A toggle can deploy code without exposing its behavior

A **feature toggle** (also called a feature flag) separates putting code into an environment from enabling its behavior for users. A release toggle can keep a new code path off while the new artifact is already deployed. The team can verify the environment, configuration, and path without making the feature generally available.

A toggle is useful only when both states have defined behavior. When it is off, the chosen existing contract must remain usable; when it is on, the new path must be observable and verifiable. A toggle does not make unfinished code safe by itself: code that is not ready still needs to avoid affecting requests, data, and resources while the toggle is off.

The chapter gives several ways to hide unfinished work: flags, the Command pattern, the Decorator pattern, or a special version of the Factory pattern; a simpler option is not to put the feature’s button on the user interface yet. If a feature will usually be finished during the current iteration or before the next production release, a toggle may not be needed. It becomes useful when the team will deploy while some features are still unfinished. The code must ensure an unready path cannot run accidentally in production; merely putting a boolean in front of a branch does not guarantee that.

## 10. Toggles do not all have the same purpose or lifetime

Martin Fowler categorizes toggles by purpose and by how their decisions are made. Common categories include:

| Type | What it is used for | What to consider |
| --- | --- | --- |
| Release | Hold a feature back until the team chooses to release it | Usually temporary; plan its removal |
| Operations | Enable or disable behavior to reduce load or respond to operational conditions | Define who can change it, where, and with what effect |
| Experiment | Divide users into groups to compare behavior | Preserve the experiment’s intended configuration |
| Permissioning | Grant a feature to a defined group of users | Protect the access decision as an authorization boundary |

These are different uses, not four names for the same boolean. Choosing the wrong kind can leave a flag in place too long, spread decisions across the code, or create an uncontrolled access path. [Martin Fowler: Feature Toggles](https://martinfowler.com/articles/feature-toggles.html)

## 11. Toggles add states that must be checked

With one feature and two states, checks should cover at least the intended release state and the fallback path. With several independent toggles, the theoretical number of combinations grows exponentially. We do not necessarily need to run every combination, but we do need to check the configuration that will actually be used and any flags that interact.

Record a description, owner, review date, and removal condition for temporary toggles. Once a feature is stable, leaving both code paths and their on/off conditions in place makes the code harder to read, expands the test matrix, and creates a chance that a flag will be enabled accidentally. Every toggle needs an end date or a reason to remain long-term.

Do not use a release toggle in place of authentication, authorization, balance checks, safety limits, or an invariant the system must always enforce. If turning a flag off permits a transaction that should always be blocked, a safety rule has been placed behind a switch that is too easy to change.

## 12. What do the build server and runner do?

In the CI diagram in *Learning Test-Driven Development*, a build server continuously watches the version-control server and assigns each build to an agent. The agent checks out source, prepares the toolchain, runs the build and tests, creates artifacts, and reports the result; multiple independent agents can run concurrently on different operating systems or dependency sets. A Git-hosting platform can provide the centralized remote, while the build server coordinates work and agents execute it. They may be parts of one commercial service, but they are different roles.

Source and artifact repositories hold different inputs to the work:

| Repository | Main contents | Why keep it |
| --- | --- | --- |
| Source repository | Files written by the team and revision history | Inspect, review, combine, and reconstruct source changes |
| Artifact repository | Generated outputs such as binaries, libraries, data, API documentation, test results, or source produced by a transpiler | Pass the exact product of one build to the next verification or deployment step |

Not every project needs a separate artifact service. The book’s exercise does not need a separate repository because it does not yet share outputs between multiple builds; it notes that GitHub can also keep artifacts alongside the source repository. The key distinction is that a source tree is not the same thing as the binary that was tested: source describes the inputs, while an artifact is the concrete output to identify and promote. An artifact may be machine-readable or generated documentation/source for people; its role comes from being produced by the build. If environments rebuild their own artifacts from source, the team must establish that those builds are equivalent instead of assuming they are identical. Versioning, recovery backups, and per-agent read/write permissions are capabilities an artifact repository may provide; its retention and access policies can differ from those for source repositories.

The exact products may call these parts a server, runner, agent, or job. The important point is that orchestration and execution can be separate. If a runner lacks resources, uses a different toolchain, or has special configuration compared with production, its result proves only what happened in that runner environment. Recording the Go version, operating system, environment variables, and dependent services makes a result easier to explain and reproduce.

## 13. When should a workflow run, and on which versions?

A workflow can run when a pull request is opened or updated, when code is pushed, on a schedule, or on another event. The event answers “when should a check run?”; a job answers “what work should it do?”; a matrix multiplies the job across values such as Go versions or operating systems.

Figure 13-8 in the book illustrates a matrix with two compilers and three operating systems. The six cells become six check runs. A matrix can uncover version- or operating-system-specific failures, but it also multiplies time and resource use. Choose combinations based on supported environments and actual risk boundaries; do not include every conceivable version just to make the matrix look complete.

The chapter’s sample workflow separates configuration into parts with different responsibilities:

| Part | How the book’s example uses it |
| --- | --- |
| Workflow file | Put YAML under `.github/workflows` at the repository root; use one file per language |
| Event | Run when code is pushed to `main` in the book’s example |
| Job | Define one job named `Build` in each file |
| Matrix | Multiply the job across language versions and operating systems; `runs-on` selects the platform for each cell |
| Steps | Set up the language environment, check out code with the same shared action, then run language-specific tests; the example specifies Bash |

Keeping these parts distinct makes the workflow readable as a program: the event starts a run, the matrix creates job variants, and the steps define what each runner does. Action names and versions in the book belong to its publication context; keep the conceptual structure, but check current versions and action permissions before using them.

YAML (a recursive acronym for “YAML Ain’t Markup Language”) is a data-serialization format commonly used for configuration files. A simple mapping can be written inline with `{}` or spread across indented lines; the book’s workflow uses the latter. In a workflow, indentation shows which parts belong to `on`, `jobs`, `steps`, and each command. A malformed structure can prevent GitHub from reading the workflow before a job starts. When CI does not appear or start, check the syntax and file location before investigating the tests.

A workflow file does not run on GitHub while it exists only on a local machine. Commit and push the YAML files to the repository first; the **Actions** tab then shows each run and lets us inspect individual job logs. The book shows `git add .` followed by commit and push; in a real repository, inspect the staged files before committing so unrelated changes do not enter the same push. In the example, one push starts three workflows—Go, JavaScript, and Python—with six matrix cells each, for 18 jobs total. That number comes from this configuration; CI does not always need that many jobs.

## 14. Build a test strategy from the evidence each check provides

Useful CI does not run one command and treat every risk as verified. Different check layers answer different questions:

| Check | What it can tell you | What it does not prove by itself |
| --- | --- | --- |
| Unit test | How one small rule behaves for the given inputs | That a real database, queue, or configuration is integrated correctly |
| Integration test | Whether connected components communicate as expected in a scenario | That all production data and every load level are safe |
| Race detector | Whether a race occurred on a path that actually ran during this check | That no race exists under every schedule |
| Smoke/health check | Whether the new artifact starts and a basic path responds | That every business behavior is correct |
| Compatibility check | Whether a chosen set of clients, schemas, or runtimes still works | That every old client behaves identically |

For a Go project, `go test` is often part of CI; a project may also use `go vet`, builds, and the race detector depending on its goals. The race detector reports only races that occur on executed code paths, so a clean run is not an absolute proof. [Go Data Race Detector](https://go.dev/doc/articles/race_detector)

## 15. Interpret a green result within its scope

A green indicator means the configured jobs completed successfully on their particular revision and environment. It does not prove that the workflow included enough checks, that each test has the right assertions, that production data resembles the fixture, that secrets are valid, that an external service is healthy, or that rollout will not cause a traffic spike.

When a matrix cell turns red, open that run and inspect its steps and logs. The job’s version/platform labels help narrow down environment differences; the logs show whether setup, checkout, or tests failed. A red aggregate result tells us that part of the configured matrix failed, but does not identify the cause by itself.

When someone says “the tests are good enough to deploy,” treat that as an operational goal the team must define from risk, incident history, behavior criticality, and post-deployment observability. The clearer the scope of verification, the more grounded the decision. Do not use a coverage percentage, job count, or the word “CI” as a substitute for reasoning about what users may experience.

## 16. An artifact needs a stable identity through the pipeline

An artifact is the concrete output of one build: a binary, image, package, or bundle. Keep it with enough information to trace its revision, toolchain, and build. Later environments should check and deploy that same artifact instead of rebuilding from source with different dependencies or parameters.

If staging runs artifact A while production rebuilds source into artifact B, the staging result does not directly prove that B has the same contents. The two artifacts may share a commit but differ in compiler, dependencies, build flags, or generated files. A stable identity helps answer “what exactly is running?” and enables comparison across environments.

## 17. A red build needs classification and a response

Clean Code advises starting a build on every push to the shared flow, treating a broken build as urgent, fixing it promptly, and not removing a test just to make the indicator green again. The useful principle is that when a check loses credibility, the whole team loses a signal for whether later changes are safe.

The author also calls for keeping the build fast, using a continuous-build tool on every push, and running the build and all tests locally before pushing. In his reasoning, if everything was green locally but fails after the push, the environment needs investigation. He uses emails/texts to the team, sirens, and a red light on the CEO’s desk to convey urgency; that imagery should not become a rule to page everyone for every failure.

But not every failure has the same cause. A test may find a real regression, be flaky, run out of space, use expired credentials, or depend on a temporarily unavailable test service. Identify the job, revision, logs, and environment conditions first; restore the shared branch in priority order. The author warns that if a red build stays red, people become used to the alerts and may start ignoring them or disabling tests; a green build can then lie. If a test must be skipped temporarily, state the scope, deadline, and owner for fixing it. Do not silently remove it from the pipeline.

## 18. “Deploy” and “release” answer different questions

**Deploy** means putting a software or configuration version into a running environment. **Release** means making its behavior or capability available to a selected set of users. They can happen at the same time, but they do not have to.

For example, a team can deploy a new API to production but enable it only for internal accounts. The artifact is in production; ordinary users still receive the old behavior. When the team opens the flag to a larger cohort, that is a release step. If the team merges the two ideas, “deployed” may be misunderstood as “enabled for every customer.”

## 19. Continuous delivery does not necessarily deploy every change automatically

The abbreviation CD is used for both **continuous delivery** and **continuous deployment**, so it helps to say which meaning is intended. With continuous delivery, the pipeline keeps changes in a releasable state; a person or process can choose when to move one into production. With continuous deployment, every qualifying change is deployed to production automatically. A development team may aim to keep every change deployable while the business still chooses not to release it at that moment.

Chapter 31 states the author’s ambition: deploy to production several times a day, perhaps after every push if the team trusts its automated tests. He describes programmer-written tests as covering code lines and business-analyst/QA tests as covering desired behavior, then calls the suite scientific proof that the system works as expected. This is the author’s target and argument, not a guarantee that line coverage proves every behavior correct. In this note, a deployment decision still depends on the relevant risks and signals, not only one green run.

There is no single practice that fits every product. Legal obligations, money or data risk, maintenance windows, support procedures, and recovery capability may require an explicit decision step. Automation reduces operational mistakes; it does not make product or risk ownership decisions on their own.

## 20. The deployment procedure is software that needs verification

If deployment updates environment variables, changes a schema, restarts a process, or moves traffic, those steps have preconditions and failure states just like application code. The Clean Code chapter emphasizes that deployment scripts are part of the system and should be tested. A script can stop halfway; a job can retry; a health check may not reflect readiness correctly.

The chapter mentions configuring servers and loading databases as work that makes deployment costly, then concludes that it should be automated and tested as part of the procedure. The author wants the business to remove ceremony until deployment becomes close to a non-event. That is his recommended direction; each organization still needs change controls that fit its data, operations, and obligations.

Check important state transitions: is a retry safe, how is a mid-step failure detected, can old and new services both work during the transition, and who can stop a rollout? An automated process without observability merely turns a manual failure into an automated failure that is harder to diagnose.

## 21. Production needs a clear boundary

Production often has secrets, write access, and real data that an ordinary CI job does not need. Separate verification jobs from deployment jobs so production access is not available to every workflow run. In GitHub Actions, an environment such as `staging` or `production` can apply protection rules, restrict branches, require a reviewer, and delay access to environment secrets until the job is allowed to proceed. Exact capabilities depend on configuration and plan. [GitHub Actions: Deployment environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments)

A production deployment should identify its artifact, commit, environment, approver or approval rule, post-deployment checks, and how competing deployments are prevented. GitHub Actions has `concurrency` groups to limit workflows or jobs targeting the same destination. If `cancel-in-progress` is enabled, a newer run can cancel the one already running; use that only when an interruption cannot leave the system in a difficult-to-recover state. To queue deployments instead of canceling pending runs, the current workflow syntax supports `queue: max`: up to 100 jobs or runs can wait in the group; once it is full, additional runs are canceled. This option cannot be combined with `cancel-in-progress: true`. A manual process can be controlled; an automated process can still have an approval gate. [GitHub Actions: Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

## 22. CI workflows have permissions and supply-chain risks

A workflow is code that can read source, use secrets, and sometimes write back to the repository. Grant `GITHUB_TOKEN` only the permissions a job needs. GitHub documents that when specific permissions are declared, unspecified permissions become `none`; this makes the boundary explicit instead of relying on a broad default. [GitHub Actions: Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

Do not let a privileged workflow check out and execute untrusted code from a pull request. GitHub calls out `pull_request_target` in particular: if a job has secrets or a privileged token and runs scripts supplied by the pull request, a contributor can turn the build into a command-execution path. Third-party actions are also dependencies; pinning them to a full commit SHA and checking their source helps identify exactly which code is running. [GitHub Actions: Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)

## 23. Use supported Go versions instead of copying an old matrix

The TDD chapter walks through creating and verifying an account and repository, recommends enabling two-factor authentication, adding an SSH key if using SSH, marking the development computer as a trusted device, pushing code, preparing build scripts, and configuring jobs for Go, JavaScript, and Python. The book places workflow files in `.github/workflows`, which is still the required location in GitHub’s current documentation. Those account steps, screens, YAML, and a workflow triggered by a push to `main` describe how the book built its example; verifying an account or configuring SSH only establishes access and does not create CI by itself. A current pipeline may also run on pull requests; choose triggers to match the project’s integration process. [GitHub Actions: Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

The versions and numbers in the example also belong to its publication context: Go 1.16/1.17, Node 14/16, Python 3.9/3.10, the `setup-*` and `checkout@v2` actions, `GO111MODULE=on`, an empty `GOPATH`, and `go test -v ./...`. The three command sets show how the CI structure can stay the same while setup and test steps change by language:

| Runtime in the example | Book’s versions | Setup action at the time | Example test command |
| --- | --- | --- | --- |
| Go | `1.16.x`, `1.17.x` | `actions/setup-go@v2` | From `go/`: `go test -v ./...` |
| Node.js | `14.x`, `16.x` | `actions/setup-node@v2` | From the root: `node js/test_money.js` |
| Python | `3.9.x`, `3.10.x` | `actions/setup-python@v2` | From the root: `python py/test_money.py -v` |

Each runtime combines two versions with three operating systems (Ubuntu, macOS, and Windows), so each workflow has six jobs. The book’s Python fragment has a display-name typo in its setup step: it references `matrix.node-version` even though the matrix key is `python-version`; the `with.python-version` input below uses the correct key. The label therefore cannot show the selected Python version, but the installed-version input remains correct. When reading YAML, check every `matrix.*` reference against the declared keys.

Numbered annotation 1 in Figure 13-9 on p.218 calls the workflow directory `.github/actions`, although the preceding configuration pages place the files under `.github/workflows`, the path GitHub reads. This is an error in the figure annotation, not an instruction to move the workflow.

These settings belong to the example and should not be copied unchanged into a new workflow; recheck the actions and whether the current Go toolchain still needs those environment variables. The book quotes 2,000 Actions minutes per month for the Free plan at the time. Today, included compute depends on the plan and repository/runner type, so check current billing information instead of relying on the old figure. [GitHub Actions: Billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage)

The chapter also introduces `act` for trying a workflow locally before committing, for example when the network is slow or the team wants to conserve hosted-runner minutes. The example installs `act` and runs it from the project root; it downloads Docker images and uses them to run the workflows. The book’s footnote describes Docker as a tool suite that provides containers, helping package an application with its compiler and libraries so environment differences are easier to control. In late 2021, `act` supported `ubuntu-latest` but not `windows-latest` or `macos-latest`, so it could run only six of the 18 jobs: two versions for each runtime on Ubuntu. That gives quicker feedback for part of the matrix, not proof that a GitHub-hosted run will behave identically; the local runner may differ in operating system, secrets, permissions, and services. Check current support before relying on it.

For Go, a matrix should reflect the versions the project claims to support. Go supports a major release until there are two newer major releases, then issues minor revisions for some critical and security problems. Since support changes over time, check the current policy and release history when updating a matrix. [Go Release History and Policy](https://go.dev/doc/devel/release)

Also read the module’s `go` directive and required toolchain, then check the actual deployment environment. Testing an operating system in the matrix matters only if the product supports it. A matrix does not need to copy the book’s picture to be complete.

## 24. Example: add validation while older clients remain

Suppose API version 1 currently receives transfer requests from older clients:

```json
{
  "recipient_id": "acct-7",
  "amount": 80
}
```

The sender’s account has 100 units. The v1 contract allows `reference_code` to be absent; when present, the server stores a string of up to 200 characters as metadata and does not use it for authorization or amount decisions. The team is preparing v2, where this field is required and must contain 1–40 letters, digits, or hyphens. While v2 is in an internal pilot, a flag enables the new contract for selected clients; with the flag off, the team can test a compatibility path before announcing the v2 contract. This is a format check; it does not replace sender authentication, balance checks, or the rule against spending the same funds twice.

If the team immediately makes this field mandatory on the v1 endpoint, an unmodified client will send its previous request and receive an error. V2 therefore needs a clearly identified route or contract version, while v1 continues to follow its published rules. Separate three decisions: the code understands the new rule; clients can send the new field; the product decides when the v2 contract applies. While v2 is an internal pilot, the flag-off path preserves compatibility so the team can compare and verify behavior. Before announcing v2, strict mode must be on for every v2 client. Do not infer a version from an arbitrary client-supplied header.

## 25. Trace the request through CI, deployment, and release

1. The team adds a validator and tests these cases: the field is absent for an old client; a valid new value; an empty value; a value over the limit; and a disallowed character. Tests for old requests continue to protect the old contract.
2. The pull request runs appropriate jobs on the revision intended for integration: tests, build, compatibility checks, and the static analysis the project has chosen. Go jobs use supported versions; a race check may run as a separate job if it would slow the short feedback cycle too much.
3. After integration, the team creates an artifact and records its revision and toolchain. It deploys that same artifact to staging and checks old clients, new clients, and the flag configuration.
4. The team deploys to production with `reference_validation_v2` off by default. When it is enabled for registered v2 clients, the team watches responses, rejected-request counts, and logs to ensure they contain no sensitive data.

This flag controls only format validation for the new field. Checks that protect the transfer run in both states. Enabling a flag for a client must not grant access to a feature that client is not authorized to use.

## 26. What output is expected, and what condition changes it?

Assume the old code allows an absent `reference_code`, the balance is sufficient, the account is valid, and a transfer is recorded atomically:

| Request and configuration | Expected result | Money state |
| --- | --- | --- |
| Old v1 client, no `reference_code` | Succeeds under the v1 contract | One transfer for 80; 20 remains |
| V2 pilot client, `reference_code: "INV-2026"`, strict mode on | Succeeds; the required field passes validation | One transfer for 80; 20 remains |
| V2 pilot client, 41-character reference, strict mode on | Rejected before a transfer is recorded | Balance remains 100 |
| V2 pilot client, 41-character reference, flag off during internal testing | Uses the compatibility path and stores the value under the 200-character limit | One transfer for 80; 20 remains |

The last row is allowed only while v2 is an internal pilot and the contract has not been announced. It reveals a cost of the transition: new data can still have the old format. The team must check where this metadata is used, measure old values, and make sure they cannot break a later step. If the system cannot safely contain old values, this is not a safe flag rollout; move clients to a new contract or choose another transition.

Changed condition: after the v2 contract is announced, enable strict validation for every v2 request. A missing field or a 41-character reference is rejected before the transfer is recorded; the balance stays at 100. A v1 client continues using the v1 contract during its announced support period. We cannot both declare the old endpoint to require the new field immediately and expect unchanged older clients to keep working.

## 27. A schema and its data do not roll back with the binary

Suppose `reference_code` needs a new column. When the database and application allow it, one possible sequence is to add a compatible column first; deploy code that can read both old and new states; start writing or backfilling according to a plan; and apply the new constraint only after writers and data meet its requirements. This is an approach, not a recipe for every engine. In PostgreSQL 19, `NOT VALID` is currently available for foreign-key, CHECK, and not-null constraints: adding one skips the scan of existing rows but still enforces the constraint on later writes; existing rows can be checked in a later validation step. Lock levels and scans still depend on the `ALTER TABLE` subcommand. Check the engine, locks, data size, nullability, and deployment method before choosing a sequence. [PostgreSQL 19: ALTER TABLE](https://www.postgresql.org/docs/19/sql-altertable.html)

If we roll the binary back after removing a column that the old version still reads, the old program may fail to start or requests may fail. If a write cannot be precisely reversed, deploying an older binary will not remove data already sent to a recipient or undo an external side effect. Recovery may require a forward migration, compensating action, backup restore, or reconciliation process.

Treat rollback as a conditional plan: which artifact can run against the current schema, what data has changed, which side effects have escaped, and what confirms recovery worked. [More: API evolution, versioning, and deprecation](/en/notes/go/api-evolution-versioning-and-deprecation/)

## 28. A safe rollout needs signals after deployment

A successful deployment tells us that the system accepted the artifact and the deployment step met its own criteria. Afterward, health checks, errors by endpoint or client version, latency, saturation, and business metrics help reveal how behavior is changing. A canary or staged rollout limits how many users can be affected before we decide to expand it.

Before starting, define a stop threshold and an owner. If `422` responses rise for v2 clients or balance/error metrics change unexpectedly, we can turn off a release toggle if it was designed to be safe when disabled. If the problem is in the schema or data, the flag may only block the new code path; it cannot repair data already written. That requires the appropriate recovery plan.

## 29. What evidence is still missing after a green build?

Start with: “Which commit and artifact does this green indicator refer to?” Then check what the configured jobs do not cover: the old client contract, production schema and data, configuration and secrets, workflow permissions, failure halfway through deployment, and signals that would reveal user impact.

In our example, a green build does not prove old clients still work, the new validator preserves valid requests, the migration is compatible with an old binary, the flag opens only for the intended cohort, or rollback restores data. Each claim needs relevant evidence: contract tests, integration tests, migration checks, permission boundaries, smoke checks, and post-deployment signals. Not every change needs the same gates; choose verification based on the consequences of being wrong.

## 30. Check yourself: is turning off the flag enough to roll back?

A release toggle has been enabled for some requests. Those requests wrote `reference_code` to the database and sent a notification to another service. The team then turns the flag off.

**Reasoning:** Turning off the flag changes requests that pass through that decision point from then on. It does not remove stored data, recall a notification that was sent, or guarantee that the old application version still works with the new schema. Identify what data and side effects already occurred, check the old binary against the current schema, and choose a rollback, forward fix, or compensating action. A toggle controls a release; it is not a machine for reversing the system’s entire state.

## Sources

- *Learning Test-Driven Development: A Polyglot Guide to Writing Uncluttered Code*, Chapter 13, “Continuous Integration,” PDF pp.199–224. The chapter’s GitHub screens and Go, JavaScript, and Python versions are examples from when it was prepared; this note preserves the mechanisms and checks current documentation for current details.
- *Clean Code, Second Edition*, Chapter 31, “Small Cycles,” PDF pp.560–570. The source-control history is used to explain the cost of long integration cycles, not as a required process for every team.
- [GitHub Actions workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax), [deployment environments](https://docs.github.com/en/actions/concepts/workflows-and-actions/deployment-environments), [secure use](https://docs.github.com/en/actions/reference/security/secure-use).
- [Go Release History and Policy](https://go.dev/doc/devel/release), [Go Data Race Detector](https://go.dev/doc/articles/race_detector), [Martin Fowler: Feature Toggles](https://martinfowler.com/articles/feature-toggles.html), [Google Engineering Practices: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html).

## Continue learning

- [Testing behavior from the layer that owns it](/en/notes/go/testing-behavior-boundaries-and-top-down/) — choose checks that protect the behavior.
- [API evolution, versioning, and deprecation](/en/notes/go/api-evolution-versioning-and-deprecation/) — change a contract that clients already use.
- [Focused review and collaboration](/en/notes/go/engineering-review-collaboration-and-feedback/) — keep changes focused and reviewable.
