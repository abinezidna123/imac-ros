import { Code2, Database, Play, Radio, Settings, Store } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MacroRunner } from '../engine';
import { DEFAULT_SETTINGS } from '../shared/constants';
import type { ImportedMacroFile } from '../shared/fs-sync';
import {
  clearExtractRecords,
  createFolder,
  createMacro,
  deleteDatasource,
  deleteFolder,
  deleteMacro,
  getSettings,
  listDatasources,
  listExtractRecords,
  listFolders,
  listMacros,
  renameFolder,
  resetSettings,
  saveDatasource,
  seedInitialDataIfEmpty,
  updateMacro,
  updateSettings,
} from '../shared/storage';
import type {
  CsvDatasource,
  ExtractRecord,
  LogEntry,
  MacroFolder,
  MacroItem,
  PlaybackProgress,
  PlaybackSettings,
} from '../shared/types';
import {
  addRuntimeMessageListener,
  createChromeMacroHostAdapter,
  sendRuntimeMessage,
  type ChromeAdapterCallbacks,
} from './chrome-adapter';
import { DataTab } from './components/DataTab';
import { EditTab } from './components/EditTab';
import { Header } from './components/Header';
import { PlayTab } from './components/PlayTab';
import { RecordTab } from './components/RecordTab';
import { SettingsTab } from './components/SettingsTab';
import { MarketplaceTab } from './components/marketplace/MarketplaceTab';
import { ensureIimExtension } from './utils/iim-highlight';

type SidePanelTab =
  | 'play'
  | 'record'
  | 'edit'
  | 'data'
  | 'settings'
  | 'marketplace';

const INITIAL_PROGRESS: PlaybackProgress = {
  status: 'idle',
  macroId: null,
  macroName: '',
  currentLoop: 0,
  maxLoops: 1,
  currentLine: 0,
  totalLines: 0,
};

const TABS: Array<{ id: SidePanelTab; label: string; Icon: typeof Play }> = [
  { id: 'play', label: 'Play', Icon: Play },
  { id: 'record', label: 'Record', Icon: Radio },
  { id: 'edit', label: 'Edit', Icon: Code2 },
  { id: 'data', label: 'Data', Icon: Database },
  { id: 'settings', label: 'Settings', Icon: Settings },
  { id: 'marketplace', label: 'Market', Icon: Store },
];

