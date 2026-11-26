import { describe, expect, it } from 'vitest';
import { DEFAULT_MACROS } from '../../src/shared/constants';
import { decodeIimText, parseIim } from '../../src/engine';

describe('decodeIimText', () => {
  it('decodes <SP>, <BR>, and <TAB> case-insensitively', () => {
    expect(decodeIimText('Ada<SP>Lovelace')).toBe('Ada Lovelace');
    expect(decodeIimText('Line1<br>Line2<TAB>Col2<sp>End')).toBe(
      'Line1\nLine2\tCol2 End',
    );
  });

  it('leaves unrelated angle-bracket text untouched', () => {
    expect(decodeIimText('<div>{{!COL1}}</div>')).toBe('<div>{{!COL1}}</div>');
  });
});

describe('parseIim', () => {
  it('ignores blank lines and parses comments with 1-based line numbers', () => {
    const source = [
      '',
      "  ' First comment",
      '',
      'REFRESH',
      "' Second comment",
    ].join('\n');

    const result = parseIim(source);
    expect(result.errors).toEqual([]);
    expect(result.commands).toHaveLength(3);
    expect(result.commands[0]).toEqual({
      lineNumber: 2,
      raw: "  ' First comment",
      type: 'COMMENT',
      params: {},
      args: ['First comment'],
    });
    expect(result.commands[1].lineNumber).toBe(4);
    expect(result.commands[1].type).toBe('REFRESH');
    expect(result.commands[2].lineNumber).toBe(5);
    expect(result.commands[2].args).toEqual(['Second comment']);
  });

  it('parses all supported IimCommandType commands and complex parameter values', () => {
    const source = [
      'VERSION BUILD=1011 RECORDER=CR',
      'TAB T=1',
      'TAB OPEN NEW URL=https://example.org',
      'TAB CLOSE',
      'TAB CLOSEALLOTHERS',
      'URL GOTO=https://example.com/?a=1&b=2',
      'FRAME F=2',
      'FRAME NAME=authFrame',
      'TAG POS=1 TYPE=INPUT:TEXT FORM=ACTION:* ATTR=NAME:q&&CLASS:box* CONTENT=hello<SP>world',
      'EVENT TYPE=CLICK SELECTOR="HTML>BODY>DIV:nth-child(2) > BUTTON" BUTTON=0',
      'EVENTS TYPE=KEYPRESS SELECTOR="INPUT[name=\\"q\\"]" CHARS="hello world" MODIFIERS=ctrl',
      'WAIT SECONDS=1.5',
      'REFRESH',
      'BACK',
      'SET !VAR1 hello=world',
      'SET !VAR2 ""',
      'SET !VAR3 EVAL("2 + (3 * 4)")',
      'ADD !VAR3 5',
      'SAVEAS TYPE=EXTRACT FOLDER=* FILE=out_{{!NOW:yyyymmdd}}.csv',
      'PROMPT "Enter your name:" !VAR4 "Ada"',
      'PAUSE',
      'CLEAR',
      'ONDIALOG POS=1 BUTTON=YES CONTENT=Confirmed',
    ].join('\n');

    const result = parseIim(source);
    expect(result.errors).toEqual([]);
    expect(result.commands.map((c) => c.type)).toEqual([
      'VERSION',
      'TAB',
      'TAB',
      'TAB',
      'TAB',
      'URL',
      'FRAME',
      'FRAME',
      'TAG',
      'EVENT',
      'EVENTS',
      'WAIT',
      'REFRESH',
      'BACK',
      'SET',
      'SET',
      'SET',
      'ADD',
      'SAVEAS',
      'PROMPT',
      'PAUSE',
      'CLEAR',
      'ONDIALOG',
    ]);

    const urlCmd = result.commands[5];
    expect(urlCmd.params).toEqual({ GOTO: 'https://example.com/?a=1&b=2' });

    const tagCmd = result.commands[8];
    expect(tagCmd.params).toEqual({
      POS: '1',
      TYPE: 'INPUT:TEXT',
      FORM: 'ACTION:*',
      ATTR: 'NAME:q&&CLASS:box*',
      CONTENT: 'hello world',
    });

    const eventCmd = result.commands[9];
    expect(eventCmd.params).toEqual({
      TYPE: 'CLICK',
      SELECTOR: 'HTML>BODY>DIV:nth-child(2) > BUTTON',
      BUTTON: '0',
    });

    const eventsCmd = result.commands[10];
    expect(eventsCmd.params).toEqual({
      TYPE: 'KEYPRESS',
      SELECTOR: 'INPUT[name="q"]',
      CHARS: 'hello world',
      MODIFIERS: 'ctrl',
    });

    expect(result.commands[14].args).toEqual(['!VAR1', 'hello=world']);
    expect(result.commands[15].args).toEqual(['!VAR2', '']);
    expect(result.commands[16].args).toEqual(['!VAR3', 'EVAL("2 + (3 * 4)")']);
    expect(result.commands[17].args).toEqual(['!VAR3', '5']);
    expect(result.commands[19].args).toEqual(['Enter your name:', '!VAR4', 'Ada']);
  });

  it('parses all DEFAULT_MACROS cleanly with zero errors', () => {
    for (const macro of DEFAULT_MACROS) {
      const result = parseIim(macro.content);
      expect(result.errors).toEqual([]);
      expect(result.commands.length).toBeGreaterThan(0);
    }
  });

  it('reports clear parse errors for unknown commands, unterminated syntax, and missing required params', () => {
    const invalidSource = [
      'FOOBAR X=1',
      'URL',
      'TAG POS=1',
      'TAG TYPE=INPUT:TEXT',
      'WAIT',
      'SET !VAR1',
      'ADD',
      'SAVEAS FILE=out.csv',
      'SAVEAS TYPE=UNKNOWN',
      'FRAME',
      'TAB',
      'EVENT SELECTOR=#btn',
      'PROMPT',
      'ONDIALOG POS=1',
      'SET !VAR1 "unterminated',
      'SET !VAR1 EVAL("1 + 2"',
    ].join('\n');

    const result = parseIim(invalidSource);
    expect(result.commands).toEqual([]);
    expect(result.errors).toHaveLength(16);
    expect(result.errors[0]).toMatchObject({
      lineNumber: 1,
      message: 'Unknown command: FOOBAR',
    });
    expect(result.errors[1].message).toContain('GOTO');
    expect(result.errors[2].message).toContain('TYPE');
    expect(result.errors[3].message).toContain('POS');
    expect(result.errors[4].message).toContain('SECONDS');
    expect(result.errors[5].message).toContain('SET');
    expect(result.errors[6].message).toContain('ADD');
    expect(result.errors[7].message).toContain('TYPE');
    expect(result.errors[8].message).toContain('Unsupported SAVEAS TYPE');
    expect(result.errors[14].message).toContain('Unterminated quoted string');
    expect(result.errors[15].message).toContain('Unterminated EVAL');
  });
});
