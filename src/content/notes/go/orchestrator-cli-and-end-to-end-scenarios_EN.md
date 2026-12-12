---
title: "Operating an orchestrator with a CLI and following tasks end to end"
category: "Go"
tags: ["golang", "orchestrator", "cli", "cobra", "http", "end-to-end"]
description: "Follow a Cobra command through HTTP to the manager, worker, and runtime; inspect the book's CLI failures and design accurate reporting for errors, success, and task state."
updated: 2026-11-27
translationKey: "go/orchestrator-cli-and-end-to-end-scenarios"
---

In [Manager and task dispatch](/en/notes/go/orchestrator-manager-and-dispatch/), we follow a task from the API into the manager, through the scheduler, and on to a worker. [Persisting tasks and recovering after a crash](/en/notes/go/orchestrator-persistence-and-crash-recovery/) shows that each component owns part of the state, and one successful write does not represent the whole operation. This chapter adds the interface an operator uses day to day: a command-line interface, or CLI.

We will follow a <code>cube run</code> command from a task file to the manager, then compare the terminal message with the task's actual state. That difference matters: a command can send a request successfully while the task is still waiting, starting, or already failed. A good CLI must say exactly what it has just confirmed.

## 1. The CLI connects the user to the control plane

At first, the book's <code>main.go</code> starts the manager, its API, three workers, each worker's API, and background loops in one process. The user interacts with the manager through <code>curl</code>. This is enough to exercise earlier chapters, but it requires the operator to know internal details and means stopping the manager also stops the workers.

Chapter 12 gathers those operations under one <code>cube</code> command, with subcommands named <code>worker</code>, <code>manager</code>, <code>run</code>, <code>stop</code>, <code>status</code>, and <code>node</code>. Figure 12.1 shows the old arrangement: the developer acts on the program and API directly. Figure 12.2 turns those operations into named commands with consistent flags and help.

A CLI is an adapter at the system boundary. It reads intent from arguments and flags, validates input, calls a local service or an API, and presents the result. Worker placement remains the manager's responsibility; the CLI should not decide the schedule or change task state on the model.

## 2. A command should read like an instruction

The book uses the pattern <code>APPNAME COMMAND ARG --FLAG</code>, for example:

~~~sh
cube worker --name worker-1 --dbtype memory
cube run --filename task.json
cube stop 8e5c...
~~~

The command names an action; an argument is often the object of that action; a flag modifies how the action runs. <code>stop &lt;task-id&gt;</code> is easier to understand than making the user guess which flag contains the task ID. Flags work well for values with defaults or values users may change, such as the manager address and task file.

Help is also part of the interface. Users need to know what a command does, which syntax is valid, what each flag defaults to, and what failures can occur. A generic sentence from a generator is not a substitute for command documentation.

## 3. Separate parsing, action, and presentation

A CLI performs three steps in sequence: parse what the user typed, run the action for the selected command, and present the result in a readable form. When these concerns are tangled in one large function, a parsing error is easy to confuse with a network failure, and API-calling logic is difficult to reuse.

In Cube, Cobra manages the command tree and flags; <code>Run</code> reads values and calls the <code>worker</code> or <code>manager</code> package, or an HTTP API; <code>tabwriter</code> formats task and node lists. This is a teaching structure, not a complete application architecture. A larger application could separate command handlers, an API client, services, and renderers so the same logic can be used from a CLI and another interface.

Keep models as plain data. Validating <code>--dbtype</code>, sending HTTP, selecting an output format, choosing an exit code, and retrying belong in the relevant command, service, or client—not in a method on <code>Task</code> or <code>Node</code>.

## 4. Cobra and cobra-cli solve different problems

The book chooses Cobra to define and execute commands. The library provides a command tree, flags, help, and argument validation. The <code>cobra-cli</code> tool generates the initial scaffolding, such as <code>main.go</code>, <code>cmd/root.go</code>, and a file for each command. A generator saves repetitive work; it does not design the product contract or handle application errors for you.

We could also write a CLI with the standard library's <code>flag</code> package. When we need nested subcommands, per-command help, completion, and reusable argument rules, a framework reduces the mechanics we have to build ourselves. In exchange, the team needs to understand command lifecycles, where flags are declared, and how errors flow back to <code>Execute</code>.

Cobra organizes the interface around commands, arguments, and flags. <code>RunE</code> lets a handler return an <code>error</code>; <code>Args</code> can validate argument count or content before the handler runs. Current Cobra documentation provides <code>ExactArgs</code>, <code>MinimumNArgs</code>, local flags, and inherited flags. These express the contract more clearly than checking arguments manually and only writing a log message.

