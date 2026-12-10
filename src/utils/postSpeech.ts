export const POST_VOICES = {
  af_heart: { locale: 'en-US', label: 'English (US) · af_heart' },
  bf_isabella: { locale: 'en-GB', label: 'English (UK) · bf_isabella' },
  am_puck: { locale: 'en-US', label: 'English (US) · am_puck' },
  bm_fable: { locale: 'en-GB', label: 'English (UK) · bm_fable' },
  F1: { locale: 'pt-BR', label: 'Português (BR) · F1' },
  em_alex: { locale: 'es', label: 'Español · em_alex' },
  ff_siwis: { locale: 'fr-FR', label: 'Français · ff_siwis' },
  hf_alpha: { locale: 'hi', label: 'हिन्दी · hf_alpha' },
  hm_omega: { locale: 'hi', label: 'हिन्दी · hm_omega' },
} as const;

export type SpeechVoice = keyof typeof POST_VOICES;

export function suggestSpeechVoice(metadata: unknown, translation: string | null): SpeechVoice | '' {
  let fields = metadata;
  if (typeof fields === 'string') {
    try { fields = JSON.parse(fields); } catch { fields = null; }
  }
  const { language, lang, tags } = (fields ?? {}) as Record<string, unknown>;
  const code = translation ?? (typeof language === 'string' ? language : typeof lang === 'string' ? lang : '');
  const normalized = code.trim().toLowerCase().replaceAll('_', '-');
  if (normalized === 'en-gb') return 'bf_isabella';
  if (/^en(?:-|$)/.test(normalized)) return 'af_heart';
  if (normalized === 'pt' || normalized === 'pt-br') return 'F1';
  if (/^es(?:-|$)/.test(normalized)) return 'em_alex';
  if (/^fr(?:-|$)/.test(normalized)) return 'ff_siwis';
  if (/^hi(?:-|$)/.test(normalized)) return 'hf_alpha';
  if (normalized) return '';
  if (Array.isArray(tags) && tags.some(tag => /^(?:pt(?:-?br)?|portugu[eê]s|portuguese|brasil)$/i.test(String(tag)))) {
    return 'F1';
  }
  return 'af_heart';
}

export function speechText(title: string, html: string): string {
  // The template is inert. Only its text is read and sent to the local worker.
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll(
    'script, style, pre, iframe, audio, video, svg, button, [hidden], [aria-hidden="true"], .nebulosa-lazy-video-facade',
  ).forEach(node => node.remove());
  template.content.querySelectorAll('br, p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote')
    .forEach(node => node.after('\n'));
  return [title, template.content.textContent ?? ''].join('\n')
    .replace(/\b(?:https?:\/\/|www\.)[^\s<>]+/gi, '')
    .trim();
}

export function splitSpeech(text: string, language: string): string[] {
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(language, { granularity: 'sentence' })
    : null;
  const chunks: string[] = [];
  for (const paragraph of text.split(/\r?\n+/)) {
    const sentences = segmenter
      ? Array.from(segmenter.segment(paragraph), part => part.segment)
      : paragraph.split(/(?<=[.!?…।॥])\s+/u);
    for (const sentence of sentences) {
      let chunk = '';
      for (const word of sentence.trim().split(/\s+/)) {
        if (chunk && chunk.length + word.length + 1 > 200) {
          chunks.push(chunk);
          chunk = '';
        }
        chunk = chunk ? `${chunk} ${word}` : word;
      }
      if (/[\p{L}\p{N}]/u.test(chunk)) chunks.push(chunk);
    }
  }
  return chunks;
}
