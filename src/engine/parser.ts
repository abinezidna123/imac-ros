import type {
  IimCommand,
  IimCommandType,
  IimParseError,
  IimParseResult,
} from '../shared/types';

interface LineToken {
  raw: string;
  value: string;
  wasQuoted: boolean;
}

const VALID_COMMANDS = new Set<IimCommandType>([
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

const POSITIONAL_COMMANDS = new Set<IimCommandType>(['SET', 'ADD', 'PROMPT']);
const VALID_SAVEAS_TYPES = new Set(['EXTRACT', 'PNG', 'CPL', 'HTM', 'TXT']);
const VALID_TAB_ARGS = new Set(['OPEN', 'CLOSE', 'CLOSEALLOTHERS']);

/**
 * Decodes iMacros inline text escape tokens (`<SP>`, `<BR>`, `<TAB>`),
 * matching case-insensitively in a single pass.
 */
export function decodeIimText(text: string): string {
  return text.replace(/<(SP|BR|TAB)>/gi, (match, token: string) => {
    switch (token.toUpperCase()) {
      case 'SP':
        return ' ';
      case 'BR':
        return '\n';
      case 'TAB':
        return '\t';
      default:
        return match;
    }
  });
}

function readQuotedSegment(
  line: string,
  startIndex: number,
): { raw: string; value: string; nextIndex: number } | { error: string } {
  let i = startIndex + 1;
  let value = '';

  while (i < line.length) {
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length) {
      const next = line[i + 1];
      if (next === '"' || next === '\\') {
        value += next;
        i += 2;
        continue;
      }
    }
    if (ch === '"') {
      return {
        raw: line.slice(startIndex, i + 1),
        value,
        nextIndex: i + 1,
      };
    }
    value += ch;
    i += 1;
  }

  return { error: 'Unterminated quoted string' };
}

function readBalancedEval(
  line: string,
  startIndex: number,
): { raw: string; nextIndex: number } | { error: string } {
  let i = startIndex + 5; // skip "EVAL("
  let depth = 1;
  let quoteChar: '"' | "'" | null = null;

  while (i < line.length) {
    const ch = line[i];
    if (quoteChar !== null) {
      if (ch === '\\' && i + 1 < line.length) {
        i += 2;
        continue;
      }
      if (ch === quoteChar) {
        quoteChar = null;
      }
    } else if (ch === '"' || ch === "'") {
      quoteChar = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return {
          raw: line.slice(startIndex, i + 1),
          nextIndex: i + 1,
        };
      }
    }
    i += 1;
  }

  return { error: 'Unterminated EVAL(...) expression' };
}

function tokenizeLine(
  line: string,
): { tokens: LineToken[] } | { error: string } {
  const tokens: LineToken[] = [];
  let i = 0;

  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i])) {
      i += 1;
    }
    if (i >= line.length) {
      break;
    }

    if (line[i] === '"') {
      const quoted = readQuotedSegment(line, i);
      if ('error' in quoted) {
        return quoted;
      }
      tokens.push({
        raw: quoted.raw,
        value: quoted.value,
        wasQuoted: true,
      });
      i = quoted.nextIndex;
      continue;
    }

    if (line.slice(i, i + 5).toUpperCase() === 'EVAL(') {
      const evalToken = readBalancedEval(line, i);
      if ('error' in evalToken) {
        return evalToken;
      }
      tokens.push({
        raw: evalToken.raw,
        value: evalToken.raw,
        wasQuoted: false,
      });
      i = evalToken.nextIndex;
      continue;
    }

    const start = i;
    let inQuotes = false;

    while (i < line.length) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '\\' && i + 1 < line.length) {
          const next = line[i + 1];
          if (next === '"' || next === '\\') {
            i += 2;
            continue;
          }
        }
        if (ch === '"') {
          inQuotes = false;
        }
        i += 1;
      } else {
        if (/\s/.test(ch)) {
          break;
        }
        if (ch === '"') {
          inQuotes = true;
        }
        i += 1;
      }
    }

    if (inQuotes) {
      return { error: 'Unterminated quoted string' };
    }

    const raw = line.slice(start, i);
    tokens.push({
      raw,
      value: raw,
      wasQuoted: false,
    });
  }

  return { tokens };
}

function unwrapOuterQuotes(rawValue: string): string {
  if (rawValue.length < 2 || rawValue[0] !== '"') {
    return rawValue;
  }

  let i = 1;
  let unwrapped = '';
  while (i < rawValue.length) {
    const ch = rawValue[i];
    if (ch === '\\' && i + 1 < rawValue.length) {
      const next = rawValue[i + 1];
      if (next === '"' || next === '\\') {
        unwrapped += next;
        i += 2;
        continue;
      }
    }
    if (ch === '"') {
      // Only unwrap if this closing quote ends the entire value.
      return i === rawValue.length - 1 ? unwrapped : rawValue;
    }
    unwrapped += ch;
    i += 1;
  }

  return rawValue;
}

