---
title: "Rollouts, Canarying, and Rollback Boundaries"
category: "System Design"
tags: ["system-design", "deployment", "microservices", "rollout", "rollback"]
description: "Follow a change from commit to artifact, across environments and production traffic; choose a deployment pattern, read canary signals, preserve compatibility during mixed-version operation, and understand what a rollback can actually undo."
updated: 2026-11-28
translationKey: "system-design/deployment-rollouts-and-rollback-boundaries"
draft: false
---

A new service version may work on its author’s machine and fail as soon as it reaches production. The production host may lack the runtime; its configuration may differ from test; a new pod may receive requests before it is ready; or the new service may write a state the old version cannot understand. Each failure appears at a different boundary. Safe deployment is therefore more than a command that puts a binary on a machine.

This article follows the whole path: create an artifact that can be traced to source, move that same artifact through environments, choose where and how the service runs, then increase its exposure to users gradually. We will also separate three actions often called “rollback”: route traffic back to an older version, run an older binary again, and restore a schema or data state. The first two may be quick; the last usually needs its own plan.

You can first read [how clients communicate with APIs](/en/notes/network/api-communication/) and [testing boundaries between services](/en/notes/system-design/distributed-testing-and-contract-confidence/). This article uses those ideas to answer an operational question: which version is running, which traffic reaches it, what data does it read and write, and what should we do when a signal turns bad?

## 1. Deployment includes both a process and a runtime environment

Deployment has two connected parts. The **deployment process** is the set of steps that moves software from development into production. The **deployment architecture** is the environment that supplies compute, network, storage, configuration, routing, and mechanisms for keeping instances available. Automating only the command that copies a binary, without understanding startup, health checks, or routing, automates only a small fragment.

With one application, an operations team might log in to a host, install a runtime, copy a file, and start the application. With dozens of independent services, each with several instances and different dependencies, manual work does not scale with the number of releases. A sound process tells us which artifact is being checked, which environment it has reached, which instances are ready, and where traffic is going.

The goal is not to collect more tools. The goal is to move a change through a repeatable release path with visible state and clear ownership. When something fails, the team should know where to stop and which version is still serving requests.

Figure 12.1 shows why both parts matter. Applications were once installed on long-lived physical machines; VMs, containers, and serverless later hid more of the infrastructure that teams had to manage themselves. The book illustrates this shift with historical milestones such as AWS EC2, Docker, and AWS Lambda. The point is not that these dates form a universal timeline, but that runtime environments have become more automated, lighter, and easier to create and discard.

Figure 12.2 turns a production architecture into four capabilities: a **service management interface** to create, update, and configure services; **runtime service management** to maintain the desired number of instances and restart failed ones; **monitoring** to provide logs, metrics, and alerts; and **request routing** to send requests to the right service. A pipeline that only delivers an artifact to a machine does not replace these capabilities. When evaluating a platform, ask who provides each one and what reacts when an instance, node, or network path fails.

## 2. CI is a practice of frequent integration, not just the name of a build server

Continuous integration (CI) brings changes together with existing code frequently so integration failures appear early. A CI server detects a commit, checks out the right source, compiles it, runs selected checks, and creates an artifact. The server is only a tool: if branches live separately for weeks, behavior has no tests, or a broken build remains red for days, having a CI server has not established the practice.

Jez Humble’s three questions help check the practice: does the team check changes into mainline every day, does it have a test suite that verifies behavior, and is fixing a broken build the team’s number-one priority? Short-lived branches can still be used as long as changes are integrated frequently instead of being held until the end. When the build is red, pause check-ins unrelated to fixing it until it is green again; continuing to add changes makes the cause harder to find and recovery usually takes longer.

For example, a commit can change a field from an integer to a string and still compile within one service while a consumer fails to parse it. If the pipeline checks syntax only, a green build has not answered the compatibility question. Choose checks by boundary; [the article on distributed testing](/en/notes/system-design/distributed-testing-and-contract-confidence/) explains the different evidence provided by unit, integration, contract, and canary checks.

Store a built artifact in an artifact repository so later stages can reuse it. When build inputs are version-controlled, the team can recreate the artifact if needed and trace a deployed artifact back to its commit, source, and checks. This gives us clearer evidence that the thing being verified is the same thing that will move to the next environment.

## 3. Build boundaries should let services release independently

A single repository with one large build can create artifacts for every service. This fits only if the team accepts releasing those services in lockstep; the book treats it as a short-lived option very early in a project where one team owns everything. But when a one-line Catalog change rebuilds every service, the pipeline checks unrelated work, feedback takes longer, and it becomes hard to know which artifact needs deployment. In the book’s example, the artifacts also share a build number, making commit messages a poor way to infer exactly which services changed. Teams often fall into releasing everything together. A red shared build also blocks changes to the other services, and ownership becomes unclear when many teams share it.

A single repository with multiple directory-scoped builds is a middle ground: code stays organized together, while builds can run independently. The author prefers this to one giant build, but one commit can still touch several services and couple changes unintentionally. His preferred model is a separate repository and CI build per service; keep its tests with its source so the team knows what to run, and let the build create that service’s artifact. This makes ownership clearer, while genuine cross-repository changes need scripts or a coordinating workflow.

Independent release is a goal, not a dogma. In a new project, domain and service boundaries may churn, so a shared build can lower the cost of cross-service changes; the team must accept releasing the bundle and treat this as transitional. Split the builds when APIs stabilize. If boundaries still cannot be separated after a few weeks or a small number of months, the book suggests merging back into a larger service with modular internals until the domain is better understood.

## 4. A pipeline moves the same artifact through checks

An early CI build can separate fast and slow checks into stages: if a quick unit test has already failed, there may be no value in waiting for the long test suite before getting feedback. A build pipeline shows which stages a version has passed and what remains. Continuous delivery (CD) extends it to model the whole path from commit to production, including automated and manual stages. A sample path is compile and fast tests → slow tests → UAT → performance testing → production. If a person performs UAT, the pipeline can wait; after the responsible person marks it successful, the version can move forward. Each check-in becomes a release candidate that needs evidence of its production readiness.

Create an artifact once and move it through each stage instead of rebuilding another copy for every environment. Link the artifact to its commit and passed checks so the exact version can be traced during an incident. In a microservices system, each service needs its own pipeline when it must be released independently; that service’s artifact is the unit that moves through validation and release.

CD means each change can be prepared for release; it does not require every commit to receive production traffic automatically. **Deployment** may put a version in production without exposing it to users. **Release** makes its behavior available to users or a subset of traffic. Separating the two lets us inspect a version in production before increasing its impact.

## 5. An artifact may include its runtime or only the application

Language-specific packages such as gems, JAR/WAR files, or Python packages can be small and resource-efficient, but may not be enough to run a service. The target host may also need a runtime, libraries, and a process manager such as Apache or Nginx; Puppet or Chef can install and configure what is missing. If several services share one process or application container, they also share its resources and runtime lifecycle. When services use different stacks, the deployment team must understand different package formats and tools. Automation such as Chef, Puppet, or Ansible can hide some of those differences, but does not remove them.

In Chapter 12’s pattern, a pipeline builds an executable package such as a JAR/WAR and hands it to the production environment. The target machine already has a JDK/JRE; the runtime starts the service as an instance. **An instance does not necessarily mean one operating-system process**: Java commonly runs one service instance in a JVM, while some runtimes may create multiple worker processes. Figure 12.4 separates instances into different processes: they share a machine and OS but retain a process boundary. Figure 12.5 puts several instances in one application container/process: this shares more overhead, but does not isolate them from each other at the process level. A failure or excessive resource use in one instance can therefore affect the others.

The trade-off is that language-specific packages can deploy quickly: the pipeline transfers a relatively small package and the runtime can start the service directly. Multiple instances sharing a machine, or even an application container, can also use resources efficiently. The cost is that hosts must have the correct runtime and libraries; operators need to understand each stack; and this pattern does not itself provide a controller for per-instance CPU/memory limits. If several instances also share one process, resource sharing and failure isolation become harder. As the instance count grows, placing them without overloading a host becomes a separate problem. Cloud VMs and container orchestrators can automate placement; deploying individual processes directly leaves more of that decision to the team. This pattern fits only when the runtime platform is consistent and the gains in speed and density outweigh the need for isolation and the other operating costs.

Operating-system packages such as RPMs, debs, or MSIs use the target machine’s familiar installation tools. A package manager can install, remove, inspect, fetch packages from a repository, and install operating-system dependencies; this can replace some configuration scripts. In exchange, teams must learn and build packages, then maintain variants for each operating system. If the team controls its deployment machines, reducing the number of operating systems can reduce variation; supporting many platforms raises packaging cost. To illustrate package creation, the book names fpm as a tool that can turn another input, such as a tarball, into an OS package. For Windows, it describes MSI as limited at the time, mentions NuGet for development libraries and Chocolatey for tools and services, and notes that the familiar IIS deployment model may make this packaging approach unattractive to Windows teams. These are publication-era examples, not current tool recommendations.

