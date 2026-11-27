import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSync,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  exportMacroToFile,
  importIimFilesFromDirectory,
  importIimFilesFromInput,
  isFileSystemAccessSupported,
  pickLocalMacroDirectory,
  type ImportedMacroFile,
  type LocalDirectoryHandle,
} from '../../shared/fs-sync';
import type { MacroFolder, MacroItem } from '../../shared/types';

export interface MacroExplorerProps {
  folders: MacroFolder[];
  macros: MacroItem[];
  selectedMacro: MacroItem | null;
  onSelectMacro: (id: string) => void;
  onEditMacro: (id: string) => void;
  onCreateMacro: (name: string, folderId: string) => Promise<void>;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameMacro: (id: string, name: string) => Promise<void>;
  onDeleteMacro: (id: string) => Promise<void>;
  onRenameFolder: (id: string, name: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onImportFiles: (files: ImportedMacroFile[]) => Promise<number>;
}

export function MacroExplorer({
  folders,
  macros,
  selectedMacro,
  onSelectMacro,
  onEditMacro,
  onCreateMacro,
  onCreateFolder,
  onRenameMacro,
  onDeleteMacro,
  onRenameFolder,
  onDeleteFolder,
  onImportFiles,
}: MacroExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    () => new Set(folders.map((f) => f.id)),
  );
  const [createMode, setCreateMode] = useState<'macro' | 'folder' | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftFolderId, setDraftFolderId] = useState(
    folders[1]?.id ?? folders[0]?.id ?? '',
  );
  const [renamingTarget, setRenamingTarget] = useState<{
    kind: 'folder' | 'macro';
    id: string;
    value: string;
  } | null>(null);
  const [treeNotice, setTreeNotice] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [syncedDirHandle, setSyncedDirHandle] =
    useState<LocalDirectoryHandle | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fsSupported = isFileSystemAccessSupported();

  useEffect(() => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      for (const folder of folders) {
        next.add(folder.id);
      }
      return next;
    });
    if (!draftFolderId && folders.length > 0) {
      setDraftFolderId(folders[1]?.id ?? folders[0].id);
    }
  }, [folders, draftFolderId]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredMacros = useMemo(() => {
    if (!normalizedQuery) return macros;
    return macros.filter((m) => m.name.toLowerCase().includes(normalizedQuery));
  }, [macros, normalizedQuery]);

  const toggleFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const handleOpenCreate = (mode: 'macro' | 'folder') => {
    setTreeError(null);
    setTreeNotice(null);
    setCreateMode((prev) => (prev === mode ? null : mode));
    setDraftName(mode === 'macro' ? 'NewMacro.iim' : '');
    if (mode === 'macro' && !draftFolderId && folders.length > 0) {
      setDraftFolderId(folders[1]?.id ?? folders[0].id);
    }
  };

  const handleConfirmCreate = async () => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setTreeError('Please enter a name.');
      return;
    }
    setTreeError(null);
    try {
      if (createMode === 'macro') {
        const targetFolder = draftFolderId || folders[0]?.id;
        if (!targetFolder) {
          setTreeError('Create a folder first.');
          return;
        }
        await onCreateMacro(trimmed, targetFolder);
      } else if (createMode === 'folder') {
        await onCreateFolder(trimmed);
      }
      setCreateMode(null);
      setDraftName('');
    } catch (error) {
      setTreeError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCreateKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleConfirmCreate();
    } else if (event.key === 'Escape') {
      setCreateMode(null);
      setTreeError(null);
    }
  };

  const handleConfirmRename = async () => {
    if (!renamingTarget) return;
    const trimmed = renamingTarget.value.trim();
    if (!trimmed) {
      setTreeError('Name cannot be empty.');
      return;
    }
    setTreeError(null);
    try {
      if (renamingTarget.kind === 'folder') {
        await onRenameFolder(renamingTarget.id, trimmed);
      } else {
        await onRenameMacro(renamingTarget.id, trimmed);
      }
      setRenamingTarget(null);
    } catch (error) {
      setTreeError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleImportChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    setTreeError(null);
    setTreeNotice(null);
    try {
      const imported = await importIimFilesFromInput(files);
      if (imported.length === 0) {
        setTreeError('No .iim files were selected.');
        return;
      }
      const count = await onImportFiles(imported);
      setTreeNotice(`Imported ${count} macro${count === 1 ? '' : 's'}.`);
    } catch (error) {
      setTreeError(error instanceof Error ? error.message : String(error));
    } finally {
      event.target.value = '';
    }
  };

  const handleExportSelected = async () => {
    if (!selectedMacro) return;
    setTreeError(null);
    setTreeNotice(null);
    try {
      const res = await exportMacroToFile(selectedMacro, syncedDirHandle);
      setTreeNotice(
        res.method === 'fs-access'
          ? `Saved ${res.filename} to synced folder.`
          : `Exported ${res.filename}.`,
      );
    } catch (error) {
      setTreeError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleSyncLocalFolder = async () => {
    setTreeError(null);
    setTreeNotice(null);
    try {
      const handle = await pickLocalMacroDirectory();
      if (!handle) return;
      setSyncedDirHandle(handle);
      const imported = await importIimFilesFromDirectory(handle);
      const count = await onImportFiles(imported);
      setTreeNotice(
        `Synced ${count} .iim file${count === 1 ? '' : 's'} from ${handle.name}.`,
      );
    } catch (error) {
      setTreeError(error instanceof Error ? error.message : String(error));
    }
  };

  const renderFolderBranch = (parentId: string | null, depth: number): ReactNode => {
    const branchFolders = folders.filter((f) => f.parentId === parentId);
    return branchFolders.map((folder) => {
      const folderMacros = filteredMacros.filter((m) => m.folderId === folder.id);
      const childFolders = folders.filter((f) => f.parentId === folder.id);
      if (normalizedQuery && folderMacros.length === 0 && childFolders.length === 0) {
        return null;
      }

      const isExpanded =
        normalizedQuery.length > 0 || expandedFolderIds.has(folder.id);
      const isRenamingThis =
        renamingTarget?.kind === 'folder' && renamingTarget.id === folder.id;

      return (
        <div
          key={folder.id}
          style={{ paddingLeft: depth > 0 ? `${depth * 12}px` : undefined }}
        >
          <div className="group flex items-center justify-between gap-1 rounded-md px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-zinc-800/70">
            {isRenamingThis ? (
              <div className="flex flex-1 items-center gap-1">
                <input
                  type="text"
                  value={renamingTarget.value}
                  onChange={(e) =>
                    setRenamingTarget({ ...renamingTarget, value: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleConfirmRename();
                    if (e.key === 'Escape') setRenamingTarget(null);
                  }}
                  aria-label="Rename folder"
                  autoFocus
                  className="h-6 min-w-0 flex-1 rounded border border-indigo-400 bg-white px-1.5 text-xs text-slate-900 dark:border-indigo-500 dark:bg-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => void handleConfirmRename()}
                  className="rounded bg-indigo-600 px-1.5 py-0.5 text-[11px] font-medium text-white"
                >
                  Save
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => toggleFolder(folder.id)}
                  aria-expanded={isExpanded}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium text-slate-800 dark:text-zinc-200"
                >
                  {isExpanded ? (
                    <ChevronDown
                      className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400"
                      aria-hidden="true"
                    />
                  )}
                  {isExpanded ? (
                    <FolderOpen
                      className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <Folder
                      className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate">{folder.name}</span>
                  <span className="ml-1 rounded bg-slate-200/70 px-1 text-[10px] font-normal text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                    {folderMacros.length}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() =>
                      setRenamingTarget({
                        kind: 'folder',
                        id: folder.id,
                        value: folder.name,
                      })
                    }
                    aria-label={`Rename folder ${folder.name}`}
                    title={`Rename ${folder.name}`}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteFolder(folder.id)}
                    aria-label={`Delete folder ${folder.name}`}
                    title={`Delete ${folder.name}`}
                    className="rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-zinc-400 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </>
            )}
          </div>

          {isExpanded && (
            <div className="ml-3 border-l border-slate-200 pl-2 dark:border-zinc-800">
              {folderMacros.map((macro) => {
                const isSelected = macro.id === selectedMacro?.id;
                const isRenamingMacro =
                  renamingTarget?.kind === 'macro' && renamingTarget.id === macro.id;

                return (
                  <div
                    key={macro.id}
                    className={`group flex items-center justify-between gap-1 rounded-md px-1.5 py-1 ${
                      isSelected
                        ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    {isRenamingMacro ? (
                      <div className="flex flex-1 items-center gap-1">
                        <input
                          type="text"
                          value={renamingTarget.value}
                          onChange={(e) =>
                            setRenamingTarget({
                              ...renamingTarget,
                              value: e.target.value,
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleConfirmRename();
                            if (e.key === 'Escape') setRenamingTarget(null);
                          }}
                          aria-label="Rename macro"
                          autoFocus
                          className="h-6 min-w-0 flex-1 rounded border border-indigo-400 bg-white px-1.5 text-xs text-slate-900 dark:border-indigo-500 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={() => void handleConfirmRename()}
                          className="rounded bg-indigo-600 px-1.5 py-0.5 text-[11px] font-medium text-white"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onSelectMacro(macro.id)}
                          onDoubleClick={() => onEditMacro(macro.id)}
                          aria-current={isSelected ? 'true' : undefined}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
                        >
                          <FileCode2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isSelected
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-slate-500 dark:text-zinc-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate font-mono text-[11.5px]">
                            {macro.name}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => onEditMacro(macro.id)}
                            aria-label={`Edit ${macro.name}`}
                            title={`Edit ${macro.name}`}
                            className="rounded px-1 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRenamingTarget({
                                kind: 'macro',
                                id: macro.id,
                                value: macro.name,
                              })
                            }
                            aria-label={`Rename ${macro.name}`}
                            title={`Rename ${macro.name}`}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteMacro(macro.id)}
                            aria-label={`Delete ${macro.name}`}
                            title={`Delete ${macro.name}`}
                            className="rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-zinc-400 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}

              {folderMacros.length === 0 && childFolders.length === 0 && (
                <p className="px-2 py-1 text-[11px] text-slate-500 dark:text-zinc-500">
                  Empty folder
                </p>
              )}

              {renderFolderBranch(folder.id, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-white dark:bg-zinc-900/60">
      <div className="space-y-2 border-b border-slate-200 p-2.5 dark:border-zinc-800">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500 dark:text-zinc-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter macros..."
            aria-label="Search macros"
            className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 rounded p-0.5 text-slate-500 hover:bg-slate-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => handleOpenCreate('macro')}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <FilePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Macro</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenCreate('folder')}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Folder</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportSelected()}
            disabled={!selectedMacro}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export</span>
          </button>
          {fsSupported && (
            <button
              type="button"
              onClick={() => void handleSyncLocalFolder()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <FolderSync className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sync Local Folder</span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".iim,text/plain"
            multiple
            onChange={(e) => void handleImportChange(e)}
            className="hidden"
            aria-label="Import .iim files"
          />
        </div>

        {createMode && (
          <div className="space-y-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 p-2 dark:border-indigo-900 dark:bg-indigo-950/30">
            <div className="flex items-center justify-between">
              <label
                htmlFor="create-item-name"
                className="text-[11px] font-medium text-slate-800 dark:text-zinc-200"
              >
                {createMode === 'macro' ? 'New Macro Name' : 'New Folder Name'}
              </label>
              <button
                type="button"
                onClick={() => {
                  setCreateMode(null);
                  setTreeError(null);
                }}
                aria-label="Close form"
                className="rounded p-0.5 text-slate-600 hover:bg-slate-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                id="create-item-name"
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={handleCreateKeyDown}
                placeholder={createMode === 'macro' ? 'LoginFlow.iim' : 'Workflows'}
                autoFocus
                className="h-7 min-w-[120px] flex-1 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              {createMode === 'macro' && (
                <select
                  value={draftFolderId}
                  onChange={(e) => setDraftFolderId(e.target.value)}
                  aria-label="Target folder"
                  className="h-7 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmCreate()}
                className="h-7 rounded bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Create
              </button>
            </div>
          </div>
        )}

        {treeNotice && (
          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            {treeNotice}
          </p>
        )}
        {treeError && (
          <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
            {treeError}
          </p>
        )}
      </div>

      <div className="sp-scroll min-h-[120px] flex-1 overflow-y-auto p-1.5">
        {folders.length === 0 ? (
          <p className="p-3 text-center text-xs text-slate-600 dark:text-zinc-400">
            No folders yet. Create a folder to organize macros.
          </p>
        ) : normalizedQuery && filteredMacros.length === 0 ? (
          <div className="p-3 text-center text-xs text-slate-600 dark:text-zinc-400">
            No macros match &ldquo;{searchQuery.trim()}&rdquo;.
          </div>
        ) : (
          renderFolderBranch(null, 0)
        )}
      </div>
    </section>
  );
}
