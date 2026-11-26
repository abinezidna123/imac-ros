import { DEFAULT_SETTINGS } from '../shared/constants';
import type { PlaybackSettings, ReplaySpeed } from '../shared/types';
import { evaluateSafeExpression } from './safe-eval';

export interface VariableStoreOptions {
  settings?: Partial<PlaybackSettings>;
  initialVariables?: Record<string, string>;
  nowProvider?: () => Date;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats a `{{!NOW:...}}` token using `yyyy`, `yy`, `mm`, `dd`, `hh`, `nn`, `ss`
 * placeholders (case-insensitive) in a single pass.
 */
export function formatNowToken(format: string, date: Date = new Date()): string {
  const effectiveFormat = format.trim().length > 0 ? format : 'yyyymmdd_hhnnss';
  const yearFull = String(date.getFullYear());
  const replacements: Record<string, string> = {
    yyyy: yearFull,
    yy: yearFull.slice(-2),
    mm: pad2(date.getMonth() + 1),
    dd: pad2(date.getDate()),
    hh: pad2(date.getHours()),
    nn: pad2(date.getMinutes()),
    ss: pad2(date.getSeconds()),
  };

  return effectiveFormat.replace(/yyyy|yy|mm|dd|hh|nn|ss/gi, (token) => {
    return replacements[token.toLowerCase()] ?? token;
  });
}

function normalizeKey(name: string): string {
  return name.trim().toUpperCase();
}

export class VariableStore {
  private readonly vars = new Map<string, string>();
  private readonly nowProvider: () => Date;
  private extractHasEntries = false;

  constructor(options: VariableStoreOptions = {}) {
    this.nowProvider = options.nowProvider ?? (() => new Date());

    const settings = {
      ...DEFAULT_SETTINGS,
      ...options.settings,
    };

    this.vars.set('!LOOP', '1');
    this.vars.set('!DATASOURCE', '');
    this.vars.set('!DATASOURCE_LINE', '1');
    this.vars.set('!EXTRACT', '');
    this.vars.set('!ERRORIGNORE', settings.errorIgnore ? 'YES' : 'NO');
    this.vars.set('!TIMEOUT_STEP', String(settings.timeoutStepSec));
    this.vars.set('!TIMEOUT_PAGE', String(settings.timeoutPageSec));
    this.vars.set('!REPLAYSPEED', settings.replaySpeed);
    this.vars.set('!URLCURRENT', '');
    this.vars.set('!FOLDER_DATASOURCE', '');
    this.vars.set('!CLIPBOARD', '');

    for (let i = 0; i <= 9; i += 1) {
      this.vars.set(`!VAR${i}`, '');
    }

    if (options.initialVariables) {
      for (const [key, value] of Object.entries(options.initialVariables)) {
        this.setRaw(key, value);
      }
    }
  }

  get(name: string): string {
    return this.vars.get(normalizeKey(name)) ?? '';
  }

  has(name: string): boolean {
    return this.vars.has(normalizeKey(name));
  }

  setRaw(name: string, value: string): void {
    const key = normalizeKey(name);
    if (key === '!EXTRACT') {
      if (value === '') {
        this.extractHasEntries = false;
      } else {
        this.extractHasEntries = true;
      }
    }
    this.vars.set(key, value);
  }

  private resolveDynamicToken(tokenBody: string): string {
    const trimmed = tokenBody.trim();
    const upper = trimmed.toUpperCase();

    if (upper === '!NOW') {
      return formatNowToken('yyyymmdd_hhnnss', this.nowProvider());
    }
    if (upper.startsWith('!NOW:')) {
      const format = trimmed.slice(5);
      return formatNowToken(format, this.nowProvider());
    }

    return this.get(trimmed);
  }

  /**
   * Resolves all `{{...}}` template tokens, including nested tokens and `{{!NOW:...}}`.
   */
  interpolate(text: string): string {
    let current = text;
    const maxPasses = 10;

    for (let pass = 0; pass < maxPasses; pass += 1) {
      let replaced = false;
      const next = current.replace(/\{\{([^{}]+)\}\}/g, (_match, body: string) => {
        replaced = true;
        return this.resolveDynamicToken(body);
      });
      current = next;
      if (!replaced) {
        break;
      }
    }

    return current;
  }

  private resolveEvaluatedValue(rawValue: string): string {
    const interpolated = this.interpolate(rawValue);
    const evalMatch = interpolated.trim().match(/^EVAL\(([\s\S]*)\)$/i);
    if (evalMatch) {
      return evaluateSafeExpression(evalMatch[1]);
    }
    return interpolated;
  }

