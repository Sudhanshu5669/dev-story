---
name: adapter-provider
title: Pluggable providers behind one interface (SDKs, adapters, plugins)
use_when: several interchangeable vendors or backends (TTS/STT/LLM/payment/storage/email providers), an SDK, or a plugin system
---
# Adapters & providers

**Style:** ports & adapters. The app depends on one **contract** (abstract base class / interface / protocol);
each vendor is an **adapter** that implements it. A **registry/factory** picks one by config.
The second adapter is what proves the contract isn't secretly shaped like the first vendor.

## Modules
| module | owns |
|---|---|
| `core` / `<capability>` | the contract, shared types, typed errors, shared helpers (retry, streaming) |
| `<capability>-<vendor>` | one adapter per vendor: request mapping, auth, response → shared types |
| `registry` | name → adapter construction from config (composition root) |
| `config` | credentials and per-provider options, validated |

## Build order and why
1. **[foundation] Config + credential loading** per provider, validated, never logged.
2. **[interface] The contract**: e.g. `class TTSProvider(ABC): synthesize(text, voice) -> bytes`,
   `stream(text, voice) -> AsyncIterator[AudioChunk]`, `list_voices()`. Plus shared types (`Voice`, `AudioChunk`)
   and errors (`AuthError`, `RateLimited`, `ProviderUnavailable`). Design it from what **callers need**, not from one vendor's API.
3. **[foundation] Shared helpers** the adapters reuse: HTTP client with timeouts, retry with backoff on 429/5xx,
   error translation hooks. Template-method or helper functions, not copy-paste.
4. **[implementation] First adapter** (the one you know best) + unit tests with recorded fixtures.
5. **[implementation] Second adapter.** Expect to adjust the contract here; log that decision, it's instructive.
6. **[integration] Registry/factory**: `get_provider(config) -> TTSProvider`. Callers never import vendor modules.
7. **[test] Contract test suite**: one parametrized suite every adapter must pass (fakes included).
8. **[implementation] A fake/in-memory adapter** for app tests and offline dev (can come right after step 2 too).
9. **[docs] "How to add a provider"**: the checklist the contract implies.

## Example ticket
- **[interface] Define TTSProvider base class and shared audio types** (module `tts`)
  acceptance: abstract `synthesize` and `stream` with type hints; `Voice`, `AudioChunk(format, sample_rate, data)`;
  typed error hierarchy; no vendor imports in this module.

## Concepts learners meet
abstract base classes / interfaces, Liskov substitution, dependency inversion, factory & registry patterns,
adapter pattern, template method, contract tests, retries with exponential backoff and jitter, streaming iterators.

## Pitfalls to design around
- Contract mirrors vendor #1 (its parameter names, its enums) → painful vendor #2.
- Leaking vendor exceptions to callers instead of translating to shared errors.
- Lowest-common-denominator contracts that hide useful capabilities; prefer optional capability flags.
- Retrying non-idempotent calls blindly.
- Secrets in logs or exception messages.
