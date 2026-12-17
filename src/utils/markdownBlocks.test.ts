import { describe, expect, it } from 'vitest';
import { protectMarkdownCode, renderMarkdownLists, renderSetextHeadings } from './markdownBlocks';

const fence = '\x60\x60\x60';
const tick = '\x60';

describe('Markdown block recognition', () => {
  it('keeps CRLF fences, embedded tags, punctuation and URLs literal', () => {
    const literal = '<script src="/assets/demo.js"></script>\nhttps://youtu.be/abcdefghijk\n# not a heading';
    const source = ['Intro', fence + 'html', ...literal.split('\n'), fence, 'After'].join('\r\n');
    const seen: unknown[][] = [];
    const output = protectMarkdownCode(source, (...args) => { seen.push(args); return '[example]'; });
    expect(seen).toEqual([[literal, 'html', true]]);
    expect(output).toBe('Intro\n[example]\nAfter');
  });

  it('does not close a longer fence early and keeps unfinished fences as code', () => {
    const source = ['~~~~ shell-session', 'a', '~~~', 'b'].join('\n');
    const seen: unknown[][] = [];
    expect(protectMarkdownCode(source, (...args) => { seen.push(args); return '[example]'; })).toBe('[example]');
    expect(seen).toEqual([['a\n~~~\nb', 'shell-session', true]]);
  });

  it('supports multi-backtick spans and refuses to read literal placeholder markers', () => {
    const seen: string[] = [];
    const source = 'Use ' + tick.repeat(2) + 'x' + tick + 'y' + tick.repeat(2) + ' here.\0INLINECODE0\0';
    const result = protectMarkdownCode(source, text => { seen.push(text); return '[example]'; });
    expect(seen).toEqual(['x' + tick + 'y']);
    expect(result).toBe('Use [example] here.\ufffdINLINECODE0\ufffd');
  });

  it('distinguishes Setext titles from dividers, lines after lists and code blocks', () => {
    const source = [
      'Título &amp; exemplo', '===========', '', 'Why Hivequs?', '------------', '',
      '---', '', '- Bullet', '---', '', '\0CODEBLOCK0\0', '---'
    ].join('\n');
    expect(renderSetextHeadings(source)).toBe([
      '<h1>Título &amp; exemplo</h1>', '', '<h2>Why Hivequs?</h2>', '',
      '---', '', '- Bullet', '---', '', '\0CODEBLOCK0\0', '---'
    ].join('\n'));
  });

  it('keeps bullets together across blank lines and preserves nested lists and start values', () => {
    const source = 'Before\n\n* First\n   \n* Second\n  4. Four\n\n  5. Five\n\n* Third\n\nAfter';
    expect(renderMarkdownLists(source)).toBe(
      'Before\n\n<ul><li>First</li><li>Second<ol start="4"><li>Four</li><li>Five</li></ol></li><li>Third</li></ul>\n\nAfter'
    );
  });
});
