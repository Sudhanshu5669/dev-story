// A realistic sample project: an agent building a TTS adapter layer for a voicebot.
// `devstory demo` writes it instantly; `devstory demo --live` replays it in real time
// so you can watch tickets get created, started, blocked and closed on the board.

import fs from 'node:fs';
import { Store } from '../server/store.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function script() {
  const steps = [];
  const at = (gapMin, ev) => steps.push({ gap: gapMin, ev });
  const touch = (gap, path, added, removed, snippet, extra = {}) =>
    at(gap, { type: 'file.touched', path, tool: extra.created ? 'Write' : 'Edit', added, removed, snippet, ...extra });

  at(0, { type: 'session.started', source: 'startup' });
  at(1, {
    type: 'research.recorded',
    research: {
      id: 'R1',
      useCase: 'A phone voicebot that speaks its replies. Callers notice silence above roughly half a second, so audio has to start playing fast; the team wants to switch between ElevenLabs and Azure without touching the bot.',
      questions: [
        'Do the vendors stream audio, and how early does the first chunk arrive?',
        'What audio format does each vendor return, and what does the phone line need?',
        'How do production voice systems keep vendor code out of the conversation logic?',
        'Which failures (rate limits, timeouts, bad keys) need different handling?',
      ],
      findings: [
        { topic: 'Latency', insight: 'Both vendors offer streaming endpoints that return audio in chunks while the rest is still being generated. Time to first chunk, not total synthesis time, is what a caller hears, so the contract must be a stream.', source: 'https://elevenlabs.io/docs/api-reference/streaming' },
        { topic: 'Formats', insight: 'ElevenLabs streams MP3 by default; Azure can return raw PCM. Telephony wants 16 kHz mono PCM, so decoding is a separate stage that some providers need and others skip.', source: 'https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech' },
        { topic: 'Structure', insight: 'Voice pipelines such as Pipecat put each vendor behind a small service interface and pass audio frames between stages, which keeps vendor swaps to configuration.', source: 'https://github.com/pipecat-ai/pipecat' },
        { topic: 'Failures', insight: '429 and 5xx responses are transient and worth retrying with backoff and jitter; 401 and 400 are not, and retrying them only delays the error.', source: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/' },
      ],
      options: [
        { name: 'Ports and adapters: one TTSProvider contract, one adapter per vendor', verdict: 'chosen', why: 'Two vendors today, a fake for tests, and room for a third without touching callers.' },
        { name: 'Call each vendor SDK directly from the bot', verdict: 'rejected', why: 'Vendor types leak into conversation code, and switching vendors becomes a rewrite.' },
        { name: 'A full media pipeline framework', verdict: 'later', why: 'Worth it once speech-to-text and interruption handling arrive; heavy for one stage.' },
      ],
      recommendation: 'A streaming TTSProvider contract with an adapter per vendor, a shared HTTP client for retries and error mapping, a registry chosen by config, and contract tests that every adapter must pass.',
      stack: ['Python', 'async Python', 'HTTP APIs', 'pytest'],
    },
  });
  at(2, {
    type: 'learner.profile',
    skills: [
      { name: 'Python', level: 'intermediate' },
      { name: 'async Python', level: 'beginner', note: 'has seen async/await, never written it' },
      { name: 'HTTP APIs', level: 'advanced' },
      { name: 'pytest', level: 'intermediate' },
    ],
  });
  at(1, {
    type: 'plan.created',
    plan: {
      id: 'P1',
      stack: ['Python', 'async Python', 'HTTP APIs', 'pytest'],
      goal: 'Connect a voicebot to ElevenLabs and Azure for text-to-speech',
      summary:
        'A voicebot turns written text into sound using text-to-speech (TTS). ElevenLabs and Azure offer this service, but they expect different requests and return sound in different forms. We give the bot one set of methods to call, then write an adapter for each service to translate those calls. The bot can start playback as pieces of sound arrive. We also build an offline fake that returns silence so we can test the same path without paying for a service.',
      architecture: {
        style: 'The bot calls TTSProvider to request sound. A small lookup called a registry reads the chosen service from settings and supplies the right adapter.',
        modules: [
          { name: 'config', responsibility: 'Load and validate provider settings and secrets from the environment' },
          { name: 'tts', responsibility: 'The TTS contract, shared audio types, errors, HTTP helper and registry', depends_on: ['config'] },
          { name: 'tts-elevenlabs', responsibility: 'Translate the contract to the ElevenLabs streaming API', depends_on: ['tts'] },
          { name: 'tts-azure', responsibility: 'Translate the contract to Azure Speech', depends_on: ['tts'] },
          { name: 'audio', responsibility: 'Codec conversion between vendor formats and the bot’s PCM', depends_on: [] },
          { name: 'observability', responsibility: 'Latency metrics per synthesis request', depends_on: ['tts'] },
        ],
        decisions: [
          {
            title: 'Streaming is the primary API',
            choice: 'stream() yields AudioChunks; synthesize() is a convenience that collects them',
            alternatives: ['Return whole clips only'],
            why: 'A voicebot’s perceived latency is time-to-first-audio. Buffering a full sentence adds hundreds of milliseconds.',
          },
          {
            title: 'Abstract base class over duck typing',
            choice: 'TTSProvider is an ABC with abstract methods',
            alternatives: ['typing.Protocol', 'Plain functions in a dict'],
            why: 'Forgetting a method fails at construction time, not mid-call, and the base class can host shared helpers like synthesize().',
          },
        ],
      },
    },
  });

  const T = (id, title, type, module, description, acceptance, dependsOn, concepts, estimate = 'M') => ({
    type: 'ticket.created',
    ticket: { id, key: id.toLowerCase(), planId: 'P1', title, type, module, description, acceptance, dependsOn, concepts, estimate },
  });
  const tickets = [
    T('VOI-1', 'Load provider credentials from env with validation', 'foundation', 'config',
      'Every adapter needs API keys and regions. Loading and validating them once, at startup, means a missing key fails loudly before the first call instead of in the middle of a phone call.',
      ['Missing required keys raise ConfigError naming the variable', 'Secrets never appear in repr() or logs'], [], ['fail-fast configuration', 'secrets handling'], 'S'),
    T('VOI-2', 'Define TTSProvider base class and audio types', 'interface', 'tts',
      'The contract the whole bot will depend on. It comes before any vendor code so its shape is driven by what the bot needs (streamed chunks, voices), not by one vendor’s API.',
      ['Abstract stream() and list_voices()', 'AudioChunk and Voice dataclasses', 'Typed error hierarchy with no vendor imports'], [], ['abstract base class', 'dependency inversion']),
    T('VOI-3', 'Shared HTTP client with retry, timeouts and typed errors', 'foundation', 'tts',
      'Both vendors are HTTP APIs that rate-limit and occasionally 5xx. One shared client keeps retry and error-translation logic in one place instead of copy-pasted per adapter.',
      ['Retries 429/5xx with exponential backoff + jitter', 'Translates status codes to TTSError subclasses', 'Unit tested with a fake transport'], ['VOI-2'], ['exponential backoff with jitter', 'error translation']),
    T('VOI-4', 'ElevenLabs provider with streaming synthesis', 'implementation', 'tts-elevenlabs',
      'The first real adapter. It proves the contract can express a streaming vendor and gives the bot its first voice.',
      ['Streams AudioChunks as bytes arrive', 'Maps our Voice to ElevenLabs voice ids', 'Tests run on recorded fixtures, no network'], ['VOI-1', 'VOI-2', 'VOI-3'], ['adapter pattern', 'async iterators']),
    T('VOI-5', 'Azure Speech provider', 'implementation', 'tts-azure',
      'The second adapter is the real test of the contract: if Azure fits without changing callers, the abstraction is right.',
      ['Implements stream() via Azure’s chunked REST API', 'SSML built from plain text safely (escaped)'], ['VOI-1', 'VOI-2', 'VOI-3'], ['Liskov substitution', 'SSML']),
    T('VOI-6', 'FakeTTS provider for tests and offline dev', 'implementation', 'tts',
      'A provider that returns generated silence lets the rest of the bot (and its tests) run with no network and no API bill.',
      ['Yields deterministic PCM silence sized to the text', 'Registered under the name "fake"'], ['VOI-2'], ['test doubles'], 'S'),
    T('VOI-7', 'Provider registry selected by config', 'integration', 'tts',
      'The composition root: the only place that knows concrete provider classes. The bot asks for “a TTSProvider” and gets whichever one config names.',
      ['get_provider(config) returns the configured provider', 'Unknown names raise ConfigError listing valid ones'], ['VOI-1', 'VOI-6'], ['registry pattern', 'composition root'], 'S'),
    T('VOI-8', 'Contract test suite every provider must pass', 'test', 'tts',
      'One parametrized suite run against every registered provider: the executable version of the contract.',
      ['Same tests run for fake, ElevenLabs (fixtures) and Azure (fixtures)', 'Covers empty text, long text, unknown voice'], ['VOI-4', 'VOI-5', 'VOI-6', 'VOI-7'], ['contract testing', 'parametrized tests']),
    T('VOI-9', 'Per-request latency metrics (time to first audio)', 'feature', 'observability',
      'Voicebot quality is mostly latency. Measuring time-to-first-chunk per provider turns “it feels slow” into a number.',
      ['Histogram of time-to-first-chunk labelled by provider', 'Wraps any provider without changing it'], ['VOI-2'], ['decorator pattern', 'latency budgets'], 'S'),
    T('VOI-10', 'Guide: adding a new TTS provider', 'docs', 'tts',
      'Written last because the contract, registry and contract tests together define the checklist.',
      ['Step-by-step checklist in docs/providers.md'], ['VOI-7', 'VOI-8'], [], 'S'),
    T('VOI-12', 'Primer: async Python, from await to async iterators', 'primer', '',
      'The adapters stream audio with async code, which is new to you. This lesson comes before the first ticket that uses it: what the event loop does, how await hands control back, and how async for consumes a stream.',
      ['You can explain what await does in one sentence', 'A toy async generator yields three values with a delay and you can consume it'], [], ['event loop', 'coroutines', 'async iterators'], 'S'),
  ];
  const SKILLS = {
    'VOI-1': ['Python'], 'VOI-2': ['Python', 'async Python'], 'VOI-3': ['async Python', 'HTTP APIs'],
    'VOI-4': ['async Python', 'HTTP APIs'], 'VOI-5': ['async Python', 'HTTP APIs'], 'VOI-6': ['Python'],
    'VOI-7': ['Python'], 'VOI-8': ['pytest'], 'VOI-9': ['Python'], 'VOI-10': [], 'VOI-12': ['async Python'],
  };
  for (const t of tickets) t.ticket.skills = SKILLS[t.ticket.id] || [];
  for (const id of ['VOI-2', 'VOI-3', 'VOI-4', 'VOI-5']) tickets.find((t) => t.ticket.id === id).ticket.dependsOn.push('VOI-12');
  tickets.forEach((t, i) => at(i === 0 ? 1 : 0.15, t));

  // VOI-1 config
  at(3, { type: 'ticket.started', ticketId: 'VOI-1', approach: 'A frozen dataclass populated from os.environ, with SecretStr-style masking.' });
  touch(2, 'voicebot/config.py', 41, 0, `from dataclasses import dataclass, field
import os


class ConfigError(RuntimeError):
    """Raised at startup when required settings are missing or invalid."""


class Secret(str):
    def __repr__(self) -> str:  # never leak keys into logs or tracebacks
        return "Secret('***')"


@dataclass(frozen=True)
class TTSConfig:
    provider: str = "fake"
    elevenlabs_api_key: Secret | None = None
    azure_key: Secret | None = None
    azure_region: str | None = None

    @classmethod
    def from_env(cls, env=os.environ) -> "TTSConfig":
        provider = env.get("TTS_PROVIDER", "fake")
        cfg = cls(
            provider=provider,
            elevenlabs_api_key=_secret(env, "ELEVENLABS_API_KEY"),
            azure_key=_secret(env, "AZURE_SPEECH_KEY"),
            azure_region=env.get("AZURE_SPEECH_REGION"),
        )
        cfg.require_for(provider)
        return cfg`, { created: true });
  at(1, { type: 'ticket.note', ticketId: 'VOI-1', kind: 'decision', text: 'Validate only the settings the selected provider needs, so running with the fake provider needs zero secrets.', alternatives: ['Require every key up front'] });
  touch(2, 'tests/test_config.py', 28, 0, `def test_missing_key_names_the_variable():
    with pytest.raises(ConfigError, match="ELEVENLABS_API_KEY"):
        TTSConfig.from_env({"TTS_PROVIDER": "elevenlabs"})


def test_secrets_are_masked():
    cfg = TTSConfig.from_env({"TTS_PROVIDER": "elevenlabs", "ELEVENLABS_API_KEY": "sk-123"})
    assert "sk-123" not in repr(cfg)`, { created: true });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-1',
    completion: {
      summary: 'Settings load once at startup and fail fast with a clear message.',
      narrative: 'The bot needs to know which text-to-speech service to call and, for a paid service, which key proves it has permission. We let whoever runs the program supply those settings as environment variables, named values available to the running program. We collect and check them at startup so a missing key is found before a caller is waiting to hear audio.\n\nPython’s dataclass collects related values into one object. Freezing that object prevents ordinary assignment to its fields after creation. Passing a dictionary of pretend settings into the loader also lets a test run without changing the computer’s real environment.',
      concepts: [
        { name: 'Fail-fast configuration', explanation: 'Check required settings as soon as the program starts.', theory: 'The best time to discover a missing setting is before work depends on it. Check the settings needed for the selected service. Otherwise a missing Azure key would stop someone who only wants to run the offline fake.', example: 'Start with TTS_PROVIDER set to elevenlabs and leave ELEVENLABS_API_KEY out. The settings loader raises ConfigError naming the missing key before it sends a request.' },
        { name: 'Secrets handling', explanation: 'Keep private keys out of source files and routine diagnostic output.', theory: 'Python calls repr() to build a text representation of an object, such as the values shown when inspecting a dataclass. Masking that representation reduces accidental exposure. Code can still leak the raw value if it writes the key to a log directly.', example: 'Load a test key such as sk-123. Printing repr(cfg) must leave sk-123 out, even though the code that sends the request can still use the key.' },
      ],
      walkthrough: ['TTSConfig.from_env receives a dictionary of settings so this example can run without reading the computer’s environment.', 'It builds a settings object and calls require_for with the chosen provider. The fake can start with no secret keys.', 'For elevenlabs, a missing key raises ConfigError. Supplying a key lets the caller receive the checked settings.'],
      highlights: [
        { file: 'voicebot/config.py', symbol: 'TTSConfig.from_env', explanation: 'Takes env as a parameter (defaulting to os.environ). That one choice makes the function testable without touching real environment variables.' },
        { file: 'voicebot/config.py', symbol: 'Secret.__repr__', explanation: 'A three-line guard against the most common way keys leak.' },
      ],
      verify: 'pytest tests/test_config.py',
      exercise: { task: 'Add a setting named TTS_TIMEOUT_SECONDS for the maximum time a request may wait.', success: 'Leaving it unset gives 10 seconds, setting it to "2.5" gives 2.5 seconds, and values such as "abc" or "0" raise ConfigError.', hints: ['Read and convert the value in from_env.', 'Python’s float() converts numeric text and raises ValueError on "abc".'] },
    },
  });

  // VOI-12 primer: taught before the first ticket that writes async code
  at(2, { type: 'ticket.started', ticketId: 'VOI-12', approach: 'A ten-line script with a fake slow source, run with asyncio.run, before touching the project.' });
  touch(3, 'scratch/async_primer.py', 24, 0, `import asyncio


async def slow_numbers():
    """An async generator: yields a value, then lets other work run while it waits."""
    for n in (1, 2, 3):
        await asyncio.sleep(0.1)  # hand control back to the event loop for 100 ms
        yield n


async def main():
    async for n in slow_numbers():  # each step waits for the next value without blocking
        print("got", n)


asyncio.run(main())`, { created: true });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-12',
    completion: {
      summary: 'You can read and write the async code the adapters are built from.',
      narrative: 'A voicebot spends most of its time waiting: for the network, for the vendor, for the caller. Ordinary Python waits by stopping everything. Async Python waits politely: while one task is waiting for bytes, another can run.\n\nThe adapters we are about to write receive audio a piece at a time and pass each piece on as soon as it arrives. That is exactly what an async iterator does, so this lesson builds one by hand before we rely on it.',
      concepts: [
        { name: 'Event loop', explanation: 'The scheduler that runs async tasks, one at a time, switching whenever a task waits.', theory: 'Only one task runs at any moment. When a task reaches await on something slow, it pauses and the loop runs another ready task. That is why async code is fast for waiting-heavy work like network calls, and no faster for heavy computation.', example: 'Two downloads that each wait 1 second for the network finish in about 1 second together, because the loop runs the second while the first waits. Two CPU-heavy loops still take 2 seconds.' },
        { name: 'await', explanation: 'Pause this task until the result is ready, and let others run meanwhile.', theory: 'await only works on awaitables such as coroutines and futures. Forgetting it gives you a coroutine object instead of a result, which is the most common async bug.', example: 'value = await fetch() gives you the data. value = fetch() without await gives you a coroutine object, and fetch never runs.' },
        { name: 'Async iterator', explanation: 'A stream you read with async for, where getting each next item may involve waiting.', theory: 'An async generator is a function with both async def and yield. Each yield hands one item to the consumer; each await inside lets the loop do other work until the next item is ready.', example: 'slow_numbers() yields 1, 2 and 3 with 100 ms between them. async for prints each one as it arrives instead of waiting 300 ms for all of them.' },
      ],
      walkthrough: [
        'asyncio.run(main()) starts the event loop and runs main until it finishes.',
        'async for asks slow_numbers for its first item; it reaches await asyncio.sleep(0.1) and pauses.',
        'After 100 ms the loop resumes it, it yields 1, and main prints "got 1". This repeats for 2 and 3, then the generator ends and so does the loop.',
        'Edge case: calling slow_numbers() without async for creates the generator but runs none of it, so nothing prints.',
      ],
      highlights: [{ file: 'scratch/async_primer.py', symbol: 'slow_numbers', explanation: 'The same shape as every TTS provider’s stream(): async def plus yield.' }],
      verify: 'python scratch/async_primer.py prints "got 1", "got 2", "got 3", about 100 ms apart.',
      exercise: { task: 'Write an async generator that yields the words of a sentence 50 ms apart, and print them with async for.', success: '"hello async world" prints three lines, about 50 ms apart.', hints: ['Start from slow_numbers and loop over sentence.split().', 'Change the sleep to 0.05.'] },
    },
  });

  // VOI-2 contract
  at(2, { type: 'ticket.started', ticketId: 'VOI-2', approach: 'ABC with async stream() as the core; synthesize() implemented once in the base class on top of stream().' });
  touch(3, 'voicebot/tts/base.py', 58, 0, `from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass


@dataclass(frozen=True)
class Voice:
    id: str
    name: str
    language: str  # BCP-47, e.g. "en-US"


@dataclass(frozen=True)
class AudioChunk:
    data: bytes
    sample_rate: int = 16_000
    encoding: str = "pcm_s16le"


class TTSProvider(ABC):
    """What the bot needs from any text-to-speech vendor."""

    name: str

    @abstractmethod
    def stream(self, text: str, voice: Voice) -> AsyncIterator[AudioChunk]:
        """Yield audio as soon as it is available."""

    @abstractmethod
    async def list_voices(self) -> list[Voice]: ...

    async def synthesize(self, text: str, voice: Voice) -> bytes:
        """Convenience for non-realtime callers: collect the stream."""
        return b"".join([chunk.data async for chunk in self.stream(text, voice)])`, { created: true });
  touch(2, 'voicebot/tts/errors.py', 22, 0, `class TTSError(Exception):
    """Base class: callers catch this, never vendor exceptions."""


class AuthError(TTSError): ...
class RateLimited(TTSError):
    def __init__(self, retry_after: float | None = None):
        super().__init__(f"rate limited (retry after {retry_after}s)")
        self.retry_after = retry_after
class ProviderUnavailable(TTSError): ...
class UnknownVoice(TTSError): ...`, { created: true });
  at(1, { type: 'ticket.note', ticketId: 'VOI-2', kind: 'decision', text: 'stream() is abstract and synthesize() is concrete in the base class, so every provider gets the buffered API for free and only has to implement streaming once.', alternatives: ['Make both abstract'] });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-2',
    completion: {
      summary: 'The TTSProvider contract, audio types and error hierarchy exist, with zero vendor imports.',
      narrative: 'A voicebot needs the same actions from every speech service. It needs to ask which voices are available and turn text into sound. We write that agreement, called a contract, before connecting a service so the bot can use the same methods with ElevenLabs, Azure or a local fake.\n\nThe bot can play each piece of sound as it arrives using stream(). An async iterator lets Python wait for the next piece while other tasks can run. A caller saving a voicemail may want every piece combined into one byte string. The shared synthesize() method does that by collecting the pieces in memory. That makes it convenient for short clips and delays the result until the full clip is ready.',
      concepts: [
        { name: 'Abstract base class', explanation: 'A shared class that lists methods every concrete version must provide.', theory: 'Python checks that a child class implements each method marked abstract when someone tries to create an object from it. This catches missing methods early. Tests still need to check what each method returns.', example: 'A FakeTTS class that implements stream() but forgets list_voices() raises TypeError when you call FakeTTS(). Add both methods and Python can create the object.' },
        { name: 'Dependency inversion', explanation: 'The bot and each speech service agree on an interface owned by the bot.', theory: 'The bot names the actions it needs in TTSProvider. A service-specific class handles details such as voice identifiers and error messages. Changing a provider only affects the bot if the shared agreement changes.', example: 'Call provider.stream("Hi", voice) with a local fake in a test and an ElevenLabs provider in production. The bot uses the same call in both cases.' },
        { name: 'Template method', explanation: 'A shared method defines the overall recipe and lets child classes supply one step.', theory: 'synthesize() always combines the byte data in order, so we can write that part once. Each provider supplies stream(), since acquiring the next piece depends on the service.', example: 'If stream() yields chunks containing b"A" and b"B", synthesize() returns b"AB". Those bytes stand in for two pieces of sound in this example.' },
      ],
      walkthrough: ['A caller passes text and a Voice object to TTSProvider.synthesize. Voice carries an identifier, display name and language.', 'synthesize calls self.stream, which is supplied by the active provider. An AudioChunk carries bytes along with information such as the sampling rate.', 'The async loop reads each piece as it arrives, and b"".join combines the byte strings in order after the stream ends.'],
      highlights: [
        { file: 'voicebot/tts/base.py', symbol: 'TTSProvider.synthesize', explanation: 'A concrete method on an abstract class: written once, inherited by every provider.' },
        { file: 'voicebot/tts/errors.py', symbol: 'RateLimited', explanation: 'Carries retry_after so the retry logic in the next step can honour the vendor’s hint.' },
      ],
      verify: 'python -c "from voicebot.tts.base import TTSProvider; TTSProvider()" should raise TypeError (cannot instantiate abstract class).',
      exercise: { task: 'Write a tiny provider whose stream method yields a piece containing b"A" and then one containing b"B". Use it to test the shared synthesize method.', success: 'Calling synthesize on the new provider returns b"AB", even though the provider only implements stream and list_voices.', hints: ['Make stream an async def with two yield statements.', 'For this test, list_voices can return an empty list.'] },
    },
  });

  // VOI-6 fake (built early: unblocks the registry and tests)
  at(2, { type: 'ticket.started', ticketId: 'VOI-6', approach: 'Generate silence proportional to text length so timing-sensitive code still behaves realistically.' });
  touch(2, 'voicebot/tts/fake.py', 26, 0, `class FakeTTS(TTSProvider):
    """Deterministic, offline provider: ~60 ms of silence per character."""

    name = "fake"

    async def stream(self, text, voice):
        total = len(text) * 960 * 2  # 60 ms @ 16 kHz, 16-bit samples
        for start in range(0, total, 3200):  # 100 ms chunks, like a real vendor
            yield AudioChunk(data=bytes(min(3200, total - start)))

    async def list_voices(self):
        return [Voice(id="fake-1", name="Silence", language="en-US")]`, { created: true });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-6',
    completion: {
      summary: 'A zero-dependency provider for tests and offline development.',
      narrative: 'We built the fake before the real vendors on purpose: it is the first proof that the contract is implementable, and it unblocks everything downstream (registry, bot tests) without network access or API keys. It yields 100 ms chunks just like a real streaming vendor, so code that consumes the stream gets realistic behaviour.',
      concepts: [{ name: 'Test doubles', explanation: 'A test double stands in for something a program normally uses. A fake is a working, simplified stand-in.', theory: 'The fake follows the same input and output agreement as a real provider, so tests can exercise the bot’s timing and playback logic without using a network or paid keys. It cannot tell us whether a real service accepts our requests or produces usable speech.', example: 'Call FakeTTS.stream with the same text twice. Both calls produce the same lengths of silent audio, so a test can check the pieces without checking what a person said.' }],
      walkthrough: ['FakeTTS.stream estimates a sound duration from the number of characters in the text.', 'It turns that duration into a byte count and yields AudioChunk objects containing zero bytes as sample values, which represent silence.', 'Each piece is up to 3,200 bytes. If 640 bytes remain after the full pieces, the final AudioChunk contains 640 bytes.'],
      highlights: [{ file: 'voicebot/tts/fake.py', symbol: 'FakeTTS.stream', explanation: 'Chunking mirrors real vendors so consumers are tested against realistic streaming.' }],
      verify: 'pytest tests/tts -k fake',
      exercise: { task: 'Let the fake simulate a service outage on a chosen call, such as the third request.', success: 'With fail_on_call set to 3, the first two streams yield silence and the third raises ProviderUnavailable.', hints: ['Store a request counter on the object.', 'Read from the stream in your test to run its body.'] },
    },
  });

  // VOI-3 http client
  at(2, { type: 'ticket.started', ticketId: 'VOI-3', approach: 'httpx.AsyncClient wrapper with a retry loop; error mapping table from status code to TTSError subclass.' });
  touch(3, 'voicebot/tts/http.py', 64, 0, `RETRYABLE = {429, 500, 502, 503, 504}


async def request_with_retry(client, method, url, *, attempts=4, base_delay=0.25, **kw):
    for attempt in range(1, attempts + 1):
        resp = await client.request(method, url, **kw)
        if resp.status_code not in RETRYABLE or attempt == attempts:
            raise_for_status(resp)
            return resp
        retry_after = _retry_after(resp)
        delay = retry_after or base_delay * 2 ** (attempt - 1)
        await asyncio.sleep(delay * random.uniform(0.8, 1.2))  # jitter


def raise_for_status(resp):
    if resp.status_code in (401, 403):
        raise AuthError(f"{resp.request.url.host} rejected credentials")
    if resp.status_code == 429:
        raise RateLimited(_retry_after(resp))
    if resp.status_code >= 500:
        raise ProviderUnavailable(f"{resp.status_code} from {resp.request.url.host}")
    resp.raise_for_status()`, { created: true });
  at(1, { type: 'ticket.note', ticketId: 'VOI-3', kind: 'problem', text: 'The first version retried on every exception, including AuthError, so a bad key caused 4 slow failures. Fix: retry only on status codes known to be transient; auth errors fail immediately.' });
  touch(2, 'voicebot/tts/http.py', 6, 9, `RETRYABLE = {429, 500, 502, 503, 504}`);
  touch(2, 'tests/tts/test_http.py', 47, 0, `async def test_retries_503_then_succeeds(fake_transport):
    fake_transport.queue(503, 503, 200)
    resp = await request_with_retry(client(fake_transport), "POST", "/tts", base_delay=0)
    assert resp.status_code == 200
    assert fake_transport.calls == 3`, { created: true });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-3',
    completion: {
      summary: 'One HTTP helper owns timeouts, retries with backoff and jitter, and status → TTSError translation.',
      narrative: 'Both vendors speak HTTP, rate-limit us, and occasionally fall over. Rather than teach each adapter to cope, we wrote the coping once. request_with_retry retries only the failures that can succeed on a second try (429 and 5xx), waits exponentially longer each time, and adds jitter so many bot instances don’t retry in lockstep.\n\nThe bump in the road is worth remembering: retrying everything sounds safe, but a wrong API key would then fail four times slowly. Classifying errors as transient vs permanent is the real design work in any retry loop.',
      concepts: [
        { name: 'Exponential backoff with jitter', explanation: 'Wait longer after each failed attempt and vary each wait a little.', theory: 'Doubling the wait after each failure gives an overloaded service time to recover. A small random change, called jitter, spreads requests out so many callers do not try again at once. Only retry when the failure may clear and repeating the request is acceptable.', example: 'After three temporary failures the base waits are 0.25, 0.5 and 1 second. With 20 percent jitter, the first wait lands between 0.20 and 0.30 seconds.' },
        { name: 'Error translation', explanation: 'Turn outside error codes into error names that make sense inside this program.', theory: 'The part of the bot that decides what to do next can handle one set of errors. The network code interprets the response codes and decides when the request has failed for good.', example: 'A reply of 401 means the service rejected the request’s credentials. The helper raises AuthError immediately so the caller can report the credentials problem.' },
      ],
      walkthrough: ['request_with_retry gets response codes 503, 503 and 200 from the test client. A 503 means the service is temporarily unavailable.', '503 is in RETRYABLE. The helper calculates a wait and tries the same request again, up to its attempt limit.', '200 is outside the retry list. raise_for_status accepts the response and the helper returns it. The test checks that this took three calls.'],
      highlights: [
        { file: 'voicebot/tts/http.py', symbol: 'request_with_retry', explanation: 'Note how the last attempt falls through to raise_for_status, so the caller sees a typed error rather than a generic one.' },
        { file: 'tests/tts/test_http.py', explanation: 'A fake transport scripts the server’s responses, which tests retries without sleeping or networking.' },
      ],
      verify: 'pytest tests/tts/test_http.py',
      exercise: { task: 'Stop retrying if the proposed wait would use up a three-second time budget.', success: 'A failed response after 2.8 seconds with a proposed 0.5-second wait causes no new request.', hints: ['Read time.monotonic() at the start to measure elapsed time.', 'Compare elapsed time plus the proposed delay to the limit before sleeping.'] },
    },
  });

  // VOI-4 ElevenLabs, with discovered MP3 → PCM work
  at(2, { type: 'ticket.started', ticketId: 'VOI-4', approach: 'POST to the streaming endpoint and yield chunks from response.aiter_bytes(), mapping Voice.id to ElevenLabs voice ids.' });
  touch(3, 'voicebot/tts/elevenlabs.py', 52, 0, `class ElevenLabsTTS(TTSProvider):
    name = "elevenlabs"

    def __init__(self, api_key: Secret, client: httpx.AsyncClient | None = None):
        self._client = client or httpx.AsyncClient(base_url=BASE_URL, timeout=10)
        self._headers = {"xi-api-key": api_key}

    async def stream(self, text, voice):
        async with self._client.stream(
            "POST", f"/v1/text-to-speech/{voice.id}/stream",
            headers=self._headers, json={"text": text, "model_id": MODEL},
        ) as resp:
            raise_for_status(resp)
            async for mp3 in resp.aiter_bytes():
                for pcm in self._decoder.feed(mp3):
                    yield AudioChunk(data=pcm)`, { created: true });
  at(1, { type: 'ticket.note', ticketId: 'VOI-4', kind: 'problem', text: 'Playback was static noise: ElevenLabs streams MP3 but our AudioChunk promises 16 kHz PCM. Decoding is a separate responsibility, so it became its own ticket instead of being hidden inside this adapter.' });
  at(0.5, {
    type: 'ticket.created',
    ticket: {
      id: 'VOI-11', key: 'voi-11', planId: 'P1', title: 'Transcode MP3 stream to 16 kHz PCM', type: 'implementation', module: 'audio',
      description: 'Vendors return compressed audio; the bot plays raw PCM. An incremental decoder converts chunk by chunk without waiting for the whole file.',
      acceptance: ['Incremental feed(bytes) -> list[bytes] API', 'Output is 16 kHz mono s16le', 'Handles frames split across chunks'],
      dependsOn: ['VOI-2'], concepts: ['codecs', 'incremental decoding'], estimate: 'M',
      reason: 'ElevenLabs streams MP3, but AudioChunk promises 16 kHz PCM',
    },
  });
  at(0.3, { type: 'ticket.updated', ticketId: 'VOI-4', changes: { dependsOn: ['VOI-1', 'VOI-2', 'VOI-3', 'VOI-11', 'VOI-12'] } });
  at(1, { type: 'ticket.started', ticketId: 'VOI-11', approach: 'Wrap an ffmpeg subprocess fed through stdin; read PCM from stdout without blocking the event loop.' });
  touch(4, 'voicebot/audio/transcode.py', 71, 0, `class StreamingMp3Decoder:
    """Feed MP3 bytes as they arrive; get 16 kHz mono PCM back."""

    def __init__(self, sample_rate: int = 16_000):
        self._proc = subprocess.Popen(
            ["ffmpeg", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0",
             "-f", "s16le", "-ac", "1", "-ar", str(sample_rate), "pipe:1"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        )
        self._reader = NonBlockingReader(self._proc.stdout)

    def feed(self, mp3: bytes) -> list[bytes]:
        self._proc.stdin.write(mp3)
        self._proc.stdin.flush()
        return self._reader.drain()`, { created: true });
  at(1, { type: 'ticket.note', ticketId: 'VOI-11', kind: 'learning', text: 'MP3 frames don’t align with HTTP chunk boundaries. Letting a real decoder own the buffering is far more robust than trying to split frames ourselves.' });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-11',
    completion: {
      summary: 'An incremental MP3 → 16 kHz PCM decoder that works chunk by chunk.',
      narrative: 'This ticket did not exist in the original plan; we found it while wiring up ElevenLabs, when the bot played static. The audio was fine, but it was MP3 and the bot expected raw PCM. It would have been easy to bury a decoder inside the ElevenLabs adapter. Instead we gave codecs their own small module, because Azure or any future vendor may need the same conversion, and because “talk to a vendor” and “convert audio formats” change for different reasons.\n\nThe decoder is incremental: feed it bytes as they arrive and it returns whatever PCM is ready, so streaming latency is preserved end to end.',
      concepts: [
        { name: 'Codecs', explanation: 'A codec describes how to write or read sound in a particular form.', theory: 'Pulse-code modulation (PCM) represents sound as a sequence of measured levels called samples. MP3 compresses the sound to use fewer bytes. Feeding compressed bytes to a player that expects samples treats the wrong numbers as sound and can produce noise.', example: 'One second at 16,000 samples per second, using one channel and two bytes per sample, produces 32,000 bytes of PCM. The decoder takes MP3 bytes and produces samples in that form.' },
        { name: 'Incremental decoding', explanation: 'Decode the available pieces as they arrive and keep any unfinished piece for the next call.', theory: 'A unit of MP3 data can be split across two network deliveries. Keeping one decoder open lets it remember what it already received and continue when enough bytes arrive.', example: 'If the first delivery ends halfway through an MP3 frame, feed() may return no new samples yet. Sending the next bytes lets the decoder finish that frame and emit sound.' },
        { name: 'Single responsibility', explanation: 'Give a module one coherent job.', theory: 'The audio converter can change because playback needs a new sound format. The service adapter can change because the service expects a different request. Keeping the two jobs separate makes each change easier to test on its own.', example: 'A second service that returns MP3 can use the same converter without copying the code that talks to ElevenLabs.' },
      ],
      walkthrough: ['StreamingMp3Decoder starts FFmpeg, an audio conversion program, configured for one channel at 16,000 samples per second.', 'feed writes incoming MP3 bytes to the program’s input stream. The same conversion process handles every piece.', 'The reader takes any ready PCM bytes from the program’s output. If none are ready yet, the adapter can keep receiving data.'],
      highlights: [{ file: 'voicebot/audio/transcode.py', symbol: 'StreamingMp3Decoder.feed', explanation: 'Push-in/drain-out shape that keeps the pipeline streaming.' }],
      verify: 'pytest tests/audio -k decoder (uses a 2 s MP3 fixture and checks the PCM length ≈ 2 s × 16000 × 2 bytes)',
      exercise: { task: 'Add a finish() method that signals the end of the audio input and returns the remaining output samples.', success: 'A known two-second clip produces about 64,000 output bytes across feed() and finish(), and the converter process exits.', hints: ['Closing the input pipe tells FFmpeg the complete clip has arrived.', 'Keep reading the output until the converter closes the output pipe.'] },
    },
  });
  touch(2, 'voicebot/tts/elevenlabs.py', 6, 2, `            decoder = StreamingMp3Decoder()
            async for mp3 in resp.aiter_bytes():
                for pcm in decoder.feed(mp3):
                    yield AudioChunk(data=pcm)`);
  touch(2, 'tests/tts/test_elevenlabs.py', 38, 0, `async def test_streams_pcm_chunks(recorded):
    tts = ElevenLabsTTS(api_key=Secret("k"), client=recorded("elevenlabs_hello.yaml"))
    chunks = [c async for c in tts.stream("Hello", VOICE)]
    assert chunks and all(c.encoding == "pcm_s16le" for c in chunks)`, { created: true });
  at(1, {
    type: 'ticket.completed', ticketId: 'VOI-4',
    completion: {
      summary: 'The bot can speak through ElevenLabs, streaming PCM chunks as they arrive.',
      narrative: 'With the contract, the HTTP helper and the decoder in place, the adapter itself is mostly translation: our Voice becomes an ElevenLabs voice id, their streaming endpoint becomes an async iterator, their MP3 becomes our PCM. That thinness is the payoff of the earlier steps. All the hard, reusable parts already live elsewhere.\n\nNote the constructor accepts an optional client. In production it builds its own, but tests inject a client that replays recorded HTTP responses, so the suite runs offline and deterministically.',
      concepts: [
        { name: 'Adapter pattern', explanation: 'An adapter translates between the operations our program expects and the operations an outside service offers.', theory: 'Keeping the translation in one class lets the caller keep using the same shapes for input, sound and errors when services change. The adapter still needs tests to confirm its translation matches the service.', example: 'The bot calls stream("Hello", voice). The ElevenLabs adapter puts voice.id in the request address, sends the text, then turns the returned audio into AudioChunk objects.' },
        { name: 'Dependency injection', explanation: 'Give an object a tool it uses from the outside.', theory: 'Both a real and a test network client can provide the same request methods. Supplying a test client makes it possible to choose the response and repeat the same test without contacting the service.', example: 'Pass a recorded client response for “Hello” into the constructor. The test can check that every result has the expected PCM encoding even without an ElevenLabs key.' },
        { name: 'Async iterators', explanation: 'A way to ask for values one by one when the next value might take time to arrive.', theory: 'Python’s async for waits for one new value at a time. Other tasks can run while the value is pending, and the player can start as soon as a piece of playable sound is ready.', example: 'If playable audio arrives after 100, 200 and 300 milliseconds, the player can begin at 100 milliseconds without collecting the whole clip first.' },
      ],
      walkthrough: ['ElevenLabsTTS.stream takes text and the voice identifier. The identifier selects the service’s voice and the text becomes part of the request body.', 'The service sends MP3 bytes in pieces. The adapter passes each piece to StreamingMp3Decoder.feed to get any samples that are ready.', 'For each ready piece of PCM, stream yields an AudioChunk. The test confirms that some chunks arrive and all advertise the correct encoding.'],
      highlights: [
        { file: 'voicebot/tts/elevenlabs.py', symbol: 'ElevenLabsTTS.stream', explanation: 'Three translations in a dozen lines: voice id, transport stream, audio format.' },
        { file: 'tests/tts/test_elevenlabs.py', explanation: 'Recorded fixtures (VCR-style) make vendor tests fast and free.' },
      ],
      verify: 'pytest tests/tts/test_elevenlabs.py; then TTS_PROVIDER=elevenlabs python -m voicebot.say "hello"',
      exercise: { task: 'Implement list_voices() by translating a saved example response from /v1/voices into Voice objects.', success: 'A test using a saved response with two voices gets two Voice objects with the matching names and identifiers, without contacting the service.', hints: ['Use request_with_retry for the request.', 'Decide what language to record when the response leaves it out.'] },
    },
  });

  // Azure blocked
  at(2, { type: 'ticket.status', ticketId: 'VOI-5', status: 'blocked', reason: 'Needs an Azure Speech key and region from the user; skipped ahead to independent work.' });

  // VOI-7 registry in progress
  at(2, { type: 'ticket.started', ticketId: 'VOI-7', approach: 'A dict of name → factory; the factory receives TTSConfig so providers pull only what they need.' });
  touch(3, 'voicebot/tts/registry.py', 33, 0, `_FACTORIES: dict[str, Callable[[TTSConfig], TTSProvider]] = {
    "fake": lambda cfg: FakeTTS(),
    "elevenlabs": lambda cfg: ElevenLabsTTS(api_key=cfg.elevenlabs_api_key),
}


def get_provider(cfg: TTSConfig) -> TTSProvider:
    try:
        factory = _FACTORIES[cfg.provider]
    except KeyError:
        valid = ", ".join(sorted(_FACTORIES))
        raise ConfigError(f"unknown TTS_PROVIDER {cfg.provider!r}; expected one of: {valid}") from None
    return factory(cfg)`, { created: true });
  at(1, { type: 'ticket.note', ticketId: 'VOI-7', kind: 'decision', text: 'Factories are lambdas taking the whole config rather than provider classes registered with decorators: explicit, greppable, and no import-time side effects.', alternatives: ['@register("name") class decorator', 'entry-point plugins'] });
  return steps;
}

