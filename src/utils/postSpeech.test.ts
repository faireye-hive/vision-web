import { describe, expect, it } from 'vitest';
import { splitSpeech, suggestSpeechLanguage } from './postSpeech';

describe('suggestSpeechLanguage', () => {
  it('uses the translation language before the metadata of the original', () => {
    expect(suggestSpeechLanguage('{"language":"en"}', 'pt')).toBe('pt-BR');
    expect(suggestSpeechLanguage({ language: 'pt-BR' }, 'es')).toBe('');
  });

  it('uses explicit metadata and recognises tags for Brazilian Portuguese', () => {
    expect(suggestSpeechLanguage({ lang: 'en-GB' }, null)).toBe('en');
    expect(suggestSpeechLanguage({ language: 'pt-PT' }, null)).toBe('');
    expect(suggestSpeechLanguage({ tags: ['hive', 'ptbr'] }, null)).toBe('pt-BR');
    expect(suggestSpeechLanguage('invalid JSON', null)).toBe('en');
  });
});

describe('splitSpeech', () => {
  it('keeps the title and sentences in order while skipping emoji-only blocks', () => {
    expect(splitSpeech('Uma história\nOlá! Como vai?\n🎉\nAté amanhã.', 'pt-BR')).toEqual([
      'Uma história', 'Olá!', 'Como vai?', 'Até amanhã.',
    ]);
  });

  it('breaks long paragraphs at word boundaries without losing words', () => {
    const paragraph = 'This is a long sentence '.repeat(100).trim() + '.';
    const chunks = splitSpeech(paragraph, 'en');
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(chunk => chunk.length <= 200)).toBe(true);
    expect(chunks.join(' ')).toBe(paragraph);
  });
});
