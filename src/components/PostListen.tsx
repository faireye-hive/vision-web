import { useEffect, useRef, useState } from 'react';
import { Headphones, Loader2, Pause, Play, Square } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { VocaRequest, VocaResponse } from '../services/tinyVoca.worker';
import { speechText, splitSpeech, type SpeechLanguage } from '../utils/postSpeech';

type Playback = { worker: Worker; audio: AudioContext; cancel: AbortController };
type Phase = 'idle' | 'loading' | 'playing' | 'paused';

function dispose(playback: Playback | null) {
  if (!playback) return;
  playback.cancel.abort();
  playback.worker.terminate();
  void playback.audio.close().catch(() => undefined);
}

function requestVoice({ worker, cancel }: Playback, request: VocaRequest): Promise<VocaResponse> {
  return new Promise((resolve, reject) => {
    cancel.signal.throwIfAborted();
    const cleanup = () => {
      cancel.signal.removeEventListener('abort', abort);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('message', receive);
    };
    const abort = () => { cleanup(); reject(cancel.signal.reason); };
    const fail = () => { cleanup(); reject(new Error('Voice worker failed')); };
    const receive = ({ data }: MessageEvent<VocaResponse>) => {
      if (data.type === 'error') return fail();
      cleanup();
      resolve(data);
    };
    cancel.signal.addEventListener('abort', abort, { once: true });
    worker.addEventListener('error', fail);
    worker.addEventListener('message', receive);
    worker.postMessage(request);
  });
}

function playClip({ audio, cancel }: Playback, samples: Float32Array<ArrayBuffer>): Promise<void> {
  if (!samples.length) return Promise.resolve();
  return new Promise((resolve, reject) => {
    cancel.signal.throwIfAborted();
    const buffer = audio.createBuffer(1, samples.length, 24_000);
    buffer.copyToChannel(samples, 0);
    const source = audio.createBufferSource();
    const cleanup = () => {
      cancel.signal.removeEventListener('abort', abort);
      source.onended = null;
      source.disconnect();
    };
    const abort = () => {
      cleanup();
      source.stop();
      reject(cancel.signal.reason);
    };
    source.buffer = buffer;
    source.connect(audio.destination);
    source.onended = () => { cleanup(); resolve(); };
    cancel.signal.addEventListener('abort', abort, { once: true });
    source.start(audio.currentTime + 0.05);
  });
}

export function PostListen({ title, html, suggestedLanguage }: {
  title: string;
  html: string;
  suggestedLanguage: SpeechLanguage | '';
}) {
  const { locale } = useI18n();
  const pt = locale === 'pt';
  const [language, setLanguage] = useState(suggestedLanguage);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<'failed' | 'empty' | null>(null);
  const active = useRef<Playback | null>(null);
  useEffect(() => () => dispose(active.current), []);

  const stop = () => {
    dispose(active.current);
    active.current = null;
    setPhase('idle');
  };

  const listen = async () => {
    if (!language || phase === 'loading') return;
    const previous = active.current;
    if (previous) {
      const pause = phase === 'playing';
      try {
        await (pause ? previous.audio.suspend() : previous.audio.resume());
        if (active.current === previous) setPhase(pause ? 'paused' : 'playing');
      } catch {
        if (active.current === previous) {
          stop();
          setError('failed');
        }
      }
      return;
    }

    setError(null);
    let audio: AudioContext | undefined;
    let playback: Playback | undefined;
    try {
      const chunks = splitSpeech(speechText(title, html), language);
      if (!chunks.length) {
        setError('empty');
        return;
      }

      audio = new AudioContext();
      const worker = new Worker(new URL('../services/tinyVoca.worker.ts', import.meta.url), { type: 'module' });
      playback = { worker, audio, cancel: new AbortController() };
      active.current = playback;
      setPhase('loading');
      await audio.resume();
      const current = playback;
      await requestVoice(current, { type: 'load', language });

      const render = (text: string) => requestVoice(current, { type: 'speak', text }).then(result => {
        if (result.type !== 'audio') throw new Error('Expected audio from voice worker');
        return result.samples;
      });
      let samples = await render(chunks[0]);
      setPhase('playing');
      let heardAudio = false;
      for (let index = 0; index < chunks.length; index++) {
        heardAudio ||= Boolean(samples.length);
        // Prepare one sentence ahead while keeping long articles out of the audio buffer.
        [, samples] = await Promise.all([
          playClip(current, samples),
          chunks[index + 1] ? render(chunks[index + 1]) : samples,
        ]);
      }
      if (!heardAudio) setError('empty');
    } catch {
      if (!playback?.cancel.signal.aborted) setError('failed');
      if (!playback) void audio?.close().catch(() => undefined);
    } finally {
      if (playback && active.current === playback) stop();
    }
  };

  const buttonLabel = phase === 'loading' ? pt ? 'Carregando voz…' : 'Loading voice…'
    : phase === 'playing' ? pt ? 'Pausar' : 'Pause'
    : phase === 'paused' ? pt ? 'Continuar' : 'Resume'
    : pt ? 'Ouvir' : 'Listen';
  const Icon = phase === 'loading' ? Loader2 : phase === 'playing' ? Pause : phase === 'paused' ? Play : Headphones;
  const control = 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-8';

  if (typeof AudioContext === 'undefined' || typeof Worker === 'undefined') return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={control}
        onClick={() => void listen()}
        disabled={!language || phase === 'loading'}
        title={pt ? 'Leitura no dispositivo' : 'On-device reading'}
      >
        <Icon aria-hidden="true" className={`size-4 ${phase === 'loading' ? 'motion-safe:animate-spin' : ''}`} />
        <span aria-live="polite">{buttonLabel}</span>
      </button>
      {phase !== 'idle' && (
        <button type="button" onClick={stop} className={control} aria-label={pt ? 'Parar leitura' : 'Stop reading'}>
          <Square aria-hidden="true" className="size-3.5" />
        </button>
      )}
      <select
        className={`${control} bg-white dark:bg-slate-900`}
        aria-label={pt ? 'Idioma da leitura' : 'Reading language'}
        value={language}
        onChange={event => {
          stop();
          setError(null);
          setLanguage(event.target.value as SpeechLanguage);
        }}
      >
        {!language && <option value="" disabled>{pt ? 'Escolha o idioma' : 'Choose language'}</option>}
        <option value="en">English</option>
        <option value="pt-BR">Português (BR)</option>
      </select>
      {phase !== 'idle' && (
        <a
          className="text-[11px] text-slate-500 hover:underline dark:text-slate-400"
          href={language === 'pt-BR' ? 'https://huggingface.co/brenorb/tiny-broca' : 'https://huggingface.co/oddadmix/tiny-voca-english'}
          target="_blank"
          rel="noreferrer"
        >
          {language === 'pt-BR' ? 'Tiny Broca · brenorb' : 'tiny-voca-english · oddadmix'}
        </a>
      )}
      {error && (
        <p role="status" className="basis-full text-xs text-slate-600 dark:text-slate-300">
          {error === 'empty'
            ? (pt ? 'Não há texto para ler neste post.' : 'There is no readable text in this post.')
            : (pt ? 'Não foi possível carregar ou reproduzir a voz. Tente novamente.' : 'Could not load or play the voice. Try again.')}
        </p>
      )}
    </div>
  );
}
