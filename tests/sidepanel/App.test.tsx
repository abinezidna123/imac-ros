import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllStorage,
  getSettings,
  listExtractRecords,
  listMacros,
  seedInitialDataIfEmpty,
} from '../../src/shared/storage';
import type { RuntimeMessage } from '../../src/shared/types';
import { App } from '../../src/sidepanel/App';
import { Header } from '../../src/sidepanel/components/Header';
import {
  createChromeMacroHostAdapter,
  sendRuntimeMessage,
} from '../../src/sidepanel/chrome-adapter';

describe('iMacRos Side Panel UI', () => {
  beforeEach(async () => {
    await clearAllStorage();
    document.documentElement.className = '';
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('seeds and renders Demos folder with all 3 demo macros', async () => {
    render(<App />);

    expect(await screen.findByText('Demos')).toBeInTheDocument();
    expect(screen.getByText('My Macros')).toBeInTheDocument();
    expect(screen.getAllByText('FillFormDemo.iim').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('ExtractDemo.iim')).toBeInTheDocument();
    expect(screen.getByText('LoopCsvDemo.iim')).toBeInTheDocument();
  });

  it('switches cleanly across all 5 tabs (Play, Record, Edit, Data, Settings)', async () => {
    render(<App />);
    await screen.findByText('Demos');

    fireEvent.click(screen.getByRole('tab', { name: 'Record' }));
    expect(screen.getByRole('button', { name: 'Start Recording' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    expect(screen.getByLabelText('Macro code editor')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Data' }));
    expect(screen.getByText('CSV Datasources (!DATASOURCE)')).toBeInTheDocument();
    expect(screen.getByText('Extracted Data (!EXTRACT)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByText('Playback & Recorder Defaults')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Play (Loop)' })).toBeInTheDocument();
  });

  it('creates a new macro, edits its content in EditTab, and persists changes to storage', async () => {
    render(<App />);
    await screen.findByText('Demos');

    fireEvent.click(screen.getByRole('button', { name: 'New Macro' }));
    const nameInput = screen.getByLabelText('New Macro Name');
    fireEvent.change(nameInput, { target: { value: 'CustomFlow' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(screen.getAllByText('CustomFlow.iim').length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    const editor = screen.getByLabelText('Macro code editor') as HTMLTextAreaElement;
    const updatedScript =
      'VERSION BUILD=1011 RECORDER=CR\nURL GOTO=https://example.org\nWAIT SECONDS=2';
    fireEvent.change(editor, { target: { value: updatedScript } });

    expect(screen.getByText('Unsaved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      const savedMacros = await listMacros();
      const custom = savedMacros.find((m) => m.name === 'CustomFlow.iim');
      expect(custom).toBeDefined();
      expect(custom?.content).toBe(updatedScript);
    });
  });

  it('displays seeded contacts.csv in DataTab with {{!COL1}} column headers', async () => {
    render(<App />);
    await screen.findByText('Demos');

    fireEvent.click(screen.getByRole('tab', { name: 'Data' }));

    expect(await screen.findByText('contacts.csv')).toBeInTheDocument();
    expect(screen.getByText('{{!COL1}}')).toBeInTheDocument();
    expect(screen.getByText('{{!COL2}}')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });

  it('updates settings in SettingsTab, persists them, and applies dark theme', async () => {
    render(<App />);
    await screen.findByText('Demos');

    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));

    fireEvent.change(screen.getByLabelText('Replay Speed'), {
      target: { value: 'FAST' },
    });
    fireEvent.change(screen.getByLabelText('Default !TIMEOUT_STEP (s)'), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('switch', { name: 'Default !ERRORIGNORE' }));
    fireEvent.change(screen.getByLabelText('Theme'), {
      target: { value: 'dark' },
    });

    await waitFor(async () => {
      const stored = await getSettings();
      expect(stored.replaySpeed).toBe('FAST');
      expect(stored.timeoutStepSec).toBe(12);
      expect(stored.errorIgnore).toBe(true);
      expect(stored.theme).toBe('dark');
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    });
  });

  it('opens tutorial.html via chrome.tabs.create from Header and SettingsTab launchers', async () => {
    const createMock = vi.fn(async () => ({ id: 99 }));
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://ext-id-123/${path}`,
      },
      tabs: {
        create: createMock,
      },
    });

    render(<App />);
    await screen.findByText('Demos');

    fireEvent.click(screen.getByRole('button', { name: 'Buka Tutorial & Panduan' }));
    await waitFor(() => {
      expect(createMock).toHaveBeenCalledWith({
        url: 'chrome-extension://ext-id-123/tutorial.html',
      });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(
      screen.getByRole('button', { name: /Buka Tutorial & Panduan Lengkap \(HTML\)/i }),
    );
    await waitFor(() => {
      expect(createMock).toHaveBeenCalledTimes(2);
      expect(createMock).toHaveBeenLastCalledWith({
        url: 'chrome-extension://ext-id-123/tutorial.html',
      });
    });
  });

  it('supports optional onOpenTutorial prop in Header without breaking default behavior', () => {
    const customHandler = vi.fn();
    render(
      <Header
        progress={{
          status: 'running',
          macroId: 'm1',
          macroName: 'Demo.iim',
          currentLoop: 1,
          maxLoops: 3,
          currentLine: 2,
          totalLines: 5,
        }}
        isRecording={false}
        theme="light"
        onStopPlayback={vi.fn()}
        onStopRecording={vi.fn()}
        onCycleTheme={vi.fn()}
        onOpenTutorial={customHandler}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Buka Tutorial & Panduan' }));
    expect(customHandler).toHaveBeenCalledTimes(1);
  });
});

describe('chrome-adapter', () => {
  beforeEach(async () => {
    await clearAllStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns clean fallback error when chrome.runtime is unavailable', async () => {
    const res = await sendRuntimeMessage({ type: 'GET_ACTIVE_TAB' });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('unavailable');
  });

  it('forwards commands via chrome.runtime.sendMessage, resolves datasources, and saves extracts', async () => {
    await seedInitialDataIfEmpty();

    const sentMessages: RuntimeMessage[] = [];
    const sendMessageMock = vi.fn(async (msg: RuntimeMessage) => {
      sentMessages.push(msg);
      if (msg.type === 'CAPTURE_SCREENSHOT') {
        return { ok: true, data: { dataUrl: 'data:image/png;base64,ZmFrZQ==' } };
      }
      if (msg.type === 'EXEC_DOM_COMMAND' && msg.command.kind === 'TAG' && msg.command.extract) {
        return { ok: true, data: { ok: true, extracted: '<html><body>Captured</body></html>' } };
      }
      return { ok: true, data: { ok: true } };
    });

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: sendMessageMock,
      },
    });

    const onLog = vi.fn();
    const onProgress = vi.fn();
    const onExtract = vi.fn();

    const adapter = createChromeMacroHostAdapter({
      onLog,
      onProgress,
      onExtract,
    });

    await adapter.urlGoto('https://example.com', 30);
    await adapter.saveAs({ type: 'PNG', folder: '*', file: 'shot' });
    await adapter.saveAs({
      type: 'EXTRACT',
      folder: 'exports',
      file: 'rows.csv',
      content: 'a,b\n1,2',
    });

    const ds = await adapter.loadDatasource('contacts.csv');
    expect(ds?.headers).toEqual(['name', 'email', 'role', 'city']);

    adapter.onExtract({
      id: 'ext-1',
      timestamp: 1700000000000,
      macroName: 'ExtractDemo.iim',
      loop: 1,
      values: ['Example Domain'],
    });

    await waitFor(async () => {
      const storedExtracts = await listExtractRecords();
      expect(storedExtracts).toHaveLength(1);
      expect(storedExtracts[0].values).toEqual(['Example Domain']);
    });

    expect(sentMessages.map((m) => m.type)).toEqual([
      'URL_GOTO',
      'CAPTURE_SCREENSHOT',
      'SAVE_DOWNLOAD',
      'SAVE_DOWNLOAD',
    ]);
    expect(onExtract).toHaveBeenCalledTimes(1);

    // Non-EXTRACT SAVEAS (HTM/TXT) without pre-supplied content fetches page DOM first
    await adapter.saveAs({ type: 'HTM', folder: '*', file: 'page.htm' });
    const lastTwo = sentMessages.slice(-2);
    expect(lastTwo[0]).toMatchObject({
      type: 'EXEC_DOM_COMMAND',
      command: { kind: 'TAG', type: 'HTML', extract: 'HTM' },
    });
    expect(lastTwo[1]).toMatchObject({
      type: 'SAVE_DOWNLOAD',
      filename: 'page.htm',
      content: '<html><body>Captured</body></html>',
    });
  });
});
