type EvalToken =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'regex'; pattern: string; flags: string }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' | '%' }
  | { kind: 'dot' }
  | { kind: 'comma' }
  | { kind: 'lparen' }
  | { kind: 'rparen' };

type EvalValue =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'regex'; value: RegExp };

function unwrapOuterExpressionString(rawInner: string): string {
  const trimmed = rawInner.trim();
  if (trimmed.length < 2) {
    return trimmed;
  }

  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") {
    return trimmed;
  }

  let i = 1;
  let result = '';
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length) {
      const next = trimmed[i + 1];
      if (next === quote || next === '\\') {
        result += next;
        i += 2;
        continue;
      }
      result += ch + next;
      i += 2;
      continue;
    }
    if (ch === quote) {
      // Unwrap only if the opening quote spans the whole inner argument.
      return i === trimmed.length - 1 ? result : trimmed;
    }
    result += ch;
    i += 1;
  }

  return trimmed;
}

function readStringLiteral(
  expr: string,
  start: number,
): { value: string; nextIndex: number } {
  const quote = expr[start];
  let i = start + 1;
  let value = '';

  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '\\' && i + 1 < expr.length) {
      const next = expr[i + 1];
      switch (next) {
        case 'n':
          value += '\n';
          break;
        case 'r':
          value += '\r';
          break;
        case 't':
          value += '\t';
          break;
        case '\\':
        case "'":
        case '"':
          value += next;
          break;
        default:
          value += next;
          break;
      }
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value, nextIndex: i + 1 };
    }
    value += ch;
    i += 1;
  }

  throw new Error('Unterminated string literal in EVAL');
}

function readRegexLiteral(
  expr: string,
  start: number,
): { pattern: string; flags: string; nextIndex: number } {
  let i = start + 1;
  let pattern = '';
  let inCharClass = false;

  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '\\' && i + 1 < expr.length) {
      pattern += ch + expr[i + 1];
      i += 2;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
    } else if (ch === ']') {
      inCharClass = false;
    } else if (ch === '/' && !inCharClass) {
      i += 1;
      let flags = '';
      while (i < expr.length && /[a-z]/i.test(expr[i])) {
        const flag = expr[i];
        if (flag !== 'g' && flag !== 'i' && flag !== 'm') {
          throw new Error(`Unsupported regex flag "${flag}" in EVAL`);
        }
        flags += flag;
        i += 1;
      }
      return { pattern, flags, nextIndex: i };
    }
    pattern += ch;
    i += 1;
  }

  throw new Error('Unterminated regex literal in EVAL');
}

function canStartRegex(prev: EvalToken | undefined): boolean {
  if (!prev) {
    return true;
  }
  return prev.kind === 'lparen' || prev.kind === 'comma' || prev.kind === 'op';
}