A VM or container image can include code with its runtime and dependencies, making deployment a matter of selecting an artifact and starting it. This reduces differences caused by manual installation, but images must be built, scanned, updated, and stored in a registry. A self-contained artifact does not itself solve secrets, durable data, network policy, or schema compatibility.

## 6. Immutable images reduce configuration drift, but state must live elsewhere

Running configuration scripts on every host takes time even when a tool skips packages that are already installed, because it still has to inspect the machine. In the book’s example, provisioning an Ubuntu host and installing a JVM plus tools for metrics, logs, and monitoring takes several more minutes. When CI or development creates hosts repeatedly, the wait accumulates and slows feedback. In production, if the platform cannot deploy without downtime, users may also wait for prerequisites before the new service starts. Blue/green deployment reduces that window by starting the new version before removing the old one, but it does not eliminate provisioning.

Custom VM images move shared installation into image preparation: start from a base image, apply configuration managed in source control, and create a new image from the configured machine. At deployment, start that image and install only the latest service version. Dependencies are already present, so later starts are faster; if they have not changed, service releases can reuse the same base image.

The trade-off is that image builds can take a long time—the book gives half an hour as an example—and images can be large; moving a 20 GB image between environments is not quick. Build processes also differ across VMware, AWS AMIs, Vagrant, and other platforms. Packer is the book-era example of using one configuration to create images for several platforms; these tool names explain the idea, not a current recommendation. Developers may need a faster deployment path so every experiment does not wait for an image build.

We can also bake the service itself into the image instead of including only its dependencies. The service is ready when the instance starts, and the team can focus on automating image creation and release. The artifact then hides differences such as how a Ruby service is packaged or whether a Java service uses a JAR. The book cites Netflix as a historical example of releasing services as AWS AMIs.

If each host is modified after creation, its running configuration may differ from the code in the repository. This is configuration drift. An immutable-server model prevents changes to a running host: every change, however small, goes through the pipeline to create a new machine and replace the old instance. SSH access can also be restricted to prevent manual edits. This model does not require image artifacts, but repeated installation still increases cycle time.

An immutable host is useful only if data that must survive is not stored solely on its temporary filesystem. Databases, objects, logs, and files that must outlive an instance replacement belong in suitable systems. Do not bake production passwords into an image either: images are distributed and cached over a different lifecycle from secrets, so sensitive configuration should be provided at runtime through a separate mechanism.

## 7. Move the same artifact through environments; vary configuration by destination

A pipeline may need separate environments for slow tests, acceptance/UAT, performance, and production. Each serves a different question. The service should be the same release everywhere, while configuration and topology can differ: production may have several load-balanced hosts across two data centers, while test runs on one host. Production-like environments reveal differences in clustering, permissions, connections, load, or topology sooner; reproducing the entire production system can also be expensive and slow feedback.

One failure occurred when production ran a WebLogic cluster while test used a single machine: a change broke session serialization, but the single-machine test could not reveal replication failure between nodes. The lesson is not that every test needs 25 machines. Use the failures production reveals and the feedback time to decide which parts of the topology to reproduce. The most production-like environment is the one that answers the current question, not necessarily an expensive copy of the entire system.

Move the same tested artifact through each environment. The right level of production similarity is not fixed: watch for bugs found only downstream and for feedback time, then adjust which parts of the topology to reproduce. Supply separate configuration for database locations, hostnames, credentials, instance sizes, and replica counts. Keep the number of configuration variables small: if a setting can change core behavior by environment, bugs can appear in only one place and become hard to reproduce. For every difference, know who owns it, which version reads it, and how to verify its effective value.

## 8. Configuration and environment definitions are versioned inputs

Keep only the configuration that actually varies by environment, such as a database address or credentials; the more settings can change core behavior, the more likely a bug is to appear in only one environment. Building one artifact for test and another for production weakens the evidence: for example, passing tests with `Customer-Service-Test` does not prove that `Customer-Service-Prod` is safe to release. It also adds build time, requires knowing all environments at build time, and makes it harder to keep production passwords out of source control.

Create one artifact, then provide configuration during installation or retrieve it at runtime. Configuration can live in a separate file per environment, be passed as installation parameters, or come from a dedicated configuration system as the service count grows. Keep secrets out of source and release packages; limit access by environment.

An environment definition can map a service to compute, network, storage, credentials, and instance count. Version it so the team can see what a deployment requested. For example, development might use a small instance and one replica, while production uses multiple replicas, a different network segment, and different permissions. An environment name does not make configuration correct: observe the applied configuration and have a way to detect drift.

In code, do not force business rules into a model or DTO to support a particular configuration or rollout. Models remain plain data; input validation, state transitions, compatibility, and processing decisions belong in the service, use case, or handler, following this repository’s rules.

Chapter 6 uses the same AMI, `ami-e1e1234`, in both environments: development runs one `t1.micro` node in `eu-west-1` with a `eu-west-ssh` credential reference; production uses `m3.xlarge` machines, a `prod-credentials` reference, and five nodes. Machine size, node count, region, and credential identity are therefore environment-specific configuration; they do not require separate application artifacts. The author keeps service definitions elsewhere: `catalog-service` points to a Puppet manifest, `catalog.pp`, and declares TCP ports 8080 and 8081. The team chose a convention that creates a load balancer when a service has more than one node. These values are operational decisions that should be documented. The old sample includes `allowed: [WORLD]`, meaning broad network exposure; do not copy it into production without deliberate access limits and security review. The example stores sensitive credentials in separate repositories with restricted access; in a current system, keep secrets out of source code and artifacts and supply them through an appropriate secrets-management mechanism. Building this kind of automation takes upfront effort but can reduce repeated manual work. Newman mentions Terraform as a new tool at the time of publication for defining infrastructure across platforms; retain the principle and evaluate tools against current needs.

## 9. The number of services per host is a decision about isolation and cost

Here, a host is an isolation unit with one operating system on which services are installed and run. One physical machine can be one host; with virtualization, the same physical machine can contain several independent VM hosts. Keeping these layers separate makes “how many services per host?” distinct from “how many hosts per physical machine?”

Putting several services on one host can reduce the number of machines the infrastructure team manages and lower costs; virtualization also has overhead, so adding another VM is not always free. Application containers are familiar to teams running IIS or Java servlet applications, and the model resembles a developer running several services locally. The savings depend on workload and operating practices, not only on host count.

The trade-off is harder monitoring: CPU use by a service is mixed with CPU use by the whole host. A busy service can take resources from its neighbors; the book describes Gilt seeing this ripple effect as uneven workloads grew. One host failure can take several services down and make impact analysis harder. If a service handles sensitive data or needs a separate network segment, sharing a host may force neighboring services to use the same security configuration.

Deployment can also become coupled by accident. Services with conflicting dependencies may be difficult to configure on the same host. Deploying several services together for simplicity gives up independent release, a central benefit of microservices. Sharing a host does not require sharing a release: keep each service independently deployable. If teams share host ownership, deciding who may change its configuration often adds a central team and reduces autonomy.

The multi-service model also limits artifacts: image-based deployment or immutable servers become difficult unless several services are tied into one image and released together. Scaling only the service that needs more resources can be constrained by its neighbors. One service per host increases instance count and management cost, but can make ownership, scaling, monitoring, and blast radius clearer.

These trade-offs change with the cost and lead time of compute. When adding a host required buying a physical machine with a long wait and a multi-year commitment, packing services together was attractive. On-demand computing and better virtualization have made extra hosts more flexible; reassess scarcity assumptions instead of keeping a layout only because it once saved resources.

The book therefore favors one service per host when no suitable PaaS can take on the operational work. With that model, provisioning, deployment, and observability need automation so that adding hosts does not add the same amount of manual work.

An application container such as IIS or a Java servlet container runs several applications in one container and process, sharing a runtime and management tools. It may provide clustering and monitoring; for example, five Java services in one servlet container incur the overhead of one JVM instead of five independent JVMs. In return, the services share process, threads, resources, and lifecycle, and are tied to one stack. These features do not automatically solve cross-service observability or distributed state; identify the specific need before accepting the coupling.

Application containers also have less visible costs: they tie a team to one stack and can constrain automation choices; clustering built on shared in-memory session state can conflict with independently scaling services. Managing several applications in one JVM, analyzing threads/resources, and slower startup can make feedback harder; some containers also add license and resource costs. Built-in container monitoring does not replace joined-up service observability. If services are co-located, keep each as a self-contained artifact so it can still be released independently; the book names Nancy, embedded Jetty, and Dropwizard as publication-era examples.

## 10. PaaS and automation change how we pay for operations

Platform as a Service (PaaS) lets a team deploy at a higher abstraction than a host: provide an artifact, configuration, and instance count, while the platform handles some provisioning, execution, health management, and scaling. A good PaaS reduces repetitive work. If its abstraction hides a special requirement or its scaling heuristic does not fit the workload, limited control becomes a constraint.

