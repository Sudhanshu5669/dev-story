---
name: crud-api
title: CRUD / REST API backed by a database
use_when: a service that stores records and exposes create/read/update/delete (and search) over HTTP
---
# CRUD / REST API

**Style:** layered. `routes → service → repository → database`, with config, errors and validation underneath.
Each layer only talks to the one below it. Routes never write SQL; repositories never know about HTTP.

## Modules
| module | owns |
|---|---|
| `config` | env parsing and validation, fail fast on missing settings |
| `db` | connection pool, migrations, transaction helper |
| `<entity>` repository | queries for one aggregate (`UserRepository`, `OrderRepository`) |
| `<entity>` service | business rules, invariants, orchestration across repositories |
| `api` | routes/controllers, request validation, response shaping, error → status mapping |
| `auth` (if needed) | identity, sessions/tokens, authorization checks as middleware |

## Build order and why
1. **[foundation] Project skeleton + config.** Everything reads config, so it comes first. Validate at startup.
2. **[foundation] Error model.** `NotFound`, `Conflict`, `ValidationError` as types; the API maps them to 404/409/422 later.
3. **[foundation] DB connection + migration runner.** Schema changes are code: versioned, repeatable, reversible.
4. **[foundation] First migration: tables, keys, indexes, constraints.** Let the database enforce invariants (unique email, FK).
5. **[interface] Domain types + validation schemas** (`UserCreate`, `UserUpdate`, `User`). Input shapes ≠ stored shapes.
6. **[implementation] Repository per entity.** Parameterized queries only. Unit-tested against a real test DB or container.
7. **[implementation] Service per entity.** Business rules (e.g. "can't delete a user with open orders"). Tested with a fake repository.
8. **[integration] Routes + error middleware.** Thin: parse → call service → shape response.
9. **[feature] Pagination/filtering/sorting** on list endpoints (cursor or limit/offset; decide and record why).
10. **[test] API integration tests** for the happy path and each error mapping.
11. **[docs] OpenAPI / README with example requests.**

Auth, if present, slots in after step 8 as middleware plus per-route authorization, with its own tests.

## Example ticket
- **[implementation] Add UserRepository with create/get/update/delete/list** (module `users`, depends on migrations + types)
  acceptance: parameterized SQL only; `get` of a missing id returns `null` (the service turns it into NotFound);
  unique-email violation raises `Conflict`; tests run against a migrated test database.

## Concepts learners meet
layered architecture, repository pattern, migrations, constraints vs app-level validation, DTOs vs entities,
idempotency (PUT vs POST), pagination strategies, transaction boundaries, N+1 queries, HTTP status semantics.

## Pitfalls to design around
- Business rules in route handlers (untestable, duplicated across endpoints).
- Returning DB rows directly (leaks columns like `password_hash`).
- Missing transaction around multi-step writes.
- Validation only in the UI.
- `SELECT *` + ORM lazy loading → N+1 queries on list endpoints.
