---
title: "Run Redis for the First Time and Use redis-cli"
category: "Database"
description: "Run Redis locally, verify a connection, and understand the data lifecycle."
updated: 2026-10-27
translationKey: "database/redis-getting-started-and-client-basics"
---

This quick start creates a local Redis instance for practice. A real application needs authentication, network restrictions, persistence, resource budgets, and monitoring.

## Start Redis with Docker

Current Redis docs use Docker as a quick start:

```bash
docker run --name redis-learning -p 127.0.0.1:6379:6379 redis
```

Binding to loopback keeps the port local. This container has no mounted volume, so deleting it can lose data; use rebuildable practice data. Do not expose an unauthenticated Redis port to a public network. To retain data, learn persistence and mount a volume by following Redis/Docker docs instead of assuming a running container persists it.

In another terminal:

```text
redis-cli -h 127.0.0.1 -p 6379
PING
SET greeting "hello"
GET greeting
TYPE greeting
```

`PONG` confirms a response, `SET` creates a string key, `GET` returns its value, and `TYPE` reveals the structure. Redis client libraries use TCP and the Redis protocol; `redis-cli` is an interactive tool, not a production API.

## Understand keyspace and environment

The default keyspace includes database numbers such as 0; a logical DB is not a security/isolation boundary or shard. Use a prefix such as `dev:session:...` and delete only test keys. `FLUSHALL` can delete every database on a server; do not run it on a shared instance.

Stop a local foreground server with Ctrl-C or run `docker stop redis-learning`, then remove the container if desired. Remote clients need the appropriate host/port/TLS/ACL; do not use an empty password/public bind in production. Check `redis-cli --version` and `INFO server` when behavior is version-dependent.

## From CLI to an application

Choose a suitable official/community client for the language, manage connection pools/timeouts, and do not open a new socket per command. Use the client's parameterized command API instead of unsafe string concatenation. Test reconnects, timeouts, and duplicate retries; a protocol request may have run even when the client did not receive its reply.

Current documentation: [Install Redis Open Source](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/), [Docker](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/docker/), [client tools](https://redis.io/docs/latest/develop/tools/), and [client libraries](https://redis.io/docs/latest/develop/clients/).


## Choose an installation path by OS

- **Docker, any OS:** the most consistent way to learn and rebuild the environment. Pin an image tag when repeatability matters; bind the port to `127.0.0.1` for local use. Add a volume only when data should survive container recreation.
- **macOS:** Redis currently provides a Homebrew formula: `brew install redis`. Run `redis-server` in the foreground to see logs, or use `brew services` when you need a background service. Check with `redis-cli PING`; stop the service through Homebrew.
- **Debian/Ubuntu:** install a Redis release supported for the OS version, using the official repository or a maintained distribution repository. Record the release when comparing behavior between environments.
- **Windows:** run Redis through Docker with Linux containers, or use WSL2 for a Linux development workflow.

## Connect from Python

Install the `redis-py` client in a virtual environment and verify the connection with `PING`:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install redis
```

```python
import redis

r = redis.Redis(host="127.0.0.1", port=6379, decode_responses=True)
assert r.ping() is True
r.set("learning:greeting", "hello", ex=60)
print(r.get("learning:greeting"))
```

`decode_responses=True` returns text as Python strings; for binary data, keep bytes and decode deliberately. Use a prefix for practice keys and a TTL so test data does not remain forever. Real applications need timeouts, a connection pool, bounded exception/retry handling, and credential management.

Redis Open Source currently documents Linux/macOS installation and Windows through Docker; see the official [Linux/Ubuntu](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/linux/), [macOS/Homebrew](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/homebrew/), [Docker/Windows](https://redis.io/docs/latest/operate/oss_and_stack/install/install-stack/docker/), and [redis-py](https://redis.readthedocs.io/en/stable/) guides.

## Check your understanding

**Does the Docker quick start preserve data after deleting the container?** No, not without a mounted persistence volume.

**Is a Redis database number a security boundary?** No; check application/ACL and deployment boundaries.

**Does a successful CLI PING prove application semantics are correct?** No; it only confirms connectivity and a basic response.
