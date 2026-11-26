import type {
  CsvDatasource,
  DomCommandBase,
  EventDomCommand,
  ExtractRecord,
  FrameSelector,
  IimCommand,
  LogLevel,
  MacroHostAdapter,
  MacroRunOptions,
  OnDialogDomCommand,
  PromptDomCommand,
  SaveAsRequest,
  SaveAsType,
  TabAction,
  TagDomCommand,
} from '../shared/types';
import { parseCsv, serializeCsvRow } from './csv';
import type { VariableStore } from './variables';

const VALID_SAVEAS_TYPES = new Set<SaveAsType>([
  'EXTRACT',
  'PNG',
  'CPL',
  'HTM',
  'TXT',
]);

const VALID_DIALOG_BUTTONS = new Set(['YES', 'NO', 'OK', 'CANCEL'] as const);

export interface SaveAsPlan {
  saveType: SaveAsType;
  request: SaveAsRequest;
  extractRecord?: ExtractRecord;
  logLevel: LogLevel;
  logMessage: string;
}

export function createUniqueId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function parsePoints(rawPoints: string): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  const tupleRegex = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g;
  let match: RegExpExecArray | null = tupleRegex.exec(rawPoints);

  while (match !== null) {
    points.push({ x: Number(match[1]), y: Number(match[2]) });
    match = tupleRegex.exec(rawPoints);
  }

  if (points.length === 0) {
    const simpleMatch = rawPoints
      .trim()
      .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (simpleMatch) {
      points.push({ x: Number(simpleMatch[1]), y: Number(simpleMatch[2]) });
    }
  }

  return points;
}

export function resolveTabAction(
  cmd: IimCommand,
  variables: VariableStore,
): TabAction {
  if (cmd.params.T !== undefined) {
    const index = Number(variables.interpolate(cmd.params.T));
    if (!Number.isInteger(index) || index < 1) {
      throw new Error(`Invalid TAB T index: ${cmd.params.T}`);
    }
    return { action: 'SELECT', index };
  }

  const subAction = (cmd.args[0] ?? '').trim().toUpperCase();
  if (subAction === 'OPEN') {
    const url = cmd.params.URL
      ? variables.interpolate(cmd.params.URL)
      : undefined;
    return { action: 'OPEN', url };
  }
  if (subAction === 'CLOSE') {
    return { action: 'CLOSE' };
  }
  if (subAction === 'CLOSEALLOTHERS') {
    return { action: 'CLOSEALLOTHERS' };
  }
  throw new Error(`Unsupported TAB action: ${cmd.raw}`);
}

export function resolveFrameSelector(
  cmd: IimCommand,
  variables: VariableStore,
): FrameSelector | undefined {
  if (cmd.params.F !== undefined) {
    const frameIndex = Number(variables.interpolate(cmd.params.F));
    if (!Number.isInteger(frameIndex) || frameIndex < 0) {
      throw new Error(`Invalid FRAME index: ${cmd.params.F}`);
    }
    return frameIndex === 0 ? undefined : { index: frameIndex };
  }
  if (cmd.params.NAME !== undefined) {
    const frameName = variables.interpolate(cmd.params.NAME);
    if (!frameName) {
      throw new Error('FRAME NAME resolved to empty string');
    }
    return { name: frameName };
  }
  throw new Error('FRAME command requires F or NAME');
}

export function buildTagCommand(
  cmd: IimCommand,
  variables: VariableStore,
  domBase: DomCommandBase,
): TagDomCommand {
  return {
    ...domBase,
    kind: 'TAG',
    pos: variables.interpolate(cmd.params.POS),
    type: variables.interpolate(cmd.params.TYPE),
    form:
      cmd.params.FORM !== undefined
        ? variables.interpolate(cmd.params.FORM)
        : undefined,
    attr:
      cmd.params.ATTR !== undefined
        ? variables.interpolate(cmd.params.ATTR)
        : undefined,
    content:
      cmd.params.CONTENT !== undefined
        ? variables.interpolate(cmd.params.CONTENT)
        : undefined,
    extract:
      cmd.params.EXTRACT !== undefined
        ? variables.interpolate(cmd.params.EXTRACT)
        : undefined,
  };
}

export function buildEventCommands(
  cmd: IimCommand,
  variables: VariableStore,
  domBase: DomCommandBase,
): EventDomCommand[] {
  const eventType = variables.interpolate(cmd.params.TYPE).trim().toUpperCase();
  const button =
    cmd.params.BUTTON !== undefined
      ? Number(variables.interpolate(cmd.params.BUTTON))
      : undefined;
  if (button !== undefined && !Number.isFinite(button)) {
    throw new Error(`Invalid EVENT BUTTON: ${cmd.params.BUTTON}`);
  }

  const keyRaw =
    cmd.params.KEY !== undefined
      ? variables.interpolate(cmd.params.KEY)
      : undefined;
  const key =
    keyRaw !== undefined && /^-?\d+$/.test(keyRaw.trim())
      ? Number(keyRaw.trim())
      : keyRaw;

  const baseEvent: Omit<EventDomCommand, 'point'> = {
    ...domBase,
    kind: 'EVENT',
    eventType,
    selector:
      cmd.params.SELECTOR !== undefined
        ? variables.interpolate(cmd.params.SELECTOR)
        : undefined,
    xpath:
      cmd.params.XPATH !== undefined
        ? variables.interpolate(cmd.params.XPATH)
        : undefined,
    char:
      cmd.params.CHAR !== undefined
        ? variables.interpolate(cmd.params.CHAR)
        : undefined,
    chars:
      cmd.params.CHARS !== undefined
        ? variables.interpolate(cmd.params.CHARS)
        : undefined,
    key,
    button,
    modifiers:
      cmd.params.MODIFIERS !== undefined
        ? variables.interpolate(cmd.params.MODIFIERS)
        : undefined,
  };

  const rawPoints = cmd.params.POINTS ?? cmd.params.POINT;
  if (rawPoints === undefined) {
    return [baseEvent];
  }

  const points = parsePoints(variables.interpolate(rawPoints));
  if (points.length === 0) {
    throw new Error(`Invalid EVENT point coordinate: ${rawPoints}`);
  }
  return points.map((point) => ({ ...baseEvent, point }));
}

