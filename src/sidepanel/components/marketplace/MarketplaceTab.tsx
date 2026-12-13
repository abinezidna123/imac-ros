import { BookOpen, ShieldAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FbMarketplacePosterAgent,
  FbMarketplaceUpdaterAgent,
  exportListingToIim,
  exportRenewLoopToIim,
} from '../../../modules/fb-marketplace';
import {
  DEFAULT_FB_AGENT_SETTINGS,
  FB_MARKETPLACE_URLS,
  type FbAgentLogEntry,
  type FbAgentProgress,
  type FbAgentSettings,
  type FbDetectedListing,
  type FbListingUpdateTask,
  type FbLocationSuggestion,
  type FbMarketplaceListingDraft,
} from '../../../shared/fb-marketplace';
import {
  type FbListingCreateInput,
  type FbListingUpdatePatch,
  type FbUpdateTaskCreateInput,
  bulkAddFbListings,
  bulkAddFbUpdateTasks,
  clearCompletedFbUpdateTasks,
  createFbListing,
  createFbUpdateTask,
  deleteFbListing,
  deleteFbUpdateTask,
  getFbAgentSettings,
  listFbListings,
  listFbUpdateTasks,
  resetFbAgentSettings,
  seedFbMarketplaceIfEmpty,
  updateFbAgentSettings,
  updateFbListing,
  updateFbUpdateTask,
} from '../../../shared/fb-storage';
import { deletePhotoPayload } from '../../../shared/media-store';
import {
  type FbAdapterCallbacks,
  createFbMarketplaceHostAdapter,
} from '../../fb-adapter';
import { openTutorialPage } from '../../utils/open-tutorial';
import { FbAgentFooter } from './FbAgentFooter';
import { FbPosterPanel } from './FbPosterPanel';
import { FbUpdaterPanel } from './FbUpdaterPanel';
import { FbVariationPanel } from './FbVariationPanel';
import {
  INITIAL_FB_PROGRESS,
  type MarketplaceSubTab,
  buildIimFilename,
  describeGuardReason,
} from './types';

export interface MarketplaceTabProps {
  onExportIimMacro: (name: string, content: string) => Promise<void>;
}

