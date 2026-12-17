const FENCE_START = /^( {0,3})(\x60{3,}|~{3,})[ \t]*([^\n]*)$/;
const FENCE_END = /^ {0,3}(\x60{3,}|~{3,})[ \t]*$/;

/** Pull out literal code before raw HTML, video or inline formatting. Keep the
 * old renderer's inline whitespace, but match backtick delimiters by length. */
export function protectMarkdownCode(markdown: string, stash: (code: string, language?: string, block?: boolean) => string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd').split('\n');
  const output: string[] = [];
  let fence: { delimiter: string; language?: string; indent: number; lines: string[] } | undefined;
  for (const line of lines) {
    if (fence) {
      const closer = line.match(FENCE_END)?.[1];
      if (closer && closer[0] === fence.delimiter[0] && closer.length >= fence.delimiter.length) {
        output.push(stash(fence.lines.join('\n'), fence.language, true));
        fence = undefined;
        continue;
      }
      const indentation = line.match(/^ */)?.[0].length ?? 0;
      fence.lines.push(line.slice(Math.min(indentation, fence.indent)));
      continue;
    }

    const opener = line.match(FENCE_START);
    if (opener && !(opener[2][0] === '\x60' && opener[3].includes('\x60'))) {
      const info = opener[3].trim().split(/\s+/, 1)[0];
      fence = { delimiter: opener[2], language: /^[a-z0-9][a-z0-9_+-]{0,31}$/i.test(info) ? info : undefined, indent: opener[1].length, lines: [] };
      continue;
    }

    const runs = Array.from(line.matchAll(/\x60+/g));
    if (!runs.length) {
      output.push(line);
      continue;
    }
    const lastByLength = new Map<number, number>();
    const endByIndex = runs.map(() => -1);
    for (let i = runs.length - 1; i >= 0; i--) {
      endByIndex[i] = lastByLength.get(runs[i][0].length) ?? -1;
      lastByLength.set(runs[i][0].length, i);
    }
    let cursor = 0;
    let rendered = '';
    for (let i = 0; i < runs.length; i++) {
      const open = runs[i].index;
      let precedingSlashes = 0;
      while (line[open - precedingSlashes - 1] === '\\') precedingSlashes++;
      const closer = endByIndex[i];
      if (precedingSlashes % 2 || closer < 0) continue;
      const end = runs[closer].index;
      rendered += line.slice(cursor, open) + stash(line.slice(open + runs[i][0].length, end));
      cursor = end + runs[closer][0].length;
      i = closer;
    }
    output.push(rendered + line.slice(cursor));
  }
  if (fence) {
    output.push(stash(fence.lines.join('\n').replace(/\n$/, ''), fence.language, true));
  }
  return output.join('\n');
}

const LIST_MARKER = /^([ \t]*)([-+*]|\d{1,9}[.)])[ \t]+(\S.*)$/;

export function renderSetextHeadings(source: string): string {
  const lines = source.split('\n');
  const output: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const underline = lines[i + 1]?.match(/^ {0,3}(=+|-+)[ \t]*$/);
    // Single-line Setext titles, not a divider after a code/list/HTML block.
    if (underline && /^ {0,3}[^#>\s]/.test(text) && !LIST_MARKER.test(text)
      && !/^(?: {0,3})(?:\0(?:TAG|TABLE|CODEBLOCK)\d+\0|<|(?:[-*_][ \t]*){3,}$)/.test(text)) {
      const level = underline[1][0] === '=' ? 1 : 2;
      output.push('<h' + level + '>' + text.trim() + '</h' + level + '>');
      i++;
    } else {
      output.push(text);
    }
  }
  return output.join('\n');
}

/** Reassemble loose Markdown lists and nested marker lines in one pass.
 * Non-list blocks end the list; ordinary paragraphs/markup are handled later. */
export function renderMarkdownLists(source: string): string {
  const stack: Array<{ indent: number; type: 'ol' | 'ul' }> = [];
  const lines = source.split('\n');
  const output: string[] = [];
  let buffer: string[] = [];
  let blank: string[] = [];
  const close = () => {
    const current = stack.pop()!;
    buffer.push('</li></' + current.type + '>');
  };

  for (const line of lines) {
    if (stack.length && !line.trim()) {
      blank.push(line);
      continue;
    }
    const marker = line.match(LIST_MARKER);
    if (!marker) {
      while (stack.length) close();
      if (buffer.length) output.push(buffer.join(''));
      buffer = [];
      for (const spacer of blank) output.push(spacer);
      blank = [];
      output.push(line);
      continue;
    }
    const [, spaces, bullet, copy] = marker;
    const indent = spaces.replace(/\t/g, '    ').length;
    const start = /^\d/.test(bullet) ? Number.parseInt(bullet, 10) : undefined;
    const type = start === undefined ? 'ul' : 'ol';
    while (stack.length && stack[stack.length - 1].indent > indent) close();
    let current = stack[stack.length - 1];
    if (current?.indent === indent && current.type !== type) {
      close();
      current = stack[stack.length - 1];
    }
    if (current?.indent === indent) {
      buffer.push('</li>');
    } else {
      stack.push({ indent, type });
      buffer.push('<' + type + (start !== undefined && start !== 1 ? ' start="' + start + '"' : '') + '>');
    }
    buffer.push('<li>' + copy.trim());
    blank = [];
  }
  while (stack.length) close();
  if (buffer.length) output.push(buffer.join(''));
  for (const spacer of blank) output.push(spacer);
  return output.join('\n');
}
