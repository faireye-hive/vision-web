import { describe, expect, it } from 'vitest';
import { formatSnapComments } from './snapComments';
import { UI_LOCALES } from './messages';

describe('Snap comment counts', () => {
  it('shows zero as a count and uses the singular for one in Portuguese', () => {
    expect(formatSnapComments('pt', 0).label).toBe('0 comentários');
    expect(formatSnapComments('pt', 1).viewLabel).toBe('Ver 1 comentário');
    expect(formatSnapComments('pt', 2).viewLabel).toBe('Ver 2 comentários');
    expect(formatSnapComments('pt', 1234).countText).toBe('1.234');
  });

  it('localizes visible and accessible text instead of falling back to English', () => {
    expect(formatSnapComments('en', 0).viewLabel).toBe('View 0 comments');
    expect(formatSnapComments('es', 1).label).toBe('1 comentario');
    expect(formatSnapComments('ru', 2).label).toBe('2 комментария');
    expect(formatSnapComments('ru', 21).label).toBe('21 комментарий');
    for (const { code } of UI_LOCALES) {
      expect(formatSnapComments(code, 2).label.length).toBeGreaterThan(2);
    }
  });

  it('normalizes absent or invalid upstream counts safely', () => {
    expect(formatSnapComments('en', Number.NaN).label).toBe('0 comments');
    expect(formatSnapComments('en', -3).label).toBe('0 comments');
    expect(formatSnapComments('en', 3.1).label).toBe('3 comments');
  });
});