function tokenizeEval(expr: string): EvalToken[] {
  const tokens: EvalToken[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const lit = readStringLiteral(expr, i);
      tokens.push({ kind: 'string', value: lit.value });
      i = lit.nextIndex;
      continue;
    }

    if (ch === '/' && canStartRegex(tokens[tokens.length - 1])) {
      const regex = readRegexLiteral(expr, i);
      tokens.push({ kind: 'regex', pattern: regex.pattern, flags: regex.flags });
      i = regex.nextIndex;
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < expr.length && /[0-9]/.test(expr[i + 1]))) {
      let end = i;
      let seenDot = false;
      while (end < expr.length) {
        const c = expr[end];
        if (c === '.' && !seenDot) {
          seenDot = true;
          end += 1;
        } else if (/[0-9]/.test(c)) {
          end += 1;
        } else {
          break;
        }
      }
      const num = Number(expr.slice(i, end));
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid number literal in EVAL: ${expr.slice(i, end)}`);
      }
      tokens.push({ kind: 'number', value: num });
      i = end;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < expr.length && /[A-Za-z0-9_$]/.test(expr[end])) {
        end += 1;
      }
      tokens.push({ kind: 'ident', value: expr.slice(i, end) });
      i = end;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%') {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '.') {
      tokens.push({ kind: 'dot' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ';') {
      i += 1;
      continue;
    }

    throw new Error(`Disallowed or unexpected character "${ch}" in EVAL`);
  }

  return tokens;
}

class EvalParser {
  private readonly tokens: EvalToken[];
  private pos = 0;

  constructor(tokens: EvalToken[]) {
    this.tokens = tokens;
  }

  parse(): EvalValue {
    if (this.tokens.length === 0) {
      throw new Error('Empty EVAL expression');
    }
    const result = this.parseAdditive();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing tokens in EVAL expression');
    }
    return result;
  }

  private peek(): EvalToken | undefined {
    return this.tokens[this.pos];
  }

  private consume(): EvalToken {
    const token = this.tokens[this.pos];
    this.pos += 1;
    return token;
  }

  private parseAdditive(): EvalValue {
    let left = this.parseMultiplicative();

    while (true) {
      const next = this.peek();
      if (!next || next.kind !== 'op' || (next.value !== '+' && next.value !== '-')) {
        break;
      }
      this.consume();
      const right = this.parseMultiplicative();

      if (next.value === '+') {
        if (left.kind === 'string' || right.kind === 'string') {
          left = {
            kind: 'string',
            value: this.toStringValue(left) + this.toStringValue(right),
          };
        } else {
          left = {
            kind: 'number',
            value: this.toNumberValue(left) + this.toNumberValue(right),
          };
        }
      } else {
        left = {
          kind: 'number',
          value: this.toNumberValue(left) - this.toNumberValue(right),
        };
      }
    }

    return left;
  }

  private parseMultiplicative(): EvalValue {
    let left = this.parseUnary();

    while (true) {
      const next = this.peek();
      if (
        !next ||
        next.kind !== 'op' ||
        (next.value !== '*' && next.value !== '/' && next.value !== '%')
      ) {
        break;
      }
      this.consume();
      const right = this.parseUnary();
      const a = this.toNumberValue(left);
      const b = this.toNumberValue(right);

      if (next.value === '*') {
        left = { kind: 'number', value: a * b };
      } else if (next.value === '/') {
        if (b === 0) {
          throw new Error('Division by zero in EVAL');
        }
        left = { kind: 'number', value: a / b };
      } else {
        if (b === 0) {
          throw new Error('Modulo by zero in EVAL');
        }
        left = { kind: 'number', value: a % b };
      }
    }

    return left;
  }

  private parseUnary(): EvalValue {
    const next = this.peek();
    if (next && next.kind === 'op' && (next.value === '+' || next.value === '-')) {
      this.consume();
      const operand = this.parseUnary();
      const num = this.toNumberValue(operand);
      return { kind: 'number', value: next.value === '-' ? -num : num };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): EvalValue {
    let current = this.parsePrimary();

    while (this.peek()?.kind === 'dot') {
      this.consume();
      const member = this.peek();
      if (!member || member.kind !== 'ident') {
        throw new Error('Expected property or method name after "." in EVAL');
      }
      this.consume();

      if (this.peek()?.kind === 'lparen') {
        this.consume();
        const args: EvalValue[] = [];
        if (this.peek()?.kind !== 'rparen') {
          args.push(this.parseAdditive());
          while (this.peek()?.kind === 'comma') {
            this.consume();
            args.push(this.parseAdditive());
          }
        }
        if (this.peek()?.kind !== 'rparen') {
          throw new Error(`Expected ")" after arguments to .${member.value}() in EVAL`);
        }
        this.consume();
        current = this.invokeMethod(current, member.value, args);
      } else if (member.value === 'length') {
        const str = this.toStringValue(current);
        current = { kind: 'number', value: str.length };
      } else {
        throw new Error(`Unsupported property ".${member.value}" in EVAL`);
      }
    }

    return current;
  }

  private parsePrimary(): EvalValue {
    const token = this.peek();
    if (!token) {
      throw new Error('Unexpected end of EVAL expression');
    }

    if (token.kind === 'number') {
      this.consume();
      return { kind: 'number', value: token.value };
    }
    if (token.kind === 'string') {
      this.consume();
      return { kind: 'string', value: token.value };
    }
    if (token.kind === 'regex') {
      this.consume();
      return { kind: 'regex', value: new RegExp(token.pattern, token.flags) };
    }
    if (token.kind === 'lparen') {
      this.consume();
      const inner = this.parseAdditive();
      if (this.peek()?.kind !== 'rparen') {
        throw new Error('Missing closing ")" in EVAL expression');
      }
      this.consume();
      return inner;
    }
    if (token.kind === 'ident') {
      throw new Error(`Disallowed identifier "${token.value}" in EVAL`);
    }

    throw new Error(`Unexpected token "${token.kind}" in EVAL expression`);
  }

  private invokeMethod(
    target: EvalValue,
    method: string,
    args: EvalValue[],
  ): EvalValue {
    const str = this.toStringValue(target);

    switch (method) {
      case 'trim':
        return { kind: 'string', value: str.trim() };
      case 'toLowerCase':
        return { kind: 'string', value: str.toLowerCase() };
      case 'toUpperCase':
        return { kind: 'string', value: str.toUpperCase() };
      case 'replace': {
        if (args.length < 2) {
          throw new Error('.replace() in EVAL requires 2 arguments');
        }
        const search = args[0];
        const replacement = this.toStringValue(args[1]);
        if (search.kind === 'regex') {
          return { kind: 'string', value: str.replace(search.value, replacement) };
        }
        return {
          kind: 'string',
          value: str.replace(this.toStringValue(search), replacement),
        };
      }
      case 'replaceAll': {
        if (args.length < 2) {
          throw new Error('.replaceAll() in EVAL requires 2 arguments');
        }
        const search = this.toStringValue(args[0]);
        const replacement = this.toStringValue(args[1]);
        return { kind: 'string', value: str.split(search).join(replacement) };
      }
      case 'slice': {
        if (args.length < 1) {
          throw new Error('.slice() in EVAL requires at least 1 argument');
        }
        const start = this.toNumberValue(args[0]);
        const end = args.length >= 2 ? this.toNumberValue(args[1]) : undefined;
        return { kind: 'string', value: str.slice(start, end) };
      }
      case 'substring': {
        if (args.length < 1) {
          throw new Error('.substring() in EVAL requires at least 1 argument');
        }
        const start = this.toNumberValue(args[0]);
        const end = args.length >= 2 ? this.toNumberValue(args[1]) : undefined;
        return { kind: 'string', value: str.substring(start, end) };
      }
      default:
        throw new Error(`Unsupported method ".${method}()" in EVAL`);
    }
  }

  private toNumberValue(val: EvalValue): number {
    if (val.kind === 'number') {
      return val.value;
    }
    if (val.kind === 'string') {
      const parsed = Number(val.value);
      if (val.value.trim() !== '' && Number.isFinite(parsed)) {
        return parsed;
      }
    }
    throw new Error('Expected numeric value in EVAL arithmetic operation');
  }

  private toStringValue(val: EvalValue): string {
    if (val.kind === 'string') {
      return val.value;
    }
    if (val.kind === 'number') {
      return String(val.value);
    }
    throw new Error('Cannot convert regex literal to string in EVAL');
  }
}

/**
 * Evaluates a safe MV3-CSP-compliant subset of iMacros EVAL(...) expressions
 * using a pure recursive-descent parser with zero dynamic code execution.
 */
export function evaluateSafeExpression(rawInner: string): string {
  const expr = unwrapOuterExpressionString(rawInner);
  const tokens = tokenizeEval(expr);
  const parser = new EvalParser(tokens);
  const value = parser.parse();
  if (value.kind === 'regex') {
    throw new Error('EVAL expression cannot evaluate to a bare regex');
  }
  return value.kind === 'number' ? String(value.value) : value.value;
}
