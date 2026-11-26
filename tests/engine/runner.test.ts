import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DATASOURCES,
  DEFAULT_MACROS,
  DEFAULT_SETTINGS,
} from '../../src/shared/constants';
import type {
  CsvDatasource,
  DomCommandRequest,
  DomCommandResponse,
  ExtractRecord,
  LogEntry,
  MacroHostAdapter,
  PlaybackProgress,
  SaveAsRequest,
  TabAction,
} from '../../src/shared/types';
import { MacroRunner, parseCsv } from '../../src/engine';

interface MockHarness {
  adapter: MacroHostAdapter;
  urlGotos: Array<{ url: string; timeoutPageSec?: number }>;
  tabActions: TabAction[];
  refreshes: number;
  backs: number;
  clearCookiesCount: number;
  domCommands: DomCommandRequest[];
  saveAsRequests: SaveAsRequest[];
  extracts: ExtractRecord[];
  logs: LogEntry[];
  progresses: PlaybackProgress[];
}

function createMockHarness(options?: {
  datasources?: CsvDatasource[];
  domHandler?: (cmd: DomCommandRequest) => Promise<DomCommandResponse> | DomCommandResponse;
  urlHandler?: (url: string) => Promise<void> | void;
}): MockHarness {
  const urlGotos: MockHarness['urlGotos'] = [];
  const tabActions: TabAction[] = [];
  const domCommands: DomCommandRequest[] = [];
  const saveAsRequests: SaveAsRequest[] = [];
  const extracts: ExtractRecord[] = [];
  const logs: LogEntry[] = [];
  const progresses: PlaybackProgress[] = [];

  const dsMap = new Map<string, CsvDatasource>(
    (options?.datasources ?? DEFAULT_DATASOURCES).map((ds) => [
      ds.name.trim().toLowerCase(),
      ds,
    ]),
  );

  const harness: MockHarness = {
    urlGotos,
    tabActions,
    refreshes: 0,
    backs: 0,
    clearCookiesCount: 0,
    domCommands,
    saveAsRequests,
    extracts,
    logs,
    progresses,
    adapter: {
      async urlGoto(url, timeoutPageSec) {
        urlGotos.push({ url, timeoutPageSec });
        if (options?.urlHandler) {
          await options.urlHandler(url);
        }
      },
      async tabAction(action) {
        tabActions.push(action);
      },
      async refresh() {
        harness.refreshes += 1;
      },
      async back() {
        harness.backs += 1;
      },
      async execDomCommand(command) {
        domCommands.push(command);
        if (options?.domHandler) {
          return options.domHandler(command);
        }
        return { ok: true };
      },
      async saveAs(request) {
        saveAsRequests.push(request);
      },
      async loadDatasource(name) {
        return dsMap.get(name.trim().toLowerCase()) ?? null;
      },
      async clearCookies() {
        harness.clearCookiesCount += 1;
      },
      onLog(entry) {
        logs.push(entry);
      },
      onProgress(progress) {
        progresses.push(progress);
      },
      onExtract(record) {
        extracts.push(record);
      },
    },
  };

  return harness;
}

const FAST_SETTINGS = {
  ...DEFAULT_SETTINGS,
  replaySpeed: 'FAST' as const,
};

afterEach(() => {
  vi.useRealTimers();
});