Automation matters whether the team manages hosts directly or uses a PaaS. As service count grows, teams must deploy, update configuration, collect logs, observe health, and support developers. Self-service lets developers deploy to development and test environments with essentially the same toolchain as production, reducing the wait for a central team to run commands on their behalf.

Automation does not mean handing every decision to an algorithm. Operators need to know which version, configuration, and target it is applying; they need a way to stop it when conditions cross a threshold; and they need an audit trail to understand who or what changed the system. An automated process that cannot be observed only repeats failures faster.

A PaaS commonly accepts a stack-specific artifact such as a Java WAR or Ruby gem, then provisions and runs it. Some platforms choose scaling automatically; others let the team set the node count, which depends less on generic heuristics. In the book’s publication-era comparison, hosted PaaS was more mature than self-hosted options and Heroku was a prominent example; this is not a current ranking. When an abstraction handles an unusual workload poorly, the team may have little ability to get underneath it and fix the behavior.

Automation should cover host and software operations: create/stop VMs, deploy code, apply database changes, inspect processes, and collect logs. The book’s two case studies show tooling investment followed by faster growth: REA put two services into production in its first three months, about 10–15 in the next three, and 60–70 after 18 months; Gilt grew from about 10 services in 2010 to more than 100 in 2012 and more than 450 in 2014—roughly three services per developer in the period described. The book identifies automation and developer tooling as contributors, not a promise that automation alone will produce the same results.

## 11. A deployment interface separates a request from platform details

A consistent deployment interface should identify at least three things: which service or artifact, which version, and which environment. For example, a developer wants to run Catalog locally using current code; CI wants to install build `b456` into a test environment; QA wants the artifact marked as latest in an integration environment. In every case, the selected version must be explicit.

A wrapper script, CLI, or API can translate that request into operations for a VM, container, or PaaS. Different topology across environments can stay behind configuration, but deployment should still return state: which instances were created, whether they are ready, which endpoint receives traffic, and which artifact digest is running.

An environment definition maps a service to compute, network, and storage; it is more than a YAML file. Node count, instance size, credentials, ports, load balancer, and dependencies need consistent meaning. A convenient convention such as creating a load balancer when a service has multiple nodes is an operational rule; document and check it instead of asking users to guess.

The same interface can be called three ways: “deploy artifact=catalog environment=local version=local” for current development code; “deploy artifact=catalog environment=ci version=b456” for a CI build; and “deploy artifact=catalog environment=integrated_qa version=latest” for QA. Development, CI, and QA can therefore share an interface while the underlying topology differs. Define exactly how latest resolves in the artifact repository; when reproducing an incident or controlling a release, pin a build number or digest. The book names Fabric with Boto, Capistrano, and PowerShell as ways to implement this interface at the time of publication; they are historical examples, not a current required tool list.

## 12. VMs, Vagrant, and containers solve different problems

A VM simulates a machine with its own operating system and kernel and receives CPU, memory, and I/O through a hypervisor. It provides a stronger isolation boundary than a process or container, but has overhead and starts more slowly. Splitting one physical machine into many VMs is not free: the hypervisor and guest operating systems consume resources, so density can eventually make overhead grow.

In the book’s classification, Type 2 places a hypervisor on a host OS; Type 1 runs directly on hardware. The hypervisor maps CPU/memory and controls VMs, but the host OS, guest OSs, and hypervisor all consume resources. The author compares this overhead to dividers in a drawer: more VMs make hosts easier to separate and manage, but the isolation layers take space too. Product names and groupings should be read in the book’s publication context.

In the book’s example, Vagrant creates a group of virtual machines for development or test on a laptop; machine, network, and image definitions can be shared in a repository. It helps when a team needs multi-host topology or wants to test a machine failure, but laptops have limited resources. If the whole system cannot run locally, dependencies may need stubs; understand what those stubs leave untested.

A Vagrant file describes VMs, their network, and base images so a team can reproduce a local topology. We can shut down one VM to test failure or map source directories from the host for fast code changes. The book uses VirtualBox as a common backend at the time; Vagrant can use other virtualization systems. Local VMs can provide a quicker loop than waiting for cloud instances, but several guests can overwhelm a laptop, and dependency stubs can leave testing gaps.

When a service is deployed to production as a VM, Figure 12.6 turns its code into a VM image containing the service and all required runtime dependencies. The pipeline creates an AMI; each service instance runs in an EC2 VM; an Auto Scaling group tries to maintain the desired number of healthy instances; and a load balancer sends requests to the VMs. Deployment can then ask the platform to create VMs from the image instead of installing each runtime on a running host. AWS and the service names in the figure are publication-era examples.

A VM image hides stack differences: once packaged, a service can be deployed as a black box through the VM management API. Each VM has allocated CPU and memory, so another instance cannot directly take those resources. Public clouds also provide automated scheduling, load balancing, and autoscaling. The cost is that every service carries a guest OS; fixed VM sizes can use resources inefficiently for small workloads. Building and transferring an image and booting its OS make deployment slower, while the team still owns OS/runtime patching and system administration. Choose VMs when isolation and a self-contained image justify these costs.

A container replaces a separate guest OS with operating-system-level virtualization. One or more processes run in a sandbox with their own filesystem and typically their own IP address, but containers on one machine still share the host OS/kernel. The runtime uses OS mechanisms to isolate processes, so a container is lighter than a VM but is not a machine with its own kernel. Figure 12.7 shows containers sharing one machine and OS. A runtime can limit CPU, memory, and, depending on implementation, I/O; declared limits prevent one container from consuming the entire host.

In the Docker workflow shown by Figures 12.8 and Listings 12.1–12.3, a Dockerfile describes the base image, software installation, copying the application into the image, and its startup command; the book’s example also configures a container health check. `docker build` creates an image from the Dockerfile and build context; the image is tagged with a version and pushed to a registry. In production, a host pulls the image and creates containers; the layered filesystem lets it transfer only layers missing at the destination. `docker run` can name a container, map a host port to a container port, and pass configuration outside the image through environment variables. The commands, base image, and health-check endpoint in the listing are publication-era examples; do not copy them unchanged for a current stack.

Containers can isolate instances and constrain resources while packaging the technology stack behind a container-management API. Images are usually quick to build, transfer, and start because each instance does not boot a guest OS. However, Docker Engine’s management on one host does not itself handle a failed host. Docker Compose describes a group of containers in YAML and is useful for development/testing, but remains limited to one machine; production across multiple machines needs an orchestrator to place and maintain workloads across the cluster. Containers also do not eliminate operational work: teams still rebuild and patch images and their runtimes/dependencies; without a managed container platform, they must also administer the container infrastructure and possibly the VM hosts. A managed service reduces some host/cluster work, but does not take responsibility for updating application images.

A Linux container separates process spaces and limits resources through a shared kernel, so it starts quickly and packs more densely than a VM. Sharing a kernel means a container is not a completely independent machine; understand network, mounts, permissions, and isolation configuration. Docker adds convenient image, registry, lifecycle, and networking abstractions, but Docker Engine running containers on one machine is not yet a scheduler that survives machine failure.

A container is a branch in Linux’s process tree; the host kernel applies resource limits and every container shares that kernel. User space can come from another distribution—for example, an Ubuntu host with a CentOS container—but the kernel is not separate. Startup can therefore take seconds instead of the minutes a VM may need, and resource limits can be tuned more precisely. In return, LXC requires routing traffic from outside the containers, and port forwarding can take work. A shared kernel also means a container is not a complete trust boundary for hostile code; consider a VM and additional security controls when stronger isolation is required.

Docker provides an application image/container abstraction plus a registry for storing and versioning artifacts. A local workflow can use one Vagrant VM with Docker instead of one VM per service. The book also names CoreOS as a minimal OS designed around Docker and describes running LXC on EC2 to combine on-demand virtual machines with lightweight containers; these are historical examples. At the end of the section, Newman calls Docker on one machine a simple PaaS: it provisions containers quickly but does not schedule work across multiple Docker hosts. In the book’s publication context, Docker was already used in production; Kubernetes and CoreOS cluster technology are named as scheduler directions, while Deis was an attempt to build a Heroku-like PaaS on Docker. These are historical examples, not a current tool ranking. Even in a hybrid setup, a single Docker host still needs another orchestrator to place and recover workloads when the host fails.

Newman describes Docker together with a scheduler as a containers-as-a-service layer between IaaS and PaaS: Docker Engine runs containers on one machine, while a scheduler accepts requests, finds a suitable host, and manages workloads across machines. A container runtime therefore does not replace cluster orchestration.

## 13. An orchestrator manages many instances as a resource pool

Docker Compose describes multiple containers running on one machine, which is useful for development or integration testing. But if that machine fails, Compose does not move the workload to another one by itself. Production needs a cluster-management layer that can select nodes, track desired state, restart instances, and update versions according to rules.

