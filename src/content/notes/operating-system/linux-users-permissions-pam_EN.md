---
title: "Linux users, groups, permissions, and PAM"
category: "Operating System"
tags: ["linux", "permissions", "authentication", "pam"]
description: "Trace identity from a username to process credentials; distinguish NSS, PAM, authentication, and access control."
updated: 2026-10-28
translationKey: "operating-system/linux-users-permissions-pam"
---

When a program opens a file, sends a signal, or binds a port, the kernel checks the numeric credentials attached to the process and the resource's policy. Usernames, account databases, login mechanisms, and file permissions are related layers, but they are not the same operation.

## From a username to a kernel decision

An interactive login usually crosses several steps: a terminal or login manager invokes a login program; that program uses PAM for configured checks; system libraries look up account/group data through NSS; once access is allowed, the process establishes a UID, GID, supplementary groups, home directory, and environment before starting a shell or application. SSH, desktop login, and `sudo` have different paths, so the exact order and PAM service can differ.

On a text console, systemd may start a `getty` for a TTY to present a prompt; the login program then handles the credentials and creates a session. Serial and container consoles may receive gettys through different mechanisms. An SSH daemon and a display manager provide other login interfaces, but may still use the same account and PAM layers.

Keep three questions separate:

1. **Identification:** which identity does the user claim, such as a username?
2. **Authentication:** what proves that the person may use that identity, such as a password, SSH key, or token?
3. **Authorization:** may the verified identity perform this operation?

NSS finds account/group data; it does not prove that a person owns the account. PAM provides an interface for an application to ask modules about authentication, account, password, and session tasks. Finally, the kernel and application enforce access according to their credentials and policies. Success at one layer does not automatically grant permission at the next.

## The kernel receives UIDs and GIDs, not usernames

A username is a readable label; the kernel performs most checks with numeric UIDs and GIDs. A process has real and effective UIDs/GIDs, saved IDs, and a supplementary-group list. Effective credentials commonly participate in access decisions; real IDs represent the caller in many operations; saved IDs let some programs change and later restore privilege under kernel rules. Do not infer every process permission from its account name or one `ps` column.

A file has an owner UID, group GID, and mode bits for owner/group/others. ACLs can extend access beyond those bits. Execute permission on a directory usually permits traversal or searching; opening a file by path also requires traversal through its parent directories. Capabilities, user namespaces, and Linux Security Modules such as SELinux or AppArmor can also affect the result; UID 0 alone is not a complete explanation for every case.

UID 0 has special meaning in the kernel; `root` is the common userspace name assigned to it. Service accounts have their own UIDs to limit damage if a service is compromised. UID ranges, non-login shells, and home-directory conventions depend on system tools and the distribution.

## What is stored in the account files?

`/etc/passwd` has seven colon-separated fields: username, password marker/placeholder, UID, primary GID, descriptive information, home directory, and login shell. On shadow-password systems, `x` commonly indicates that password information is stored separately in `/etc/shadow`; it is not the password.

`/etc/shadow` has nine colon-separated fields: login name, password verifier, last password-change day, minimum/maximum age, warning period, inactivity period, account-expiration day, and a reserved field. The stored string is not the original password encrypted for later decryption; the system checks an entered password using its configured hashing mechanism. Lock markers depend on the tool. Locking the password does not necessarily disable every login method, because an account may still use an SSH key or another mechanism. Account expiration also differs from password expiration.

`/etc/group` has four fields: group name, password marker, GID, and a comma-separated member list. A user also has a primary group, and supplementary groups may be resolved from other NSS sources. A running process keeps the group credentials assigned at creation, so a membership change usually needs a new session or process to take effect.

Use the system's account-management tools, such as `useradd`, `usermod`, `groupadd`, `passwd`, and `chage`, to keep related records consistent. Manual edits can leave duplicate UIDs, missing groups, or unsynchronized password state.

## NSS: which source resolves a name?

The Name Service Switch reads `/etc/nsswitch.conf` to decide which sources system libraries query for `passwd`, `group`, `hosts`, and other databases. Sources may include local files, LDAP, NIS, systemd user/group records, or installed services; their order and rules such as “try the next source if not found” affect the result.

`getent passwd user-name` and `getent group group-name` query through the host's NSS path. They are more useful than reading only `/etc/passwd`, but they do not validate a password. The same username on two machines may map to different UIDs; conversely, different names mapped to one UID can make ownership appear unexpected. A slow or unavailable identity service can also stall logins and lookups or return a different result than when its cache was available.

## PAM: an application calls an ordered module stack

PAM lets an application use a common interface while an administrator chooses modules and policy. An application normally selects a stack by service name, so SSH and `sudo` may use different PAM files. Not every login path necessarily uses PAM.

Each stack line specifies a task type, control rule, module, and arguments:

- `auth`: check credentials or complete an authentication step.
- `account`: decide whether the account may access the service now, for example based on state or limits.
- `password`: update credentials.
- `session`: prepare and clean up a session when the application opens or closes one.

