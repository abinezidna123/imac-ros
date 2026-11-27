import type { FbMarketplaceContentAction } from './fb-marketplace';

export type IimCommandType =
  | 'VERSION'
  | 'TAB'
  | 'URL'
  | 'TAG'
  | 'EVENT'
  | 'EVENTS'
  | 'WAIT'
  | 'FRAME'
  | 'REFRESH'
  | 'BACK'
  | 'SET'
  | 'ADD'
  | 'SAVEAS'
  | 'PROMPT'
  | 'PAUSE'
  | 'CLEAR'
  | 'ONDIALOG'
  | 'COMMENT';

export interface IimCommand {
  lineNumber: number;
  raw: string;
  type: IimCommandType;
  params: Record<string, string>;
  args: string[];
}

export interface IimParseError {
  lineNumber: number;
  message: string;
  raw: string;
}

export interface IimParseResult {
  commands: IimCommand[];
  errors: IimParseError[];
}

export type ReplaySpeed = 'FAST' | 'MEDIUM' | 'SLOW';

export type PlaybackStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'stopped'
  | 'error'
  | 'completed';

export interface PlaybackSettings {
  replaySpeed: ReplaySpeed;
  timeoutStepSec: number;
  timeoutPageSec: number;
  errorIgnore: boolean;
  highlightElement: boolean;
  theme: 'system' | 'light' | 'dark';
  recordingMode: 'TAG' | 'EVENT';
}

export interface PlaybackProgress {
  status: PlaybackStatus;
  macroId: string | null;
  macroName: string;
  currentLoop: number;
  maxLoops: number;
  currentLine: number;
  totalLines: number;
  activeCommand?: string;
  errorMessage?: string;
}

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'extract';

export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  lineNumber?: number;
  loop?: number;
  message: string;
}

export interface MacroItem {
  id: string;
  name: string;
  folderId: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface MacroFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
}

export interface CsvDatasource {
  id: string;
  name: string;
  rawCsv: string;
  headers: string[];
  rows: string[][];
  delimiter: string;
  updatedAt: number;
}

export interface ExtractRecord {
  id: string;
  timestamp: number;
  macroName: string;
  loop: number;
  values: string[];
}

export interface FrameSelector {
  index?: number;
  name?: string;
}

export interface DomCommandBase {
  frameSelector?: FrameSelector;
  timeoutStepSec: number;
  highlightElement: boolean;
  replaySpeed: ReplaySpeed;
}

export interface TagDomCommand extends DomCommandBase {
  kind: 'TAG';
  pos: string;
  type: string;
  form?: string;
  attr?: string;
  content?: string;
  extract?: string;
}

export interface EventDomCommand extends DomCommandBase {
  kind: 'EVENT';
  eventType: string;
  selector?: string;
  xpath?: string;
  char?: string;
  chars?: string;
  key?: string | number;
  button?: number;
  modifiers?: string;
  point?: { x: number; y: number };
}

export interface FrameDomCommand extends DomCommandBase {
  kind: 'FRAME';
  frameIndex?: number;
  frameName?: string;
}

export interface PromptDomCommand extends DomCommandBase {
  kind: 'PROMPT';
  message: string;
  defaultValue?: string;
}

export interface OnDialogDomCommand extends DomCommandBase {
  kind: 'ONDIALOG';
  pos: number;
  button: 'YES' | 'NO' | 'OK' | 'CANCEL';
  content?: string;
}

export type DomCommandRequest =
  | TagDomCommand
  | EventDomCommand
  | FrameDomCommand
  | PromptDomCommand
  | OnDialogDomCommand;

export interface DomCommandResponse {
  ok: boolean;
  extracted?: string;
  promptValue?: string;
  error?: string;
  matchedTag?: string;
}

export interface RecordedCommandPayload {
  command: string;
  description: string;
  url: string;
  timestamp: number;
}

export type TabAction =
  | { action: 'SELECT'; index: number }
  | { action: 'OPEN'; url?: string }
  | { action: 'CLOSE' }
  | { action: 'CLOSEALLOTHERS' };

export type SaveAsType = 'EXTRACT' | 'PNG' | 'CPL' | 'HTM' | 'TXT';

export interface SaveAsRequest {
  type: SaveAsType;
  folder?: string;
  file: string;
  content?: string;
  dataUrl?: string;
}

export type RuntimeMessage =
  | { type: 'ENSURE_CONTENT_SCRIPT'; tabId?: number }
  | { type: 'GET_ACTIVE_TAB' }
  | { type: 'URL_GOTO'; url: string; timeoutPageSec?: number; tabId?: number }
  | { type: 'TAB_ACTION'; action: TabAction }
  | { type: 'NAV_REFRESH'; timeoutPageSec?: number; tabId?: number }
  | { type: 'NAV_BACK'; timeoutPageSec?: number; tabId?: number }
  | { type: 'EXEC_DOM_COMMAND'; command: DomCommandRequest; tabId?: number; frameId?: number }
  | { type: 'EXEC_FB_MARKETPLACE'; action: FbMarketplaceContentAction; tabId?: number }
  | { type: 'CAPTURE_SCREENSHOT'; format?: 'png' | 'jpeg' }
  | {
      type: 'SAVE_DOWNLOAD';
      filename: string;
      content?: string;
      dataUrl?: string;
      mimeType?: string;
      conflictAction?: 'uniquify' | 'overwrite' | 'prompt';
    }
  | { type: 'CLEAR_COOKIES'; url?: string }
  | { type: 'START_RECORDING'; mode: 'TAG' | 'EVENT'; tabId?: number }
  | { type: 'STOP_RECORDING'; tabId?: number }
  | { type: 'RECORDED_COMMAND'; payload: RecordedCommandPayload }
  | { type: 'RECORDING_STATE'; isRecording: boolean; mode: 'TAG' | 'EVENT'; tabId?: number };

export interface RuntimeResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface MacroRunOptions {
  macroId?: string | null;
  macroName: string;
  content: string;
  maxLoops?: number;
  startLoop?: number;
  settings: PlaybackSettings;
  initialVariables?: Record<string, string>;
}

export interface MacroHostAdapter {
  urlGoto(url: string, timeoutPageSec?: number): Promise<void>;
  tabAction(action: TabAction): Promise<void>;
  refresh(timeoutPageSec?: number): Promise<void>;
  back(timeoutPageSec?: number): Promise<void>;
  execDomCommand(command: DomCommandRequest): Promise<DomCommandResponse>;
  saveAs(request: SaveAsRequest): Promise<void>;
  loadDatasource(name: string): Promise<CsvDatasource | null>;
  clearCookies(): Promise<void>;
  onLog(entry: LogEntry): void;
  onProgress(progress: PlaybackProgress): void;
  onExtract(record: ExtractRecord): void;
}