export async function seedDemo(root, { live = false, speed = 1, onReady = async () => {} } = {}) {
  const store = new Store(root);
  if (store.exists()) {
    const first = store.readEvents()[0];
    if (!first?.demo) throw new Error(`${root} has a real devstory log; refusing to overwrite it with the demo`);
    fs.rmSync(store.file, { force: true });
    fs.rmSync(`${store.dir}/STORY.md`, { force: true });
  }
  fs.mkdirSync(store.dir, { recursive: true });
  const steps = script();

  if (!live) {
    const totalMin = steps.reduce((n, x) => n + x.gap, 0);
    let t = Date.now() - (totalMin + 5) * 60_000;
    const events = [{ ...store.initEvent('voicebot'), demo: true, ts: new Date(t).toISOString() }];
    for (const [i, { gap, ev }] of steps.entries()) {
      t += gap * 60_000 + ((i * 7919) % 23) * 1000; // deterministic jitter
      events.push({ ...ev, ts: new Date(t).toISOString() });
    }
    store.append(...events);
    store.writeStory();
    await onReady(store);
    return store;
  }

  store.append({ ...store.initEvent('voicebot'), demo: true });
  await onReady(store);
  await sleep(1500);
  for (const { gap, ev } of steps) {
    await sleep(Math.min(2500, 150 + gap * 450) / speed);
    store.append(ev);
  }
  store.writeStory();
  return store;
}
