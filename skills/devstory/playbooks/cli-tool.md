---
name: cli-tool
title: Command-line tool
use_when: a CLI with subcommands, flags, file/network I/O and human + machine-readable output
---
# CLI tool

**Style:** thin shell, pure core. Argument parsing and printing live at the edge; commands call core functions
that take plain inputs and return results (or raise typed errors). That makes everything testable without a terminal.

## Modules
| module | owns |
|---|---|
| `cli` | arg parsing, subcommand dispatch, exit codes, help text |
| `commands/<x>` | one module per subcommand: validate args, call core, format output |
| `core` | the actual logic, no printing, no `sys.exit` |
| `io` | filesystem/network adapters, injected into core |
| `output` | human (tables, colors) vs `--json` renderers |
| `config` | config file + env + flag precedence |

## Build order and why
1. **[foundation] Entry point + arg parser + `--help`/`--version`**, exit-code conventions (0 ok, 1 error, 2 usage).
2. **[foundation] Config precedence**: flags > env > config file > defaults. Document it.
3. **[interface] Core function signatures + error types.**
4. **[implementation] Core logic for the first command**, unit-tested.
5. **[integration] First command end to end** (walking skeleton).
6. **[feature] Output modes**: human-readable and `--json` (stable, scriptable).
7. **[feature] Remaining commands**, one ticket each.
8. **[feature] UX polish**: progress for long tasks, `--dry-run`, confirmation for destructive actions, color only on a TTY.
9. **[test] CLI tests**: invoke with args, assert stdout/stderr/exit code.
10. **[infra] Packaging**: entry point/bin, install instructions, shell completion if cheap.

## Concepts learners meet
functional core / imperative shell, exit codes, stdout vs stderr, config precedence, idempotent commands,
TTY detection, streaming output vs buffering, dependency injection for testability.

## Pitfalls to design around
- Printing from deep inside logic (untestable, breaks `--json`).
- Errors as stack traces instead of one clear line + non-zero exit.
- Destructive commands without `--dry-run`/confirmation.
