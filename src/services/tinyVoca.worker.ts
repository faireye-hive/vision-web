/// <reference lib="webworker" />
import { POST_VOICES, type SpeechVoice } from '../utils/postSpeech';

type SpeechTokens = { ids: readonly number[]; stress?: readonly number[] };
type SpeechTokenizer = (text: string) => SpeechTokens | null;
type Voice = {
  tokenize: SpeechTokenizer;
  synthesize(tokens: SpeechTokens): Promise<Float32Array>;
};
type Tensor = { data: Float32Array; dispose(): void };
type Session = { run(inputs: Record<string, Tensor>): Promise<Record<string, Tensor>> };
type Ort = {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  InferenceSession: { create(model: ArrayBuffer, options: { executionProviders: string[] }): Promise<Session> };
  Tensor: new (type: 'int64' | 'float32', data: BigInt64Array | Float32Array, dimensions: number[]) => Tensor;
};
type Pyodide = {
  loadPyodide(options: { indexURL: string }): Promise<{
    runPython(source: string): unknown;
    globals: { get(name: string): (text: string) => string };
  }>;
};
type Spellophone = {
  createEspeak(options: { dataUrl: string; languages: string[] }): Promise<{
    loadVoice(locale: string): Promise<void>;
    phonemes(text: string, options: { separator: string; tie: boolean }): string;
  }>;
};
type ParadeeConfig = { voices: string[]; vocab: Record<string, number> };

export type VocaRequest =
  | { type: 'load'; voice: SpeechVoice }
  | { type: 'speak'; text: string };
export type VocaResponse =
  | { type: 'ready' }
  | { type: 'audio'; samples: Float32Array<ArrayBuffer> }
  | { type: 'error' };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const runtime = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const pythonRuntime = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
const paradee = 'https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3/resolve/b569f5efb789af5ba643a44af348427242ceb784/';
const spellophone = 'https://cdn.jsdelivr.net/npm/@spelling-creator/spellophone@0.2.1/';
const portugueseModel = 'https://huggingface.co/brenorb/tiny-broca/resolve/3c221bd859f8307535f7ef3c923c76d10d35c5ba/onnx/model.onnx';
const portugueseModelHash = '78d2652121cd8b815f78d22e775a13e677cbfe5c9a2484fef7c37ea8cd3e108a';

async function download(url: string, sha256?: string): Promise<ArrayBuffer> {
  const cache = await scope.caches?.open('nebulosa-tiny-voca-v1').catch(() => undefined);
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) return hit.arrayBuffer();
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`Could not fetch voice asset (${response.status})`);
  const bytes = await response.arrayBuffer();
  if (sha256) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const actual = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== sha256) throw new Error('Unexpected voice model hash');
  }
  await cache?.put(url, new Response(bytes)).catch(() => undefined);
  return bytes;
}

async function loadPortuguese(): Promise<SpeechTokenizer> {
  const path = `${pythonRuntime}pyodide.mjs`;
  const [{ loadPyodide }, { default: source }] = await Promise.all([
    import(/* @vite-ignore */ path) as Promise<Pyodide>,
    import('../vendor/tts/tiny-broca-text.py?raw'),
  ]);
  const python = await loadPyodide({ indexURL: pythonRuntime });
  python.runPython(source);
  python.runPython(`
def speech_tokens_json(text):
    try:
        letters = phonemize(text)
    except ValueError as error:
        if str(error) in ("empty text", "nothing to read"):
            return "null"
        raise
    return json.dumps({"ids": letters.ids, "stress": letters.stress})
`);
  const tokenize = python.globals.get('speech_tokens_json');
  return text => JSON.parse(tokenize(text)) as SpeechTokens | null;
}

function intTensor(ort: Ort, values: readonly number[], shape: number[]) {
  return new ort.Tensor('int64', BigInt64Array.from(values, value => BigInt(value)), shape);
}

function scalar(ort: Ort, value: number) {
  return new ort.Tensor('float32', Float32Array.of(value), [1]);
}

async function runWaveform(session: Session, inputs: Record<string, Tensor>, outputName: string) {
  let output: Record<string, Tensor> | undefined;
  try {
    output = await session.run(inputs);
    return Float32Array.from(output[outputName].data);
  } finally {
    for (const tensor of Object.values(inputs)) tensor.dispose();
    for (const tensor of Object.values(output ?? {})) tensor.dispose();
  }
}

async function loadBroca(ort: Ort): Promise<Voice> {
  const [model, tokenize] = await Promise.all([
    download(portugueseModel, portugueseModelHash),
    loadPortuguese(),
  ]);
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  return {
    tokenize,
    synthesize({ ids, stress }) {
      if (!stress) throw new Error('Tiny Broca requires stress values');
      const shape = [1, ids.length];
      return runWaveform(session, {
        tokens: intTensor(ort, ids, shape),
        stress: intTensor(ort, stress, shape),
        voice: intTensor(ort, [0], [1]),
        speed: scalar(ort, 1),
        pitch_shift: scalar(ort, 0),
        pitch_range: scalar(ort, 1),
      }, 'audio');
    },
  };
}

const tiedPhonemes = new Map(Object.entries({
  'a^ɪ': 'I', 'a^ʊ': 'W', 'd^z': 'ʣ', 'd^ʒ': 'ʤ', 'e^ɪ': 'A', 'o^ʊ': 'O',
  'ə^ʊ': 'Q', 's^s': 'S', 't^s': 'ʦ', 't^ʃ': 'ʧ', 'ɔ^ɪ': 'Y',
}));

