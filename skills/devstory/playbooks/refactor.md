---
name: refactor
title: Refactoring / restructuring existing code safely
use_when: changing structure without changing behaviour: extracting modules, replacing a library, untangling a god class, migrating an API
---
# Refactor

**Style:** small, behaviour-preserving steps, each leaving the code working. Tests first, then seams, then moves,
then deletion. Never a big-bang rewrite.

## Build order and why
1. **[test] Characterization tests**: pin down current behaviour (including the weird parts) before touching anything.
2. **[spike] Map the dependencies**: who calls what; record the target structure in `architecture`.
3. **[refactor] Create the seam**: introduce the interface/module boundary the new design needs, with the old code behind it.
4. **[refactor] Move/extract one piece at a time** behind the seam. One ticket per piece; tests green after each.
5. **[refactor] Migrate callers** in batches (strangler fig: new path grows, old path shrinks).
6. **[refactor] Delete the old path** once nothing references it.
7. **[docs] Update architecture notes** so the next reader understands the new shape.

For library/API migrations: adapter over the old library first, switch the adapter's internals, then remove the adapter
if it no longer earns its keep.

## Concepts learners meet
characterization tests, seams, strangler fig pattern, parallel change (expand → migrate → contract),
code smells (god class, feature envy, shotgun surgery), coupling and cohesion.

## Pitfalls to design around
- Refactoring and changing behaviour in the same ticket.
- Moving code without tests that would catch a mistake.
- Long-lived half-migrated states with no ticket to finish them.
