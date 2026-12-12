---
title: "Container lifecycle, images, and security limits"
category: "Operating System"
tags: ["containers", "security", "runtime", "deployment"]
description: "Follow a container from image build to runtime, and manage secrets, privileges, and persistent data."
updated: 2026-10-28
translationKey: "operating-system/container-lifecycle-and-security"
---

A container is commonly created from an image, configured with a command, environment, and mounts, then started by a runtime inside namespaces and a cgroup. When its main process exits, the container may enter a stopped state; the runtime or orchestrator decides restart policy.

An image is a set of filesystem layers and configuration used to create a container. A container is an instance with a running or exited process and its own writable state. Commands that list running containers may omit exited containers; old containers and images keep using disk until cleaned up. The writable layer should not be the only place for data that must survive recreation.

## Build an image and create a container

A Dockerfile/Containerfile describes how to create an image. `FROM` selects a base image, `RUN` executes a command during the build and records its result as a layer, and `CMD` sets the default command when a container is created. They happen at different times: `RUN` does not execute again every time the container starts; `CMD` does not run while building the image. The build context is the set of files sent to the builder, so exclude source, secrets, and local artifacts that are not needed.

A conceptual flow is:

```sh
docker build -t app:1.0 .
docker run --rm --init --name app app:1.0
docker ps -a
docker image ls
```

These commands assume the current directory has a valid Dockerfile and a runtime is installed; do not run them merely to inspect the example. `docker run` creates an instance from an image and starts its process. `--rm` removes the container when its process exits; the image remains. `docker ps` lists only running containers by default, while `docker ps -a` includes stopped ones. `docker image ls` helps reveal images without a tag; removing the wrong container or image can discard writable-layer state, so check IDs and data mounts before cleanup.

A container image is not a booted VM. During a build, the builder may create temporary containers to run `RUN`, then save the resulting filesystem as image layers; temporary containers are usually removed while layers/cache are retained for reuse. `CMD`/`ENTRYPOINT` determine the process started at runtime. In the book's Dockerfile, installing Bash with `RUN` happens during image build, while `CMD` starts Bash when a container is launched.

## Reproducible images and provenance

A Dockerfile or Containerfile describes image-building steps. Pin versions or digests, use an updated base image, and remove unnecessary tools to reduce drift and attack surface. A tag such as `latest` can point to different content over time; deployments that matter should identify immutable artifacts.

Keep secrets and unnecessary local files out of the build context. A secret placed in an image layer during a build may remain in image history even if deleted in a later layer. Use an appropriate build-secret mount or feature and scan the artifact.

## Runtime privileges

Reduce Linux capabilities, run as non-root in the container, enable suitable seccomp/AppArmor/SELinux policy, and restrict system calls and mounts. Do not mount `/var/run/docker.sock` or the host root filesystem into untrusted workloads without understanding the equivalent host privileges.

Security flags vary by runtime and distribution. Confirm the safe defaults instead of copying production configuration from an unknown snippet.

Daemon control is also a security boundary: the Docker daemon commonly has root privileges, so a member of the `docker` group may gain extensive host access. Rootless Docker or Podman reduces some privileges, but networking, storage drivers, and compatibility may differ; verify the exact runtime and mode in use.

Docker commonly exposes its API through a daemon; Podman offers a similar CLI and commonly runs without a persistent daemon, including in rootless mode. “Rootless” reduces the runtime's direct host privileges, but does not turn a container into a VM and can change networking, storage, UID mappings, device access, or compatibility. LXC also builds containers from namespaces, cgroups, capabilities, seccomp, and LSMs; its common management model is closer to a Linux system container that needs an explicit root filesystem and network than Docker's application-image workflow. These are common patterns, not hard limits on every tool.

## Secrets and data

Environment variables are convenient but may leak through process inspection, logs, or dumps; a secret volume with explicit permissions may be more appropriate. Secrets need rotation and should not be written into an image.

A container filesystem layer may disappear when a container is recreated. Databases, uploads, and state belong on a volume or external storage with backup and recovery. A local volume on one host is still subject to that host or storage failing.

## Health checks and shutdown

