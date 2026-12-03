<div align="center">

# APEX — documents

[![deploy](https://github.com/drsamonline/APEX/actions/workflows/deploy.yml/badge.svg)](https://github.com/drsamonline/APEX/actions/workflows/deploy.yml)
[![licence](https://img.shields.io/badge/licence-MIT-57e0c8)](../LICENSE)
[![batches](https://img.shields.io/badge/batches-1%E2%80%932%20playable-57e0c8)](ROADMAP.md)

</div>

Everything a session needs to pick this project up without the conversation that started it.

| Document | Read it when | What it holds |
| :--- | :--- | :--- |
| [STATE.md](STATE.md) | **arriving cold** | What this is, what it measures, what it does not, and how to check any of it |
| [BLUEPRINT.md](BLUEPRINT.md) | first | The architecture of record: stack, eight phases, parity ledger |
| [MASTER_PROMPT.md](MASTER_PROMPT.md) | first | The command: five core rules, seven execution batches |
| [ROADMAP.md](ROADMAP.md) | planning | What ships when, and the metric that closes each batch |
| [PROGRESS.md](PROGRESS.md) | resuming | Running log of what was built, measured and fixed |
| [METRICS.md](METRICS.md) | before claiming anything | The ledger, the method, every measurement |
| [DECISIONS.md](DECISIONS.md) | before changing architecture | Twelve numbered decisions, each with the reasoning and the trigger to revisit |
| [ABI.md](ABI.md) | touching sim or worker | State block layout, input and state bits, worker protocol, determinism |
| [REPOS.md](REPOS.md) | adding a dependency | Every upstream repo, verified: licence, stars, verdict |
| [AUDIT.md](AUDIT.md) | before a release | What was checked, what was found, what was fixed, what is accepted |
| [MINING.md](MINING.md) | before writing anything new | 204 repositories scanned: adopted, queued with a target batch, rejected with a reason |

## The one rule that governs all of them

A batch is complete when its metric is measured, not when its code is written. If a metric cannot be measured in the current environment, it stays **unverified** rather than becoming a passing claim. [METRICS.md](METRICS.md) is the only place a number is allowed to live.