async function loadParadeeTokenizer(locale: string, vocab: ParadeeConfig['vocab']): Promise<SpeechTokenizer> {
  const path = `${spellophone}dist/browser.js`;
  const [{ createEspeak }, { toMisaki }] = await Promise.all([
    import(/* @vite-ignore */ path) as Promise<Spellophone>,
    import('../vendor/tts/paradee-misaki.mjs'),
  ]);
  const espeak = await createEspeak({
    dataUrl: `${spellophone}espeak-ng-data/`,
    languages: [locale.split('-')[0]],
  });
  await espeak.loadVoice(locale);
  return text => {
    // eSpeak transcribes speech without punctuation. Keep the pauses for Paradee.
    const sections = text.split(/([;:!?—…“”()"।॥]+|(?<!\d)[.,]|[.,](?!\d))/u);
    const ids = [0];
    let spoken = false;
    for (const [index, section] of sections.entries()) {
      if (index % 2) {
        for (const mark of section.replace(/[।॥]/gu, '.')) {
          if (vocab[mark] !== undefined) ids.push(vocab[mark]);
        }
        continue;
      }
      const phrase = section.trim();
      if (!/[\p{L}\p{N}]/u.test(phrase)) continue;
      const ipa = espeak.phonemes(phrase, { separator: '^', tie: true })
        .replace(/\([a-z]{2,3}(?:-[a-z0-9]+)*\)/gi, '').replace(/\s+/gu, ' ').trim();
      const phonemes = locale.startsWith('en-')
        ? toMisaki(ipa.replaceAll('^', ''), locale === 'en-GB')
        : ipa.replace(/[^\s]\^[^\s]/gu, pair => tiedPhonemes.get(pair) ?? pair).replace(/[\^-]/gu, '');
      if (!phonemes) continue;
      const spaced = section.replace(phrase, () => phonemes);
      for (const phone of spaced) {
        if (vocab[phone] !== undefined) ids.push(vocab[phone]);
      }
      spoken = true;
    }
    return spoken ? { ids: [...ids, 0] } : null;
  };
}

async function loadParadee(ort: Ort, voice: Exclude<SpeechVoice, 'F1'>): Promise<Voice> {
  const [model, configBytes] = await Promise.all([
    download(`${paradee}onnx/paradee_int8.onnx`),
    download(`${paradee}config.json`),
  ]);
  const { voices, vocab } = JSON.parse(new TextDecoder().decode(configBytes)) as ParadeeConfig;
  const index = voices.indexOf(voice);
  if (index < 0) throw new Error('Voice missing from Paradee configuration');
  const [session, tokenize] = await Promise.all([
    ort.InferenceSession.create(model, { executionProviders: ['wasm'] }),
    loadParadeeTokenizer(POST_VOICES[voice].locale, vocab),
  ]);
  return {
    tokenize,
    synthesize: ({ ids }) => runWaveform(session, {
      input_ids: intTensor(ort, ids, [1, ids.length]),
      voice: intTensor(ort, [index], [1]),
      speed: scalar(ort, 1),
    }, 'waveform'),
  };
}

async function loadVoice(voice: SpeechVoice): Promise<Voice> {
  const path = `${runtime}ort.wasm.min.mjs`;
  const ort = await import(/* @vite-ignore */ path) as Ort;
  ort.env.wasm.wasmPaths = runtime;
  ort.env.wasm.numThreads = 1;
  return voice === 'F1' ? loadBroca(ort) : loadParadee(ort, voice);
}

function* tokenizeChunks(text: string, tokenize: SpeechTokenizer): Generator<SpeechTokens> {
  const tokens = tokenize(/[.!?…।॥]["')\]]*$/u.test(text) ? text : `${text}.`);
  if (!tokens) return;
  if (tokens.ids.length <= 480) {
    yield tokens;
    return;
  }

  const characters = Array.from(text);
  const middle = Math.floor(characters.length / 2);
  if (!middle) throw new Error('Too many speech tokens for one character');
  const left = characters.slice(0, middle).join('');
  const boundary = left.lastIndexOf(' ');
  const start = boundary > 0 ? left.slice(0, boundary) : left;
  yield* tokenizeChunks(start.trim(), tokenize);
  yield* tokenizeChunks(text.slice(start.length).trim(), tokenize);
}

async function synthesize(text: string, voice: Voice) {
  const clips: Float32Array[] = [];
  for (const tokens of tokenizeChunks(text, voice.tokenize)) {
    clips.push(await voice.synthesize(tokens));
  }
  const samples = new Float32Array(clips.reduce((total, clip) => total + clip.length, 0));
  let offset = 0;
  let peak = 0;
  for (const clip of clips) {
    samples.set(clip, offset);
    offset += clip.length;
    for (const sample of clip) peak = Math.max(peak, Math.abs(sample));
  }
  if (peak > 0.95) {
    for (let i = 0; i < samples.length; i++) samples[i] *= 0.95 / peak;
  }
  return samples;
}

let voice: Promise<Voice> | undefined;
scope.onmessage = async ({ data }: MessageEvent<VocaRequest>) => {
  try {
    if (data.type === 'load') {
      voice = loadVoice(data.voice);
      await voice;
      scope.postMessage({ type: 'ready' } satisfies VocaResponse);
    } else if (voice) {
      const samples = await synthesize(data.text, await voice);
      scope.postMessage({ type: 'audio', samples } satisfies VocaResponse, [samples.buffer]);
    }
  } catch (error) {
    console.error('Post speech worker failed', error);
    scope.postMessage({ type: 'error' } satisfies VocaResponse);
  }
};