Do not conflate a **resource limit** with a **resource request**. The runtime uses a limit to cap the CPU/memory (and, depending on implementation, I/O) a container may consume; the scheduler uses a request to find a machine with enough capacity. A request below actual demand can make workloads compete on a node, while one that is too high can leave a pod unscheduled even when unrequested capacity remains. Limits protect the host; requests help the scheduler predict placement.

An orchestrator such as Kubernetes pools CPU, memory, and storage across nodes, selects where workloads run, maintains the desired number of instances, and provides service discovery and load balancing. Resource requests matter: the scheduler uses them to select nodes; values below actual demand can cause contention, while values that are too high can prevent scheduling even when machines have usable capacity.

Kubernetes has a control plane that accepts configuration and coordinates desired state, while nodes run workloads. The API server is the management interface; the scheduler selects nodes; controllers continually compare actual state with declared state; and the kubelet on each node keeps pods running. This is a convergence model: if we declare that we want two replicas, a controller corrects the difference when one disappears. It does not prove the application handled a request correctly.

Figure 12.9 divides orchestration into three groups of work: **resource management** pools CPU, memory, and storage across machines; **scheduling** selects a node using requests and constraints such as affinity/anti-affinity; and **service management** maintains instances, names services, distributes traffic, and supports version updates. These functions coordinate but are not interchangeable: the scheduler decides where a pod runs, controllers keep the actual pod count aligned with the declared count, and a Service gives clients a way to reach matching pods.

Figure 12.10 shows the control path and the workload path. A developer or deployment pipeline submits a declaration through the Kubernetes API; the API server validates objects, cluster state is stored in etcd, the scheduler assigns pods to nodes, and the controller manager runs loops that correct differences. On a node, the kubelet keeps the pod's containers running; a network component routes traffic to pods. The book calls the control plane a “master” and draws kube-proxy on every node. The current term is control plane; kube-proxy is one way to implement Service networking and is not required when a network plugin supplies equivalent functionality. A real cluster may distribute components differently from the figure.

## 14. Pod, Deployment, and Service answer different questions

A Pod is the basic runtime unit. It contains one or more containers that share network identity and volumes. A pod commonly runs one service container; a sidecar can support logging, proxying, or another adjacent function. A pod may be replaced, so do not treat its IP address or temporary filesystem as a durable identity or store.

A Deployment declares a pod template, replica count, and rollout history. Its controller creates ReplicaSets and Pods to bring actual state toward desired state. A Service provides a stable address and distributes traffic to pods that match its selector. When replacement pods get different IP addresses, clients use the Service address or DNS rather than storing each pod IP.

A ConfigMap supplies non-secret configuration; a Secret is an API object for sensitive values, but the name “Secret” does not automatically provide every security policy required. Control read access, encryption and backup, and avoid logging values. The Kubernetes API versions and manifests in the books are old examples; in a real deployment, verify current API versions and behavior instead of copying the YAML unchanged.

Listing 12.4 connects these objects: the Deployment declares two replicas and an image; labels in its template connect pods to a Service; a ConfigMap or environment variable supplies dependency endpoints; and database credentials are read through `secretKeyRef`. These are runtime configuration inputs, not business logic inside the image. The example creates a Secret with `--from-literal` only to demonstrate the object; do not put a real password on the command line or in shell history. Keep Secret read permissions narrow, and manage its lifecycle/rotation through a process outside the pod declaration.

The book uses three common Service exposure patterns. `ClusterIP` gives workloads inside the cluster a stable internal address; `NodePort` opens the same port on node addresses so an external load balancer can send traffic in; and `LoadBalancer` asks an integrated cloud/provider to create an external load balancer. NodePort gives the team more control but requires it to operate the load-balancing layer. LoadBalancer is more convenient when the provider supports it, while configuration options depend on that provider. “API gateway” here means the application gateway service; a Kubernetes Service only routes traffic to pods and does not implement gateway policy or business behavior.

## 15. Readiness, liveness, and startup probes are not interchangeable

**Readiness** asks, “Should this instance receive traffic right now?” If the probe fails, Kubernetes marks the pod unready and removes it from the Service endpoints; the process may continue running and recover. Use readiness for initialization, an unloaded cache or configuration, or a temporary condition in which the service cannot handle requests.

**Liveness** asks, “Is the process stuck badly enough that it should be restarted?” Repeated liveness failures cause the kubelet to restart the container. If liveness checks an external dependency that is slow, a dependency incident can cause every pod to restart repeatedly and make the system worse. Check only a condition that restarting is likely to fix.

A **startup probe** gives a slow-starting application time before liveness and readiness checks begin. It prevents liveness from killing an application that is still initializing normally. Probes observe only the conditions they are configured to check; an endpoint that always returns 200 can still accompany incorrect business writes. Separate process health from correctness signals and SLOs.

Listing 12.4 configures readiness and liveness separately against a health endpoint. Readiness determines whether a pod is included among traffic endpoints; liveness determines whether the kubelet restarts its container. The delays and failure counts in the manifest are parameters of that example, not universal values for every service. If readiness checks only the process and not its ability to serve, requests may still fail; if liveness restarts pods because a shared dependency is slow, several replicas may restart together and amplify the incident.

## 16. A rolling update replaces versions in steps, with explicit availability limits

When a Deployment is updated, an orchestrator can create new-version pods, wait until they are ready, then reduce the number of old pods. Some old pods can continue receiving requests while the new version starts. A rolling update can reduce interruption when configured appropriately, but “zero downtime” is not unconditional: the application must start, probes must be correct, capacity must remain sufficient, the load balancer must update endpoints correctly, and versions must be compatible while they receive requests together.

Limits such as the number of extra pods that may be created (surge) and the number that may temporarily be unavailable control rollout speed and capacity. For example, with three replicas and a strategy that sets maxUnavailable to 1, the rollout permits at most one replica to be unavailable; requests can still fail if the two remaining pods cannot handle the load. Choose rollout settings based on capacity and the disruption the application can tolerate, not only default percentages.

Kubernetes can report that a rollout is not progressing through a deadline and condition, but the controller does not automatically decide that a release is bad and roll it back. Monitor the state, inspect causes such as image pull failures, quota, readiness, or configuration, and define automation or team ownership for the decision. Keep enough revision history to return to an earlier binary; removing history can remove that path.

The example in §12.4.4 deploys a new version in three steps: build and push an image with a new tag, update the manifest to reference that tag, then run `kubectl apply`. The controller creates new pods and uses readiness to wait until they are ready before removing old pods. If the new pods do not start, the team can fix the manifest and apply again or return the Deployment to an earlier revision. But “ready” is only the probe's traffic condition; if a defect appears only while handling real requests, users may be affected before it is detected. Rollout history restores a template/binary, not side effects that already occurred.

## 17. “Pod ready” means only that the declared readiness condition passed

A successful readiness probe confirms a specific condition returned by its endpoint; it does not prove that every API, business rule, or dependency works. A pod may open a port and return health while a database query is slow, a new route returns the wrong schema, or a write path duplicates a side effect.

During a rollout, combine three signal layers: runtime state (ready replicas, restarts, startup failures), service signals (error rate, latency, and saturation by version), and relevant business outcomes (for example, successful payments, correctly created orders, or a queue that is not growing). A probe helps a controller select pods; metrics and post-deployment checks evaluate broader behavior.

If a health check depends on every dependency, one database slowdown may remove all instances from traffic at once. If it checks only the process, it may miss that the service cannot do useful work. Choose a signal for the action it should trigger: readiness temporarily removes an instance from traffic, liveness restarts a process that cannot recover, and an alert reports a condition that needs investigation.

## 18. Putting code in production is not the same as releasing a feature

Deployment means that a version is running in production. Release means that its feature is available to users. If both are tied to one action, a defect that appears only under real traffic can affect every user before the team can observe it.

Separating them creates a buffer: put the new version in production but initially route only test traffic—or no user traffic—to it; verify startup, connections, and safe behavior; expose it to a small group; then increase gradually. Once there is enough evidence, move all traffic and retire the old version after a suitable retention period.

Staging is useful but rarely matches production exactly in size, traffic, data, topology, and user interactions. Production testing can find behavior synthetic load has not reproduced, but it must also avoid real charges, emails, mutations, or bad data. “Testing in production” needs safe actions, test identities, and a way to keep side effects away from real users.

## 19. A service mesh can separate deployment from release through version-aware routing

A new `Deployment` can run in production while users continue to be served by the old version. This separates two questions: **deployment** asks “which version is running?”, while **release** asks “who is allowed to use it?”. Keeping them separate gives the team a chance to observe real behavior before exposing a feature broadly.

The book’s example shows why creating two `Deployment` objects is not enough. After v1 and v2 Pods exist, an ordinary Kubernetes Service can send requests to either group. If v2 is still being tested, define two subsets with `version: v1` and `version: v2` labels; a `DestinationRule` names those subsets, while a `VirtualService` decides which requests go to which subset. Initially, ordinary requests go to v1. A separate rule can send tester requests to v2. If routing is not configured precisely, traffic can reach the new version earlier than intended.