The book uses two setup commands for different jobs: <code>go get -u github.com/spf13/cobra@latest</code> adds or updates the Cobra library dependency in the module, while <code>go install github.com/spf13/cobra-cli@latest</code> installs the scaffolding tool. Since Go 1.18, <code>go get</code> manages dependencies in <code>go.mod</code>; use <code>go install</code> to install an executable. A version suffix such as <code>@latest</code> installs a tool independently of the current module, but a reproducible toolchain should record the selected version. See the official [Go note on the change to <code>go get</code>](https://go.dev/doc/go-get-install-deprecation) and the [`cobra-cli` README](https://github.com/spf13/cobra-cli/blob/main/README.md).

## 5. <code>main.go</code> and the root command are the entry point to the tree

Before running <code>cobra-cli init</code>, the book says to back up the old <code>main.go</code> because the generator overwrites it. Running the command from the module root creates a new <code>main.go</code> and a <code>cmd</code> directory containing <code>cmd/root.go</code>. The generated <code>main.go</code> is intentionally small: it imports the application's <code>cmd</code> package and calls <code>cmd.Execute()</code>. Running <code>go run main.go</code> at this point displays the scaffold's generic description; replace it with help text and examples that describe the actual application.

<code>cmd/root.go</code> declares the root command <code>cube</code>, sets <code>Use</code>, <code>Short</code>, and <code>Long</code>, attaches child commands, and executes the command tree. This keeps the entry point small: parsing and dispatch live in the <code>cmd</code> package.

<code>Use</code> explains how to invoke a command; <code>Short</code> gives a compact description; <code>Long</code> explains it further and can include examples. <code>Run</code> performs the action. The root command often just groups child commands; if it also performs an action, define clearly what should happen when a user types only <code>cube</code>.

In the book's scaffold, <code>rootCmd</code> is a pointer to <code>cobra.Command</code>. Its <code>init()</code> function registers configuration flags on the root: <code>--config</code> is persistent, so child commands can see it; <code>--toggle</code> is local and belongs only to the root. Each command package can use <code>init()</code> to attach its child to the tree before <code>main</code> calls <code>Execute</code>.

Read the value in the listing carefully: the book creates <code>--config</code> with an empty-string default, while the usage text says “default is $HOME/.cube.yaml”. Descriptive text does not set a default value, and this listing does not show where a configuration file is loaded. Likewise, the generated comment says <code>Execute</code> adds child commands, but its body only calls <code>rootCmd.Execute()</code>; actual registration happens through <code>AddCommand</code> calls in <code>init()</code>.

The book's <code>Execute</code> calls <code>rootCmd.Execute()</code> and exits the process with an error code if it receives an error. In a real application, an error should be presented once, exit codes should be stable, and help output should not be duplicated. <code>os.Exit</code> also skips deferred functions in the calling goroutine, so the process exit decision should stay at the <code>main</code> boundary, after required cleanup.

## 6. Local flags, inherited flags, and defaults

Cobra distinguishes local flags from persistent flags. A local flag belongs only to the command where it is declared; a parent's persistent flag can be used by child commands. In the example, <code>--host</code> and <code>--port</code> belong to <code>worker</code> or <code>manager</code>, while <code>--manager</code> belongs to client commands such as <code>run</code>, <code>stop</code>, <code>status</code>, and <code>node</code>.

The scaffold's root has one persistent flag, <code>--config</code>, and one local flag, <code>--toggle</code>. The worker later registers its own flags through <code>workerCmd.Flags()</code>. Methods such as <code>StringP</code> and <code>IntP</code> take a long name, a shorthand, a default value, and a description. Help therefore shows both accepted spellings and the default actually attached at registration time. Do not treat a description as proof that the application loads a config file or validates a flag value.

Defaults make commands convenient: a worker listens on port 5556, the manager on 5555, the manager API defaults to <code>localhost:5555</code>, and task storage defaults to <code>memory</code>. A default is part of the contract: show it in help, check that it suits the environment, and make sure users do not assume <code>memory</code> survives a restart.

The book reads values with <code>GetString</code>, <code>GetInt</code>, or <code>GetStringSlice</code> but ignores the error because each flag has a default. With the declared configuration, these lookups usually succeed; still, ignoring every error can hide a renamed flag, a type mismatch, or a refactoring mistake. A handler can use <code>RunE</code>, read each flag, and return a contextual error.

## 7. <code>StringSlice</code> has its own parsing rules

The manager receives its <code>--workers</code> flag through <code>StringSliceP</code>, for example:

~~~sh
cube manager -w 'localhost:5556,localhost:5557,localhost:5558'
~~~

Current pflag splits <code>StringSlice</code> values on commas and supports repeating the flag. The shell quotes in this example pass the list as one argument; they do not make a comma part of a hostname. If a value contains commas or quotes, understand the CSV rules and how the shell passes arguments.

A flag is input that needs validation. Before starting goroutines or opening files, the manager should validate each worker address, port, scheduler value, and store type. Listing <code>"memory"</code> and <code>"persistent"</code> in help does not restrict users to those values.

## 8. The <code>worker</code> command starts one worker

The <code>worker</code> command has <code>host</code>, <code>port</code>, <code>name</code>, and <code>dbtype</code> flags. Its default name combines <code>worker-</code> with a random UUID, so multiple workers do not accidentally share a name. At run time, the handler creates the worker and its API, starts the <code>RunTasks</code>, <code>CollectStats</code>, and <code>UpdateTasks</code> loops, and then calls <code>api.Start()</code>.

In Listing 12.7, the handler reads <code>host</code>, <code>port</code>, <code>name</code>, and <code>dbtype</code> with typed getters but discards each error. Listing 12.8 creates a worker from its name and storage type, builds the API, starts three background loops as goroutines, prints the API address, and calls <code>Start</code>. The sample output shows the worker listening at <code>0.0.0.0:5556</code> and its background loops starting; this is the book's illustrative log, not evidence that a different machine's process is ready.

Before it has a real handler, <code>cobra-cli add worker</code> creates <code>cmd/worker.go</code> with a sample <code>Run</code> that only prints <code>worker called</code>; the generated <code>init()</code> calls <code>rootCmd.AddCommand(workerCmd)</code> to make the command available. Running it at this stage proves that command registration and dispatch work, but it does not start a worker or API. The first help output also uses the generator's generic descriptions; updating <code>Use</code>, <code>Short</code>, and <code>Long</code> makes it useful for Cube.

Earlier, <code>main.go</code> created three workers manually on different ports. The command lets us run each worker in its own terminal or process and choose a port for each instance. However, a CLI is not a supervisor: if a worker process dies, Cobra does not restart it. Restarting belongs to systemd, a container runtime, an external orchestrator, or an operator.

The default host <code>0.0.0.0</code> usually means listening on every network address assigned to the machine. This has security implications: if the API lacks suitable authentication/TLS and a firewall does not restrict access, the worker port may be exposed beyond the intended network. A bind address is different from the address clients use to connect.

The book builds the worker command in stages. The initial scaffold from <code>cobra-cli add worker</code> only prints <code>worker called</code>; this checks command registration and dispatch, not the API or worker lifecycle. The book then replaces the <code>CUBE_WORKER_HOST</code> and <code>CUBE_WORKER_PORT</code> environment variables with flags. Cobra uses pflag to declare them; each flag has a long name, shorthand, default, and description, making <code>--help</code> part of the operational contract.

The listing defines <code>host</code>/<code>-H</code> with a default of <code>0.0.0.0</code>, <code>port</code>/<code>-p</code> with <code>5556</code>, <code>name</code>/<code>-n</code> with a default in the form <code>worker-&lt;UUID&gt;</code>, and <code>dbtype</code>/<code>-d</code> with <code>memory</code>. The UUID is generated when the flag is registered, so help may show a different concrete default in another process. These flags say which configuration the command intends to use; they do not prove that the address was bound, storage opened, or the API became ready.

## 9. The <code>manager</code> command connects workers and a scheduler

<code>manager</code> accepts <code>host</code>, <code>port</code>, a list of <code>workers</code>, a <code>scheduler</code> name, and <code>dbType</code>. Its handler calls <code>manager.New</code>, creates the API, starts <code>ProcessTasks</code>, <code>UpdateTasks</code>, <code>DoHealthChecks</code>, and <code>UpdateNodeStats</code>, then begins serving API requests.

The book's help output shows the full defaults: <code>--host</code>/<code>-H</code> is <code>0.0.0.0</code>, <code>--port</code>/<code>-p</code> is <code>5555</code>, <code>--workers</code>/<code>-w</code> defaults to <code>[localhost:5556]</code>, <code>--scheduler</code>/<code>-s</code> is <code>epvm</code>, and <code>--dbType</code>/<code>-d</code> is <code>memory</code>. Its description says the manager accepts tasks, schedules them to workers, reschedules after node failure, and polls workers for updates. This documents its responsibilities; it is not a readiness signal.

The worker list supplied through the CLI is only an initial set of addresses. It does not guarantee that a worker is ready, healthy, or still alive when the scheduler uses its metrics. The manager still needs to handle timeouts, health updates, and stale observations; the CLI cannot replace those mechanisms.

The book demonstrates the manager with the <code>epvm</code> scheduler and <code>memory</code> store. These values serve the demonstration. Before starting, a reliable command should show the effective configuration, reject invalid combinations, and avoid declaring the cluster ready just because a constructor returned.

Listing 12.10 reads each flag with its corresponding getter but ignores errors; Listing 12.11 creates the manager and API, starts four background loops, and calls <code>api.Start()</code>. The example passes three worker addresses with <code>-w 'localhost:5556,localhost:5557,localhost:5558'</code>. Its output shows the manager listening on <code>0.0.0.0:5555</code>, starting task/update/health/stats loops, and polling the workers in sequence. The sample logs show 10-, 15-, and 60-second sleeps for these loops. Those intervals belong to the demonstration; they are not CLI flags or real-time guarantees.

## 10. Starting a server command is not the same as managing its lifecycle

<code>api.Start()</code> keeps the command running so the process can serve HTTP; background loops run alongside it. The learner opens separate terminals for the manager and workers. This separation makes each component's address and process lifecycle visible, even when all components run on one machine.

The example does not implement a coordinated shutdown. When a process receives a termination signal, an application should stop accepting requests, cancel goroutines, wait for in-flight work within a deadline, close stores/connections, and return an appropriate exit code. Go's <code>signal.NotifyContext</code> can turn an operating-system signal into a cancellation context; it only signals cancellation, so servers and goroutines must actually observe the context.

Do not treat <code>Ctrl-C</code> in a terminal as a task-stop protocol. It stops the CLI process; a task or container on another worker may keep running. Task commands go through the manager API, while manager/worker shutdown is a separate process lifecycle.

## 11. <code>run</code> turns a task file into a request

After separating worker and manager startup, the book begins replacing the <code>curl</code> sequence with a named <code>run</code> command. At the end of this block, <code>cobra-cli add run</code> has only created the <code>cmd/run.go</code> scaffold; p392 is the boundary, before file reading or HTTP submission is implemented. Those steps are covered in the next block.

The <code>run</code> command accepts <code>--manager</code> and <code>--filename</code>. Listing 12.12 defaults the manager to <code>localhost:5555</code> and the filename to <code>task.json</code>; the help output on p395 confirms both values. The handler reads them with <code>GetString</code> but discards the errors. The book’s flow is: read the flags, resolve an absolute path, check the file, read its bytes, create a <code>POST http://&lt;manager&gt;/tasks</code> with <code>Content-Type: application/json</code>, send it to the manager, and inspect the HTTP status.

The useful part is replacing a hard-to-remember <code>curl</code> sequence with a named action and explicit defaults. Remember, though, that the CLI only turns a file into a request; the scheduler, worker, and Docker perform the later steps.

Listing 12.17 logs the manager and absolute path, reads the bytes with <code>os.ReadFile(filename)</code>, then prints the entire task data to the log. It sends those bytes through <code>http.Post</code> as <code>application/json</code>. This is a short teaching example: it uses the default HTTP client, attaches no request context/deadline, and does not limit file size before loading the whole file into memory. Go documents <code>http.Post</code> as a wrapper around <code>DefaultClient.Post</code>; a zero client timeout means no timeout. In a real application, reuse a client with a suitable timeout, create a request with a context, bound the input size, and do not log the raw task if it may contain secrets. See [Go <code>net/http.Post</code>](https://pkg.go.dev/net/http#Post) and [<code>http.Client</code>](https://pkg.go.dev/net/http#Client).

## 12. File checks must distinguish “missing” from other errors

The book's <code>fileExists</code> returns <code>true</code> for every <code>os.Stat</code> error except <code>fs.ErrNotExist</code>. A permission error, I/O error, or another kind of failure can therefore be treated as “the file exists.” A directory also passes the check because <code>Stat</code> returned no error, even though it is not the JSON file the command needs.

The code then computes <code>fullFilePath</code> with <code>filepath.Abs</code> and uses it to check the file; the “file does not exist” message prints the original <code>filename</code>. Later, the informational log prints the absolute path, but <code>os.ReadFile</code> still reads the original path. The two paths usually refer to the same file in one process, but using one variable consistently makes behavior and diagnostics easier to follow. The docs say <code>filepath.Abs</code> joins a relative path to the current working directory and cleans the result; it does not verify that the file exists.

A separate <code>Stat</code> is not needed if the read itself returns a clear error. To report “not found,” use <code>errors.Is(err, fs.ErrNotExist)</code> on the error from the actual operation; if the command must distinguish a regular file from a directory, check <code>FileInfo.IsDir()</code> or handle the read error.

## 13. File-reading errors should keep their cause

The book uses <code>log.Fatalf</code> when it cannot resolve a path or read a file, but the read error message prints only the filename and drops <code>err</code>. The user cannot tell whether the problem is permissions, I/O, or the path. <code>log.Fatal</code> also calls <code>os.Exit</code>, so deferred functions in the command do not run.

A command can return an error through <code>RunE</code>, wrap the cause with <code>%w</code>, and let the outer layer print one message and choose the exit code. This makes the error path observable in tests, allows cleanup to run, and avoids each helper printing and terminating the process on its own.

A terminal has two useful streams: stdout for results that can be piped to another program, and stderr for logs, warnings, and errors. If a CLI emits a table or JSON, do not mix startup logs into stdout when users need machine-readable output.

## 14. HTTP 201 only answers that a resource was created

The book's <code>run</code> accepts <code>201 Created</code> from <code>POST /tasks</code>. HTTP Semantics defines 201 as a request that created one or more resources; the response usually identifies the resource through a <code>Location</code> header or a representation. The status does not by itself establish that a container is running or that a task is complete.

In an asynchronous system, a response creating a task can arrive before the scheduler chooses a worker. The CLI should say “task created” and print a task ID or tracking URI if the API returns one, then use <code>status</code> to show the latest observation. In the demo, the book goes on to inspect manager logs, <code>docker ps</code>, and <code>GET /tasks</code>; the output shows a task ID, container ID, and a container marked <code>Up</code>. These are separate checks at different times. They demonstrate how to follow the result from manager to worker/runtime, but they are not one atomic guarantee that the task will keep running. If the API contract says a task is created only after a stronger condition, document that condition; do not infer from the number <code>201</code> that downstream side effects have finished.

The RFC also distinguishes <code>202 Accepted</code>: the request was accepted for processing, but processing is not complete. Cube uses 201 in the example. This comparison clarifies the semantics; it is not a recommendation to change the book's status code without changing its API contract.

## 15. <code>run</code> can print success even when the status is wrong

In Listing 12.17, a transport error goes to <code>log.Panic</code>; if a response arrives with a status other than <code>201</code>, the code only logs <code>Error sending request</code>. It does not return and still prints <code>Successfully sent task request to manager</code>. The HTTP client exposes two different channels: a transport failure is returned as <code>error</code>, while a status such as 400/500 normally appears in the response and is not itself a Go error. The status branch must end with an error or failure result; otherwise, the terminal can show contradictory messages. The code does <code>defer resp.Body.Close()</code>, but never reads the response body, so it loses any task ID or error details returned by the manager. [Go <code>net/http</code>](https://pkg.go.dev/net/http#Client.Do).

This is a control-flow bug: an error branch should end with an error or a clear result state; it should not fall through into the success path. The handler also ignores the response body, so it does not give the user a task ID or useful error detail.

A sound API client checks transport errors first, then checks the status according to the contract, reads a bounded body, closes it, and returns a structured result. If the only confirmation is 201, the command should call the result a created resource, not a <code>Running</code> task.

## 16. <code>stop</code> uses the task ID as a positional argument

The book opens §12.9 on p399 by generating the <code>stop</code> scaffold; Listing 12.18 only registers a <code>--manager</code> flag with default <code>localhost:5555</code>. Passing the task ID as a positional argument and validating its count begins on p400, which belongs to R0400. Once complete, the command uses <code>--manager</code> to choose the manager and accepts a task ID as <code>cube stop &lt;task-id&gt;</code>, fitting the pattern “verb, then object.” The book attaches <code>cobra.MinimumNArgs(1)</code>, meaning the command needs at least one argument. Listing 12.19 reads the ID from <code>args[0]</code> and interpolates it directly into <code>/tasks/&lt;id&gt;</code>. The validator allows multiple arguments even though the handler uses only the first; IDs containing special characters also need validation/escaping before URL construction.

But the handler only uses <code>args[0]</code>. If a user enters two IDs, the command silently ignores the rest. If exactly one ID is the contract, <code>cobra.ExactArgs(1)</code> says so more clearly; if the command should stop several tasks, describe and handle the list deliberately.

Validate the argument before inserting it into a URL. Escape the task ID or use <code>url.URL</code>/<code>url.PathEscape</code> as appropriate so special characters cannot become another path segment or unintended query.

## 17. Creating a request and sending it can both fail

Listing 12.19 creates <code>&amp;http.Client{}</code>, then calls <code>http.NewRequest("DELETE", url, nil)</code> and <code>client.Do(req)</code>. Both errors are only logged; the handler does not return them. After request construction fails, it can continue with an invalid request; after a send failure, it cannot assume there is a response to inspect. With Go’s HTTP client, check the error before using the response; a send error can also leave the server-side outcome unknown. The request has no context/deadline or client timeout.

Each error should stop at its own boundary. If the request cannot be constructed, there is nothing to send. If no response arrives, the server's outcome is unknown; that does not mean the command definitely did not run. Keep the task ID so the operator can ask <code>status</code> or retry according to an idempotency contract.

Transport errors and HTTP errors are different. <code>Client.Do</code> can return a response for status 404/500 without treating that status as a Go error; the command must inspect the status and handle the body/headers according to the API contract.

## 18. <code>stop</code> must close the body and report the actual status

The listing expects <code>204 No Content</code> and then prints “Task ... has been stopped.” But when the status differs, it logs the <code>err</code> variable from <code>client.Do</code>; on a response branch, <code>err</code> is usually nil, so the log does not explain which status caused the failure. The response body is not closed either.

A Go HTTP client response body must be closed. If it is not, the transport may be unable to reuse a keep-alive connection; this is also a resource leak in a command that makes repeated requests. Record the actual status, read any small error body needed, close the body, and return an error that names the status.

Even <code>204</code> only has the meaning defined by the endpoint contract. If the manager has only confirmed that the stop request was accepted, the CLI should say “stop requested.” If the manager returns 204 only after the worker confirms the task stopped, then stronger wording is justified. Read the API contract instead of guessing from the command name.

## 19. <code>status</code> asks the manager, not Docker directly

The <code>status</code> command sends GET to <code>/tasks</code>, decodes JSON into a task list, and uses <code>tabwriter</code> to print ID, name, time, state, container, and image. The manager is the primary data source here. Docker can report which containers currently exist on a worker, while the manager aggregates the task view the CLI needs. Listings 12.20–12.21 default the manager to <code>localhost:5555</code>, call <code>http.Get</code>, read the entire response with <code>io.ReadAll</code>, unmarshal into <code>[]*task.Task</code>, then write the header/rows and call <code>Flush</code>. The book code ignores the <code>http.Get</code> error and does not check the HTTP status before reading the body; a production client should bound the body and check error/status before decoding.

This is a snapshot at the time the manager replies. If a worker has just changed state and the manager has not polled yet, the data may be stale. Therefore, a <code>Running</code> column should be understood as what the manager observed or recorded at that time, unless the API guarantees more.

Error handling should follow these steps: check the <code>http.Get</code> error, check the HTTP status, bound the body, read and decode JSON, and only then render. The book ignores the GET error; if <code>resp</code> is nil and the command continues to use <code>resp.Body</code>, the process may panic. <code>List</code> also needs clear behavior for invalid JSON rather than printing an empty table as though there were no tasks.

## 20. The status table has two labels to compare with the data

Figure 12.3 shows three sample task rows with ID, name, elapsed time, state, container name, and image. This is output returned through the manager, not a direct Docker query. In Listing 12.21, a column is labeled <code>CREATED</code> but its value is calculated from <code>StartTime</code>. If <code>StartTime</code> means the time execution began, task age is not resource creation age. If the time is zero, the code subtracts two nearby calls to <code>time.Now()</code>, producing nearly zero rather than representing “not started.”

The <code>CONTAINERNAME</code> column also prints <code>task.Name</code>, just like the <code>NAME</code> column; it is not a different container name. That may lead an operator to believe the column represents the container. Check a column's label and its data source together.

Each table field is a transformation of the API representation. If the table needs creation time, the model/API must supply a creation timestamp. If the value is not available, show <code>—</code> or <code>not started</code> instead of calculating from a zero value.

## 21. The <code>node</code> command is a worker snapshot whose units must be explicit

Page 408 creates the command with <code>cobra-cli add node</code>. It accepts one flag: <code>--manager</code> (shorthand <code>-m</code>), defaulting to <code>localhost:5555</code>. The help output on p409 confirms that the command lists node information. Listing 12.24's <code>Run</code> function sends <code>GET /nodes</code> to the manager, decodes the JSON into <code>[]*node.Node</code>, and prints selected fields as a table. This is a manager response snapshot at request time; the output includes no timestamp or freshness information.

The JSON example on p407 has one node with <code>Memory=32793076</code>, <code>Disk=20411170816</code>, <code>MemoryAllocated</code>/<code>DiskAllocated</code>, a <code>Stats</code> group, <code>Role</code>, and <code>TaskCount</code>. The table prints only name, memory, disk, role, and task count. It omits allocation and detailed statistics, so it does not say exactly how much capacity remains, whether a worker is healthy, or whether a task has completed. On p411, three workers on the same machine begin with task count 0; after three tasks are submitted, each row shows 1. This is a change in the manager's view, not an independent runtime measurement.

Listing 12.24 divides <code>Memory</code> by 1000 but labels it <code>MEMORY (MiB)</code>; the example value 32793076 is therefore printed as 32793. Dividing by 1000 produces a decimal unit if the input is kilobytes; if it is KiB, the conversion to MiB requires division by 1024. The JSON example does not state the unit of <code>Memory</code>, so verify the field's producer contract before naming the result. For <code>Disk=20411170816</code>, integer division by 1,000,000,000 prints 20 but labels it <code>GiB</code>: that is close to decimal GB and truncates the fraction; the binary value is about 19.0 GiB. Convert once in the presentation layer and make the label match the conversion.

The listing ignores errors from <code>http.Get</code>, <code>io.ReadAll</code>, and <code>json.Unmarshal</code>, and it does not check the HTTP status. <code>http.Get</code> does not treat a non-2xx response as an error; checking only <code>err</code> can let an error page reach JSON decoding. If the request fails and <code>resp</code> is nil, accessing <code>resp.Body</code> can panic. The command does close the body, but it reads the whole response without a size limit and does not report read/decode failures. Check the transport error, status, body limit, and JSON before printing; §24 explains timeout and context.

## 22. <code>tabwriter</code> aligns columns; it does not validate data

Listing 12.24 sends the header and each row through <code>text/tabwriter</code>, using tabs as separators so columns align to their contents. Lines of different lengths can still align. The book calls <code>Flush</code> after the loop to send buffered data to the output; the sample ignores errors from <code>fmt.Fprintln</code>, <code>fmt.Fprintf</code>, and the error returned by <code>Flush</code>.

A formatter only handles presentation. It does not fix incorrect labels, validate JSON, detect missing node fields, or guarantee that a table fits a narrow terminal. A CLI used in scripts should also offer machine-readable output such as JSON/JSONL; in that mode, stdout should not contain logs mixed into the data.

Write and flush errors are output failures too. If a user pipes the result to a file or another program, a failed write should be reported rather than treating the table as fully emitted.

## 23. Use <code>RunE</code> to keep errors in the control flow

For each handler, trace a short pipeline: parse flags/arguments, validate, call a client or service, check the result, and render it. Any failed step returns a contextual error; only the <code>main</code> layer decides how to print it, which exit code to use, and how to clean up.

<code>RunE</code> fits this pipeline because the handler can return an error instead of calling <code>log.Fatal</code> or <code>panic</code>. <code>Args</code> should verify argument count and format before the handler runs. Cobra provides validators such as <code>ExactArgs(1)</code>; invalid parsing or validation stops before an HTTP request is sent.

Where practical, inject an <code>io.Writer</code>, HTTP client, and service into the handler so its behavior can be checked without calling the production manager. This is a design for testing at the command/use-case layer; it is not a requirement to run tests while writing this note.

## 24. An HTTP client needs timeouts, context, and body lifecycle

The book calls <code>http.Get</code>, <code>http.Post</code>, or creates <code>http.Client{}</code> without setting a timeout. If the manager stops responding, the command may wait a long time. A reusable client should have an appropriate timeout; a request can use <code>http.NewRequestWithContext</code> so the user can cancel it with Ctrl-C or a deadline.

After receiving a response, close its body. When reading the body, limit its size so a server or proxy cannot make the CLI load unbounded data into memory. Check the status before decoding a success model; an error response may also contain JSON, but that does not make it a task list.

A timeout does not prove that the server did not process a request. For <code>run</code> or <code>stop</code>, return an unknown-outcome message with the task/operation ID if known, then let the user query again. Automatic POST retries are safe only when the API has an idempotency contract.

## 25. The security boundary starts with flags and files

A task file may contain an image, port bindings, and other configuration; do not log its entire contents by default. The manager address comes from a flag and is inserted into a URL, so parse and validate its scheme, host, and port according to the contract. Do not let arbitrary input construct a surprising URL or send a task to an unintended destination.

The worker defaults to binding <code>0.0.0.0</code>, and the example does not show authentication or TLS. Help text and a port are not access controls. An operational CLI should connect to a trusted endpoint, avoid logging credentials, and avoid exposing an internal API to a broad network without protection.

These risks do not make the CLI a separate security system; they are part of the boundary it creates between the user, local files, and remote services.

## 26. Follow one task from a file to the runtime

Suppose a file describes task <code>T42</code> using the <code>echo-server</code> image and requiring port 7777. The user runs <code>cube run --filename task.json</code>. The CLI reads the JSON and POSTs to <code>/tasks</code>; the manager creates the resource/task, queues an event, and the scheduler selects worker <code>W2</code>; the worker asks Docker to create container <code>C9</code>; then the worker and manager update state. The user runs <code>cube status</code> to query a manager snapshot and <code>cube node</code> to see how many tasks each worker owns.

There are several distinct response points: <code>run</code> finishes its HTTP request; the manager creates a task; the scheduler assigns a worker; the worker receives a command; Docker returns a container ID; the runtime reports Running; and the manager receives a poll update. An earlier response does not prove that later steps finished.

To answer “has the task started?”, query the status API and understand how fresh its observation is. To answer “did the manager record the request?”, use the <code>POST /tasks</code> response contract. A good interface does not collapse these questions into one word: “success.”

## 27. Change one condition: the manager errors after receiving the request

Suppose the CLI sends <code>T42</code>, but the proxy connection breaks before the response arrives. Two important outcomes are possible: the manager did not process the request, or it created the task but the response was lost. The CLI observes only a transport error; it cannot tell which outcome occurred.

If the API returns <code>500</code>, the handler must not print “sent successfully.” If the connection times out, the message should say “no result was received,” preserve the same identity so status/reconciliation can find the task, and avoid blindly creating a new request with a different ID.

Change the condition slightly: the manager returns <code>201</code> while <code>T42</code> is still <code>Pending</code>. This is not a command failure if the contract only creates the task. The CLI should print “created T42, state Pending” and direct the user to status. Accurate wording depends on what the server has proved.

## 28. Tests should exercise behavior, not only a formatter

Test the command at the layer that owns its behavior: valid or invalid arguments, correct flag forwarding, an unreadable file stopping before HTTP, an HTTP error producing an exit error, a 201 response displaying the task ID, closing the response body, and output that does not claim Running when only a resource was created.

To avoid a real network dependency, the command can receive an HTTP client/interface; a test can use a fake server or transport and check the actual method, path, body, and status. The manager API needs its own integration test for task-creation semantics, and an end-to-end test should cover the manager, worker, and runtime in an appropriate environment.

The key is to state what each result proves: a command unit test proves that the handler reacts correctly to a fake response; it does not prove Docker ran. An integration test with the manager proves coordination within that scope; it does not automatically prove the worker/runtime. An end-to-end check of a terminal state answers whether the task completed.

A counterexample test: the fake server returns 201 with a task in Pending. The expected result is that the CLI reports the task as created and Pending, not “task running.” Change the response to a timeout after the server has recorded the task; the command should report an unknown outcome and must not silently send a new operation.

## 29. Use the observed state to choose the claim

| Evidence available to the CLI | What it may say | What it cannot yet conclude |
| --- | --- | --- |
| JSON file read and decoded | “The task specification was read.” | “The manager accepted the task.” |
| <code>POST /tasks</code> returns 201 under the contract | “The manager created the resource/task.” | “A worker accepted it or a container is running.” |
| The manager reports the task as <code>Scheduled</code> | “The manager records an assignment/scheduling decision.” | “The runtime has started.” |
| A fresh worker/runtime observation reports Running | “The task was observed running at …” | “The task will keep running indefinitely.” |
| A valid response reports a terminal task state | “The manager records terminal result …” | “Every external side effect was rolled back or synchronized.” |

Product language is part of technical accuracy. If the CLI claims more than it knows, operators may make decisions based on a guarantee that does not exist.

## 30. The CLI operates components; it is not itself the control plane

The <code>worker</code> and <code>manager</code> commands start their respective processes. The <code>run</code>, <code>stop</code>, <code>status</code>, and <code>node</code> commands send requests to the manager. This distinction shows that one CLI can both start services and act as a client that controls them.

The manager-worker pattern appears in many systems. Still, <code>kubectl</code> is the interface for interacting with the Kubernetes API; <code>kubelet</code> is the agent running on a node, while <code>kubeadm</code> helps bootstrap a cluster. They are not three commands in a single CLI with the same role. Nomad puts many operations in one <code>nomad</code> binary, but its control architecture and API are separate concepts.

The chapter's diagram helps us recognize the control plane and worker; it does not mean Cube has the availability, authorization, rolling updates, or orchestration capabilities of Kubernetes/Nomad.

## 31. Chapter 13 applies the manager-worker pattern to other problems

The closing chapter looks back at the worker, manager, storage, scheduler, and CLI built in the book, then asks where that knowledge can be used next. The author suggests contributing to Kubernetes and related tools, or building a smaller tool for a real need, rather than assuming that every application should create a general-purpose orchestrator to compete with Kubernetes. Examples in the book include K3s, described as a lightweight Kubernetes distribution in one binary for edge/IoT, development, and smaller deployments, and K9s and Wander, terminal interfaces for working with Kubernetes or Nomad. These are examples from the book's edition; this section does not assess their current status or popularity.

Another direction is a workflow system. A general-purpose orchestrator accepts tasks and distributes them to a worker pool; a workflow system describes a specialized process as an ordered sequence of steps. The book names Apache Airflow as an example. An SRE/DevOps team may operate databases, virtual machines, Kubernetes/Nomad clusters, and build systems. When a manual process can be described as discrete steps, a workflow system can automate and coordinate them. Depending on the process, we still need to decide how step dependencies, retries, waiting states, and run history should work. Those are design questions; the Cube project in the book does not claim to provide them.

The chapter also describes an integration service that receives IoT data, transforms it, and forwards it to databases, monitoring, or financial systems. The old service supported only a few hard-coded transformations inside a monolithic backend, making it difficult to extend and scale. The new design uses a manager to create, update, and delete workflow definitions and dispatch incoming device requests to workers; workers perform each workflow step. The system can run inside a monolith, package its components in one microservice process on one machine for development, or run them as separate processes/machines when it needs to scale. Choosing a topology does not automatically provide retries, ordering guarantees, durability, or failure recovery; those operational contracts still need their own design.

## 32. Do not mistake a finished demonstration for a production platform

Cube now has a coherent usage path: start workers/manager, create a task, stop a task, inspect tasks, and inspect nodes. But a polished interface does not make up for status-handling bugs, missing authentication, shutdown behavior, incomplete persistent state, or scheduling based on stale observations. Chapter 13 is an outlook on applying the pattern; it does not claim that Cube has production guarantees.

A production system also needs API versioning, authentication and authorization, conditional timeouts/retries, body limits, graceful shutdown, structured logs, metrics, state reconciliation, migrations, backups, high availability, and resource controls. These are questions at the boundaries we have studied, not a reason to crowd every supporting system into the CLI note.

The value of this chapter is seeing the full path and knowing where contracts belong: command input, HTTP response, manager state, worker acknowledgement, and runtime observation. Earlier notes explain the components; the CLI flow shows how a user reaches them.

## 33. Check yourself: does a successful <code>run</code> prove the task completed?

No. The “success” of <code>run</code> may mean only that the file was readable or the manager accepted/created a resource. To conclude that the task completed, we need to know which states the status endpoint defines as terminal, who owns the observation, how fresh it is, and whether the response itself was valid.

If the manager returns 201 while the task remains Pending, the command should show that state and provide the task ID. If the request times out, the outcome is unknown; query with the same identity before retrying. If a worker reports Running, that is an observation at one point in time, not a promise that it will run forever.

## 34. What this chapter solves and what it leaves open

Chapter 12 builds a Cobra CLI with worker/manager commands to start components and run/stop/status/node commands to call the manager API. It demonstrates the command tree, flags, arguments, help, POST/DELETE/GET, and terminal tables. Chapter 13 reviews the material and shows where the manager-worker pattern may be reused in workflow and integration services. Its closing summary also maps the book's lessons back to earlier chapters: mental models and Go types (Chapter 2), starting/stopping containers through Docker (Chapter 3), task state and lifetime (Chapter 4), HTTP APIs with <code>chi</code> (Chapters 5 and 8), scheduling work onto workers (Chapters 7 and 10), BoltDB key-value storage (Chapter 11), and a Cobra CLI (Chapter 12).

The examples also teach concrete lessons: preserve errors from Stat/read/HTTP/JSON; check the right status; close response bodies; validate the exact number of arguments; do not print success after an error branch; label units correctly; separate resource creation from runtime execution; and manage process shutdown deliberately.

Primary source: <em>Build an Orchestrator in Go</em>, Chapters 12–13. The PDF has been directly checked through p419, including Listings 12.1–12.24, Figures 12.1–12.3, Chapter 13's workflow/integration examples, and its closing chapter map. P420 begins the environment-setup appendix and was inspected only as the boundary. <code>RunE</code>, current validation, HTTP lifecycle, <code>tabwriter</code>, signal cancellation, and HTTP status semantics are clearly labeled as references/application beyond the book listings.

- [Cobra User Guide](https://github.com/spf13/cobra/blob/main/site/content/user_guide.md) and [Cobra command API](https://github.com/spf13/cobra/blob/main/command.go) — command trees, <code>RunE</code>, flags, argument validators, and help.
- [pflag StringSlice](https://github.com/spf13/pflag/blob/master/string_slice.go) — parsing comma-separated flag lists.
- [Go <code>net/http</code>](https://pkg.go.dev/net/http#Get), [<code>Post</code>](https://pkg.go.dev/net/http#Post), [<code>http.Client</code>](https://pkg.go.dev/net/http#Client), and [<code>Client.Do</code>](https://pkg.go.dev/net/http#Client.Do) — default client use, non-2xx responses, timeouts, request context, status handling, and response-body lifecycle.
- [Go <code>io.ReadAll</code>](https://pkg.go.dev/io#ReadAll) and [<code>json.Unmarshal</code>](https://pkg.go.dev/encoding/json#Unmarshal) — handle stream-read and JSON-decoding errors before treating the list as valid.
- [Go <code>os</code>](https://pkg.go.dev/os), [<code>io/fs</code>](https://pkg.go.dev/io/fs), and [<code>filepath.Abs</code>](https://pkg.go.dev/path/filepath#Abs) — file reading, <code>fs.ErrNotExist</code>, absolute paths, and <code>os.Exit</code> bypassing <code>defer</code>.
- [Go <code>text/tabwriter</code>](https://pkg.go.dev/text/tabwriter) — column alignment and the requirement to call <code>Flush</code>.
- [Go <code>os/signal</code>](https://pkg.go.dev/os/signal) — turning signals into cancellation during shutdown.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.2) — the meaning of <code>201 Created</code> and its distinction from task state.
- [Kubernetes architecture](https://kubernetes.io/docs/concepts/architecture/), the [kubectl reference](https://kubernetes.io/docs/reference/kubectl/), and [kubeadm](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/install-kubeadm/) — distinguishing kubelet, kubectl, and the cluster-bootstrap tool.
