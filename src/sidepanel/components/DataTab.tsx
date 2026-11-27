import {
  Check,
  Copy,
  Database,
  Download,
  Eraser,
  Plus,
  Table,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { parseCsv } from '../../engine';
import type { CsvDatasource, ExtractRecord } from '../../shared/types';
import {
  copyTextToClipboard,
  downloadTextFile,
  formatExtractRecordsToCsv,
} from '../utils/csv-export';

export interface DataTabProps {
  datasources: CsvDatasource[];
  extractRecords: ExtractRecord[];
  onSaveDatasource: (input: {
    name: string;
    rawCsv: string;
    headers: string[];
    rows: string[][];
    delimiter: string;
  }) => Promise<CsvDatasource>;
  onDeleteDatasource: (id: string) => Promise<void>;
  onClearExtracts: () => Promise<void>;
}

function detectDelimiter(raw: string): string {
  const firstLine = raw.split(/\r?\n/)[0] ?? '';
  if (firstLine.includes('\t')) return '\t';
  if (firstLine.includes(';') && !firstLine.includes(',')) return ';';
  return ',';
}

export function DataTab({
  datasources,
  extractRecords,
  onSaveDatasource,
  onDeleteDatasource,
  onClearExtracts,
}: DataTabProps) {
  const [selectedDsId, setSelectedDsId] = useState<string | null>(
    datasources[0]?.id ?? null,
  );
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('dataset.csv');
  const [newDelimiter, setNewDelimiter] = useState(',');
  const [newRawCsv, setNewRawCsv] = useState('');
  const [dataError, setDataError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (datasources.length === 0) {
      setSelectedDsId(null);
      return;
    }
    if (!selectedDsId || !datasources.some((d) => d.id === selectedDsId)) {
      const contacts = datasources.find(
        (d) => d.name.toLowerCase() === 'contacts.csv',
      );
      setSelectedDsId((contacts ?? datasources[0]).id);
    }
  }, [datasources, selectedDsId]);

  const activeDatasource = useMemo(
    () => datasources.find((d) => d.id === selectedDsId) ?? null,
    [datasources, selectedDsId],
  );

  const previewColumnCount = useMemo(() => {
    if (!activeDatasource) return 0;
    const rowMax = activeDatasource.rows.reduce(
      (max, row) => Math.max(max, row.length),
      0,
    );
    return Math.max(activeDatasource.headers.length, rowMax);
  }, [activeDatasource]);

  const maxExtractCols = useMemo(
    () => extractRecords.reduce((max, rec) => Math.max(max, rec.values.length), 0),
    [extractRecords],
  );

  const handleUploadCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setDataError(null);
    try {
      const rawCsv = await file.text();
      const delimiter = detectDelimiter(rawCsv);
      const parsed = parseCsv(rawCsv, delimiter);
      if (parsed.headers.length === 0 && parsed.rows.length === 0) {
        setDataError('Uploaded CSV file is empty.');
        return;
      }
      const saved = await onSaveDatasource({
        name: file.name,
        rawCsv,
        headers: parsed.headers,
        rows: parsed.rows,
        delimiter: parsed.delimiter,
      });
      setSelectedDsId(saved.id);
    } catch (error) {
      setDataError(error instanceof Error ? error.message : String(error));
    } finally {
      event.target.value = '';
    }
  };

  const handleCreateCsv = async () => {
    setDataError(null);
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setDataError('Enter a datasource filename.');
      return;
    }
    if (!newRawCsv.trim()) {
      setDataError('Paste CSV rows before saving.');
      return;
    }
    try {
      const normalizedName = trimmedName.toLowerCase().endsWith('.csv')
        ? trimmedName
        : `${trimmedName}.csv`;
      const parsed = parseCsv(newRawCsv, newDelimiter);
      const saved = await onSaveDatasource({
        name: normalizedName,
        rawCsv: newRawCsv,
        headers: parsed.headers,
        rows: parsed.rows,
        delimiter: parsed.delimiter,
      });
      setSelectedDsId(saved.id);
      setShowNewForm(false);
      setNewRawCsv('');
    } catch (error) {
      setDataError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCopyExtracts = async () => {
    const csv = formatExtractRecordsToCsv(extractRecords);
    if (!csv) return;
    const ok = await copyTextToClipboard(csv);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownloadExtracts = () => {
    const csv = formatExtractRecordsToCsv(extractRecords);
    if (!csv) return;
    downloadTextFile(`imacros_extract_${Date.now()}.csv`, csv);
  };

  return (
    <div className="sp-scroll h-full overflow-y-auto divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Section 1: CSV Datasources */}
      <section className="space-y-2.5 bg-white p-3 dark:bg-zinc-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              CSV Datasources (!DATASOURCE)
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              <span>Upload .csv</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDataError(null);
                setShowNewForm((prev) => !prev);
              }}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>New CSV</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,text/csv,text/plain"
              onChange={(e) => void handleUploadCsv(e)}
              className="hidden"
              aria-label="Upload CSV datasource"
            />
          </div>
        </div>

        {showNewForm && (
          <div
            onKeyDown={(e) => {
              if (e.key === 'Escape') setShowNewForm(false);
            }}
            className="space-y-2 rounded-md border border-indigo-200 bg-indigo-50/70 p-2.5 dark:border-indigo-900 dark:bg-indigo-950/30"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-800 dark:text-zinc-200">
                Create CSV Datasource
              </span>
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                aria-label="Close new CSV form"
                className="rounded p-0.5 text-slate-600 hover:bg-slate-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div className="col-span-2">
                <label
                  htmlFor="csv-ds-name"
                  className="mb-0.5 block text-[10.5px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Filename
                </label>
                <input
                  id="csv-ds-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label
                  htmlFor="csv-ds-delim"
                  className="mb-0.5 block text-[10.5px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Delimiter
                </label>
                <select
                  id="csv-ds-delim"
                  value={newDelimiter}
                  onChange={(e) => setNewDelimiter(e.target.value)}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value=",">Comma (,)</option>
                  <option value=";">Semicolon (;)</option>
                  <option value={'\t'}>Tab</option>
                </select>
              </div>
            </div>
            <div>
              <label
                htmlFor="csv-ds-raw"
                className="mb-0.5 block text-[10.5px] font-medium text-slate-700 dark:text-zinc-300"
              >
                CSV Content (first line as headers)
              </label>
              <textarea
                id="csv-ds-raw"
                rows={4}
                value={newRawCsv}
                onChange={(e) => setNewRawCsv(e.target.value)}
                placeholder={'name,email\nAda Lovelace,ada@example.org'}
                className="w-full rounded border border-slate-300 bg-white p-1.5 font-mono text-[11px] text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleCreateCsv()}
              className="h-7 rounded bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Save Datasource
            </button>
          </div>
        )}

        {dataError && (
          <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
            {dataError}
          </p>
        )}

        {datasources.length === 0 ? (
          <p className="rounded border border-dashed border-slate-300 p-3 text-center text-xs text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
            No CSV datasources saved. Upload a `.csv` file or create one above.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
              {datasources.map((ds) => {
                const isSelected = ds.id === activeDatasource?.id;
                return (
                  <li
                    key={ds.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                        : 'bg-white dark:bg-zinc-900/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedDsId(ds.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-xs"
                    >
                      <span className="truncate font-mono font-medium text-slate-900 dark:text-zinc-100">
                        {ds.name}
                      </span>
                      <span className="shrink-0 text-[10.5px] text-slate-600 dark:text-zinc-400">
                        {ds.rows.length} rows x {ds.headers.length} cols
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteDatasource(ds.id)}
                      aria-label={`Delete datasource ${ds.name}`}
                      className="shrink-0 rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700 dark:text-zinc-400 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>

            {activeDatasource && (
              <div className="sp-scroll overflow-x-auto rounded-md border border-slate-200 dark:border-zinc-800">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
                    <tr>
                      <th className="border-b border-slate-200 px-2 py-1.5 font-mono font-medium dark:border-zinc-700">
                        #
                      </th>
                      {Array.from({ length: previewColumnCount }, (_, colIdx) => (
                        <th
                          key={colIdx}
                          className="border-b border-slate-200 px-2 py-1.5 whitespace-nowrap dark:border-zinc-700"
                        >
                          <div className="font-mono text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                            {`{{!COL${colIdx + 1}}}`}
                          </div>
                          {activeDatasource.headers[colIdx] && (
                            <div className="text-[10px] font-normal text-slate-600 dark:text-zinc-400">
                              {activeDatasource.headers[colIdx]}
                            </div>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {activeDatasource.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="bg-white dark:bg-zinc-950/60">
                        <td className="px-2 py-1 font-mono text-[10.5px] text-slate-500 dark:text-zinc-400">
                          {rIdx + 1}
                        </td>
                        {Array.from({ length: previewColumnCount }, (_, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-2 py-1 whitespace-nowrap text-slate-800 dark:text-zinc-200"
                          >
                            {row[cIdx] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/* Section 2: Extracted Data */}
      <section className="space-y-2.5 bg-slate-50/70 p-3 dark:bg-zinc-950">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Table className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Extracted Data (!EXTRACT)
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleCopyExtracts()}
              disabled={extractRecords.length === 0}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy CSV'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadExtracts}
              disabled={extractRecords.length === 0}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Download CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void onClearExtracts()}
              disabled={extractRecords.length === 0}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-rose-300 dark:hover:bg-rose-950/60"
            >
              <Eraser className="h-3 w-3" aria-hidden="true" />
              <span>Clear All</span>
            </button>
          </div>
        </div>

        {extractRecords.length === 0 ? (
          <p className="rounded border border-dashed border-slate-300 bg-white p-3 text-center text-xs text-slate-600 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400">
            No extracted data yet. Run a macro with EXTRACT=TXT to collect rows here.
          </p>
        ) : (
          <div className="sp-scroll overflow-x-auto rounded-md border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
                <tr>
                  <th className="border-b border-slate-200 px-2 py-1.5 dark:border-zinc-700">
                    Macro
                  </th>
                  <th className="border-b border-slate-200 px-2 py-1.5 dark:border-zinc-700">
                    Loop
                  </th>
                  {Array.from({ length: maxExtractCols }, (_, idx) => (
                    <th
                      key={idx}
                      className="border-b border-slate-200 px-2 py-1.5 font-mono whitespace-nowrap dark:border-zinc-700"
                    >
                      Value {idx + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                {extractRecords.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-2 py-1 font-mono whitespace-nowrap text-slate-800 dark:text-zinc-200">
                      {rec.macroName}
                    </td>
                    <td className="px-2 py-1 font-mono text-slate-600 dark:text-zinc-400">
                      {rec.loop}
                    </td>
                    {Array.from({ length: maxExtractCols }, (_, idx) => (
                      <td
                        key={idx}
                        className="px-2 py-1 whitespace-nowrap text-slate-800 dark:text-zinc-200"
                      >
                        {rec.values[idx] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
