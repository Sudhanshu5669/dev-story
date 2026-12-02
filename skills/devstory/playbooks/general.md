---
name: general
title: General decomposition principles (any system)
use_when: nothing else fits well, or as a checklist on top of another playbook
---
# General decomposition

## Find the shape first
Ask three questions before writing tickets:
1. **What are the nouns?** Data the system owns. These become types, schemas, tables.
2. **What are the verbs?** Operations on that data. These become services and use-cases.
3. **Where are the edges?** Anything outside your control: users (HTTP/CLI/UI), vendors (SDKs, APIs),
   storage, time, the OS. Each edge gets an adapter behind a contract.

Then pick a style and say it in `architecture.style`:
- **Layered** (edge → service → repository → storage) for request/response apps.
- **Ports & adapters** when several interchangeable vendors or I/O channels exist.
- **Pipeline** (stage → stage → stage) for streaming, ETL, media, bots.
- **Component tree + store** for UIs.

## The universal build order
1. **Foundation**: project skeleton, config (parsed and validated once), error types, logging.
2. **Domain contracts**: types, schemas, interfaces, base classes. No I/O yet.
3. **Core logic**: pure functions and services against those contracts, with unit tests.
4. **Adapters**: real I/O (DB, HTTP clients, files, vendor SDKs) implementing the contracts.
5. **Integration**: wire it together (factory/DI/composition root, routes, CLI commands, screens).
6. **Proof**: integration/end-to-end tests, then docs.

Get a **walking skeleton** (thinnest end-to-end path) by step 5 of the plan where possible, then widen it.

## Ticket smells
- Title contains "and" twice → several tickets.
- "Set up X" with no checkable outcome → add acceptance criteria.
- Everything depends on the previous ticket → you're writing a to-do list, not a dependency graph.
  Ask "does this code actually need that code to exist?"
- A module called `utils`/`common`/`helpers` → name what it actually owns.
- Tests only at the very end → put unit tests in each ticket's acceptance criteria.

## Concepts learners meet everywhere
separation of concerns, dependency direction, interface vs implementation, composition root,
fail-fast configuration, typed errors, pure core / imperative shell, test doubles (fakes, stubs, mocks).
