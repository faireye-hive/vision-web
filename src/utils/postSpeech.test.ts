import { describe, expect, it } from 'vitest';
import { splitSpeech, suggestSpeechVoice } from './postSpeech';

describe('suggestSpeechVoice', () => {
  it('uses the translation language before the metadata of the original', () => {
    expect(suggestSpeechVoice('{"language":"en"}', 'pt')).toBe('F1');
    expect(suggestSpeechVoice({ language: 'pt-BR' }, 'es')).toBe('em_alex');
  });

  it('uses explicit metadata and recognises tags for Brazilian Portuguese', () => {
    expect(suggestSpeechVoice({ lang: 'en-GB' }, null)).toBe('bf_isabella');
    expect(suggestSpeechVoice({ language: 'pt-PT' }, null)).toBe('');
    expect(suggestSpeechVoice({ tags: ['hive', 'ptbr'] }, null)).toBe('F1');
    expect(suggestSpeechVoice('invalid JSON', null)).toBe('af_heart');
    expect(suggestSpeechVoice({ language: 'fr_CA' }, null)).toBe('ff_siwis');
    expect(suggestSpeechVoice({ language: 'hi-IN' }, null)).toBe('hf_alpha');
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