The release flow in the book has five steps: put v2 in production without routing end-user requests to it; test v2; expose it to a small group; gradually increase the group being served; then return to the old version if a problem appears, or remove the old version after gaining confidence. The pipeline should monitor errors from the new version at each step. The chapter summary emphasizes the same boundary: deploy and test a service in production first, then route production traffic to it. This limits exposure, but it does not choose good metrics or prove business correctness; cohort selection, signals, and stop conditions are covered in §§20–24.

**How does the proxy layer handle routing?** A service mesh puts proxies in the request path. In the book’s deployment model, Envoy runs beside each service instance and forwards traffic, so services do not each need to implement the routing rules. Figure 12.11 shows a data plane of Envoy proxies and a control plane that configures them. The book’s Istio 0.8 calls two control-plane components Pilot and Mixer: Pilot obtains service information and distributes routing configuration; Mixer collects telemetry and enforces policy. Figure 12.12 shows a `VirtualService` routing by host/subset and a `DestinationRule` defining the v1/v2 subsets.

Listing 12.7 also shows how the proxy gets into a Pod: the manifest can be modified manually, or an injection mechanism can add the sidecar. The port is named for its protocol, while application and version labels help the mesh identify the service and select the intended subset. The commands and Kubernetes API versions in the listing belong to the book’s publication era; use documentation for the mesh version you install instead of copying them unchanged.

Current Istio documentation describes **Istiod** as the control plane and **Envoy** as the proxy that handles data-plane traffic. Istio supports sidecar and ambient modes, so “one Envoy sidecar in every Pod” is the book’s example, not the only topology available today. A `VirtualService` describes route conditions and destinations; a `DestinationRule` describes subsets and destination policies. Current docs also support header-based routing and weighted traffic splits. Pages 437–444 stop at routing tester traffic to v2; the production 95/5 example begins on p445 and belongs to the next block.

The book groups mesh capabilities into four areas: **traffic management** (service discovery, load balancing, routing rules, and circuit breakers), **security** (TLS between services), **telemetry** (metrics and distributed tracing), and **policy enforcement** (quotas and rate limits). These functions operate across services to support communication and operations; they do not replace application business rules. The Pilot/Mixer examples are specific to Istio 0.8; current versions organize these responsibilities differently.

In the example, Envoy handles TCP and HTTP/HTTPS, understands some datastore protocols such as MongoDB, Redis, and DynamoDB, and supports retries and circuit breaking. Protocol awareness depends on the proxy and on correct port/protocol configuration; installing a proxy does not automatically enable every policy for every kind of traffic.

The tester header must come from an authenticated source or be controlled at the gateway. If any user can set it to enter a test route, the internal path can become a security flaw. After exposing traffic, monitor version-specific metrics and business outcomes; a correct route proves only that a request reached the intended Pod group.

A service mesh reduces custom routing code, but adds proxies, CPU and memory use, configuration, a control plane, and new failure points. It does not replace business logic, make v2 automatically compatible with v1 data, or decide when to promote or roll back. Add a mesh when its traffic-control, security, or telemetry benefits justify its operating cost.

## 20. A canary exposes a change to part of production and compares it with a control

A canary is a time-limited trial that sends a new version or change to a small portion of servers, tenants, users, or requests. The group receiving the change is the canary; the group still running the old version is the control. Compare behavior to decide whether to continue, stop, roll back, or ask a person to investigate.

A canary is not simply “deploy to 5% of the pods.” If 5% of the pods receive 40% of the traffic, the user blast radius is closer to 40%, not 5%. When traffic is uneven, observe the actual load the canary receives. A split can be by instance, tenant, request, or user cohort; each choice affects how comparable the groups are.

A canary tests the change with real production inputs and state, so it can reveal failures that tests have not seen. In exchange, it is nondeterministic, cannot guarantee every path appears during the observation window, and can cause real side effects. Limiting affected users and data is part of the design, not a step to consider after something goes wrong.

## 21. Compare canary with control to separate release defects from outside changes

If we look only at an aggregate system metric, severe failures in 5% of canary traffic can be hidden by the other 95% on the old version. Break metrics down by version, route, or tenant to see the population receiving the change. Comparing canary with control also helps distinguish a release regression from rising traffic, a slow dependency, or another shared factor.

Useful metrics connect to user harm and can be attributed to the change: request error rate, percentile latency, crashes, saturation, payment or order success rates, or another business outcome. Choose them before rollout; record a baseline, observation window, and stop threshold. A metric that moves wildly without affecting the service can cause false alarms; a stable metric that misses lost payments is not a sufficient guardrail either.

The control is imperfect if the groups receive different traffic, run on different hardware, or if the canary overloads a shared dependency and slows the control too. Compare under similar conditions where possible, and keep absolute thresholds such as SLOs alongside relative differences. An A/B comparison does not make groups independent if they share a database, cache, or quota.

## 22. A time-based canary can confuse a release effect with changes in the world

Some rollouts replace the old version completely and compare “before” and “after” across two time windows. This is a time-based control, not a concurrent canary. Peak and off-peak hours, weekdays and weekends, marketing campaigns, or dependency incidents can all change metrics without any connection to the release.

When possible, keep control and canary running at the same time so both experience similar production conditions. If only a before/after comparison is available, account for seasonality and traffic mix and use absolute SLO thresholds as well. A longer observation window does not automatically produce a stronger conclusion if conditions differ more between periods.

Do not assume a relative comparison is enough. If both control and canary exceed the error budget because of a shared database outage, the canary may be “no worse than control” while the product is still failing. Ask both “is the new version worse than the old one?” and “is the system within a reliability range users can expect?”

## 23. Choose rollout steps that limit impact and collect enough evidence

A plan might begin with one instance or a very small user cohort, increase to a portion of traffic, and then expand to everyone. Percentages such as 5%, 25%, 50%, and 100% are examples; choose increments based on capacity, risk, request frequency, and the time metrics need to stabilize. A release receiving little traffic may need longer to reveal a rare failure.

At the earliest stage, prioritize clear signals such as crashes, startup failures, error rates, and severe latency. As confidence grows, consider business outcomes, capacity, cost, or user segments. For a change that affects batch processing, particular data subsets, or a scheduled path, wait for the relevant workload or validate it earlier with safe replay.

Chapter 12 gives a concrete example: after testing v2, keep 95% of traffic on v1 and send 5% to v2; if the results meet the release criteria, gradually increase v2's share to 100%, then remove v1. These percentages illustrate a controlled traffic shift; they are not a formula for every service. Wait for enough samples and check capacity at each step. A small percentage can still represent a large request volume when total traffic is high.

Specify each step in advance: entry conditions, traffic share or cohort, minimum observation time, metrics to meet, who or what decides, pause conditions, and what to do if signals worsen. Without this, “gradual” can become an increase in traffic based on intuition before enough data has arrived.

## 24. Automation can pause or roll back, but its criteria need validation

Release automation reduces repetitive steps and shows the current rollout state. It can hold a candidate at a stage, evaluate metrics, increase the percentage, or stop and route traffic to the previous version. But a bad rule can roll back because of noise or continue when the metric is not observing the affected population.

Distinguish three outcomes: **promote** when signals are good and the sample is sufficient; **pause** when evidence is incomplete or metrics conflict; and **rollback/stop** when a guardrail is exceeded. Record the decision with metrics, version, traffic share, and time. If an alert requires human judgment, automation should hand off to an owner instead of continuing on schedule.

A rollout stuck because of quota or readiness differs from a rollout that is serving users but producing a business error. A Deployment controller can report lack of progress; it cannot tell whether payment orders are wrong. Combine control-plane state with monitoring, service-level objectives, and an intentional response.

## 25. Blue/green, rolling, canary, and feature flags solve different problems

| Approach | Main action | Benefit | What must be prepared |
| --- | --- | --- | --- |
| Rolling | Replace old instances with new ones in steps | Reuses the current cluster without switching everything at once | Both versions coexist; enough capacity and compatibility |
| Blue/green | Create a second environment, then switch the traffic entry point | Fast traffic switch and temporary retention of the old environment | More resources; data must stay synchronized and the old environment must remain current for rollback |
| Canary | Send part of traffic to the new version and increase gradually | Limits blast radius and observes production behavior | Accurate routing, comparable metrics, enough samples, and stop conditions |
| Feature flag | Enable or disable behavior within a running binary | Separates binary deployment from feature activation and can quickly revert behavior | Flag lifecycle, access control, state, and combinations |

These approaches can be combined. For example, a rolling update can put v2 into production with its feature flag off; a canary can enable the flag for one cohort; blue/green can switch the endpoint after checks. A flag disables only behavior designed to be controlled by it; it does not erase data already written or undo a side effect. A strategy name is not evidence of safety until routing, data, and capacity are considered.

