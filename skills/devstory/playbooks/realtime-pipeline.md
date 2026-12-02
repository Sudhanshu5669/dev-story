---
name: realtime-pipeline
title: Realtime / streaming pipeline (voicebots, chat agents, websockets, media)
use_when: data flows continuously through stages: audio/voice bots, LLM agents with streaming, websocket servers, live media or event processing
---
# Realtime pipeline

**Style:** a pipeline of stages connected by streams/queues, driven by a session state machine.
Example voicebot: `transport (WebRTC/telephony) → VAD → STT → turn manager → LLM/agent → TTS → transport`.
Each stage is an adapter behind a small contract, so vendors swap freely (see `adapter-provider`).

## Modules
| module | owns |
|---|---|
| `transport` | connections in/out (websocket, WebRTC, SIP), framing, codecs |
| `pipeline` | stage contract, wiring stages with async queues/streams, backpressure, cancellation |
| `session` | per-connection state machine (listening → thinking → speaking → interrupted), context |
| `stages/<x>` | one per stage: VAD, STT, LLM, TTS, ... each behind its own contract |
| `observability` | per-stage latency metrics, structured logs with session ids |

## Build order and why
1. **[foundation] Config, logging with session ids, metrics hooks.** Realtime bugs are timing bugs; you need visibility first.
2. **[interface] Frame/event types + the Stage contract** (`async process(input_stream) -> output_stream`, `cancel()`).
3. **[implementation] Pipeline runner**: connect stages with bounded queues, propagate cancellation, handle stage errors.
4. **[implementation] Echo/loopback stages** to prove the plumbing end to end without vendors (walking skeleton).
5. **[implementation] Transport adapter** (websocket first; it's the easiest to test).
6. **[interface → implementation] Each real stage** (STT, LLM, TTS) as its own small adapter set, each streaming.
7. **[implementation] Session state machine**: turn-taking, barge-in (user interrupts → cancel TTS + LLM), timeouts.
8. **[integration] Compose the real pipeline** from config.
9. **[test] Latency budget test** (time-to-first-audio) and an interruption test with recorded audio.

## Concepts learners meet
streams and async iterators, backpressure and bounded queues, cancellation propagation, state machines,
latency budgets (time-to-first-token/audio), barge-in, jitter buffers, idempotent reconnects, structured concurrency.

## Pitfalls to design around
- Buffering whole responses instead of streaming (latency balloons).
- Unbounded queues (memory grows when a stage is slow).
- Cancellation that stops one stage but leaks the others.
- Business logic tangled into transport callbacks.
- No per-stage timing, so "it feels slow" can't be diagnosed.
