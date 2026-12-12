---
title: "Capabilities, seccomp, and Linux Security Modules"
category: "Operating System"
tags: ["linux", "security", "capabilities", "seccomp"]
description: "Split administrative privilege, filter system calls, and apply access policy at separate Linux security layers."
updated: 2026-10-30
translationKey: "operating-system/linux-capabilities-seccomp-lsm"
---

Linux security is not only a question of whether a process runs as root. The kernel checks credentials and capabilities; seccomp can limit the system calls a process may make; and an LSM such as SELinux or AppArmor can add access policy. Each layer answers a different question, so combine them instead of expecting one layer to do everything.

## Capabilities split some root privileges

In the kernel, capabilities are special privileges attached to each thread. They allow selected administrative operations without granting all permissions associated with UID 0. For example, CAP_NET_ADMIN permits some network administration operations; CAP_NET_BIND_SERVICE permits binding a privileged port under the system's rules.

A thread has several capability sets:

- **Permitted** is the set of privileges the thread may make effective.
- **Effective** is the set the kernel consults when checking operations that require capabilities.
- **Inheritable** participates in the privilege calculation across execve together with file capabilities.
- **Bounding** places a ceiling on privileges that can be gained through exec; removing a capability from the bounding set is generally irreversible for that thread.
- **Ambient** can carry some privileges across exec of a program without file capabilities, when the relevant conditions are met.

These sets belong to thread credentials. File capabilities are metadata on an executable, not copies of a thread's sets. On execve, the kernel calculates new privileges from current credentials, file capabilities, no_new_privs state, and related sets; do not assume every child automatically keeps exactly its parent's privileges.

Dropping privileges helps when a service needs only a narrow capability, but the capability name does not describe the full risk. CAP_SYS_ADMIN is especially broad and covers many operations. Root inside a user namespace does not automatically become root with full host privileges; capabilities are scoped to a user namespace, and access to objects outside it is still checked.

getcap can inspect file capabilities; capsh and /proc/PID/status can help inspect some process privileges. Their output is a snapshot, not a substitute for inspecting the complete runtime configuration.

## Seccomp limits which system calls a process can make

A seccomp filter uses a BPF program to inspect the system call number and raw argument values. Depending on the policy and kernel, a filter can allow a call, return an error, log, trap, kill a task, or route selected requests through a notification mechanism.

A filter cannot dereference pointers in an argument. If a system call receives a pointer to a pathname, seccomp sees the address value but cannot read the pathname string behind it. Seccomp can reduce the system-call attack surface; it cannot implement a policy such as “this process may open /srv/report and no other file.”

Before an unprivileged process installs a filter, it generally must enable no_new_privs; the other case requires the appropriate capability in a user namespace. An installed filter can be inherited across fork/clone and exec if the policy continues to allow those calls. An overly narrow filter can break libraries, child programs, or error paths.

Seccomp alone is not a complete sandbox. It does not replace file permissions, namespaces, resource limits, or object-access policy in an LSM. Allowing openat does not prove that a process may read every file; file access is still checked by other layers.

## An LSM adds kernel access policy

Linux Security Modules provide a framework of security checks inside the kernel. SELinux and AppArmor commonly use it to enforce mandatory access policy based on labels or profiles. Other LSMs may focus on narrower goals; do not assume every LSM uses the same policy model.

Unix owner/group/mode bits may allow an operation while an LSM still denies it. In that case, inspect audit logs, SELinux AVC messages, or AppArmor denials to find the relevant policy and object instead of disabling the LSM or granting an overly broad profile.

The active LSM list can be inspected at /sys/kernel/security/lsm if securityfs is mounted and permissions allow it. The list of active modules does not reveal each module's full policy; inspect the system's policy and tools as well.

## Combine the layers in one example

A web service in a container can run under a nonprivileged UID; keep only capabilities it actually needs; use seccomp to reduce unused system calls; make filesystems read-only where writes are unnecessary; and apply an AppArmor or SELinux policy to restrict accessible objects. A cgroup can set CPU or memory quotas but does not decide file access. A namespace changes the view of some resources but does not automatically remove every path to the host.

If an operation is denied, diagnose by layer:

1. Check UID/GID, mode bits, and ACLs.
2. Check the effective capabilities and namespace boundaries.
3. Check LSM policy and audit logs.
4. Check the seccomp action if the failure matches a filtered system call.
5. Check mount flags, namespaces, and cgroups if a resource or path is constrained.

Do not add privileges before identifying which layer denied the operation. Extra privilege can hide a configuration mistake while increasing the impact of a process compromise.

## Check your understanding

**Does running as UID 0 give a process every host capability?** No. User namespaces, bounding sets, runtime policy, and LSMs can restrict it.

**Can seccomp read a pathname to allow one file and deny another?** No. A filter cannot dereference the pathname pointer; it evaluates the system-call number and raw arguments.

**If Unix mode bits allow a read, can the process definitely read the file?** No. An LSM, mount policy, seccomp, or namespace may affect the access path.

**Does a cgroup CPU quota grant permission to access a file?** No. A cgroup limits resources; it does not replace file-access control.

+**Reasoning exercise:** A service can create a socket, but binding to a privileged port is denied. Its seccomp policy allows the bind syscall. Would adding a capability help if the syscall were instead denied by seccomp?

**Answer:** When seccomp allows bind, check the required capability such as CAP_NET_BIND_SERVICE and the user/network namespace scope. If the filter actually denies bind, adding a capability cannot bypass that filter. These are independent checks; identify which layer denies the operation before changing permissions.

## Further reading

- [Container Lifecycle and Security Limits](../container-lifecycle-and-security/) combines capabilities, seccomp, LSMs, namespaces, and cgroups.
- [Namespaces and cgroups in containers](../container-namespaces-cgroups/) distinguishes resource views from resource limits.
- [Mounts, Mount Namespaces, and Filesystem Boundaries](../mount-options-and-filesystem-namespace/) explains ro, nodev, nosuid, and noexec.

## References

- [capabilities(7)](https://man7.org/linux/man-pages/man7/capabilities.7.html), capability sets and privilege transitions across exec.
- [Linux kernel: Seccomp BPF](https://docs.kernel.org/userspace-api/seccomp_filter.html), filter data, actions, and the limit on reading pointers.
- [Linux kernel: LSM usage](https://docs.kernel.org/admin-guide/LSM/index.html), the LSM framework and active modules.
- [no_new_privs](https://docs.kernel.org/userspace-api/no_new_privs.html), conditions and guarantees of the no-new-privileges flag.