Canary describes how traffic is divided between versions; serverless describes how functions are packaged and run. They are decisions at different layers. The book's 95/5 example is a rollout step; the serverless section that follows turns to a different question: who supplies the runtime, how a handler is invoked, and which limits come with it.

## 26. A binary rollback does not automatically reverse side effects or migrations

A binary rollback means running an older application version again or routing traffic to a place that still runs it. It can restore service quickly when a defect is only in code and the new state remains compatible. It does not automatically restore the database schema, delete a sent message, refund money, restore a written file, or reverse an external action.

Before rolling back, ask: have side effects happened? Can the old version read current data? Are messages with a new format in a queue? Have users seen or acted on the new result? If rollback would corrupt data or repeat a side effect, a safer response may be to stop new writes, disable a feature, fix forward, or run a compensating process.

Kubernetes retains Deployment revisions for restoring a pod template, subject to its history limit. An undo command changes a workload version; it does not reverse changes outside the Deployment. Likewise, changing a load-balancer target does not alter messages, rows, or actions that already occurred. Always pair the word “rollback” with the exact state that is being returned.

## 27. Data compatibility determines whether an old version can still run safely

During a rollout, v1 and v2 can run together because new instances start before old ones stop. Both versions may read or write the database, queue, and API. Schema and message changes therefore need to account for the active readers and writers, not only the binary just built.

Adding a nullable column or optional field is often less disruptive than removing or redefining an existing field, but only if old readers really ignore unknown fields and old writers do not erase new data. A new enum can break a client with an exhaustive switch even though the JSON structure has not changed. Compatibility depends on meaning, serialization, database constraints, backfill behavior, and side effects.

Before a canary starts writing a new format, identify every reader that could receive the record. If an old worker understands only old enum values, even a small amount of canary traffic can create a row that an old worker elsewhere in the system reads. The canary request percentage does not limit who reads new data; that is why data rollout needs its own compatibility plan.

## 28. Serverless changes the operational boundary and the programming model

In a serverless model, the team still writes, packages, and releases code; the provider manages more of the host and supplies an execution environment when an invocation arrives. “Serverless” does not mean that the program runs on no machine. It means the application team manages machines less directly, while still designing permissions, networking, configuration, dependencies, quotas, logs, and failure recovery.

The book also compares public cloud services with frameworks that can run on infrastructure you operate yourself. Self-hosting gives you control of the platform, but your team must then operate the machines and the framework; the “serverless” label does not remove that work. Look at the real responsibility boundary: who patches the runtime, supplies capacity, and handles each failure mode—the provider or your team?

Separate a request path into three parts. **API Gateway** receives HTTP and turns a request into an event. A **handler** is the adapter at the boundary: it reads the path, headers, and body, validates input, calls the business layer, and translates the result into a response the gateway understands. The **service and repository** retain business behavior and data access; they do not need to be rewritten just because the adapter runs on Lambda. This separation keeps API handlers from becoming the place where every domain rule lives.

The book’s Restaurant Service illustrates this split. API Gateway routes each endpoint to handlers such as the restaurant lookup; the handlers share `RestaurantService` and a repository. In Java, `RequestHandler<I,O>` receives a typed input and the invocation `Context`, then returns a typed output; the input and output types depend on the invocation source. Its class hierarchy runs from this interface through shared HTTP handler classes and a dependency-injection class to concrete handlers. Base classes can group repeated work such as decoding requests, handling errors, and connecting dependencies; a concrete handler coordinates one endpoint operation. This is the Java example’s structural choice, not a rule that every Lambda application must use inheritance.

Listing 12.10 shows how the dependency-injection layer works. The first time a handler needs Spring configuration, it creates an `ApplicationContext` if one does not exist, then uses that context to autowire the handler before its first request. The example’s read/write lock protects shared initialization within a process; it does not create one global context for every Lambda instance. When Lambda opens another execution environment, that environment has its own initialization lifecycle.

Listing 12.11 puts shared HTTP handling in `AbstractHttpHandler`: it calls a pre-request hook, runs the concrete handler, logs an exception with the request ID when available, and returns HTTP `500`. This gives unexpected failures a consistent path. It does not mean that every failure should become `500`: a concrete handler still needs to map recognized request errors to the right status, such as `400` for a malformed ID and `404` when the restaurant is absent in Listing 12.9.

`FindRestaurantRequestHandler` makes the HTTP boundary concrete: it reads `restaurantId` from the path; an invalid value becomes `400`, while a valid ID with no matching restaurant becomes `404`. Those outcomes differ because invalid input is a request error, while “not found” is a validly formed lookup result. Current API Gateway proxy integration passes headers, query parameters, path variables, and the body in the event; the function must return the response shape expected by the gateway, or the gateway can return `502`. The handler must therefore understand the HTTP contract in addition to calling the service.

In the book’s example, Java handlers implement `RequestHandler<I,O>` and are packaged in a ZIP/JAR with their dependencies. The durable idea is that the runtime, dependencies, entry point, configuration, and artifact must agree. AWS currently supports both ZIP deployment packages and container images; packaging is a deployment boundary and does not determine the domain design. A manifest or framework can create functions and routes, but it does not replace checking invocation permissions, the function role, timeouts, payload limits, network access, and deployment state.

Listings 12.10–12.11 and §12.6.2’s packaging task connect those classes into an artifact: Gradle puts compiled classes and processed resources at the ZIP root, while dependency JARs go under `lib`. Deployment therefore means more than uploading the handler class by itself; the runtime must be able to find both the entry point and its libraries. ZIP is the book’s example artifact, while a container image is another current option.

Section 12.6.3 uses the Serverless Framework to describe the service, AWS provider, runtime, timeout, region/stage, database connection configuration, ZIP artifact, function handlers, and HTTP routes. In Listing 12.12, `POST /restaurants` maps to the create handler and `GET /restaurants/{restaurantId}` maps to the lookup handler. The `serverless deploy` command reads the YAML, deploys the functions, and configures API Gateway. After deployment, the API endpoint can receive requests and Lambda provisions the number of instances needed for the load. When code changes, the team rebuilds the ZIP and deploys the new artifact. This is a third-party framework in the book’s example; `java8` and the 35-second timeout are publication-era settings, not defaults to copy into a new project. The sample username/password values also do not replace a secure secret-management process.

## 29. Serverless fits request/event workloads, not every long-running process

The first question is **who invokes the function, and does that caller wait for a response?** The book groups invocation sources into four easy-to-understand categories:

1. **HTTP requests** through API Gateway: the client sends a request, the handler processes it, and a response comes back.
2. **Events from cloud services**: for example, a new S3 object, a DynamoDB item change, a Kinesis record, or an SES email. The book chains these steps: a new image in S3 invokes a function that writes image metadata to a DynamoDB `IMAGES` table, then publishes a Kinesis message to start image processing.
3. **Scheduled work**: a trigger creates an invocation at a configured time.
4. **Direct calls** through the Lambda API: the caller can wait for a result or submit an asynchronous invocation.

Do not treat these as the same communication model. With synchronous invocation, the caller waits for a result; with asynchronous invocation, the event is queued for later processing and the caller does not receive the function’s business response. Retry behavior and where errors are observed also depend on the source service. Current AWS documentation distinguishes service-generated triggers from event source mappings, where Lambda reads batches from a stream or queue and invokes the handler. When drawing the system, record the data direction, who owns checkpoints, who retries, and who receives each failure.

Scaling by invocation does not remove startup cost. When no execution environment is ready, Lambda must load the code, initialize the runtime, and run initialization code before the handler; this first invocation can add latency. An environment may be retained and reused for a later invocation, so objects and connections outside the handler can sometimes be reused, but that memory is not durable storage: the environment can be stopped. Package size and initialization work can therefore affect both cold-start latency and cost. If entry latency must be predictable, evaluate a measure such as provisioned concurrency and measure real p95/p99 latency instead of relying on the average.

Limits must be tied to the specific service and mode. The book presents Lambda as a function invoked for a request or event, not as a continuously running process that the team keeps alive. Current AWS documentation allows a Lambda Event Function invocation to run for up to 30 minutes. With Lambda Managed Instances, asynchronous invocations can run for up to 90 minutes; event source mapping invocations can also reach that limit, except Amazon MQ and Amazon DocumentDB mappings, which remain capped at 15 minutes. **Durable Functions** can span up to one year through checkpoints, waits, and resumes across multiple invocations; each invocation still has its own timeout. This is a stateful workflow model, not an ordinary handler kept alive continuously. Similarly, Lambda can now use an event source mapping to read from self-managed Kafka in batches. This lets a function react to a stream without making your function code itself a permanent consumer process. Distinguish “the platform polls the event source” from “the application code holds a long-lived connection.”