export function MarketplaceTab({ onExportIimMacro }: MarketplaceTabProps) {
  const [subTab, setSubTab] = useState<MarketplaceSubTab>('poster');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [listings, setListings] = useState<FbMarketplaceListingDraft[]>([]);
  const [updateTasks, setUpdateTasks] = useState<FbListingUpdateTask[]>([]);
  const [detectedListings, setDetectedListings] = useState<FbDetectedListing[]>([]);
  const [settings, setSettings] = useState<FbAgentSettings>(DEFAULT_FB_AGENT_SETTINGS);
  const [progress, setProgress] = useState<FbAgentProgress>(INITIAL_FB_PROGRESS);
  const [logs, setLogs] = useState<FbAgentLogEntry[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [toast, setToast] = useState<{
    text: string;
    tone: 'success' | 'error';
  } | null>(null);

  const settingsWriteChainRef = useRef<Promise<void>>(Promise.resolve());

  const appendLog = useCallback((entry: FbAgentLogEntry) => {
    setLogs((prev) => [...prev.slice(-299), entry]);
  }, []);

  const showToast = useCallback(
    (text: string, tone: 'success' | 'error' = 'success') => {
      setToast({ text, tone });
    },
    [],
  );

  const callbacksRef = useRef<FbAdapterCallbacks>({
    onLog: () => undefined,
    onProgress: () => undefined,
  });

  callbacksRef.current = {
    onLog: appendLog,
    onProgress: setProgress,
  };

  const posterAgentRef = useRef<FbMarketplacePosterAgent | null>(null);
  if (!posterAgentRef.current) {
    posterAgentRef.current = new FbMarketplacePosterAgent(
      createFbMarketplaceHostAdapter({
        onLog: (entry) => callbacksRef.current.onLog(entry),
        onProgress: (next) => callbacksRef.current.onProgress(next),
        resolveLocalOrGuardNavigation: true,
      }),
    );
  }

  const updaterAgentRef = useRef<FbMarketplaceUpdaterAgent | null>(null);
  if (!updaterAgentRef.current) {
    updaterAgentRef.current = new FbMarketplaceUpdaterAgent(
      createFbMarketplaceHostAdapter({
        onLog: (entry) => callbacksRef.current.onLog(entry),
        onProgress: (next) => callbacksRef.current.onProgress(next),
        resolveLocalOrGuardNavigation: true,
      }),
    );
  }

  const bootstrap = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      await seedFbMarketplaceIfEmpty();
      const [loadedListings, loadedTasks, loadedSettings] = await Promise.all([
        listFbListings(),
        listFbUpdateTasks(),
        getFbAgentSettings(),
      ]);
      setListings(loadedListings);
      setUpdateTasks(loadedTasks);
      setSettings(loadedSettings);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const isAgentActive =
    progress.status === 'running' ||
    progress.status === 'paused' ||
    progress.status === 'guard_paused';

  const handleUpdateSettings = useCallback(
    async (patch: Partial<FbAgentSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
      const task = settingsWriteChainRef.current.then(async () => {
        const updated = await updateFbAgentSettings(patch);
        setSettings(updated);
      });
      settingsWriteChainRef.current = task.catch(() => undefined);
      await task;
    },
    [],
  );

  const handleResetSettings = useCallback(async () => {
    const task = settingsWriteChainRef.current.then(async () => {
      const reset = await resetFbAgentSettings();
      setSettings(reset);
    });
    settingsWriteChainRef.current = task.catch(() => undefined);
    await task;
  }, []);

  const handleCreateListing = useCallback(async (input: FbListingCreateInput) => {
    const created = await createFbListing(input);
    setListings((prev) => [...prev, created]);
  }, []);

  const handleUpdateListing = useCallback(
    async (id: string, patch: FbListingUpdatePatch) => {
      const updated = await updateFbListing(id, patch);
      if (updated) {
        setListings((prev) => prev.map((item) => (item.id === id ? updated : item)));
      }
    },
    [],
  );

  const handleDeleteListing = useCallback(async (draft: FbMarketplaceListingDraft) => {
    const deleted = await deleteFbListing(draft.id);
    if (!deleted) return;
    setListings((prev) => prev.filter((item) => item.id !== draft.id));
    if (draft.photoIds.length > 0) {
      await Promise.all(
        draft.photoIds.map((id) => deletePhotoPayload(id).catch(() => undefined)),
      );
    }
  }, []);

  const handleBulkImportListings = useCallback(
    async (items: FbListingCreateInput[], parseErrors: string[]) => {
      const created = await bulkAddFbListings(items);
      if (created.length > 0) {
        setListings((prev) => [...prev, ...created]);
      }
      if (parseErrors.length > 0) {
        for (const err of parseErrors.slice(0, 5)) {
          appendLog({
            id: `fb-csv-err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            level: 'warn',
            module: 'poster',
            message: err,
          });
        }
        showToast(
          `Impor CSV: ${created.length} listing ditambahkan, ${parseErrors.length} baris error.`,
          created.length > 0 ? 'success' : 'error',
        );
        return;
      }
      showToast(
        created.length > 0
          ? `Berhasil mengimpor ${created.length} listing ke antrean.`
          : 'Tidak ada baris listing yang diimpor dari CSV.',
        created.length > 0 ? 'success' : 'error',
      );
    },
    [appendLog, showToast],
  );

  const handleAddVariations = useCallback(
    async (items: FbListingCreateInput[]) => {
      const created = await bulkAddFbListings(items);
      if (created.length > 0) {
        setListings((prev) => [...prev, ...created]);
      }
    },
    [],
  );

  /**
   * Scrapes FB-registered locations for a keyword: opens the Marketplace
   * create-item page in the active tab, checks the page guard, then runs the
   * SEARCH_LOCATIONS content action against the location autocomplete.
   */
  const handleSearchLocations = useCallback(
    async (
      query: string,
      context?: { title?: string; price?: string; category?: string },
    ): Promise<FbLocationSuggestion[]> => {
      const adapter = createFbMarketplaceHostAdapter({
        onLog: (entry) => callbacksRef.current.onLog(entry),
        onProgress: (next) => callbacksRef.current.onProgress(next),
        resolveLocalOrGuardNavigation: true,
      });

      await adapter.navigate(FB_MARKETPLACE_URLS.CREATE_ITEM);

      const guardRes = await adapter.execAction({ kind: 'CHECK_PAGE_GUARD' });
      if (guardRes.guard?.blocked && guardRes.guard.reason !== 'wrong_site') {
        throw new Error(
          describeGuardReason(guardRes.guard.reason)?.detail ??
            'Halaman diblokir Facebook. Selesaikan dulu di tab utama.',
        );
      }

      const res = await adapter.execAction({
        kind: 'SEARCH_LOCATIONS',
        query,
        title: context?.title,
        price: context?.price,
        category: context?.category,
        languageHint: settings.languageHint,
        minDelayMs: settings.minActionDelayMs,
        maxDelayMs: settings.maxActionDelayMs,
      });
      if (!res.ok) {
        throw new Error(res.error || 'Scrape lokasi gagal.');
      }
      return res.locations ?? [];
    },
    [settings.languageHint, settings.maxActionDelayMs, settings.minActionDelayMs],
  );

  const handleExportIim = useCallback(
    async (draft: FbMarketplaceListingDraft) => {
      const content = exportListingToIim(draft);
      const filename = buildIimFilename(draft.title);
      await onExportIimMacro(filename, content);
      showToast(`Makro "${filename}" disimpan ke My Macros.`, 'success');
    },
    [onExportIimMacro, showToast],
  );

  const handleStartPosting = useCallback(async () => {
    const agent = posterAgentRef.current;
    if (!agent || isAgentActive) return;
    try {
      const result = await agent.run(listings, settings, {
        onDraftUpdated: async (draftId, patch) => {
          const updated = await updateFbListing(draftId, patch);
          if (updated) {
            setListings((prev) =>
              prev.map((item) => (item.id === draftId ? updated : item)),
            );
          }
        },
      });
      if (result.status === 'error' && result.errorMessage) {
        appendLog({
          id: `fb-poster-err-${Date.now()}`,
          timestamp: Date.now(),
          level: 'error',
          module: 'poster',
          message: result.errorMessage,
        });
      }
      setListings(await listFbListings());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setProgress((prev) => ({ ...prev, status: 'error', errorMessage: message }));
      appendLog({
        id: `fb-poster-exc-${Date.now()}`,
        timestamp: Date.now(),
        level: 'error',
        module: 'poster',
        message,
      });
    }
  }, [appendLog, isAgentActive, listings, settings]);

  const handleScanSelling = useCallback(
    async (filterQuery?: string) => {
      const agent = updaterAgentRef.current;
      if (!agent || isAgentActive || isScanning) return;
      setIsScanning(true);
      try {
        const scanned = await agent.scanSellingListings({ filterQuery });
        setDetectedListings(scanned);
        showToast(
          scanned.length > 0
            ? `Terdeteksi ${scanned.length} listing di halaman jualan.`
            : 'Tidak ada listing terdeteksi pada halaman saat ini.',
          'success',
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        appendLog({
          id: `fb-scan-err-${Date.now()}`,
          timestamp: Date.now(),
          level: 'error',
          module: 'updater',
          message,
        });
        showToast(message, 'error');
      } finally {
        setIsScanning(false);
      }
    },
    [appendLog, isAgentActive, isScanning, showToast],
  );

  const handleRunBulkAction = useCallback(
    async (mode: 'RENEW' | 'DELETE_AND_RELIST', filterQuery?: string) => {
      const agent = updaterAgentRef.current;
      if (!agent || isAgentActive) return;
      try {
        const result = await agent.runBulkAction(
          {
            mode,
            filterQuery,
            maxCount: settings.maxActionsPerRun,
          },
          settings,
        );
        if (result.status === 'error' && result.errorMessage) {
          appendLog({
            id: `fb-bulk-err-${Date.now()}`,
            timestamp: Date.now(),
            level: 'error',
            module: 'updater',
            message: result.errorMessage,
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setProgress((prev) => ({ ...prev, status: 'error', errorMessage: message }));
        appendLog({
          id: `fb-bulk-exc-${Date.now()}`,
          timestamp: Date.now(),
          level: 'error',
          module: 'updater',
          message,
        });
      }
    },
    [appendLog, isAgentActive, settings],
  );

  const handleRunRenewDialogLoop = useCallback(
    async (options: {
      loopCount: number;
      clicksPerLoop: number;
      delaySec: number;
      dryRun: boolean;
    }) => {
      const agent = updaterAgentRef.current;
      if (!agent || isAgentActive) return;
      try {
        const result = await agent.runRenewDialogLoop(options, settings);
        if (result.status === 'error' && result.errorMessage) {
          appendLog({
            id: `fb-renew-loop-err-${Date.now()}`,
            timestamp: Date.now(),
            level: 'error',
            module: 'updater',
            message: result.errorMessage,
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setProgress((prev) => ({ ...prev, status: 'error', errorMessage: message }));
        appendLog({
          id: `fb-renew-loop-exc-${Date.now()}`,
          timestamp: Date.now(),
          level: 'error',
          module: 'updater',
          message,
        });
      }
    },
    [appendLog, isAgentActive, settings],
  );

  const handleExportRenewLoopIim = useCallback(
    async (loopCount: number, delaySec: number, clicksPerLoop: number) => {
      const clampedCount = Math.min(999, Math.max(1, Math.floor(loopCount || 1)));
      const clampedClicks = Math.min(100, Math.max(1, Math.floor(clicksPerLoop || 20)));
      const content = exportRenewLoopToIim(clampedCount, delaySec, clampedClicks);
      const filename = `FB_Renew_Loop_${clampedCount}x.iim`;
      await onExportIimMacro(filename, content);
      showToast(`Makro "${filename}" disimpan ke My Macros.`, 'success');
    },
    [onExportIimMacro, showToast],
  );

  const handleCreateTask = useCallback(async (input: FbUpdateTaskCreateInput) => {
    const created = await createFbUpdateTask(input);
    setUpdateTasks((prev) => [...prev, created]);
  }, []);

  const handleResetTask = useCallback(async (id: string) => {
    const updated = await updateFbUpdateTask(id, {
      status: 'pending',
      lastError: undefined,
    });
    if (updated) {
      setUpdateTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
    }
  }, []);

  const handleDeleteTask = useCallback(async (id: string) => {
    const ok = await deleteFbUpdateTask(id);
    if (ok) {
      setUpdateTasks((prev) => prev.filter((t) => t.id !== id));
    }
  }, []);

  const handleClearCompletedTasks = useCallback(async () => {
    await clearCompletedFbUpdateTasks();
    setUpdateTasks(await listFbUpdateTasks());
  }, []);

  const handleBulkImportTasks = useCallback(
    async (items: FbUpdateTaskCreateInput[], parseErrors: string[]) => {
      const created = await bulkAddFbUpdateTasks(items);
      if (created.length > 0) {
        setUpdateTasks((prev) => [...prev, ...created]);
      }
      if (parseErrors.length > 0) {
        for (const err of parseErrors.slice(0, 5)) {
          appendLog({
            id: `fb-task-csv-err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            level: 'warn',
            module: 'updater',
            message: err,
          });
        }
        showToast(
          `Impor CSV Update: ${created.length} tugas ditambahkan, ${parseErrors.length} baris error.`,
          created.length > 0 ? 'success' : 'error',
        );
        return;
      }
      showToast(
        created.length > 0
          ? `Berhasil mengimpor ${created.length} tugas pembaruan.`
          : 'Tidak ada baris tugas yang diimpor dari CSV.',
        created.length > 0 ? 'success' : 'error',
      );
    },
    [appendLog, showToast],
  );

  const handleStartTasks = useCallback(async () => {
    const agent = updaterAgentRef.current;
    if (!agent || isAgentActive) return;
    try {
      const result = await agent.runTasks(updateTasks, settings, {
        onTaskUpdated: async (taskId, patch) => {
          const updated = await updateFbUpdateTask(taskId, patch);
          if (updated) {
            setUpdateTasks((prev) =>
              prev.map((item) => (item.id === taskId ? updated : item)),
            );
          }
        },
      });
      if (result.status === 'error' && result.errorMessage) {
        appendLog({
          id: `fb-tasks-err-${Date.now()}`,
          timestamp: Date.now(),
          level: 'error',
          module: 'updater',
          message: result.errorMessage,
        });
      }
      setUpdateTasks(await listFbUpdateTasks());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setProgress((prev) => ({ ...prev, status: 'error', errorMessage: message }));
      appendLog({
        id: `fb-tasks-exc-${Date.now()}`,
        timestamp: Date.now(),
        level: 'error',
        module: 'updater',
        message,
      });
    }
  }, [appendLog, isAgentActive, settings, updateTasks]);

  const activeAgent =
    progress.mode === 'updating' ? updaterAgentRef.current : posterAgentRef.current;

  const handlePauseResume = useCallback(() => {
    if (!activeAgent) return;
    const status = activeAgent.getProgress().status;
    if (status === 'paused' || status === 'guard_paused') {
      activeAgent.resume();
    } else {
      activeAgent.pause();
    }
  }, [activeAgent]);

  const handleStopAgent = useCallback(() => {
    activeAgent?.stop();
  }, [activeAgent]);

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-xs text-slate-600 dark:text-zinc-400">
        Memuat ruang kerja FB Marketplace...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
        <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => void bootstrap()}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const guardInfo = describeGuardReason(progress.guardReason);

  return (
    <div className="flex h-full min-h-0 flex-col divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Sub-Navigasi 2-Pill + Panduan */}
      <div className="shrink-0 bg-white px-3 py-2 dark:bg-zinc-900">
        <div className="flex items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Mode FB Marketplace"
            className="grid min-w-0 flex-1 grid-cols-3 gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-zinc-700 dark:bg-zinc-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'poster'}
              onClick={() => setSubTab('poster')}
              className={`truncate rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                subTab === 'poster'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Agen Posting
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'updater'}
              onClick={() => setSubTab('updater')}
              className={`truncate rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                subTab === 'updater'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Perbarui Listing
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'variation'}
              onClick={() => setSubTab('variation')}
              className={`truncate rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                subTab === 'variation'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Generator
            </button>
          </div>

          <button
            type="button"
            onClick={() => void openTutorialPage('fb-marketplace')}
            aria-label="Panduan FB Marketplace"
            title="Panduan FB Marketplace (HTML)"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Panduan</span>
          </button>
        </div>

        {progress.status !== 'idle' && progress.status !== 'guard_paused' && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-slate-600 dark:text-zinc-400">
              {progress.currentLabel || 'Menjalankan agen'}
            </span>
            <span className="shrink-0 font-mono text-slate-700 dark:text-zinc-300">
              {progress.currentIndex}/{progress.totalItems} · ✓{progress.succeeded} ✕{progress.failed}
            </span>
          </div>
        )}
      </div>

      {/* Prominent Guard Pause Banner */}
      {progress.status === 'guard_paused' && (
        <section
          role="alert"
          className="shrink-0 space-y-2 bg-amber-50 p-3 dark:bg-amber-950/60"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Agen Dijeda: {guardInfo.title}
              </p>
              <p className="text-[11px] leading-snug text-amber-800 dark:text-amber-300">
                {progress.errorMessage || guardInfo.detail}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => activeAgent?.resume()}
              className="h-7 flex-1 rounded-md bg-amber-700 px-2.5 text-xs font-medium text-white hover:bg-amber-800"
            >
              Lanjutkan
            </button>
            <button
              type="button"
              onClick={() => activeAgent?.stop()}
              className="h-7 rounded-md bg-rose-700 px-3 text-xs font-medium text-white hover:bg-rose-800"
            >
              Stop
            </button>
          </div>
        </section>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-medium ${
            toast.tone === 'error'
              ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
              : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
          }`}
        >
          <span className="min-w-0 flex-1 break-words">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Tutup notifikasi"
            className="shrink-0 rounded p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Scrollable Body + Footer */}
      <div className="sp-scroll min-h-0 flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-zinc-800">
        {subTab === 'poster' ? (
          <FbPosterPanel
            listings={listings}
            settings={settings}
            progress={progress}
            isAgentActive={isAgentActive}
            onCreateListing={handleCreateListing}
            onUpdateListing={handleUpdateListing}
            onDeleteListing={handleDeleteListing}
            onBulkImportListings={handleBulkImportListings}
            onExportIim={handleExportIim}
            onToggleDryRun={(dryRun) => handleUpdateSettings({ dryRun })}
            onToggleCaptureLink={(capturePublishedLink) =>
              handleUpdateSettings({ capturePublishedLink })
            }
            onStartPosting={() => void handleStartPosting()}
            onPauseResume={handlePauseResume}
            onStop={handleStopAgent}
          />
        ) : subTab === 'variation' ? (
          <FbVariationPanel
            listings={listings}
            onAddListings={handleAddVariations}
            onSearchLocations={handleSearchLocations}
            onNotify={showToast}
          />
        ) : (
          <FbUpdaterPanel
            tasks={updateTasks}
            detectedListings={detectedListings}
            progress={progress}
            isAgentActive={isAgentActive}
            isScanning={isScanning}
            onScanSelling={handleScanSelling}
            onRunRenewDialogLoop={handleRunRenewDialogLoop}
            onExportRenewLoopIim={handleExportRenewLoopIim}
            onRunBulkAction={handleRunBulkAction}
            onCreateTask={handleCreateTask}
            onResetTask={handleResetTask}
            onDeleteTask={handleDeleteTask}
            onClearCompletedTasks={handleClearCompletedTasks}
            onBulkImportTasks={handleBulkImportTasks}
            onStartTasks={() => void handleStartTasks()}
            onPauseResume={handlePauseResume}
            onStop={handleStopAgent}
          />
        )}

        <FbAgentFooter
          settings={settings}
          logs={logs}
          onUpdateSettings={handleUpdateSettings}
          onResetSettings={handleResetSettings}
          onClearLogs={() => setLogs([])}
        />
      </div>
    </div>
  );
}
