---
title: "UIDs, groups, sudo, and user authentication"
category: "Operating System"
tags: ["linux", "users", "permissions", "pam"]
description: "Diagnose users, groups, file access, and sudo one layer at a time instead of blindly trying privileged commands."
updated: 2026-10-28
translationKey: "operating-system/linux-user-groups-sudo-authentication"
---

When a command reports “permission denied,” do not immediately add `sudo`. First find the UID/GID carried by the process, the source used to resolve the username, and the component that rejected the operation. `sudo` can help with authorized administration, but using it to hide the cause often creates security problems or root-owned files.

## Step 1: confirm the resolved identity

- `id`: the current shell's UID, primary GID, and supplementary groups.
- `id user-name`: the credentials/groups returned for that account.
- `getent passwd user-name`: the account through NSS, not only the local file.
- `getent group group-name`: the group through the configured lookup source.

The same username does not guarantee the same UID across machines. On shared storage or in containers, numeric UID/GID values determine filesystem ownership. After group membership changes, log out and back in or create a new process; an existing shell or service usually keeps its old credentials.

## Change a password and login shell

`passwd` changes an account password. An ordinary user changes their own password; administrative privilege and authentication policy may allow changing another account's password. On Linux, `passwd` uses PAM, so password requirements and the authentication source can depend on system configuration. Locking a password credential does not necessarily disable every other login method, such as an SSH key.

`chsh` changes the login shell recorded for an account. On many systems using util-linux, `chsh -l` lists shells in `/etc/shells`, and ordinary users can usually choose only a listed shell. An account from LDAP or another NSS source may require that identity service's tool instead of a local change. Changing the login shell does not replace the shell process in the current session; start a new login session to use the new setting.

## Step 2: trace the path and ACL

`ls -l` shows only part of the picture. Use `namei -l /path/to/file` to inspect each parent directory and `getfacl /path/to/file` to inspect ACLs. Opening a file by path requires traversal permission on every directory component; read permission on the file is useless if a parent directory blocks the path. Also check mount options, the target of symlinks, and SELinux/AppArmor policy if mode bits appear to allow access.

`chmod` changes mode bits, `chown` changes owner/group, and `umask` filters the permissions a program requests when creating a file. Creation also depends on the directory's group and setgid bit; changing `chmod` indiscriminately can expose data. Correcting a specific owner, group, or ACL is often safer than widening access for everyone.

## Step 3: understand exactly what `sudo` does

`sudo` evaluates policy and runs a command as an allowed target identity, commonly root. `sudo -l` lists commands the current user may run. On a sudoers-based system, `visudo -c` checks configuration syntax; do not overwrite policy blindly. Authentication, credential timeouts, and logging depend on the machine's sudo and PAM configuration.

When only one privileged operation is needed, run that command instead of opening an arbitrary root shell. Check paths, wildcards, environment variables, and files the command will read; a root process can create root-owned files or write somewhere unintended. Do not use `sudo` to work around an NSS, group, ACL, or mount issue you have not understood.

## Step 4: classify a login failure

SSH, `sudo`, console login, and a desktop manager may use different PAM services. Ask in order: can NSS find the account; is the account locked, expired, or rejected by policy; which authentication method is in use; was a session created; can the home directory and shell be used? A password problem is not the only possible cause.

Read the correct service's journal with `journalctl -u service-name`; some systems route authentication records to a syslog file or another logger. If NSS depends on a network service, check that identity service and its cache. If PAM reports an error, read the complete stack and included files; one isolated line is not enough to infer the final decision.

## A safe workflow when access is denied

1. Record the user, command, path, time, and complete error message.
2. Confirm the credentials of the running process, not only the account you think it uses.
3. Trace every parent directory, ACL, and mount.
4. Check logs and service policy if the failure concerns login or privileged work.
5. Change only a confirmed cause; use another terminal to verify access before and after.
6. After changing PAM or sudo configuration, keep a recovery session open until a fresh login succeeds.

## Check your understanding

**A user was added to a group, but an old process still lacks access. Why?** The process credentials were set when it was created; a new session or process is needed.

**`ls -l` says a file is readable. Is opening it guaranteed?** No. Parent directories, ACLs, mounts, and security policy also matter.

**Is `sudo` the fix for every permission error?** No. It can hide an identity problem or create files with the wrong owner.

**Does the current terminal switch shells after `chsh`?** No. `chsh` changes the recorded login shell; the current session continues running its existing shell process.

## Read next

[Linux users, groups, permissions, and PAM](../linux-users-permissions-pam/) explains identity and login. [Linux logs: the journal, syslog, and log rotation](../linux-journal-logging-rotation/) explains how to find diagnostic records.

## References

- [`id(1)`](https://man7.org/linux/man-pages/man1/id.1.html), [`getent(1)`](https://man7.org/linux/man-pages/man1/getent.1.html)
- [`passwd(1)`](https://man7.org/linux/man-pages/man1/passwd.1.html), [`chsh(1)`](https://man7.org/linux/man-pages/man1/chsh.1.html)
- [`namei(1)`](https://man7.org/linux/man-pages/man1/namei.1.html), [`getfacl(1)`](https://man7.org/linux/man-pages/man1/getfacl.1.html)
- [`sudoers(5)`](https://www.sudo.ws/docs/man/sudoers.man/), [`visudo(8)`](https://www.sudo.ws/docs/man/visudo.man/)
- [Linux-PAM System Administrators' Guide](https://github.com/linux-pam/linux-pam/blob/master/doc/sag/Linux-PAM_SAG.xml)
