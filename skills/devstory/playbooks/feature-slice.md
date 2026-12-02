---
name: feature-slice
title: Adding a feature to an existing codebase (vertical slice)
use_when: extending an app that already exists, e.g. "add comments to posts", "add export to CSV", "add team invites"
---
# Feature slice in an existing codebase

**Style:** follow the codebase's existing architecture. The design work is mostly *finding the seams*:
where does each layer of this feature go, given how the code is already organized?

## Before planning (do this, then plan)
- Read how one similar existing feature is built end to end (model → API → UI → tests). Mirror it.
- Note conventions: naming, error handling, validation library, test style, folder layout.
- Record in `architecture.decisions` which existing feature you used as the template and any conventions you'll follow.

## Build order and why (one vertical slice, bottom up)
1. **[foundation] Data**: migration/schema change + model. Backward compatible (nullable/new table) so deploys are safe.
2. **[interface] Contract**: types/DTOs, API shape (request/response), events. Agree on the shape before both ends.
3. **[implementation] Domain/service logic** with unit tests, including permission rules.
4. **[implementation] API endpoint(s)** following existing route conventions + validation.
5. **[feature] UI**: components, state, loading/empty/error states, wired to the API.
6. **[integration] Wire-up**: navigation entry points, feature flag if the project uses them, analytics/notifications.
7. **[test] End-to-end path** in the project's existing E2E style.
8. **[docs] Changelog/README/API docs** if the project keeps them.

For larger features, ship slice by slice: a thin read-only version first, then create, then edit/delete.

## Concepts learners meet
vertical slicing, backward-compatible migrations, expand/contract changes, feature flags, reading an unfamiliar
codebase, following conventions vs improving them, authorization at the service layer.

## Pitfalls to design around
- Inventing a new pattern when the codebase already has one.
- Breaking existing API consumers (rename = add new + deprecate old).
- Permission checks only in the UI.
- Forgetting the empty/loading/error states.