Finally, consider cost and operations. Paying by invocation, duration, and memory can suit intermittent traffic, but is not automatically cheaper than an always-on service. Include invocation volume, cold starts, time waiting on external services, retries, logs, networking, provisioned capacity, and integration costs. The book describes AWS Lambda, API Gateway, runtimes, and services as they existed when it was published; names and limits change. Keep the handler, event, and trade-off model, then verify current limits, pricing, retries, and integrations in the official documentation before implementation.

## 30. Choose a deployment pattern by constraints, not novelty

| Pattern | Unit released to production | When it fits | Costs to consider |
| --- | --- | --- | --- |
| Language-specific package | JAR/WAR, runtime package, or executable | Few services, a consistent runtime platform, and a need for a simple deployment path | Runtime installation and patching; stack coupling; resource/process isolation |
| VM image | Image containing an OS and service | A VM boundary is needed, cloud automation exists, and a heavier image/boot is acceptable | Image size, build/boot time, OS/runtime patching, and resources |
| Container | Filesystem image running as a container, usually through an orchestrator | Portable packaging, fast startup, and cluster scheduling are needed | Image/host patching, registry, networking, scheduler, and cluster operations |
| Serverless function | Handler package invoked by request or event | Short workloads, clear invocations, elastic traffic, and suitable platform limits | Cold start, execution limits, provider permissions, and observing cost/integrations |

Newman’s Chapter 6 summary connects deployment choices back to independent releases: one repository and one CI build per microservice; where suitable, one service per host or container; automated operations; and self-service deployment to multiple environments. Treat these as operating principles to weigh against developer impact and real system complexity, not as a requirement to adopt one particular technology.

*Microservices Patterns* recommends evaluating the lightest option that satisfies the requirements: serverless, containers, VMs, then language-specific packages. That is an evaluation order, not a default law. If serverless cannot support a long connection or latency target, skip it and compare containers and VMs. If there are only a few simple services, creating Kubernetes can add more burden than a lighter pattern would.

The chapter summary explains the costs behind that order. Serverless reduces OS/runtime administration, provisions capacity with invocations, and uses request-based billing, but tail latency and request/event programming make it a poor fit for some services. Containers are more flexible than serverless and tend to offer more predictable latency, while leaving the team to operate hosts, runtimes, and often an orchestrator. VMs are heavier, slower to start, and can use more resources; however, a managed VM service for a small application can be easier to operate than building a Kubernetes cluster. Language-specific packages are generally a better fit when there are few services or the team already has a consistent runtime platform. These are trade-offs to evaluate, not a promise that one option is always cheaper; measure the workload and current system costs.

The book’s opening VM example shows a different packaging boundary from a language-specific package: the pipeline creates a VM image containing the service and the software it needs; boot configuration starts the application inside that image. Its AWS example uses an Auto Scaling group to try to maintain the desired number of healthy instances. Because the runtime is packaged in the image, a new machine does not have to install every dependency manually. The trade-off is a larger image and usually heavier build and boot, while the team still has to patch the OS/runtime and manage VM resources. This block only introduces the pattern; the remaining VM mechanisms and trade-offs are recorded as the following pages are audited.

Choose by measurable questions: startup time, tail latency, resources, isolation, workload duration, operational skills, cluster size, compliance, recovery, and cost. Record the conditions that would make the choice unsuitable so the team knows when to reconsider it.

## 31. Expand-and-contract moves schema changes across mixed versions

Expand-and-contract divides an incompatible change into stages that let old and new versions coexist. **Expand** adds structure in a way that keeps the old version working: a new optional or compatible field/column, readers that understand both old and new forms, and a data backfill if needed. Deploy the new reader first, while the writer still avoids creating a format only the new reader understands.

Once every running reader understands the new form, allow the new writer to produce it, often through a feature flag or limited traffic rollout. Check data reads, parse failures, side effects, and active consumers. Retaining the ability to read the old form remains important while rollback is still possible.

**Contract** is the cleanup stage: only after confirming that no binary, job, client, or data still needs the old field should the team remove the column, field, or compatibility path. Deleting it too early can make an old binary impossible to restore. Expand-and-contract has costs: maintain both read/write paths for a while, budget for backfill, and monitor consistency.

## 32. Reader/writer order depends on who creates the new data

Suppose a worker reads JSON from a queue. The old worker understands the `status` field values `PENDING` and `DONE`; a new producer wants to add `RETRY_SCHEDULED`. If the producer is deployed first, it may publish a message the old worker cannot parse. If a new worker is deployed first and understands both old and new enum values while the old producer still emits only old values, the versions can coexist.

The practical rule is to expand compatible readers before enabling writers that create a new format. During rollback, restoring the old writer does not delete messages already emitted. An older reader is safe only after new-form messages have been processed or migrated, or while a compatibility layer remains. AWS also notes that in some serialization scenarios readers usually precede writers during roll-forward; rollback requires checking writer/reader order and actual data readability, not simply reverting two binaries in the same order.

If two services both read and write, draw each direction separately: who creates which format, who consumes it, and when old consumers stop. One deployment arrow does not describe the whole graph. Test the production deployment order in an environment, and exercise the rollback path the team plans to use.

## 33. Trace an order-state change through canary and rollback

**Initial state:** Order v1 and fulfillment worker v1 understand only `PENDING`, `CONFIRMED`, and `CANCELLED`. Order v2 needs to write `READY_FOR_PICKUP` to distinguish an order prepared by the restaurant, and publish an OrderStatusChanged event with that state to the fulfillment queue. Worker v1 uses an exhaustive enum; an unknown value sends the message to a dead-letter queue. A rolling update can leave v1 and v2 running together.

**Unsafe rollout:** deploy writer v2 first and let it write `READY_FOR_PICKUP` and emit the new event. One request can create a record; a remaining worker v1 reads the row or event and sends the message to the dead-letter queue. The canary limits requests to the writer, but an old worker anywhere in the system may read every new record and message. Rolling Order’s binary back to v1 does not delete the record or restore the message already published.

**A safer sequence:**

1. Expand readers: release a new worker that can process the three old states and `READY_FOR_PICKUP`; keep the writer on old values.
2. Verify that every worker instance runs the new version and reads old data normally. If another old reader remains in a batch job or consumer, do not enable the new writer.
3. Deploy Order v2 with the new-state write feature disabled. Test a safe path with test users or data that cannot create customer side effects.
4. Enable the new state for some requests. Watch read/parse failures, dead letters, fulfillment completion, latency, and SLO guardrails by version/cohort.
5. Once the sample is sufficient and results remain healthy under the relevant workload, expand gradually. Retain compatible readers and an adequate writer-disable path for rollback.
6. Only after old readers are gone, old data has been handled, and the rollback window is closed should the team remove compatibility code or the old field.

**Outcome:** users get the change without surprising old readers; every stage has observable checks; data is not treated as reverted merely because the binary changed. If readers cannot be upgraded first, choose another path: keep writing the old format, map the new value through a compatibility adapter, or ensure all old readers are stopped before writing the new format.

## 34. Change one condition: v2 has not written new data

Keep the same scenario but change the condition: v2 is deployed and canaried for latency while a feature flag prevents it from writing `READY_FOR_PICKUP`. If a memory leak appears, we can stop traffic or turn off the flag and run binary v1 again because no new data has been created. Still confirm that no other side effect, such as an event or email, was emitted.

If v2 has written the new state, the same binary rollback may leave v1 unable to read existing data. First stop new writes. Then use a prepared path: retain new readers while restoring other parts, fix forward so all readers support the state, perform a verifiable data conversion, or run a compensating process. A successful undo command is not proof that business state has returned to its earlier condition.

The difference is not whether v2 received traffic. It is the state and side effects recorded during the canary. A rollout plan should state exactly what the new version may write, where, and under which conditions.

## 35. Check your understanding: does a binary rollback restore the database and side effects?

**Question:** Version v2 writes a new field or enum to the database, sends a message, and creates some orders. The Deployment reports a failure, so the team runs binary v1 again. Has everything returned to its pre-deployment state?

**Answer:** We cannot conclude that. The old binary may not understand the new record or message; created orders and sent messages do not disappear; external side effects do not reverse themselves. We need to know whether v1 can read the new state, how far messages have been processed, whether transactions, backups, replay, or compensation are available, and where forward recovery begins. If there is no safe data rollback, stopping further change and fixing forward may be safer than restoring the binary.

## 36. Checklist before opening a rollout

- Can the artifact digest/version, commit, and verification results be traced?
- Are configuration, secrets, permissions, resource requests, and target dependencies correct?
- Can the new version coexist with the old one across APIs, schema, messages, caches, and state?
- Can we deploy the code without enabling the behavior or routing user traffic to it?
- Who is in the canary population, how much real traffic reaches it, and is there a useful control?
- Are metrics tied to user impact and split by version; are baseline, sample size, and observation time defined?
- What are the promote, pause, and stop/rollback conditions; who or what decides?
- If the new release has written data or caused side effects, what are the rollback or forward-fix paths?
- Are artifact and revision history retained, stop authority clear, and alerts and owners ready?

