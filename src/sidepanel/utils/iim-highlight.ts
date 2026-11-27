export type IimTokenKind =
  | 'comment'
  | 'command'
  | 'param-key'
  | 'param-val'
  | 'variable'
  | 'plain';

export interface IimToken {
  kind: IimTokenKind;
  text: string;
}

const KNOWN_COMMANDS = new Set([
  'VERSION',
  'TAB',
  'URL',
  'TAG',
  'EVENT',
  'EVENTS',
  'WAIT',
  'FRAME',
  'REFRESH',
  'BACK',
  'SET',
  'ADD',
  'SAVEAS',
  'PROMPT',
  'PAUSE',
  'CLEAR',
  'ONDIALOG',
]);

function splitVariables(text: string, baseKind: IimTokenKind): IimToken[] {
  const tokens: IimToken[] = [];
  const regex = /(\{\{[^}]+\}\}|![A-Z0-9_]+)/g;
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ kind: baseKind, text: text.slice(lastIndex, start) });
    }
    tokens.push({ kind: 'variable', text: match[0] });
    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: baseKind, text: text.slice(lastIndex) });
  }

  return tokens.length > 0 ? tokens : [{ kind: baseKind, text }];
}

export function tokenizeIimLine(line: string): IimToken[] {
  if (line.length === 0) {
    return [{ kind: 'plain', text: ' ' }];
  }

  const trimmed = line.trimStart();
  if (trimmed.startsWith("'")) {
    return [{ kind: 'comment', text: line }];
  }

  const tokens: IimToken[] = [];
  const leadingSpaces = line.length - trimmed.length;
  if (leadingSpaces > 0) {
    tokens.push({ kind: 'plain', text: line.slice(0, leadingSpaces) });
  }

  const firstSpaceIdx = trimmed.search(/\s/);
  const head = firstSpaceIdx === -1 ? trimmed : trimmed.slice(0, firstSpaceIdx);
  const rest = firstSpaceIdx === -1 ? '' : trimmed.slice(firstSpaceIdx);

  if (KNOWN_COMMANDS.has(head.toUpperCase())) {
    tokens.push({ kind: 'command', text: head });
  } else {
    tokens.push(...splitVariables(head, 'plain'));
  }

  if (rest.length > 0) {
    const partRegex = /(\s+|[A-Za-z0-9_]+=|\S+)/g;
    for (const match of rest.matchAll(partRegex)) {
      const part = match[0];
      if (/^\s+$/.test(part)) {
        tokens.push({ kind: 'plain', text: part });
      } else if (/^[A-Za-z0-9_]+=$/.test(part)) {
        tokens.push({ kind: 'param-key', text: part });
      } else {
        tokens.push(...splitVariables(part, 'param-val'));
      }
    }
  }

  return tokens;
}

export function ensureIimExtension(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.toLowerCase().endsWith('.iim') ? trimmed : `${trimmed}.iim`;
}
