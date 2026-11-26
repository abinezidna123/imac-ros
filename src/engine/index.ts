import type {
  IimParseResult,
  MacroHostAdapter,
  MacroRunOptions,
  PlaybackProgress,
} from '../shared/types';

// Tahap 2A stub — full parser, CSV engine, and playback runner will replace this file.

export function parseIim(source: string): IimParseResult {
  const hasContent = source.trim().length > 0;
  return {
    commands: [],
    errors: hasContent ? [] : [],
  };
}

export function parseCsv(
  rawCsv: string,
  delimiter = ',',
): { headers: string[]; rows: string[][]; delimiter: string } {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const [headerLine, ...dataLines] = lines;
  return {
    headers: headerLine.split(delimiter).map((cell) => cell.trim()),
    rows: dataLines.map((line) => line.split(delimiter).map((cell) => cell.trim())),
    delimiter,
  };
}

export class MacroRunner {
  private readonly adapter: MacroHostAdapter;
  private progress: PlaybackProgress = {
    status: 'idle',
    macroId: null,
    macroName: '',
    currentLoop: 0,
    maxLoops: 1,
    currentLine: 0,
    totalLines: 0,
  };

  constructor(adapter: MacroHostAdapter) {
    this.adapter = adapter;
  }

  async run(options: MacroRunOptions): Promise<PlaybackProgress> {
    this.progress = {
      status: 'completed',
      macroId: options.macroId ?? null,
      macroName: options.macroName,
      currentLoop: options.startLoop ?? 1,
      maxLoops: options.maxLoops ?? 1,
      currentLine: 0,
      totalLines: options.content.split(/\r?\n/).length,
    };
    this.adapter.onProgress(this.progress);
    return this.progress;
  }

  pause(): void {
    this.progress = { ...this.progress, status: 'paused' };
    this.adapter.onProgress(this.progress);
  }

  resume(): void {
    this.progress = { ...this.progress, status: 'running' };
    this.adapter.onProgress(this.progress);
  }

  stop(): void {
    this.progress = { ...this.progress, status: 'stopped' };
    this.adapter.onProgress(this.progress);
  }

  getProgress(): PlaybackProgress {
    return this.progress;
  }
}
