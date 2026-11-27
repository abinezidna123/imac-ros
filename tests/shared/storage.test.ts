import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_FOLDERS,
  DEFAULT_MACROS,
  DEFAULT_SETTINGS,
} from '../../src/shared/constants';
import {
  appendExtractRecord,
  clearAllStorage,
  clearExtractRecords,
  createFolder,
  createMacro,
  deleteDatasource,
  deleteFolder,
  deleteMacro,
  getDatasource,
  getDatasourceByName,
  getMacro,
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
} from '../../src/shared/storage';

describe('shared storage layer', () => {
  beforeEach(async () => {
    await clearAllStorage();
  });

  it('seeds initial folders, demo macros, contacts datasource, and default settings once', async () => {
    const firstSeed = await seedInitialDataIfEmpty();
    expect(firstSeed).toBe(true);

    const folders = await listFolders();
    expect(folders).toHaveLength(DEFAULT_FOLDERS.length);
    expect(folders.map((f) => f.name)).toEqual(['Demos', 'My Macros']);

    const macros = await listMacros();
    expect(macros).toHaveLength(DEFAULT_MACROS.length);
    expect(macros.map((m) => m.name)).toEqual([
      'FillFormDemo.iim',
      'ExtractDemo.iim',
      'LoopCsvDemo.iim',
    ]);

    const ds = await getDatasourceByName('contacts.csv');
    expect(ds).not.toBeNull();
    expect(ds?.headers).toEqual(['name', 'email', 'role', 'city']);
    expect(ds?.rows).toHaveLength(4);

    const settings = await getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);

    // Modify macros and confirm a subsequent seed call does not overwrite user data
    await createMacro({
      name: 'Custom.iim',
      folderId: 'folder-my-macros',
      content: 'WAIT SECONDS=1',
    });

    const secondSeed = await seedInitialDataIfEmpty();
    expect(secondSeed).toBe(false);
    expect(await listMacros()).toHaveLength(DEFAULT_MACROS.length + 1);
  });

  it('supports folder creation, renaming, and cascading deletion of subfolders and macros', async () => {
    const rootFolder = await createFolder('Workflows');
    const childFolder = await createFolder('Daily', rootFolder.id);
    const untouchedFolder = await createFolder('Archive');

    const m1 = await createMacro({
      name: 'RootTask.iim',
      folderId: rootFolder.id,
      content: 'REFRESH',
    });
    const m2 = await createMacro({
      name: 'ChildTask.iim',
      folderId: childFolder.id,
      content: 'BACK',
    });
    const m3 = await createMacro({
      name: 'KeepMe.iim',
      folderId: untouchedFolder.id,
      content: 'WAIT SECONDS=2',
    });

    const renamed = await renameFolder(rootFolder.id, 'Core Workflows');
    expect(renamed?.name).toBe('Core Workflows');

    expect(await renameFolder('missing-folder', 'Nope')).toBeNull();
    expect(await deleteFolder('missing-folder')).toBe(false);

    const deleted = await deleteFolder(rootFolder.id);
    expect(deleted).toBe(true);

    const remainingFolders = await listFolders();
    expect(remainingFolders.map((f) => f.id)).toEqual([untouchedFolder.id]);

    expect(await getMacro(m1.id)).toBeNull();
    expect(await getMacro(m2.id)).toBeNull();
    expect(await getMacro(m3.id)).not.toBeNull();
  });

  it('supports full macro CRUD and folder filtering without leaking mutable references', async () => {
    const f1 = await createFolder('Folder A');
    const f2 = await createFolder('Folder B');

    const created = await createMacro({
      name: 'Alpha.iim',
      folderId: f1.id,
      content: 'URL GOTO=https://example.com',
    });
    await createMacro({
      name: 'Beta.iim',
      folderId: f2.id,
      content: 'URL GOTO=https://iana.org',
    });

    expect(await listMacros()).toHaveLength(2);
    expect(await listMacros(f1.id)).toHaveLength(1);

    // Mutate returned copy and verify stored record stays untouched
    created.name = 'MutatedOutside';
    const fetched = await getMacro(created.id);
    expect(fetched?.name).toBe('Alpha.iim');

    const updated = await updateMacro(created.id, {
      name: 'AlphaUpdated.iim',
      folderId: f2.id,
      content: 'URL GOTO=https://example.org',
    });
    expect(updated?.name).toBe('AlphaUpdated.iim');
    expect(updated?.folderId).toBe(f2.id);
    expect(updated?.content).toBe('URL GOTO=https://example.org');
    expect(await listMacros(f1.id)).toHaveLength(0);
    expect(await listMacros(f2.id)).toHaveLength(2);

    expect(await updateMacro('non-existent', { name: 'X.iim' })).toBeNull();
    expect(await deleteMacro(created.id)).toBe(true);
    expect(await deleteMacro(created.id)).toBe(false);
    expect(await getMacro(created.id)).toBeNull();
  });

  it('persists, upserts, looks up case-insensitively, and deletes CSV datasources', async () => {
    const saved = await saveDatasource({
      name: 'leads.csv',
      rawCsv: 'company,tier\nAcme,Enterprise',
      headers: ['company', 'tier'],
      rows: [['Acme', 'Enterprise']],
      delimiter: ',',
    });

    expect(await listDatasources()).toHaveLength(1);
    expect((await getDatasource(saved.id))?.name).toBe('leads.csv');
    expect((await getDatasourceByName('LEADS.CSV'))?.rows).toEqual([
      ['Acme', 'Enterprise'],
    ]);

    // Upsert by case-insensitive name preserves id and replaces rows
    const upserted = await saveDatasource({
      name: 'Leads.csv',
      rawCsv: 'company,tier\nAcme,Pro\nBeta,Starter',
      headers: ['company', 'tier'],
      rows: [
        ['Acme', 'Pro'],
        ['Beta', 'Starter'],
      ],
      delimiter: ',',
    });

    expect(upserted.id).toBe(saved.id);
    expect(await listDatasources()).toHaveLength(1);
    expect((await getDatasourceByName('leads.csv'))?.rows).toHaveLength(2);

    expect(await deleteDatasource(saved.id)).toBe(true);
    expect(await deleteDatasource(saved.id)).toBe(false);
    expect(await listDatasources()).toHaveLength(0);
  });

  it('appends, lists, and clears extract records', async () => {
    const first = await appendExtractRecord({
      macroName: 'ExtractDemo.iim',
      loop: 1,
      values: ['Example Domain', 'This domain is for use in illustrative examples'],
    });
    const second = await appendExtractRecord({
      macroName: 'ExtractDemo.iim',
      loop: 2,
      values: ['Page 2', 'Row 2'],
    });

    const records = await listExtractRecords();
    expect(records).toHaveLength(2);
    expect(records[0].id).toBe(first.id);
    expect(records[1].id).toBe(second.id);
    expect(records[1].values).toEqual(['Page 2', 'Row 2']);

    // Concurrent appends (e.g. rapid FAST-mode loops) must not overwrite each other
    await Promise.all([
      appendExtractRecord({ macroName: 'Loop.iim', loop: 3, values: ['Row 3'] }),
      appendExtractRecord({ macroName: 'Loop.iim', loop: 4, values: ['Row 4'] }),
      appendExtractRecord({ macroName: 'Loop.iim', loop: 5, values: ['Row 5'] }),
    ]);
    const afterConcurrent = await listExtractRecords();
    expect(afterConcurrent).toHaveLength(5);
    expect(afterConcurrent.slice(2).map((r) => r.loop)).toEqual([3, 4, 5]);

    await clearExtractRecords();
    expect(await listExtractRecords()).toEqual([]);
  });

  it('merges partial settings updates and resets back to defaults', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    const updated = await updateSettings({
      replaySpeed: 'FAST',
      errorIgnore: true,
      theme: 'dark',
    });

    expect(updated).toEqual({
      ...DEFAULT_SETTINGS,
      replaySpeed: 'FAST',
      errorIgnore: true,
      theme: 'dark',
    });
    expect(await getSettings()).toEqual(updated);

    const reset = await resetSettings();
    expect(reset).toEqual(DEFAULT_SETTINGS);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });
});