describe('MacroRunner', () => {
  it('fails cleanly with error progress and error logs when macro has parse errors', async () => {
    const harness = createMockHarness();
    const runner = new MacroRunner(harness.adapter);

    const progress = await runner.run({
      macroId: 'm-bad',
      macroName: 'Bad.iim',
      content: 'VERSION BUILD=1011\nBADCOMMAND Foo=1',
      settings: FAST_SETTINGS,
    });

    expect(progress.status).toBe('error');
    expect(progress.currentLine).toBe(2);
    expect(progress.errorMessage).toContain('Unknown command: BADCOMMAND');
    expect(harness.logs.some((l) => l.level === 'error')).toBe(true);
    expect(runner.getProgress()).toEqual(progress);
  });

  it('executes FillFormDemo.iim and ExtractDemo.iim from DEFAULT_MACROS', async () => {
    const fillDemo = DEFAULT_MACROS.find((m) => m.name === 'FillFormDemo.iim')!;
    const extractDemo = DEFAULT_MACROS.find((m) => m.name === 'ExtractDemo.iim')!;

    const fillHarness = createMockHarness();
    const fillRunner = new MacroRunner(fillHarness.adapter);
    const fillResult = await fillRunner.run({
      macroId: fillDemo.id,
      macroName: fillDemo.name,
      content: fillDemo.content.replace('WAIT SECONDS=1', 'WAIT SECONDS=0'),
      settings: FAST_SETTINGS,
    });

    expect(fillResult.status).toBe('completed');
    expect(fillHarness.tabActions).toEqual([{ action: 'SELECT', index: 1 }]);
    expect(fillHarness.urlGotos[0]?.url).toBe('https://httpbin.org/forms/post');
    const tagCmds = fillHarness.domCommands.filter((c) => c.kind === 'TAG');
    expect(tagCmds).toHaveLength(5);
    expect(tagCmds[0]).toMatchObject({
      kind: 'TAG',
      content: 'Ada Lovelace',
    });
    expect(tagCmds[4]).toMatchObject({
      kind: 'TAG',
      content: 'Automated via iMacRos on macOS',
    });

    const extractHarness = createMockHarness({
      domHandler: (cmd) => {
        if (cmd.kind === 'TAG' && cmd.type === 'H1') {
          return { ok: true, extracted: 'Example Domain' };
        }
        return { ok: false, error: 'Missing element' };
      },
    });
    const extractRunner = new MacroRunner(extractHarness.adapter);
    const extractResult = await extractRunner.run({
      macroId: extractDemo.id,
      macroName: extractDemo.name,
      content: extractDemo.content,
      settings: FAST_SETTINGS,
    });

    expect(extractResult.status).toBe('completed');
    expect(extractHarness.extracts).toHaveLength(1);
    expect(extractHarness.extracts[0].values).toEqual([
      'Example Domain',
      '#EANF#',
    ]);
    expect(extractHarness.saveAsRequests).toHaveLength(1);
    expect(extractHarness.saveAsRequests[0]).toMatchObject({
      type: 'EXTRACT',
      folder: '*',
      content: 'Example Domain,#EANF#',
    });
    expect(extractHarness.saveAsRequests[0].file).toMatch(
      /^extract_\d{8}_\d{6}\.csv$/,
    );
    expect(extractHarness.logs.filter((l) => l.level === 'extract')).toHaveLength(2);
  });

  it('plays LoopCsvDemo.iim across 4 loops using contacts.csv', async () => {
    const loopDemo = DEFAULT_MACROS.find((m) => m.name === 'LoopCsvDemo.iim')!;
    const harness = createMockHarness();
    const runner = new MacroRunner(harness.adapter);

    const result = await runner.run({
      macroId: loopDemo.id,
      macroName: loopDemo.name,
      content: loopDemo.content.replace('WAIT SECONDS=0.5', 'WAIT SECONDS=0'),
      startLoop: 1,
      maxLoops: 4,
      settings: FAST_SETTINGS,
    });

    expect(result.status).toBe('completed');
    expect(result.currentLoop).toBe(4);
    expect(result.maxLoops).toBe(4);

    const nameInputs = harness.domCommands.filter(
      (c) => c.kind === 'TAG' && c.attr === 'NAME:custname',
    );
    const commentInputs = harness.domCommands.filter(
      (c) => c.kind === 'TAG' && c.attr === 'NAME:comments',
    );

    expect(nameInputs.map((c) => (c.kind === 'TAG' ? c.content : ''))).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
      'Alan Turing',
      'Margaret Hamilton',
    ]);
    expect(commentInputs.map((c) => (c.kind === 'TAG' ? c.content : ''))).toEqual([
      'Mathematician - London',
      'Rear Admiral - New York',
      'Computer Scientist - Manchester',
      'Systems Engineer - Cambridge',
    ]);
  });

  it('parses rawCsv fallback datasource and errors on missing datasource or out-of-range row', async () => {
    const rawCsvDs: CsvDatasource = {
      id: 'ds-raw',
      name: 'raw.csv',
      rawCsv: 'item;price\nApple;2\nBanana;3',
      headers: [],
      rows: [],
      delimiter: '',
      updatedAt: 1,
    };

    const harness = createMockHarness({
      datasources: [rawCsvDs],
    });
    const runner = new MacroRunner(harness.adapter);

    const okResult = await runner.run({
      macroName: 'RawCsv.iim',
      content: [
        'SET !DATASOURCE raw.csv',
        'SET !DATASOURCE_LINE 2',
        'TAG POS=1 TYPE=INPUT ATTR=NAME:item CONTENT={{!COL1}}:{{!COL2}}',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    expect(okResult.status).toBe('completed');
    expect(harness.domCommands[0]).toMatchObject({
      kind: 'TAG',
      content: 'Banana:3',
    });

    const missingResult = await runner.run({
      macroName: 'MissingDs.iim',
      content: 'SET !DATASOURCE nope.csv',
      settings: FAST_SETTINGS,
    });
    expect(missingResult.status).toBe('error');
    expect(missingResult.errorMessage).toContain('Datasource not found');

    const oobResult = await runner.run({
      macroName: 'OutOfBounds.iim',
      content: ['SET !DATASOURCE raw.csv', 'SET !DATASOURCE_LINE 99'].join('\n'),
      settings: FAST_SETTINGS,
    });
    expect(oobResult.status).toBe('error');
    expect(oobResult.errorMessage).toContain('out of range');
  });

  it('tracks FRAME state and resets it on FRAME F=0, URL GOTO, and TAB', async () => {
    const harness = createMockHarness();
    const runner = new MacroRunner(harness.adapter);

    const result = await runner.run({
      macroName: 'FrameTest.iim',
      content: [
        'FRAME F=2',
        'TAG POS=1 TYPE=BUTTON ATTR=ID:a',
        'FRAME NAME=sidebar',
        'TAG POS=1 TYPE=BUTTON ATTR=ID:b',
        'FRAME F=0',
        'TAG POS=1 TYPE=BUTTON ATTR=ID:c',
        'FRAME F=1',
        'URL GOTO=https://example.com',
        'TAG POS=1 TYPE=BUTTON ATTR=ID:d',
        'FRAME F=3',
        'TAB T=2',
        'TAG POS=1 TYPE=BUTTON ATTR=ID:e',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    expect(result.status).toBe('completed');
    const tags = harness.domCommands.filter((c) => c.kind === 'TAG');
    expect(tags.map((t) => t.frameSelector)).toEqual([
      { index: 2 },
      { name: 'sidebar' },
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('executes TAB, REFRESH, BACK, CLEAR, EVENT/EVENTS, PROMPT, ONDIALOG, and non-EXTRACT SAVEAS', async () => {
    const harness = createMockHarness({
      domHandler: (cmd) => {
        if (cmd.kind === 'PROMPT') {
          return { ok: true, promptValue: 'UserInput42' };
        }
        return { ok: true };
      },
    });
    const runner = new MacroRunner(harness.adapter);

    const result = await runner.run({
      macroName: 'AllCommands.iim',
      content: [
        'TAB OPEN URL=https://example.org',
        'TAB CLOSE',
        'TAB CLOSEALLOTHERS',
        'REFRESH',
        'BACK',
        'CLEAR',
        'ONDIALOG POS=1 BUTTON=OK CONTENT=Confirm',
        'EVENT TYPE=CLICK SELECTOR="#btn" BUTTON=0 MODIFIERS=ctrl',
        'EVENTS TYPE=MOUSEMOVE POINTS="(10,20),(30,40)"',
        'EVENT TYPE=KEYPRESS SELECTOR="#inp" CHAR="a" KEY=65',
        'PROMPT "Enter code:" !VAR1 "default"',
        'TAG POS=1 TYPE=INPUT ATTR=NAME:code CONTENT={{!VAR1}}',
        'SAVEAS TYPE=PNG FOLDER=* FILE=shot.png',
        'SAVEAS TYPE=TXT FOLDER=* FILE=page.txt',
        'SAVEAS TYPE=HTM FOLDER=* FILE=page.htm',
        'SAVEAS TYPE=CPL FOLDER=* FILE=page.pdf',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    expect(result.status).toBe('completed');
    expect(harness.tabActions).toEqual([
      { action: 'OPEN', url: 'https://example.org' },
      { action: 'CLOSE' },
      { action: 'CLOSEALLOTHERS' },
    ]);
    expect(harness.refreshes).toBe(1);
    expect(harness.backs).toBe(1);
    expect(harness.clearCookiesCount).toBe(1);

    expect(harness.domCommands[0]).toMatchObject({
      kind: 'ONDIALOG',
      pos: 1,
      button: 'OK',
      content: 'Confirm',
    });
    expect(harness.domCommands[1]).toMatchObject({
      kind: 'EVENT',
      eventType: 'CLICK',
      selector: '#btn',
      button: 0,
      modifiers: 'ctrl',
    });
    expect(harness.domCommands[2]).toMatchObject({
      kind: 'EVENT',
      eventType: 'MOUSEMOVE',
      point: { x: 10, y: 20 },
    });
    expect(harness.domCommands[3]).toMatchObject({
      kind: 'EVENT',
      eventType: 'MOUSEMOVE',
      point: { x: 30, y: 40 },
    });
    expect(harness.domCommands[4]).toMatchObject({
      kind: 'EVENT',
      eventType: 'KEYPRESS',
      char: 'a',
      key: 65,
    });
    expect(harness.domCommands[5]).toMatchObject({
      kind: 'PROMPT',
      message: 'Enter code:',
      defaultValue: 'default',
    });
    expect(harness.domCommands[6]).toMatchObject({
      kind: 'TAG',
      content: 'UserInput42',
    });

    expect(harness.saveAsRequests.map((r) => r.type)).toEqual([
      'PNG',
      'TXT',
      'HTM',
      'CPL',
    ]);
  });

  it('honors !ERRORIGNORE YES vs NO on failing commands', async () => {
    const harness = createMockHarness({
      domHandler: (cmd) => {
        if (cmd.kind === 'TAG' && cmd.attr === 'ID:missing') {
          return { ok: false, error: 'Element not found' };
        }
        return { ok: true };
      },
    });
    const runner = new MacroRunner(harness.adapter);

    const ignored = await runner.run({
      macroName: 'IgnoreErrors.iim',
      content: [
        'SET !ERRORIGNORE YES',
        'TAG POS=1 TYPE=DIV ATTR=ID:missing',
        'TAG POS=1 TYPE=DIV ATTR=ID:present',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    expect(ignored.status).toBe('completed');
    expect(harness.domCommands).toHaveLength(2);
    expect(harness.logs.some((l) => l.level === 'warn')).toBe(true);

    const strict = await runner.run({
      macroName: 'StrictErrors.iim',
      content: [
        'SET !ERRORIGNORE NO',
        'TAG POS=1 TYPE=DIV ATTR=ID:missing',
        'TAG POS=1 TYPE=DIV ATTR=ID:never',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    expect(strict.status).toBe('error');
    expect(strict.errorMessage).toContain('Element not found');
    expect(harness.domCommands).toHaveLength(3);
  });

  it('supports PAUSE command, external pause/resume, and stop during WAIT', async () => {
    vi.useFakeTimers();

    const harness = createMockHarness();
    const runner = new MacroRunner(harness.adapter);

    const pauseMacroPromise = runner.run({
      macroName: 'PauseMacro.iim',
      content: [
        'TAG POS=1 TYPE=INPUT ATTR=ID:first',
        'PAUSE',
        'TAG POS=1 TYPE=INPUT ATTR=ID:second',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(runner.getProgress().status).toBe('paused');
    expect(harness.domCommands).toHaveLength(1);

    runner.resume();
    const pauseResult = await pauseMacroPromise;
    expect(pauseResult.status).toBe('completed');
    expect(harness.domCommands).toHaveLength(2);

    // Pause mid-WAIT, advance time while paused, resume remaining duration, then stop during next WAIT.
    const waitHarness = createMockHarness();
    const waitRunner = new MacroRunner(waitHarness.adapter);
    const waitPromise = waitRunner.run({
      macroName: 'WaitControl.iim',
      content: [
        'WAIT SECONDS=2',
        'TAG POS=1 TYPE=DIV ATTR=ID:afterWait1',
        'WAIT SECONDS=5',
        'TAG POS=1 TYPE=DIV ATTR=ID:afterWait2',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    await vi.advanceTimersByTimeAsync(500);
    waitRunner.pause();
    expect(waitRunner.getProgress().status).toBe('paused');

    // Time passing while paused must not complete the WAIT.
    await vi.advanceTimersByTimeAsync(5000);
    expect(waitHarness.domCommands).toHaveLength(0);

    waitRunner.resume();
    await vi.advanceTimersByTimeAsync(1499);
    expect(waitHarness.domCommands).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(waitHarness.domCommands).toHaveLength(1);

    // Stop while inside the second WAIT SECONDS=5.
    waitRunner.stop();
    const stoppedResult = await waitPromise;
    expect(stoppedResult.status).toBe('stopped');
    expect(waitHarness.domCommands).toHaveLength(1);
  });

  it('applies !REPLAYSPEED pacing (FAST 0ms, MEDIUM 200ms, SLOW 800ms)', async () => {
    vi.useFakeTimers();

    const harness = createMockHarness();
    const runner = new MacroRunner(harness.adapter);

    const runPromise = runner.run({
      macroName: 'SpeedTest.iim',
      content: [
        'SET !REPLAYSPEED MEDIUM',
        'TAG POS=1 TYPE=DIV ATTR=ID:one',
        'SET !REPLAYSPEED SLOW',
        'TAG POS=1 TYPE=DIV ATTR=ID:two',
      ].join('\n'),
      settings: FAST_SETTINGS,
    });

    // Line 1 sets MEDIUM -> pauses 200ms after line 1 before line 2.
    await vi.advanceTimersByTimeAsync(199);
    expect(harness.domCommands).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.domCommands).toHaveLength(1);

    // After line 2 (MEDIUM: 200ms) -> line 3 sets SLOW (800ms) -> line 4 executes.
    await vi.advanceTimersByTimeAsync(200);
    await vi.advanceTimersByTimeAsync(799);
    expect(harness.domCommands).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.domCommands).toHaveLength(2);

    // Final SLOW pacing after line 4 completes.
    await vi.advanceTimersByTimeAsync(800);
    const result = await runPromise;
    expect(result.status).toBe('completed');
  });

  it('re-exports parseCsv compatibility matching CsvDatasource format', () => {
    const parsed = parseCsv(DEFAULT_DATASOURCES[0].rawCsv);
    expect(parsed.headers).toEqual(['name', 'email', 'role', 'city']);
    expect(parsed.rows).toHaveLength(4);
  });
});