Among common short controls, `required` records a failure but continues through later rules before returning failure; `requisite` stops immediately on failure; `sufficient` may return success early if no earlier `required` rule failed; `optional` usually does not decide the result when no other important rule exists. Extended control syntax can branch on module results. Files may include or substack other files, so trace the whole path before editing one line.

### Trace one stack: a `chsh` example

*How Linux Works* uses this illustrative stack to authenticate a request to change the login shell:

```text
auth sufficient pam_rootok.so
auth requisite  pam_shells.so
auth sufficient pam_unix.so
auth required   pam_deny.so
```

This is a control-flow example, not the default configuration on every distribution. Follow only the `auth` phase:

1. If `pam_rootok` confirms the caller's real UID is 0, the `sufficient` control can end this authentication phase successfully. The module checks the caller's privileged identity; it does not mean an ordinary user supplied a correct password.
2. Otherwise, `pam_shells` checks whether the current login shell appears in `/etc/shells`. With `requisite`, a failure stops the stack immediately.
3. If the shell is valid, `pam_unix` checks the password. Success with `sufficient` may end the `auth` phase; failure lets the stack continue.
4. `pam_deny` always returns failure. With `required`, that failure is remembered and the `auth` phase ends unsuccessfully.

The `auth` phase is only one part of a PAM request. An application may also call `account`, `password`, or `session`; changing a shell also has to update the account and satisfy `chsh` policy. The `auth` diagram alone does not show that the whole operation is complete.

PAM is not a password list and does not replace kernel authorization. A misplaced module can bypass policy or lock everyone out of a service. Files under `/etc/pam.d` may also be generated by distribution tools. Read their comments and the supported update process; keep an administrative session or recovery console available before making changes.

## Trace a login failure

1. **Can the account be found?** Run `getent passwd user-name` and `id user-name`; identify the NSS source.
2. **Is the account eligible?** Check lock/expiration state with account-management tools, login shell, home directory, and service policy.
3. **Which authentication method is in use?** Password, SSH key, hardware key, or another service may follow a different path.
4. **Which stack is called?** Identify the application and PAM service file; follow every include/substack.
5. **Was a session created?** If authentication succeeded but the shell did not start, inspect session logs, home directory, shell, and group setup.
6. **Does the kernel allow the next operation?** Check actual UID/GID, mode bits, ACLs, traversal permissions, mount options, and mandatory-access-control policy.

Login records may be in the journal, a syslog file, or an application-specific log. Confirm the current configuration instead of assuming every machine has `auth.log`.

## Remember

- NSS resolves names to account/group data; PAM handles the login tasks requested by an application.
- The kernel primarily checks numeric UIDs/GIDs and process credentials.
- Successful authentication does not mean the user is root or may access every file.
- A new process usually receives updated group membership; existing processes keep their credentials.
- A PAM stack is ordered control flow; one line cannot be understood apart from its includes and surrounding rules.

## Check your understanding

**Does `getent passwd alice` prove Alice's password is valid?** No. It shows how NSS resolves the account.

**Does adding a user to a group change credentials in an already-running process?** Not automatically; processes usually keep their group list from creation time.

**Does successful PAM authentication mean the kernel will allow every file read?** No. Access still depends on the credentials and policies checked during the operation.

**In the `chsh` example, why does `pam_deny` still run after `pam_unix` rejects a password, and why is the final result failure?** A failed `sufficient` rule does not end the stack successfully, so processing continues. `pam_deny` always rejects, and `required` preserves that failure until the end of `auth`.

## Read next

[UIDs, groups, sudo, and user authentication](../linux-user-groups-sudo-authentication/) gives a practical workflow for diagnosing access. The UID, mode-bit, ACL, and traversal sections above connect process identity to filesystem checks.

## References

- [`passwd(5)`](https://man7.org/linux/man-pages/man5/passwd.5.html), [`shadow(5)`](https://man7.org/linux/man-pages/man5/shadow.5.html), [`group(5)`](https://man7.org/linux/man-pages/man5/group.5.html)
- [`nsswitch.conf(5)`](https://man7.org/linux/man-pages/man5/nsswitch.conf.5.html)
- [Linux-PAM System Administrators' Guide](https://github.com/linux-pam/linux-pam/blob/master/doc/sag/Linux-PAM_SAG.xml)
- [`pam.d(5)` syntax](https://github.com/linux-pam/linux-pam/blob/master/doc/man/pam.conf-syntax.xml)
- [`pam_rootok(8)`](https://man7.org/linux/man-pages/man8/pam_rootok.8.html), [`pam_shells(8)`](https://man7.org/linux/man-pages/man8/pam_shells.8.html), [`pam_unix(8)`](https://man7.org/linux/man-pages/man8/pam_unix.8.html), [`pam_deny(8)`](https://man7.org/linux/man-pages/man8/pam_deny.8.html)
- [systemd getty generator](https://www.freedesktop.org/software/systemd/man/latest/systemd-getty-generator.html)