  /**
   * Implements iMacros `SET` semantics, including `!EXTRACT NULL`, enum validation,
   * numeric bounds, and zero-eval `EVAL(...)`.
   */
  set(name: string, rawValue: string): string {
    const key = normalizeKey(name);
    const resolved = this.resolveEvaluatedValue(rawValue);

    switch (key) {
      case '!EXTRACT':
        if (resolved.trim().toUpperCase() === 'NULL') {
          this.clearExtract();
          return '';
        }
        this.extractHasEntries = true;
        this.vars.set(key, resolved);
        return resolved;

      case '!ERRORIGNORE': {
        const upper = resolved.trim().toUpperCase();
        if (upper !== 'YES' && upper !== 'NO') {
          throw new Error(`Invalid !ERRORIGNORE value "${resolved}" (expected YES or NO)`);
        }
        this.vars.set(key, upper);
        return upper;
      }

      case '!REPLAYSPEED': {
        const upper = resolved.trim().toUpperCase();
        if (upper !== 'FAST' && upper !== 'MEDIUM' && upper !== 'SLOW') {
          throw new Error(
            `Invalid !REPLAYSPEED value "${resolved}" (expected FAST, MEDIUM, or SLOW)`,
          );
        }
        this.vars.set(key, upper);
        return upper;
      }

      case '!TIMEOUT_STEP':
      case '!TIMEOUT_PAGE': {
        const num = Number(resolved);
        if (resolved.trim() === '' || !Number.isFinite(num) || num < 0) {
          throw new Error(`Invalid ${key} value "${resolved}" (expected non-negative number)`);
        }
        const normalized = String(num);
        this.vars.set(key, normalized);
        return normalized;
      }

      case '!LOOP':
      case '!DATASOURCE_LINE': {
        const num = Number(resolved);
        if (
          resolved.trim() === '' ||
          !Number.isInteger(num) ||
          num < 1
        ) {
          throw new Error(`Invalid ${key} value "${resolved}" (expected integer >= 1)`);
        }
        const normalized = String(num);
        this.vars.set(key, normalized);
        return normalized;
      }

      default:
        this.vars.set(key, resolved);
        return resolved;
    }
  }

  /**
   * Implements iMacros `ADD` semantics: numeric addition when both values are finite numbers,
   * string concatenation otherwise, or `[EXTRACT]`-delimited append on `!EXTRACT`.
   */
  add(name: string, rawValue: string): string {
    const key = normalizeKey(name);
    const resolved = this.resolveEvaluatedValue(rawValue);

    if (key === '!EXTRACT') {
      this.appendExtract(resolved);
      return this.get('!EXTRACT');
    }

    const current = this.get(key);
    const currentNum = Number(current);
    const addedNum = Number(resolved);
    const bothNumeric =
      current.trim() !== '' &&
      resolved.trim() !== '' &&
      Number.isFinite(currentNum) &&
      Number.isFinite(addedNum);

    const next = bothNumeric ? String(currentNum + addedNum) : current + resolved;
    this.vars.set(key, next);
    return next;
  }

  appendExtract(value: string): void {
    const current = this.get('!EXTRACT');
    const next = this.extractHasEntries ? `${current}[EXTRACT]${value}` : value;
    this.extractHasEntries = true;
    this.vars.set('!EXTRACT', next);
  }

  getExtractValues(): string[] {
    if (!this.extractHasEntries) {
      return [];
    }
    return this.get('!EXTRACT').split('[EXTRACT]');
  }

  clearExtract(): void {
    this.extractHasEntries = false;
    this.vars.set('!EXTRACT', '');
  }

  bindDatasourceRow(row: string[], maxColumns?: number): void {
    const prevColCount = Array.from(this.vars.keys()).filter((k) =>
      /^!COL\d+$/.test(k),
    ).length;
    const boundCount = Math.max(row.length, maxColumns ?? 0, prevColCount);

    for (let i = 0; i < boundCount; i += 1) {
      this.vars.set(`!COL${i + 1}`, row[i] ?? '');
    }
  }

  getErrorIgnore(): boolean {
    return this.get('!ERRORIGNORE').toUpperCase() === 'YES';
  }

  getReplaySpeed(): ReplaySpeed {
    const speed = this.get('!REPLAYSPEED').toUpperCase();
    if (speed === 'FAST' || speed === 'MEDIUM' || speed === 'SLOW') {
      return speed;
    }
    return DEFAULT_SETTINGS.replaySpeed;
  }

  getTimeoutStepSec(): number {
    const parsed = Number(this.get('!TIMEOUT_STEP'));
    return Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : DEFAULT_SETTINGS.timeoutStepSec;
  }

  getTimeoutPageSec(): number {
    const parsed = Number(this.get('!TIMEOUT_PAGE'));
    return Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : DEFAULT_SETTINGS.timeoutPageSec;
  }

  getLoop(): number {
    const parsed = Number(this.get('!LOOP'));
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
  }

  getDatasourceLine(): number {
    const parsed = Number(this.get('!DATASOURCE_LINE'));
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
  }

  snapshot(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of this.vars.entries()) {
      result[key] = value;
    }
    return result;
  }
}
