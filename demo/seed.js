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
    type: 'plan.created',
    plan: {
      id: 'P1',
      goal: 'Build a TTS adapter layer for the voicebot with ElevenLabs and Azure providers',
      summary:
        'Callers depend on one TTSProvider contract that streams audio chunks. Each vendor is an adapter behind it, sharing an HTTP client with retries and typed errors. A registry picks the provider from config, and one contract test suite keeps every adapter honest.',
      architecture: {
        style: 'Ports & adapters: bot → TTSProvider contract ← vendor adapters, selected by a registry',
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
      ['Retries 429/5xx with exponential backoff + jitter', 'Translates status codes to TTSError subclasses', 'Unit tested with a fake transport'], ['VOI-2'], ['exponential backoff', 'error translation']),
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
  ];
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
      narrative: 'Before any audio can be produced, every adapter needs credentials, so configuration is the first brick. We read the environment once into a frozen dataclass: the rest of the code receives a typed TTSConfig instead of poking at os.environ, which makes it trivial to test (pass a dict) and impossible to mutate by accident.\n\nTwo details matter in production. Validation is provider-aware, so a developer using the fake provider needs no secrets at all. And secrets are wrapped in a tiny str subclass whose repr is masked, so a stray log line or traceback can’t leak an API key.',
      concepts: [
        { name: 'Fail-fast configuration', explanation: 'Validate settings at startup so misconfiguration crashes immediately with a clear message, instead of surfacing later as a confusing runtime error mid-call.' },
        { name: 'Secrets handling', explanation: 'Treat keys as values that must never be printed: masking repr() protects logs, tracebacks and debug output.' },
      ],
      highlights: [
        { file: 'voicebot/config.py', symbol: 'TTSConfig.from_env', explanation: 'Takes env as a parameter (defaulting to os.environ). That one choice makes the function testable without touching real environment variables.' },
        { file: 'voicebot/config.py', symbol: 'Secret.__repr__', explanation: 'A three-line guard against the most common way keys leak.' },
      ],
      verify: 'pytest tests/test_config.py',
      exercise: { task: 'Add a TTS_TIMEOUT_SECONDS setting that defaults to 10 and rejects non-positive numbers with a ConfigError.', hints: ['Parse it in from_env, not where it is used.', 'float("abc") raises ValueError: translate it.', 'Write the failing test first.'] },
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
      narrative: 'This is the most important file in the feature, and it contains almost no logic. We designed it from the bot’s point of view: the bot needs audio as early as possible, so the core operation is stream(), an async iterator of AudioChunks. A buffered synthesize() is still handy for things like voicemail, so we implemented it once in the base class on top of stream(); no provider will ever need to write it.\n\nThe errors file is the other half of the contract. Callers will catch TTSError and its subclasses, never a requests or azure exception, which is what lets us swap vendors without touching the bot. Notice what is not here: no HTTP, no vendor names, no config. Dependencies point inward to this file, never out of it.',
      concepts: [
        { name: 'Abstract base class', explanation: 'A class that declares methods subclasses must implement; Python refuses to instantiate a provider that forgot one, so mistakes surface immediately.' },
        { name: 'Dependency inversion', explanation: 'High-level code (the bot) and low-level code (vendor adapters) both depend on this abstraction, instead of the bot depending on vendors.' },
        { name: 'Template method', explanation: 'synthesize() is a fixed algorithm in the base class built on a step (stream) that subclasses provide.' },
      ],
      highlights: [
        { file: 'voicebot/tts/base.py', symbol: 'TTSProvider.synthesize', explanation: 'A concrete method on an abstract class: written once, inherited by every provider.' },
        { file: 'voicebot/tts/errors.py', symbol: 'RateLimited', explanation: 'Carries retry_after so the retry logic in the next step can honour the vendor’s hint.' },
      ],
      verify: 'python -c "from voicebot.tts.base import TTSProvider; TTSProvider()" should raise TypeError (cannot instantiate abstract class).',
      exercise: { task: 'Add a `supports_ssml: bool` capability flag to the contract with a safe default, and explain in a comment why a flag beats an abstract method here.', hints: ['Not every vendor supports SSML: what should the default be?', 'Class attributes can act as capability flags.'] },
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
      concepts: [{ name: 'Test doubles', explanation: 'A fake is a working, simplified implementation (unlike a mock, which only records calls), so tests exercise real behaviour quickly and deterministically.' }],
      highlights: [{ file: 'voicebot/tts/fake.py', symbol: 'FakeTTS.stream', explanation: 'Chunking mirrors real vendors so consumers are tested against realistic streaming.' }],
      verify: 'pytest tests/tts -k fake',
      exercise: { task: 'Make FakeTTS optionally fail on the Nth call with ProviderUnavailable, so you can test the bot’s fallback path.', hints: ['Constructor argument fail_on_call: int | None.', 'Count calls on the instance.'] },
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
        { name: 'Exponential backoff with jitter', explanation: 'Wait 0.25s, 0.5s, 1s… between retries, randomized ±20%, so a struggling service gets breathing room and clients don’t synchronize.' },
        { name: 'Error translation', explanation: 'Converting vendor/HTTP failures into our own TTSError types at the boundary keeps vendor details out of the rest of the code.' },
      ],
      highlights: [
        { file: 'voicebot/tts/http.py', symbol: 'request_with_retry', explanation: 'Note how the last attempt falls through to raise_for_status, so the caller sees a typed error rather than a generic one.' },
        { file: 'tests/tts/test_http.py', explanation: 'A fake transport scripts the server’s responses, which tests retries without sleeping or networking.' },
      ],
      verify: 'pytest tests/tts/test_http.py',
      exercise: { task: 'Add a total time budget (e.g. 3 s) after which retries stop even if attempts remain.', hints: ['Record time.monotonic() at the start.', 'Check the budget before sleeping, not after.'] },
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
  at(0.3, { type: 'ticket.updated', ticketId: 'VOI-4', changes: { dependsOn: ['VOI-1', 'VOI-2', 'VOI-3', 'VOI-11'] } });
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
        { name: 'Codecs', explanation: 'MP3 is compressed; PCM is raw samples. Converting between them needs a decoder that understands MP3 frames.' },
        { name: 'Single responsibility', explanation: 'Decoding changes for audio reasons and vendor adapters change for API reasons, so they live in different modules.' },
      ],
      highlights: [{ file: 'voicebot/audio/transcode.py', symbol: 'StreamingMp3Decoder.feed', explanation: 'Push-in/drain-out shape that keeps the pipeline streaming.' }],
      verify: 'pytest tests/audio -k decoder (uses a 2 s MP3 fixture and checks the PCM length ≈ 2 s × 16000 × 2 bytes)',
      exercise: { task: 'Add a close() method that flushes the remaining PCM and terminates ffmpeg, and use it in a context manager.', hints: ['Closing stdin tells ffmpeg the input is done.', 'Implement __enter__/__exit__ or contextlib.contextmanager.'] },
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
        { name: 'Adapter pattern', explanation: 'A class that converts one interface (the ElevenLabs API) into the one callers expect (TTSProvider).' },
        { name: 'Dependency injection', explanation: 'Passing the HTTP client in, rather than creating it inside, lets tests substitute a recorded one.' },
      ],
      highlights: [
        { file: 'voicebot/tts/elevenlabs.py', symbol: 'ElevenLabsTTS.stream', explanation: 'Three translations in a dozen lines: voice id, transport stream, audio format.' },
        { file: 'tests/tts/test_elevenlabs.py', explanation: 'Recorded fixtures (VCR-style) make vendor tests fast and free.' },
      ],
      verify: 'pytest tests/tts/test_elevenlabs.py; then TTS_PROVIDER=elevenlabs python -m voicebot.say "hello"',
      exercise: { task: 'Implement list_voices() for ElevenLabs by mapping their /v1/voices response into Voice objects, with a recorded fixture test.', hints: ['Reuse request_with_retry.', 'Their language code may be missing: decide a fallback and test it.'] },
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