export function App() {
  const [activeTab, setActiveTab] = useState<SidePanelTab>('play');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [folders, setFolders] = useState<MacroFolder[]>([]);
  const [macros, setMacros] = useState<MacroItem[]>([]);
  const [datasources, setDatasources] = useState<CsvDatasource[]>([]);
  const [extractRecords, setExtractRecords] = useState<ExtractRecord[]>([]);
  const [settings, setSettings] = useState<PlaybackSettings>(DEFAULT_SETTINGS);

  const [selectedMacroId, setSelectedMacroId] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState('');
  const [maxLoops, setMaxLoops] = useState(1);

  const [progress, setProgress] = useState<PlaybackProgress>(INITIAL_PROGRESS);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'TAG' | 'EVENT'>(
    DEFAULT_SETTINGS.recordingMode,
  );
  const [recordedLines, setRecordedLines] = useState<string[]>([]);

  const callbacksRef = useRef<ChromeAdapterCallbacks>({
    onLog: () => undefined,
    onProgress: () => undefined,
    onExtract: () => undefined,
  });

  callbacksRef.current = {
    onLog: (entry) => {
      setLogs((prev) => [...prev.slice(-299), entry]);
    },
    onProgress: (nextProgress) => {
      setProgress(nextProgress);
    },
    onExtract: (record) => {
      setExtractRecords((prev) => [...prev, record]);
    },
  };

  const runnerRef = useRef<MacroRunner | null>(null);
  if (!runnerRef.current) {
    runnerRef.current = new MacroRunner(
      createChromeMacroHostAdapter({
        onLog: (entry) => callbacksRef.current.onLog(entry),
        onProgress: (nextProgress) => callbacksRef.current.onProgress(nextProgress),
        onExtract: (record) => callbacksRef.current.onExtract(record),
      }),
    );
  }

  const bootstrap = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      await seedInitialDataIfEmpty();
      const [loadedFolders, loadedMacros, loadedDatasources, loadedExtracts, loadedSettings] =
        await Promise.all([
          listFolders(),
          listMacros(),
          listDatasources(),
          listExtractRecords(),
          getSettings(),
        ]);

      setFolders(loadedFolders);
      setMacros(loadedMacros);
      setDatasources(loadedDatasources);
      setExtractRecords(loadedExtracts);
      setSettings(loadedSettings);
      setRecordingMode(loadedSettings.recordingMode);

      if (loadedMacros.length > 0) {
        const first = loadedMacros[0];
        setSelectedMacroId(first.id);
        setEditorDraft(first.content);
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Apply light/dark/system theme class to documentElement
  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => {
      root.classList.toggle('dark', dark);
    };

    if (settings.theme === 'dark') {
      apply(true);
      return;
    }
    if (settings.theme === 'light') {
      apply(false);
      return;
    }

    if (typeof window.matchMedia !== 'function') {
      apply(false);
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    apply(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => apply(event.matches);
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
  }, [settings.theme]);

  // Listen to background recording events across all tabs
  useEffect(() => {
    return addRuntimeMessageListener((message) => {
      if (message.type === 'RECORDED_COMMAND') {
        setRecordedLines((prev) => [...prev, message.payload.command]);
      } else if (message.type === 'RECORDING_STATE') {
        setIsRecording(message.isRecording);
        setRecordingMode(message.mode);
      }
    });
  }, []);

  const selectedMacro = useMemo(
    () => macros.find((m) => m.id === selectedMacroId) ?? null,
    [macros, selectedMacroId],
  );

  const isEditorDirty = Boolean(
    selectedMacro && editorDraft !== selectedMacro.content,
  );

  const selectMacro = useCallback(
    (id: string) => {
      setSelectedMacroId(id);
      const match = macros.find((m) => m.id === id);
      if (match) {
        setEditorDraft(match.content);
      }
    },
    [macros],
  );

  const runMacro = useCallback(
    async (macro: MacroItem, loops: number, contentOverride?: string) => {
      const runner = runnerRef.current;
      if (!runner) return;

      const currentStatus = runner.getProgress().status;
      if (currentStatus === 'running' || currentStatus === 'paused') {
        return;
      }

      const clampedLoops = Math.min(9999, Math.max(1, loops));
      const content = contentOverride ?? macro.content;

      try {
        await runner.run({
          macroId: macro.id,
          macroName: macro.name,
          content,
          maxLoops: clampedLoops,
          startLoop: 1,
          settings,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setProgress((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: message,
        }));
        setLogs((prev) => [
          ...prev.slice(-299),
          {
            id: `log-err-${Date.now()}`,
            timestamp: Date.now(),
            level: 'error',
            message,
          },
        ]);
      }
    },
    [settings],
  );

  const handleStopPlayback = useCallback(() => {
    runnerRef.current?.stop();
  }, []);

  const handlePauseResume = useCallback(() => {
    const runner = runnerRef.current;
    if (!runner) return;
    if (runner.getProgress().status === 'paused') {
      runner.resume();
    } else {
      runner.pause();
    }
  }, []);

  const handleStopRecordingFromHeader = useCallback(() => {
    setIsRecording(false);
    void sendRuntimeMessage({ type: 'STOP_RECORDING' });
  }, []);

  const settingsWriteChainRef = useRef<Promise<void>>(Promise.resolve());

  const handleUpdateSettings = useCallback(
    async (patch: Partial<PlaybackSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
      if (patch.recordingMode) {
        setRecordingMode(patch.recordingMode);
      }

      const task = settingsWriteChainRef.current.then(async () => {
        const updated = await updateSettings(patch);
        setSettings(updated);
        if (patch.recordingMode) {
          setRecordingMode(patch.recordingMode);
        }
      });
      settingsWriteChainRef.current = task.catch(() => undefined);
      await task;
    },
    [],
  );

  const handleResetSettings = useCallback(async () => {
    const task = settingsWriteChainRef.current.then(async () => {
      const reset = await resetSettings();
      setSettings(reset);
      setRecordingMode(reset.recordingMode);
    });
    settingsWriteChainRef.current = task.catch(() => undefined);
    await task;
  }, []);

  const handleCycleTheme = useCallback(() => {
    const order: Array<PlaybackSettings['theme']> = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    void handleUpdateSettings({ theme: next });
  }, [settings.theme, handleUpdateSettings]);

  const handleCreateMacro = useCallback(
    async (name: string, folderId: string, content?: string): Promise<MacroItem> => {
      const normalized = ensureIimExtension(name) || 'NewMacro.iim';
      const created = await createMacro({
        name: normalized,
        folderId,
        content:
          content ??
          'VERSION BUILD=1011 RECORDER=CR\nTAB T=1\nURL GOTO=https://example.com\n',
      });
      setMacros((prev) => [...prev, created]);
      setSelectedMacroId(created.id);
      setEditorDraft(created.content);
      return created;
    },
    [],
  );

  const handleCreateFolder = useCallback(async (name: string) => {
    const created = await createFolder(name);
    setFolders((prev) => [...prev, created]);
  }, []);

  const handleRenameMacro = useCallback(async (id: string, name: string) => {
    const normalized = ensureIimExtension(name);
    if (!normalized) return;
    const updated = await updateMacro(id, { name: normalized });
    if (updated) {
      setMacros((prev) => prev.map((m) => (m.id === id ? updated : m)));
    }
  }, []);

  const handleDeleteMacro = useCallback(
    async (id: string) => {
      const deleted = await deleteMacro(id);
      if (!deleted) return;
      setMacros((prev) => {
        const next = prev.filter((m) => m.id !== id);
        if (selectedMacroId === id) {
          const fallback = next[0] ?? null;
          setSelectedMacroId(fallback?.id ?? null);
          setEditorDraft(fallback?.content ?? '');
        }
        return next;
      });
    },
    [selectedMacroId],
  );

  const handleRenameFolder = useCallback(async (id: string, name: string) => {
    const updated = await renameFolder(id, name);
    if (updated) {
      setFolders((prev) => prev.map((f) => (f.id === id ? updated : f)));
    }
  }, []);

  const handleDeleteFolder = useCallback(
    async (id: string) => {
      const deleted = await deleteFolder(id);
      if (!deleted) return;
      const [nextFolders, nextMacros] = await Promise.all([
        listFolders(),
        listMacros(),
      ]);
      setFolders(nextFolders);
      setMacros(nextMacros);
      if (selectedMacroId && !nextMacros.some((m) => m.id === selectedMacroId)) {
        const fallback = nextMacros[0] ?? null;
        setSelectedMacroId(fallback?.id ?? null);
        setEditorDraft(fallback?.content ?? '');
      }
    },
    [selectedMacroId],
  );

  const handleImportFiles = useCallback(
    async (files: ImportedMacroFile[]): Promise<number> => {
      if (files.length === 0) return 0;
      const myMacrosFolder =
        folders.find((f) => f.id === 'folder-my-macros') ??
        folders.find((f) => f.name.toLowerCase() === 'my macros') ??
        folders[0];
      const folderId =
        myMacrosFolder?.id ?? (await createFolder('Imported')).id;

      const createdItems: MacroItem[] = [];
      for (const file of files) {
        const created = await createMacro({
          name: ensureIimExtension(file.name) || 'Imported.iim',
          folderId,
          content: file.content,
        });
        createdItems.push(created);
      }

      const [nextFolders, nextMacros] = await Promise.all([
        listFolders(),
        listMacros(),
      ]);
      setFolders(nextFolders);
      setMacros(nextMacros);
      if (createdItems[0]) {
        setSelectedMacroId(createdItems[0].id);
        setEditorDraft(createdItems[0].content);
      }
      return createdItems.length;
    },
    [folders],
  );

  const handleSaveEditedMacro = useCallback(async () => {
    if (!selectedMacro) return;
    const updated = await updateMacro(selectedMacro.id, {
      content: editorDraft,
    });
    if (updated) {
      setMacros((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditorDraft(updated.content);
    }
  }, [selectedMacro, editorDraft]);

  const handleSaveAsMacro = useCallback(
    async (name: string, folderId: string) => {
      await handleCreateMacro(name, folderId, editorDraft);
    },
    [handleCreateMacro, editorDraft],
  );

  const handleSaveDatasource = useCallback(
    async (input: {
      name: string;
      rawCsv: string;
      headers: string[];
      rows: string[][];
      delimiter: string;
    }): Promise<CsvDatasource> => {
      const saved = await saveDatasource(input);
      const next = await listDatasources();
      setDatasources(next);
      return saved;
    },
    [],
  );

  const handleDeleteDatasource = useCallback(async (id: string) => {
    const ok = await deleteDatasource(id);
    if (ok) {
      setDatasources((prev) => prev.filter((d) => d.id !== id));
    }
  }, []);

  const handleClearExtracts = useCallback(async () => {
    await clearExtractRecords();
    setExtractRecords([]);
  }, []);

  const handleExportMarketplaceMacro = useCallback(
    async (name: string, content: string) => {
      const myMacrosFolder =
        folders.find((f) => f.id === 'folder-my-macros') ??
        folders.find((f) => f.name.toLowerCase() === 'my macros') ??
        folders[0];
      let folderId = myMacrosFolder?.id;
      if (!folderId) {
        const createdFolder = await createFolder('My Macros');
        setFolders((prev) => [...prev, createdFolder]);
        folderId = createdFolder.id;
      }
      await handleCreateMacro(name, folderId, content);
    },
    [folders, handleCreateMacro],
  );

  return (
    <div className="flex h-screen w-full flex-col overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
      <Header
        progress={progress}
        isRecording={isRecording}
        theme={settings.theme}
        onStopPlayback={handleStopPlayback}
        onStopRecording={handleStopRecordingFromHeader}
        onCycleTheme={handleCycleTheme}
      />

      <nav
        role="tablist"
        aria-label="iMacRos sections"
        className="grid shrink-0 grid-cols-6 border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
      >
        {TABS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          const showDot =
            (id === 'play' &&
              (progress.status === 'running' || progress.status === 'paused')) ||
            (id === 'record' && isRecording);
          const dotColor =
            id === 'record' ? 'bg-rose-600' : 'bg-emerald-600';

          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={isActive}
              aria-controls={`panel-${id}`}
              onClick={() => setActiveTab(id)}
              className={`relative flex h-10 min-w-0 items-center justify-center gap-0.5 border-b-2 px-0.5 text-[10px] font-medium transition-colors sm:gap-1 sm:px-1 sm:text-[11px] ${
                isActive
                  ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                  : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              <span className="truncate">{label}</span>
              {showDot && (
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </nav>

      <main
        id={`panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        className="min-h-0 flex-1 overflow-hidden"
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center p-4 text-xs text-slate-600 dark:text-zinc-400">
            Loading iMacRos workspace...
          </div>
        ) : loadError ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
            <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void bootstrap()}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Retry
            </button>
          </div>
        ) : activeTab === 'play' ? (
          <PlayTab
            folders={folders}
            macros={macros}
            selectedMacroId={selectedMacroId}
            progress={progress}
            logs={logs}
            maxLoops={maxLoops}
            onMaxLoopsChange={setMaxLoops}
            onSelectMacro={selectMacro}
            onEditMacro={(id) => {
              selectMacro(id);
              setActiveTab('edit');
            }}
            onCreateMacro={async (name, folderId) => {
              await handleCreateMacro(name, folderId);
            }}
            onCreateFolder={handleCreateFolder}
            onRenameMacro={handleRenameMacro}
            onDeleteMacro={handleDeleteMacro}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
            onImportFiles={handleImportFiles}
            onPlay={() => {
              if (selectedMacro) void runMacro(selectedMacro, 1);
            }}
            onPlayLoop={() => {
              if (selectedMacro) void runMacro(selectedMacro, maxLoops);
            }}
            onPauseResume={handlePauseResume}
            onStop={handleStopPlayback}
            onClearLogs={() => setLogs([])}
          />
        ) : activeTab === 'record' ? (
          <RecordTab
            recordingMode={recordingMode}
            isRecording={isRecording}
            recordedLines={recordedLines}
            folders={folders}
            onChangeMode={setRecordingMode}
            onRecordingStateChange={setIsRecording}
            onRemoveLine={(idx) =>
              setRecordedLines((prev) => prev.filter((_, i) => i !== idx))
            }
            onClearLines={() => setRecordedLines([])}
            onSaveMacro={(name, folderId, content) =>
              handleCreateMacro(name, folderId, content)
            }
            onJumpToEdit={(id) => {
              selectMacro(id);
              setActiveTab('edit');
            }}
            onJumpToPlay={(id) => {
              selectMacro(id);
              setActiveTab('play');
            }}
          />
        ) : activeTab === 'edit' ? (
          <EditTab
            macro={selectedMacro}
            folders={folders}
            draftContent={editorDraft}
            isDirty={isEditorDirty}
            activeLine={progress.currentLine}
            isRunningCurrent={
              progress.status === 'running' &&
              progress.macroId === selectedMacro?.id
            }
            onChangeContent={setEditorDraft}
            onSave={handleSaveEditedMacro}
            onSaveAs={handleSaveAsMacro}
            onRun={() => {
              if (!selectedMacro) return;
              setActiveTab('play');
              void runMacro(selectedMacro, 1, editorDraft);
            }}
            onCreateNew={() => {
              const targetFolder = folders[1]?.id ?? folders[0]?.id;
              if (targetFolder) {
                void handleCreateMacro('Untitled.iim', targetFolder);
              }
            }}
          />
        ) : activeTab === 'data' ? (
          <DataTab
            datasources={datasources}
            extractRecords={extractRecords}
            onSaveDatasource={handleSaveDatasource}
            onDeleteDatasource={handleDeleteDatasource}
            onClearExtracts={handleClearExtracts}
          />
        ) : activeTab === 'marketplace' ? (
          <MarketplaceTab onExportIimMacro={handleExportMarketplaceMacro} />
        ) : (
          <SettingsTab
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onResetSettings={handleResetSettings}
          />
        )}
      </main>
    </div>
  );
}

export default App;