function validateCommand(
  type: IimCommandType,
  params: Record<string, string>,
  args: string[],
  tokens: LineToken[],
): string | null {
  switch (type) {
    case 'URL':
      if (!params.GOTO) {
        return 'URL command requires GOTO parameter';
      }
      return null;
    case 'TAG':
      if (!params.POS) {
        return 'TAG command requires POS parameter';
      }
      if (!params.TYPE) {
        return 'TAG command requires TYPE parameter';
      }
      return null;
    case 'WAIT':
      if (!params.SECONDS) {
        return 'WAIT command requires SECONDS parameter';
      }
      return null;
    case 'SET':
      if (tokens.length < 3 || !tokens[1].value.trim()) {
        return 'SET command requires a variable name and value';
      }
      return null;
    case 'ADD':
      if (tokens.length < 3 || !tokens[1].value.trim()) {
        return 'ADD command requires a variable name and value';
      }
      return null;
    case 'SAVEAS': {
      if (!params.TYPE) {
        return 'SAVEAS command requires TYPE parameter';
      }
      const normalizedType = params.TYPE.trim().toUpperCase();
      if (!normalizedType.includes('{{') && !VALID_SAVEAS_TYPES.has(normalizedType)) {
        return `Unsupported SAVEAS TYPE: ${params.TYPE}`;
      }
      return null;
    }
    case 'FRAME':
      if (!params.F && !params.NAME) {
        return 'FRAME command requires F or NAME parameter';
      }
      return null;
    case 'TAB': {
      const action = args[0]?.toUpperCase() ?? '';
      if (!params.T && !VALID_TAB_ARGS.has(action)) {
        return 'TAB command requires T parameter or OPEN/CLOSE/CLOSEALLOTHERS';
      }
      return null;
    }
    case 'EVENT':
    case 'EVENTS':
      if (!params.TYPE) {
        return `${type} command requires TYPE parameter`;
      }
      return null;
    case 'PROMPT':
      if (tokens.length < 2) {
        return 'PROMPT command requires a prompt message';
      }
      return null;
    case 'ONDIALOG':
      if (!params.POS || !params.BUTTON) {
        return 'ONDIALOG command requires POS and BUTTON parameters';
      }
      return null;
    case 'VERSION':
    case 'REFRESH':
    case 'BACK':
    case 'PAUSE':
    case 'CLEAR':
    case 'COMMENT':
      return null;
  }
}

/**
 * Parses an iMacros (.iim) script into typed commands and structured parse errors.
 */
export function parseIim(source: string): IimParseResult {
  const commands: IimCommand[] = [];
  const errors: IimParseError[] = [];
  const lines = source.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const raw = lines[index];
    const trimmed = raw.trim();

    if (trimmed.length === 0) {
      continue;
    }

    if (trimmed.startsWith("'")) {
      commands.push({
        lineNumber,
        raw,
        type: 'COMMENT',
        params: {},
        args: [trimmed.slice(1).trim()],
      });
      continue;
    }

    const tokenized = tokenizeLine(trimmed);
    if ('error' in tokenized) {
      errors.push({ lineNumber, message: tokenized.error, raw });
      continue;
    }

    const { tokens } = tokenized;
    if (tokens.length === 0) {
      continue;
    }

    const rawCmd = tokens[0].value.toUpperCase();
    if (!VALID_COMMANDS.has(rawCmd as IimCommandType)) {
      errors.push({
        lineNumber,
        message: `Unknown command: ${rawCmd}`,
        raw,
      });
      continue;
    }

    const type = rawCmd as IimCommandType;
    const params: Record<string, string> = {};
    const args: string[] = [];

    if (POSITIONAL_COMMANDS.has(type)) {
      if (type === 'SET' || type === 'ADD') {
        if (tokens.length >= 2) {
          args.push(tokens[1].value);
        }
        if (tokens.length >= 3) {
          const joinedValue = tokens
            .slice(2)
            .map((token) => decodeIimText(token.value))
            .join(' ');
          args.push(joinedValue);
        }
      } else {
        for (let t = 1; t < tokens.length; t += 1) {
          args.push(decodeIimText(tokens[t].value));
        }
      }
    } else {
      for (let t = 1; t < tokens.length; t += 1) {
        const token = tokens[t];
        const kvMatch = !token.wasQuoted
          ? token.value.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s)
          : null;

        if (kvMatch) {
          const key = kvMatch[1].toUpperCase();
          const unwrapped = unwrapOuterQuotes(kvMatch[2]);
          params[key] = decodeIimText(unwrapped);
        } else {
          args.push(decodeIimText(token.value));
        }
      }
    }

    const validationError = validateCommand(type, params, args, tokens);
    if (validationError) {
      errors.push({ lineNumber, message: validationError, raw });
      continue;
    }

    commands.push({
      lineNumber,
      raw,
      type,
      params,
      args,
    });
  }

  return { commands, errors };
}
