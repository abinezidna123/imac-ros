import type {
  CsvDatasource,
  DomCommandBase,
  FrameSelector,
  IimCommand,
  LogEntry,
  LogLevel,
  MacroHostAdapter,
  MacroRunOptions,
  PlaybackProgress,
  ReplaySpeed,
} from '../shared/types';
import { parseIim } from './parser';
import {
  buildEventCommands,
  buildOnDialogCommand,
  buildPromptCommand,
  buildTagCommand,
  createUniqueId,
  loadAndBindDatasource,
  resolveFrameSelector,
  resolveSaveAsPlan,
  resolveTabAction,
} from './runner-commands';
import { VariableStore } from './variables';

const REPLAY_SPEED_DELAY_MS: Record<ReplaySpeed, number> = {
  FAST: 0,
  MEDIUM: 200,
  SLOW: 800,
};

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

  private stopRequested = false;
  private isPaused = false;
  private pauseResolvers: Array<() => void> = [];
  private sleepWakeCallbacks = new Set<() => void>();
  private frameSelector: FrameSelector | undefined;
  private datasourceCache = new Map<string, CsvDatasource>();

  constructor(adapter: MacroHostAdapter) {
    this.adapter = adapter;
  }

  async run(options: MacroRunOptions): Promise<PlaybackProgress> {
    this.stopRequested = false;
    this.isPaused = false;
    this.pauseResolvers = [];
    this.sleepWakeCallbacks.clear();
    this.frameSelector = undefined;
    this.datasourceCache.clear();

    const totalLines = options.content.split(/\r?\n/).length;
    const startLoop = Math.max(1, Math.floor(options.startLoop ?? 1));
    const maxLoops = Math.max(startLoop, Math.floor(options.maxLoops ?? 1));

    this.progress = {
      status: 'running',
      macroId: options.macroId ?? null,
      macroName: options.macroName,
      currentLoop: startLoop,
      maxLoops,
      currentLine: 0,
      totalLines,
    };
    this.adapter.onProgress(this.getProgress());

    const parsed = parseIim(options.content);
    if (parsed.errors.length > 0) {
      for (const err of parsed.errors) {
        this.emitLog(
          'error',
          `Parse error on line ${err.lineNumber}: ${err.message}`,
          err.lineNumber,
        );
      }
      const firstError = parsed.errors[0];
      this.progress = {
        ...this.progress,
        status: 'error',
        currentLine: firstError.lineNumber,
        activeCommand: firstError.raw,
        errorMessage: `Parse error on line ${firstError.lineNumber}: ${firstError.message}`,
      };
      this.adapter.onProgress(this.getProgress());
      return this.getProgress();
    }

    const variables = new VariableStore({
      settings: options.settings,
      initialVariables: options.initialVariables,
    });

    this.emitLog(
      'info',
      `Starting macro "${options.macroName}" (${maxLoops - startLoop + 1} loop(s))`,
    );

    for (let currentLoop = startLoop; currentLoop <= maxLoops; currentLoop += 1) {
      if (this.stopRequested) {
        break;
      }

      variables.setRaw('!LOOP', String(currentLoop));

      const preconfiguredDatasource = variables.get('!DATASOURCE');
      if (preconfiguredDatasource) {
        try {
          await loadAndBindDatasource(
            this.adapter,
            this.datasourceCache,
            variables,
            preconfiguredDatasource,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (variables.getErrorIgnore()) {
            this.emitLog('warn', message, undefined, currentLoop);
          } else {
            return this.failRun(message, 0, currentLoop);
          }
        }
      }

      for (const cmd of parsed.commands) {
        if (cmd.type === 'COMMENT') {
          continue;
        }
        if (this.stopRequested) {
          break;
        }

        await this.waitIfPaused();
        if (this.stopRequested) {
          break;
        }

        this.progress = {
          ...this.progress,
          status: 'running',
          currentLoop,
          currentLine: cmd.lineNumber,
          activeCommand: cmd.raw,
          errorMessage: undefined,
        };
        this.adapter.onProgress(this.getProgress());

        try {
          await this.executeCommand(cmd, variables, options, currentLoop);
        } catch (error) {
          if (this.stopRequested) {
            break;
          }
          const message = error instanceof Error ? error.message : String(error);
          if (variables.getErrorIgnore()) {
            this.emitLog(
              'warn',
              `Line ${cmd.lineNumber} ignored (!ERRORIGNORE=YES): ${message}`,
              cmd.lineNumber,
              currentLoop,
            );
            continue;
          }
          return this.failRun(message, cmd.lineNumber, currentLoop, cmd.raw);
        }

        if (this.stopRequested) {
          break;
        }

        if (cmd.type !== 'VERSION' && cmd.type !== 'WAIT' && cmd.type !== 'PAUSE') {
          const delayMs = REPLAY_SPEED_DELAY_MS[variables.getReplaySpeed()];
          if (delayMs > 0) {
            await this.sleepInterruptible(delayMs);
          }
        }
      }

      if (this.stopRequested) {
        break;
      }
    }

    if (this.stopRequested) {
      if (this.progress.status !== 'stopped') {
        this.progress = {
          ...this.progress,
          status: 'stopped',
          activeCommand: undefined,
        };
        this.adapter.onProgress(this.getProgress());
      }
      this.emitLog('warn', `Macro "${options.macroName}" stopped by user`);
      return this.getProgress();
    }

    this.progress = {
      ...this.progress,
      status: 'completed',
      activeCommand: undefined,
      errorMessage: undefined,
    };
    this.adapter.onProgress(this.getProgress());
    this.emitLog('success', `Macro "${options.macroName}" completed`);
    return this.getProgress();
  }

  pause(): void {
    if (this.progress.status !== 'running' && !this.isPaused) {
      return;
    }
    this.isPaused = true;
    this.progress = { ...this.progress, status: 'paused' };
    this.adapter.onProgress(this.getProgress());
    for (const wake of this.sleepWakeCallbacks) {
      wake();
    }
  }

  resume(): void {
    if (!this.isPaused) {
      return;
    }
    this.isPaused = false;
    this.progress = { ...this.progress, status: 'running' };
    this.adapter.onProgress(this.getProgress());
    const resolvers = this.pauseResolvers.splice(0);
    for (const resolve of resolvers) {
      resolve();
    }
  }

  stop(): void {
    this.stopRequested = true;
    this.isPaused = false;
    const resolvers = this.pauseResolvers.splice(0);
    for (const resolve of resolvers) {
      resolve();
    }
    for (const wake of this.sleepWakeCallbacks) {
      wake();
    }
    this.progress = { ...this.progress, status: 'stopped' };
    this.adapter.onProgress(this.getProgress());
  }

  getProgress(): PlaybackProgress {
    return { ...this.progress };
  }

  private async executeCommand(
    cmd: IimCommand,
    variables: VariableStore,
    options: MacroRunOptions,
    currentLoop: number,
  ): Promise<void> {
    const domBase: DomCommandBase = {
      frameSelector: this.frameSelector,
      timeoutStepSec: variables.getTimeoutStepSec(),
      highlightElement: options.settings.highlightElement,
      replaySpeed: variables.getReplaySpeed(),
    };

    switch (cmd.type) {
      case 'VERSION':
      case 'COMMENT':
        return;

      case 'URL': {
        const targetUrl = variables.interpolate(cmd.params.GOTO ?? '');
        if (!targetUrl) {
          throw new Error('URL GOTO target resolved to an empty string');
        }
        this.frameSelector = undefined;
        await this.adapter.urlGoto(targetUrl, variables.getTimeoutPageSec());
        variables.setRaw('!URLCURRENT', targetUrl);
        this.emitLog('info', `Navigated to ${targetUrl}`, cmd.lineNumber, currentLoop);
        return;
      }

      case 'TAB':
        this.frameSelector = undefined;
        await this.adapter.tabAction(resolveTabAction(cmd, variables));
        return;

      case 'REFRESH':
        this.frameSelector = undefined;
        await this.adapter.refresh(variables.getTimeoutPageSec());
        return;

      case 'BACK':
        this.frameSelector = undefined;
        await this.adapter.back(variables.getTimeoutPageSec());
        return;

      case 'CLEAR':
        await this.adapter.clearCookies();
        return;

      case 'FRAME':
        this.frameSelector = resolveFrameSelector(cmd, variables);
        return;

      case 'TAG': {
        const tagCommand = buildTagCommand(cmd, variables, domBase);
        const response = await this.adapter.execDomCommand(tagCommand);
        if (tagCommand.extract !== undefined) {
          const extractedValue =
            response.ok && response.extracted !== undefined
              ? response.extracted
              : '#EANF#';
          variables.appendExtract(extractedValue);
          this.emitLog(
            'extract',
            `Extracted [${tagCommand.extract}]: ${extractedValue}`,
            cmd.lineNumber,
            currentLoop,
          );
          return;
        }
        if (!response.ok) {
          throw new Error(response.error ?? 'TAG command failed');
        }
        return;
      }

      case 'EVENT':
      case 'EVENTS': {
        const eventCommands = buildEventCommands(cmd, variables, domBase);
        for (const eventCommand of eventCommands) {
          const response = await this.adapter.execDomCommand(eventCommand);
          if (!response.ok) {
            throw new Error(response.error ?? `${cmd.type} command failed`);
          }
        }
        return;
      }

      case 'PROMPT': {
        const { command, targetVar } = buildPromptCommand(cmd, variables, domBase);
        const response = await this.adapter.execDomCommand(command);
        if (!response.ok) {
          throw new Error(response.error ?? 'PROMPT command failed');
        }
        if (targetVar && response.promptValue !== undefined) {
          variables.setRaw(targetVar, response.promptValue);
        }
        return;
      }

      case 'ONDIALOG': {
        const response = await this.adapter.execDomCommand(
          buildOnDialogCommand(cmd, variables, domBase),
        );
        if (!response.ok) {
          throw new Error(response.error ?? 'ONDIALOG command failed');
        }
        return;
      }

      case 'SET': {
        const varName = cmd.args[0];
        const rawValue = cmd.args[1] ?? '';
        const assigned = variables.set(varName, rawValue);
        const normalized = varName.trim().toUpperCase();
        if (normalized === '!DATASOURCE') {
          if (assigned) {
            await loadAndBindDatasource(
              this.adapter,
              this.datasourceCache,
              variables,
              assigned,
            );
          }
        } else if (normalized === '!DATASOURCE_LINE') {
          const dsName = variables.get('!DATASOURCE');
          if (dsName) {
            await loadAndBindDatasource(
              this.adapter,
              this.datasourceCache,
              variables,
              dsName,
            );
          }
        }
        return;
      }

      case 'ADD': {
        const varName = cmd.args[0];
        const rawValue = cmd.args[1] ?? '';
        variables.add(varName, rawValue);
        if (varName.trim().toUpperCase() === '!DATASOURCE_LINE') {
          const dsName = variables.get('!DATASOURCE');
          if (dsName) {
            await loadAndBindDatasource(
              this.adapter,
              this.datasourceCache,
              variables,
              dsName,
            );
          }
        }
        return;
      }

      case 'SAVEAS': {
        const plan = resolveSaveAsPlan(cmd, variables, options, currentLoop);
        if (plan.extractRecord) {
          this.adapter.onExtract(plan.extractRecord);
        }
        await this.adapter.saveAs(plan.request);
        if (plan.saveType === 'EXTRACT') {
          variables.clearExtract();
        }
        this.emitLog(plan.logLevel, plan.logMessage, cmd.lineNumber, currentLoop);
        return;
      }

      case 'WAIT': {
        const rawSeconds = variables.interpolate(cmd.params.SECONDS);
        const seconds = Number(rawSeconds);
        if (!Number.isFinite(seconds) || seconds < 0) {
          throw new Error(`Invalid WAIT SECONDS value: ${rawSeconds}`);
        }
        await this.sleepInterruptible(Math.round(seconds * 1000));
        return;
      }

      case 'PAUSE': {
        this.isPaused = true;
        this.progress = {
          ...this.progress,
          status: 'paused',
          currentLoop,
          currentLine: cmd.lineNumber,
          activeCommand: cmd.raw,
        };
        this.adapter.onProgress(this.getProgress());
        this.emitLog(
          'info',
          `Paused at line ${cmd.lineNumber}`,
          cmd.lineNumber,
          currentLoop,
        );
        await this.waitIfPaused();
        return;
      }
    }
  }

  private failRun(
    errorMessage: string,
    lineNumber: number,
    loop: number,
    activeCommand?: string,
  ): PlaybackProgress {
    this.emitLog('error', errorMessage, lineNumber || undefined, loop);
    this.progress = {
      ...this.progress,
      status: 'error',
      currentLoop: loop,
      currentLine: lineNumber,
      activeCommand,
      errorMessage,
    };
    this.adapter.onProgress(this.getProgress());
    return this.getProgress();
  }

  private emitLog(
    level: LogLevel,
    message: string,
    lineNumber?: number,
    loop?: number,
  ): void {
    const entry: LogEntry = {
      id: createUniqueId('log'),
      timestamp: Date.now(),
      level,
      lineNumber,
      loop,
      message,
    };
    this.adapter.onLog(entry);
  }

  private async waitIfPaused(): Promise<void> {
    if (!this.isPaused || this.stopRequested) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.pauseResolvers.push(resolve);
    });
  }

  private async sleepInterruptible(ms: number): Promise<void> {
    let remaining = ms;
    while (remaining > 0 && !this.stopRequested) {
      if (this.isPaused) {
        await this.waitIfPaused();
        continue;
      }

      const startedAt = Date.now();
      let completedNaturally = false;

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = (natural: boolean) => {
          if (settled) {
            return;
          }
          settled = true;
          completedNaturally = natural;
          clearTimeout(timer);
          this.sleepWakeCallbacks.delete(wake);
          resolve();
        };
        const wake = () => finish(false);
        const timer = setTimeout(() => finish(true), remaining);
        this.sleepWakeCallbacks.add(wake);
      });

      if (this.stopRequested) {
        return;
      }
      if (completedNaturally) {
        remaining = 0;
      } else {
        const elapsed = Math.max(0, Date.now() - startedAt);
        remaining = Math.max(0, remaining - elapsed);
      }
    }
  }
}