A checklist cannot replace risk analysis. A UI-only change without persistence differs from an event-schema change, money movement, or an irreversible operation. Choose canary size, traffic partitioning, and recovery plans according to the state the change can affect.

## 37. Sources and scope

- Sam Newman, *Building Microservices*, Chapter 6, “Deployment,” physical PDF pp.123–150. The complete chapter section was read: CI/CD and build/service mapping; technology- and OS-specific artifacts, custom images and immutable servers; environments, configuration, service-to-host mapping, application containers, PaaS, automation, virtualization, Vagrant, Linux containers/Docker; deployment interface and environment definitions. Figures 6-1 through 6-10 and their captions were visually checked. The book’s measurements and tools reflect its publication era; this article keeps the mechanisms and trade-offs without treating historical examples as current recommendations.
- Chris Richardson, *Microservices Patterns*, Chapter 12, “Deploying microservices,” physical PDF pp.413–457, audited in sequential blocks starting with R0413. R0413 reads pp.413–420: Figure 12.1 on deployment-architecture changes; Figure 12.2 on four production-environment capabilities; Figures 12.3–12.5 on language-specific packages, process boundaries, benefits, and limits; and p420’s introduction to VM images. P421 is the R0413 boundary and is not credited in that block. Later blocks record the pages, figures, and patterns they verify; the chapter opening does not stand in for a full-chapter audit. Kubernetes, Istio, and AWS manifests and commands in the book are publication-era examples.
- Chris Richardson, *Microservices Patterns*, Chapter 12, R0421 reads physical PDF pp.421–428: Figure 12.6 and VM benefits/trade-offs; Figures 12.7–12.8 on container isolation, resource boundaries, and image deployment; Listings 12.1–12.3 on Dockerfile, build/tag/push, registry, and runtime configuration; and p428’s summary of container benefits. P429 is the R0421 boundary; container drawbacks and Kubernetes belong to the next work order.
- Chris Richardson, *Microservices Patterns*, Chapter 12, R0437 reads physical PDF pp.437–444: conclusion of the rolling-update example; §12.4.5 separates deployment from release; Figures 12.11–12.12 cover control/data planes, Envoy, VirtualService, and DestinationRule; Listing 12.7 and routing tester requests to v2. P445 begins the 95/5 example and serverless section, so it is the boundary.
- Chris Richardson, *Microservices Patterns*, Chapter 12, R0445 reads physical PDF pp.445–452; p453 is checked only as the boundary. P445 finishes the 95/5 traffic-shift example and opens §12.5; pp.446–449 cover AWS Lambda, Java handlers, invocation sources, benefits, and limits; pp.449–452 move into §12.6 with Figures 12.13–12.15, the handler hierarchy, and Listing 12.9. Eight bookmarks and eight body-only discoveries are recorded separately. Listing 12.10 and the continuation on p453 belong to R0453.
- Chris Richardson, *Microservices Patterns*, Chapter 12, R0453 reads physical PDF pp.453–457; p458 is inspected only as the Chapter 13 boundary. P453 continues dependency injection and introduces the shared HTTP handler; p454 contains Listing 12.11 and §12.6.2’s ZIP layout; p455 contains Listing 12.12 and the Serverless Framework deployment configuration; p456 notes Lambda provisions instances to meet load and code changes require rebuilding and redeploying the ZIP; pp.456–457 compare serverless, containers, VMs, and language-specific packages, with p457 returning to the service-mesh deployment/release benefit. Three bookmarks and five body-only discoveries are recorded separately. Listings 12.10–12.12 and their callouts were visually checked; Java 8 and the 35-second timeout are treated as book-era configuration.
- [Istio Architecture](https://istio.io/latest/docs/ops/deployment/architecture/) — current Envoy and Istiod roles; accessed 2026-11-19.
- [Istio Sidecar Injection](https://istio.io/latest/docs/setup/additional-setup/sidecar-injection/) — automatic injection at Pod creation and manual injection; accessed 2026-11-19.
- [Istio Data Plane Modes](https://istio.io/latest/docs/overview/dataplane-modes/) — distinction between sidecar and ambient; accessed 2026-11-19.
- [Istio Traffic Management](https://istio.io/latest/docs/concepts/traffic-management/) — `VirtualService` routing conditions/weights and `DestinationRule` subsets/policies; accessed 2026-11-27.
- [Istio Security](https://istio.io/latest/docs/concepts/security/) — peer authentication, request authentication, and workload mTLS; accessed 2026-11-27.
- Chris Richardson, *Microservices Patterns*, Chapter 12, R0429 reads physical PDF pp.429–436: container drawbacks; Figures 12.9–12.10 on Kubernetes functions and architecture; Pod/Deployment/Service/ConfigMap/Secret objects; Listings 12.4–12.6 on manifests, probes, Service exposure, and zero-downtime updates. P437 continues §12.4.5 on separating deployment from release and belongs to R0437.
- Chris Richardson, *Microservices Patterns*, Chapter 11, physical PDF p412 in R0410: a service mesh can put a new version into production first and route traffic to a selected user group; this passage supplements the deployment/release section above.
- [Istio Traffic Management](https://istio.io/latest/docs/concepts/traffic-management/) — current documentation for version-aware routing and percentage-based traffic shifts; accessed 2026-11-19. It updates the implementation context without treating one product API as the only definition of a canary.
- [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) — progress state, rolling updates, revision history, progress deadlines, and the limit on automatic rollback.
- [Kubernetes: Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) — the difference among readiness, liveness, and startup probes.
- [Kubernetes: Cluster Architecture](https://kubernetes.io/docs/concepts/architecture/) and [Services](https://kubernetes.io/docs/concepts/services-networking/service/) — control-plane/node roles, cluster components, ClusterIP/NodePort/LoadBalancer, and network-plugin variations; accessed 2026-11-19.
- [Kubernetes: Secrets](https://kubernetes.io/docs/concepts/configuration/secret/) and [Managing Secrets using kubectl](https://kubernetes.io/docs/tasks/configmap-secret/managing-secret-using-kubectl/) — read permissions, the limits of Secret objects, and the risk of storing a command containing secret data in shell history; accessed 2026-11-19.
- [AWS Lambda invocation methods](https://docs.aws.amazon.com/lambda/latest/dg/lambda-invocation.html) and [Invoking Lambda from AWS services](https://docs.aws.amazon.com/lambda/latest/dg/lambda-services.html) — direct invocation, triggers, synchronous/asynchronous behavior, and event source mappings; the current service table includes API Gateway, S3, streams/queues, and self-managed Kafka; accessed 2026-11-19.
- [AWS Lambda execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html) and [Lambda timeout configuration](https://docs.aws.amazon.com/lambda/latest/dg/configuration-timeout.html) — cold starts, environment reuse, the 30-minute Event Function invocation limit, up to 90 minutes for some asynchronous/event-source mapping invocations on Managed Instances, and Durable execution up to one year; accessed 2026-11-28.
- [AWS Lambda Java deployment packages](https://docs.aws.amazon.com/lambda/latest/dg/java-package.html) — Java handlers/context and the current ZIP/JAR or container-image deployment package options; accessed 2026-11-19.
- [AWS Lambda pricing](https://aws.amazon.com/lambda/pricing/) — current charges depend on the function type and mode; default event functions include request and duration components, while durable and managed modes have additional pricing components; accessed 2026-11-19.
- [API Gateway Lambda proxy integration](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-lambda-proxy-integrations.html) — request events, headers/path/query/body, the response contract, and `502` when output is malformed; accessed 2026-11-19.
- [Google SRE Workbook: Canarying Releases](https://sre.google/workbook/canarying-releases/) — canary/control, attributable and representative metrics, before/after comparison, and limits when groups share infrastructure.
- [Google SRE: Deployment Strategies for Product Launches](https://sre.google/sre-book/reliable-product-launches/) — staged rollout, observation, and rollback when validation fails.
- [Google Cloud Deploy: Canary strategy](https://docs.cloud.google.com/deploy/docs/deployment-strategies/canary) — how one current pipeline represents traffic-percentage phases; it is a product example, not the only definition of a canary.
- [AWS Well-Architected DevOps Guidance: Ensure backwards compatibility for data store and schema changes](https://docs.aws.amazon.com/wellarchitected/latest/devops-guidance/dl.ads.5-ensure-backwards-compatibility-for-data-store-and-schema-changes.html) and [AWS Blue/Green Deployments: schema changes](https://docs.aws.amazon.com/whitepapers/latest/blue-green-deployments/best-practices-for-managing-data-synchronization-and-schema-changes.html) — coexistence across old and new code/schema, decoupled code and schema changes, and data rollback limits.

No deployment pattern guarantees safe releases by itself. Safety comes from traceable artifacts, compatibility while versions coexist, controlled traffic increases, metrics that reflect real impact, and a separate plan for data and side effects when stopping or returning.