export function buildPromptCommand(
  cmd: IimCommand,
  variables: VariableStore,
  domBase: DomCommandBase,
): { command: PromptDomCommand; targetVar?: string } {
  const message = variables.interpolate(cmd.args[0] ?? '');
  const targetVar = cmd.args[1];
  const defaultValue =
    cmd.args[2] !== undefined
      ? variables.interpolate(cmd.args[2])
      : undefined;

  return {
    command: {
      ...domBase,
      kind: 'PROMPT',
      message,
      defaultValue,
    },
    targetVar,
  };
}

export function buildOnDialogCommand(
  cmd: IimCommand,
  variables: VariableStore,
  domBase: DomCommandBase,
): OnDialogDomCommand {
  const pos = Number(variables.interpolate(cmd.params.POS));
  const button = variables
    .interpolate(cmd.params.BUTTON)
    .trim()
    .toUpperCase() as 'YES' | 'NO' | 'OK' | 'CANCEL';

  if (!Number.isInteger(pos) || pos < 1) {
    throw new Error(`Invalid ONDIALOG POS: ${cmd.params.POS}`);
  }
  if (!VALID_DIALOG_BUTTONS.has(button)) {
    throw new Error(`Invalid ONDIALOG BUTTON: ${cmd.params.BUTTON}`);
  }

  return {
    ...domBase,
    kind: 'ONDIALOG',
    pos,
    button,
    content:
      cmd.params.CONTENT !== undefined
        ? variables.interpolate(cmd.params.CONTENT)
        : undefined,
  };
}

export function resolveSaveAsPlan(
  cmd: IimCommand,
  variables: VariableStore,
  options: MacroRunOptions,
  currentLoop: number,
): SaveAsPlan {
  const saveType = variables
    .interpolate(cmd.params.TYPE)
    .trim()
    .toUpperCase() as SaveAsType;
  if (!VALID_SAVEAS_TYPES.has(saveType)) {
    throw new Error(`Unsupported SAVEAS TYPE: ${saveType}`);
  }

  const folder =
    cmd.params.FOLDER !== undefined
      ? variables.interpolate(cmd.params.FOLDER)
      : undefined;
  const defaultFile =
    saveType === 'EXTRACT'
      ? 'extract.csv'
      : `capture.${saveType.toLowerCase()}`;
  const file =
    cmd.params.FILE !== undefined
      ? variables.interpolate(cmd.params.FILE)
      : defaultFile;

  if (saveType === 'EXTRACT') {
    const values = variables.getExtractValues();
    const content = serializeCsvRow(values, ',');
    const extractRecord: ExtractRecord = {
      id: createUniqueId('extract'),
      timestamp: Date.now(),
      macroName: options.macroName,
      loop: currentLoop,
      values,
    };
    return {
      saveType,
      extractRecord,
      request: { type: 'EXTRACT', folder, file, content },
      logLevel: 'success',
      logMessage: `Saved ${values.length} extracted field(s) to ${file}`,
    };
  }

  return {
    saveType,
    request: { type: saveType, folder, file },
    logLevel: 'info',
    logMessage: `Saved ${saveType} output to ${file}`,
  };
}

export async function loadAndBindDatasource(
  adapter: MacroHostAdapter,
  cache: Map<string, CsvDatasource>,
  variables: VariableStore,
  name: string,
): Promise<void> {
  const cacheKey = name.trim().toLowerCase();
  let datasource = cache.get(cacheKey);

  if (!datasource) {
    const loaded = await adapter.loadDatasource(name);
    if (!loaded) {
      throw new Error(`Datasource not found: ${name}`);
    }
    if (loaded.rows.length === 0 && loaded.rawCsv.trim().length > 0) {
      const parsed = parseCsv(loaded.rawCsv, loaded.delimiter || undefined);
      datasource = {
        ...loaded,
        headers: parsed.headers,
        rows: parsed.rows,
        delimiter: parsed.delimiter,
      };
    } else {
      datasource = loaded;
    }
    cache.set(cacheKey, datasource);
  }

  const line = variables.getDatasourceLine();
  const rowIndex = line - 1;
  if (rowIndex < 0 || rowIndex >= datasource.rows.length) {
    throw new Error(
      `Datasource "${datasource.name}" line ${line} out of range (1..${datasource.rows.length})`,
    );
  }

  variables.bindDatasourceRow(
    datasource.rows[rowIndex],
    datasource.headers.length,
  );
}
