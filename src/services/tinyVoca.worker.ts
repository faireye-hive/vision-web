/// <reference lib="webworker" />
import type { SpeechLanguage } from '../utils/postSpeech';

type SpeechTokens = { ids: readonly number[]; stress: readonly number[] };
type SpeechTokenizer = (text: string) => SpeechTokens | null;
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

export type VocaRequest =
  | { type: 'load'; language: SpeechLanguage }
  | { type: 'speak'; text: string };
export type VocaResponse =
  | { type: 'ready' }
  | { type: 'audio'; samples: Float32Array<ArrayBuffer> }
  | { type: 'error' };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const runtime = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const pythonRuntime = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
const englishModel = 'https://huggingface.co/oddadmix/tiny-voca-english/resolve/fdc1245c29917d7fc71192ebf7103370ca2a3195/onnx/model.onnx';
const portugueseModel = 'https://huggingface.co/brenorb/tiny-broca/resolve/3c221bd859f8307535f7ef3c923c76d10d35c5ba/onnx/model.onnx';
const portugueseModelHash = '78d2652121cd8b815f78d22e775a13e677cbfe5c9a2484fef7c37ea8cd3e108a';
const englishDictionary = 'https://huggingface.co/n4ze3m/tiny-voca/resolve/main/gguf/tiny-voca-js.gguf';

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

async function loadEnglish(): Promise<SpeechTokenizer> {
  const [dizione, dictionary] = await Promise.all([
    import('../vendor/tts/dizione-en.mjs'),
    download(englishDictionary),
  ]);
  const phonemizer = await dizione.fromGGUF(dizione.readGGUF(dictionary));
  return text => {
    try { return phonemizer.phonemize(text); }
    catch (error) {
      if (error instanceof Error && error.message === 'the text has nothing to pronounce') return null;
      throw error;
    }
  };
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

async function loadVoice(language: SpeechLanguage) {
  const path = `${runtime}ort.wasm.min.mjs`;
  const portuguese = language === 'pt-BR';
  const [ort, model, tokenize] = await Promise.all([
    import(/* @vite-ignore */ path) as Promise<Ort>,
    download(portuguese ? portugueseModel : englishModel, portuguese ? portugueseModelHash : undefined),
    portuguese ? loadPortuguese() : loadEnglish(),
  ]);
  ort.env.wasm.wasmPaths = runtime;
  ort.env.wasm.numThreads = 1;
  return { ort, tokenize, session: await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }) };
}

function* tokenizeChunks(text: string, tokenize: SpeechTokenizer): Generator<SpeechTokens> {
  const tokens = tokenize(/[.!?…]["')\]]*$/u.test(text) ? text : `${text}.`);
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

async function synthesize(text: string, voice: Awaited<ReturnType<typeof loadVoice>>) {
  const { ort, tokenize, session } = voice;
  const clips: Float32Array[] = [];
  for (const tokens of tokenizeChunks(text, tokenize)) {
    const ints = (values: readonly number[], dimensions: number[]) =>
      new ort.Tensor('int64', BigInt64Array.from(values, value => BigInt(value)), dimensions);
    const scalar = (value: number) => new ort.Tensor('float32', Float32Array.of(value), [1]);
    const shape = [1, tokens.ids.length];
    const output = await session.run({
      tokens: ints(tokens.ids, shape),
      stress: ints(tokens.stress, shape),
      voice: ints([0], [1]),
      speed: scalar(1),
      pitch_shift: scalar(0),
      pitch_range: scalar(1),
    });
    const clip = Float32Array.from(output.audio.data);
    for (const tensor of Object.values(output)) tensor.dispose();
    clips.push(clip);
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

let voice: Promise<Awaited<ReturnType<typeof loadVoice>>> | undefined;
scope.onmessage = async ({ data }: MessageEvent<VocaRequest>) => {
  try {
    if (data.type === 'load') {
      voice = loadVoice(data.language);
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