A process should handle termination signals, finish in-flight requests during the grace period, flush necessary state, and exit. A health check must distinguish liveness (the process is still making progress) from readiness (it can accept traffic); an overly aggressive probe can create a restart loop.

The main process in a container is commonly PID 1 in its PID namespace. PID 1 has special signal semantics: signals whose default action is termination are ignored unless the process installs a handler, so an application must handle `SIGTERM` to shut down gracefully. PID 1 must also reap orphaned child processes. If the application does not do both well, use a small init such as Docker `--init` or a suitable supervisor. See [Docker container run](https://docs.docker.com/reference/cli/docker/container/run/). When the main process exits, the runtime handles remaining processes and restart policy.

A container can run multiple processes. The convention of one main service per container makes lifecycle and health checks easier to understand, but the kernel does not prohibit multiple processes; the parent/PID 1 must reap children and stop remaining processes correctly.

## Orchestrating many containers

Docker or Podman runs containers on one machine; it does not by itself solve placement, rollout, or recovery across a cluster. Kubernetes has a control plane that accepts desired state through an API, a scheduler that selects nodes, and kubelets on worker nodes that coordinate with a runtime through the Container Runtime Interface (CRI) to run Pods. Controllers continually compare actual and desired state and create/update Pods as needed. Services/networking, health probes, rollouts, and storage still need configuration.

Kubernetes is an orchestration layer; it is not an image builder or simply another way to call the Docker daemon in every cluster. Current Kubernetes uses a runtime integrated through CRI, such as containerd or CRI-O. OCI-compatible images can be built with Docker or Podman and used by a compatible runtime; deployments still need tags/digests, policy, and provenance. An orchestrator helps manage many instances but adds a control plane, networking, storage, permissions, and upgrade processes to operate.

## Practical costs and limits

Containers do not remove the host machine, kernel, patching, or resource costs. Each image still needs user-space libraries; images can duplicate data even when layers are shared. CPU/memory limits only divide real host capacity, and writing data/logs into a writable layer can grow storage or lose state on removal/recreation. Logs need a destination with its own lifecycle. Tags can point to new content, so `latest` does not guarantee a repeatable build; pin a version/digest and verify the image source. A container does not make an application start quickly if the application itself is slow to start.

## Summary

- Identify images immutably and build them from sources with provenance.
- Do not put secrets in build layers or logs.
- Reduce runtime privileges, capabilities, mounts, and syscall surface.
- Persistent data belongs on storage with independent backups.
- Readiness, liveness, and graceful shutdown serve different purposes.

## Check your understanding

**Does removing a secret in a later layer guarantee it disappears from image history?** No. An earlier layer may still contain it.

**Does a failed health check mean the container must be killed immediately?** Policy depends on the runtime; distinguish readiness from liveness.

**Is a host volume a backup?** No. Keep an independent copy and test restores.

**Reasoning exercise:** A container runs a shell as PID 1; the shell starts a server child but does not forward SIGTERM. The runtime sends SIGTERM, waits, then forcibly stops the container. Why might the server fail to finish cleanup, and how could the process design change?

**Answer:** PID 1 in a PID namespace has special signal rules. If it does not install a suitable handler or forward the signal, the child server may not receive a shutdown request to flush data and close connections. Run the application as the main process with exec, or use a small init that forwards signals and reaps children; then verify graceful shutdown within the actual grace period.

## Read next

The network material explains container network namespaces, bridges, NAT, and service discovery.

## Further reading

- [Dockerfile reference](https://docs.docker.com/reference/dockerfile/)
- [Docker: run a container](https://docs.docker.com/reference/cli/docker/container/run/)
- [Podman: rootless mode](https://docs.podman.io/en/latest/markdown/podman.1.html)
- [LXC introduction](https://linuxcontainers.org/lxc/)
- [Kubernetes components](https://kubernetes.io/docs/concepts/overview/components/)
- [Kubernetes Container Runtime Interface](https://kubernetes.io/docs/concepts/containers/cri/)
- [pid_namespaces(7)](https://www.man7.org/linux/man-pages/man7/pid_namespaces.7.html), init-process and signal behavior in a PID namespace.
