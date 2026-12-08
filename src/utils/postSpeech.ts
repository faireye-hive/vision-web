export type SpeechLanguage = 'en' | 'pt-BR';

export function suggestSpeechLanguage(metadata: unknown, translation: string | null): SpeechLanguage | '' {
  let fields = metadata;
  if (typeof fields === 'string') {
    try { fields = JSON.parse(fields); } catch { fields = null; }
  }
  const { language, lang, tags } = (fields ?? {}) as Record<string, unknown>;
  const code = translation ?? (typeof language === 'string' ? language : typeof lang === 'string' ? lang : '');
  const normalized = code.trim().toLowerCase().replaceAll('_', '-');
  if (/^en(?:-|$)/.test(normalized)) return 'en';
  if (normalized === 'pt' || normalized === 'pt-br') return 'pt-BR';
  if (normalized) return '';
  if (Array.isArray(tags) && tags.some(tag => /^(?:pt(?:-?br)?|portugu[eê]s|portuguese|brasil)$/i.test(String(tag)))) {
    return 'pt-BR';
  }
  return 'en';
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

export function splitSpeech(text: string, language: SpeechLanguage): string[] {
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(language, { granularity: 'sentence' })
    : null;
  const chunks: string[] = [];
  for (const paragraph of text.split(/\r?\n+/)) {
    const sentences = segmenter
      ? Array.from(segmenter.segment(paragraph), part => part.segment)
      : paragraph.split(/(?<=[.!?…])\s+/u);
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
