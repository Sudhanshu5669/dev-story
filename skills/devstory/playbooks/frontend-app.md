---
name: frontend-app
title: Frontend web app (SPA, dashboard, React/Vue/Svelte/vanilla)
use_when: building a UI-heavy app or a new set of screens from scratch
---
# Frontend app

**Style:** component tree + data layer. Presentational components are dumb (props in, events out);
screens/containers own data fetching and state; an API client isolates the network; design tokens isolate the look.

## Modules
| module | owns |
|---|---|
| `design` | tokens (color, type, spacing), base components (Button, Input, Card) |
| `api` | typed client: endpoints, auth headers, error normalization, retries |
| `state` | server cache (query library) and client state (store/context), kept separate |
| `routes` | routing, layouts, guards |
| `features/<x>` | screens + feature components for one area |

## Build order and why
1. **[foundation] Scaffold + tooling**: bundler, TS, lint, test runner. Prove a page renders.
2. **[foundation] Design tokens + base components.** Consistency is cheap now and expensive later.
3. **[foundation] App shell + routing**: layout, nav, 404, auth guard placeholder.
4. **[interface] API types + client** (or a mock server/MSW so UI work doesn't wait on the backend).
5. **[implementation] State/data layer**: server-state cache with loading/error, client state for UI-only state.
6. **[feature] First screen end to end** (walking skeleton): list view with loading/empty/error states.
7. **[feature] Remaining screens**, one ticket each: detail, create/edit form (validation, optimistic update).
8. **[integration] Auth flow** wired into the client and guards.
9. **[test] Component tests for key interactions + one E2E happy path.**
10. **[chore] Accessibility and responsive pass**: keyboard, focus, contrast, small screens.

## Concepts learners meet
presentational vs container components, unidirectional data flow, server state vs client state, cache invalidation,
controlled forms, optimistic updates, routing & guards, design tokens, accessibility (focus management, ARIA).

## Pitfalls to design around
- Fetching inside deep leaf components (waterfalls, duplicated requests).
- One giant global store holding server data (stale-cache bugs).
- Only the happy path; no loading, empty or error states.
- Styling ad hoc per component instead of tokens.
