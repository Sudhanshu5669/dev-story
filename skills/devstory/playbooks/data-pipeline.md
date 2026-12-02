---
name: data-pipeline
title: Batch data pipeline / ETL / scraping / reporting job
use_when: data is pulled from sources, cleaned, transformed and loaded somewhere on a schedule or on demand
---
# Data pipeline

**Style:** extract → validate → transform → load, each stage a pure-as-possible function over well-defined
records, orchestrated by a small runner that handles retries, checkpoints and reporting.

## Modules
| module | owns |
|---|---|
| `sources/<x>` | extract adapters (API, DB, files, scraping) yielding raw records |
| `schema` | record types + validation (what "clean" means) |
| `transform` | pure functions: normalize, enrich, dedupe, aggregate |
| `sinks/<x>` | load adapters (DB upsert, files, warehouse) |
| `runner` | orchestration, checkpoints/watermarks, retries, run report |

## Build order and why
1. **[foundation] Config + run context** (run id, time window, dry-run flag).
2. **[interface] Record schemas** for raw and clean data, and the source/sink contracts.
3. **[implementation] First source** with pagination/rate limiting, plus fixtures captured for tests.
4. **[implementation] Validation**: bad records go to a quarantine with reasons instead of crashing the run.
5. **[implementation] Transforms** as pure functions, unit-tested with table-driven cases.
6. **[implementation] Sink with idempotent upserts** (re-running a window must not duplicate data).
7. **[integration] Runner**: incremental watermark, retries, per-stage counts, run summary.
8. **[infra] Scheduling** (cron/queue) + alert on failure.
9. **[test] End-to-end run over fixtures; re-run gives identical output.**

## Concepts learners meet
idempotency, upserts, watermarks/incremental loads, schema validation, dead-letter/quarantine, pure transforms,
rate limiting and pagination, at-least-once vs exactly-once, data lineage.

## Pitfalls to design around
- Non-idempotent loads (re-runs duplicate rows).
- Transform logic mixed into extract code (can't test without the network).
- Silently dropping bad records.
- Full reloads that get slower every day instead of incremental windows.
