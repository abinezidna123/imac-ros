import { describe, expect, it } from 'vitest';
import {
  VariableStore,
  evaluateSafeExpression,
  formatNowToken,
} from '../../src/engine';

describe('formatNowToken', () => {
  it('formats yyyy, yy, mm, dd, hh, nn, ss tokens accurately', () => {
    const fixedDate = new Date(2026, 3, 7, 9, 5, 3); // 2026-04-07 09:05:03 local
    expect(formatNowToken('yyyymmdd_hhnnss', fixedDate)).toBe('20260407_090503');
    expect(formatNowToken('YY-MM-DD HH:NN:SS', fixedDate)).toBe('26-04-07 09:05:03');
    expect(formatNowToken('', fixedDate)).toBe('20260407_090503');
  });
});

describe('evaluateSafeExpression', () => {
  it('supports string methods and arithmetic without eval or new Function', () => {
    expect(evaluateSafeExpression('"  Hello World  ".trim().toLowerCase()')).toBe(
      'hello world',
    );
    expect(evaluateSafeExpression('"\'  Ada  \'.trim().toUpperCase()"')).toBe(
      'ADA',
    );
    expect(
      evaluateSafeExpression('"\'foo-bar-foo\'.replace(\'foo\', \'baz\')"'),
    ).toBe('baz-bar-foo');
    expect(
      evaluateSafeExpression('"\'foo-bar-foo\'.replace(/foo/gi, \'baz\')"'),
    ).toBe('baz-bar-baz');
    expect(evaluateSafeExpression('"2 + 3 * 4 - 1"')).toBe('13');
    expect(evaluateSafeExpression('"(2 + 3) * (8 / 2)"')).toBe('20');
    expect(evaluateSafeExpression('"-5 + 12 % 5"')).toBe('-3');
    expect(evaluateSafeExpression('"  hi  ".trim()')).toBe('hi');
    expect(evaluateSafeExpression('"abcdef".slice(1, 4)')).toBe('bcd');
    expect(evaluateSafeExpression('"abcdef".length')).toBe('6');
  });

  it('rejects disallowed identifiers, unsafe methods, and division by zero', () => {
    expect(() => evaluateSafeExpression('"alert(1)"')).toThrow();
    expect(() => evaluateSafeExpression('"window.location"')).toThrow();
    expect(() => evaluateSafeExpression('"10 / 0"')).toThrow(/zero/i);
    expect(() => evaluateSafeExpression('"\'abc\'.constructor()"')).toThrow();
  });
});

describe('VariableStore', () => {
  it('initializes built-in variables from defaults, settings, and initialVariables', () => {
    const store = new VariableStore({
      settings: {
        errorIgnore: true,
        timeoutStepSec: 12,
        timeoutPageSec: 45,
        replaySpeed: 'FAST',
      },
      initialVariables: {
        '!VAR1': 'seed',
        custom_key: 'custom-val',
      },
    });

    expect(store.get('!LOOP')).toBe('1');
    expect(store.get('!DATASOURCE_LINE')).toBe('1');
    expect(store.get('!ERRORIGNORE')).toBe('YES');
    expect(store.get('!TIMEOUT_STEP')).toBe('12');
    expect(store.get('!TIMEOUT_PAGE')).toBe('45');
    expect(store.get('!REPLAYSPEED')).toBe('FAST');
    expect(store.get('!VAR0')).toBe('');
    expect(store.get('!var1')).toBe('seed');
    expect(store.get('CUSTOM_KEY')).toBe('custom-val');
  });

  it('interpolates multiple, nested, and !NOW tokens', () => {
    const fixedDate = new Date(2026, 10, 27, 14, 8, 9);
    const store = new VariableStore({
      nowProvider: () => fixedDate,
    });
    store.set('!LOOP', '2');
    store.set('!VAR2', 'Ada');
    store.set('GREETING', 'Hello');

    expect(
      store.interpolate('{{GREETING}} {{!VAR{{!LOOP}}}} at {{!NOW:yyyy-mm-dd_hhnnss}}'),
    ).toBe('Hello Ada at 2026-11-27_140809');
    expect(store.interpolate('{{!NOW}}')).toBe('20261127_140809');
  });

  it('enforces SET semantics for built-ins and EVAL(...)', () => {
    const store = new VariableStore();

    store.appendExtract('First');
    expect(store.get('!EXTRACT')).toBe('First');
    expect(store.set('!EXTRACT', 'NULL')).toBe('');
    expect(store.getExtractValues()).toEqual([]);

    expect(store.set('!ERRORIGNORE', 'yes')).toBe('YES');
    expect(() => store.set('!ERRORIGNORE', 'MAYBE')).toThrow();

    expect(store.set('!REPLAYSPEED', 'slow')).toBe('SLOW');
    expect(() => store.set('!REPLAYSPEED', 'TURBO')).toThrow();

    expect(store.set('!TIMEOUT_STEP', '10')).toBe('10');
    expect(() => store.set('!TIMEOUT_STEP', '-1')).toThrow();

    store.set('!VAR0', '  Mixed Case  ');
    expect(store.set('!VAR1', 'EVAL("\'{{!VAR0}}\'.trim().toLowerCase()")')).toBe(
      'mixed case',
    );
    expect(store.set('!VAR2', 'EVAL("{{!LOOP}} * 5 + 2")')).toBe('7');
  });

  it('handles ADD for numeric addition, string concatenation, and !EXTRACT appends', () => {
    const store = new VariableStore();

    store.set('!VAR1', '10');
    expect(store.add('!VAR1', '2.5')).toBe('12.5');

    store.set('!VAR2', 'Hello');
    expect(store.add('!VAR2', ' World')).toBe('Hello World');

    expect(store.add('!EXTRACT', '')).toBe('');
    expect(store.add('!EXTRACT', 'Second')).toBe('[EXTRACT]Second');
    expect(store.getExtractValues()).toEqual(['', 'Second']);
  });

  it('binds datasource rows to !COL1..n and clears unused trailing columns', () => {
    const store = new VariableStore();

    store.bindDatasourceRow(['Ada', 'ada@analytical.io', 'Mathematician', 'London']);
    expect(store.get('!COL1')).toBe('Ada');
    expect(store.get('!COL4')).toBe('London');

    store.bindDatasourceRow(['Grace', 'grace@compiler.org'], 4);
    expect(store.get('!COL1')).toBe('Grace');
    expect(store.get('!COL2')).toBe('grace@compiler.org');
    expect(store.get('!COL3')).toBe('');
    expect(store.get('!COL4')).toBe('');
  });
});
