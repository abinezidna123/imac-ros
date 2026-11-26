import type {
  CsvDatasource,
  MacroFolder,
  MacroItem,
  PlaybackSettings,
} from './types';

export const STORAGE_KEYS = {
  FOLDERS: 'imacros_v1_folders',
  MACROS: 'imacros_v1_macros',
  DATASOURCES: 'imacros_v1_datasources',
  EXTRACTS: 'imacros_v1_extracts',
  SETTINGS: 'imacros_v1_settings',
  SEEDED: 'imacros_v1_seeded',
} as const;

export const DEFAULT_SETTINGS: PlaybackSettings = {
  replaySpeed: 'MEDIUM',
  timeoutStepSec: 6,
  timeoutPageSec: 60,
  errorIgnore: false,
  highlightElement: true,
  theme: 'system',
  recordingMode: 'TAG',
};

const SEED_TIMESTAMP = 1700000000000;

export const DEFAULT_FOLDERS: MacroFolder[] = [
  {
    id: 'folder-demos',
    name: 'Demos',
    parentId: null,
    createdAt: SEED_TIMESTAMP,
  },
  {
    id: 'folder-my-macros',
    name: 'My Macros',
    parentId: null,
    createdAt: SEED_TIMESTAMP + 1,
  },
];

export const DEFAULT_MACROS: MacroItem[] = [
  {
    id: 'macro-fill-form-demo',
    name: 'FillFormDemo.iim',
    folderId: 'folder-demos',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    content: [
      'VERSION BUILD=1011 RECORDER=CR',
      "' FillFormDemo — fills a test form with typed text, radio selection, and comments",
      'TAB T=1',
      'URL GOTO=https://httpbin.org/forms/post',
      'TAG POS=1 TYPE=INPUT:TEXT FORM=ACTION:* ATTR=NAME:custname CONTENT=Ada<SP>Lovelace',
      'TAG POS=1 TYPE=INPUT:TEL FORM=ACTION:* ATTR=NAME:custtel CONTENT=555-0199',
      'TAG POS=1 TYPE=INPUT:EMAIL FORM=ACTION:* ATTR=NAME:custemail CONTENT=ada@analyticalengine.org',
      'TAG POS=1 TYPE=INPUT:RADIO FORM=ACTION:* ATTR=VALUE:medium CONTENT=YES',
      'TAG POS=1 TYPE=TEXTAREA FORM=ACTION:* ATTR=NAME:comments CONTENT=Automated<SP>via<SP>iMacRos<SP>on<SP>macOS',
      'WAIT SECONDS=1',
    ].join('\n'),
  },
  {
    id: 'macro-extract-demo',
    name: 'ExtractDemo.iim',
    folderId: 'folder-demos',
    createdAt: SEED_TIMESTAMP + 1,
    updatedAt: SEED_TIMESTAMP + 1,
    content: [
      'VERSION BUILD=1011 RECORDER=CR',
      "' ExtractDemo — scrapes page heading and paragraph, then exports to CSV",
      'TAB T=1',
      'URL GOTO=https://example.com',
      'TAG POS=1 TYPE=H1 ATTR=* EXTRACT=TXT',
      'TAG POS=1 TYPE=P ATTR=* EXTRACT=TXT',
      'SAVEAS TYPE=EXTRACT FOLDER=* FILE=extract_{{!NOW:yyyymmdd_hhnnss}}.csv',
    ].join('\n'),
  },
  {
    id: 'macro-loop-csv-demo',
    name: 'LoopCsvDemo.iim',
    folderId: 'folder-demos',
    createdAt: SEED_TIMESTAMP + 2,
    updatedAt: SEED_TIMESTAMP + 2,
    content: [
      'VERSION BUILD=1011 RECORDER=CR',
      "' LoopCsvDemo — set Play Loop max to 4 to iterate over contacts.csv rows",
      'SET !DATASOURCE contacts.csv',
      'SET !DATASOURCE_LINE {{!LOOP}}',
      'TAB T=1',
      'URL GOTO=https://httpbin.org/forms/post',
      'TAG POS=1 TYPE=INPUT:TEXT FORM=ACTION:* ATTR=NAME:custname CONTENT={{!COL1}}',
      'TAG POS=1 TYPE=INPUT:EMAIL FORM=ACTION:* ATTR=NAME:custemail CONTENT={{!COL2}}',
      'TAG POS=1 TYPE=TEXTAREA FORM=ACTION:* ATTR=NAME:comments CONTENT={{!COL3}}<SP>-<SP>{{!COL4}}',
      'WAIT SECONDS=0.5',
    ].join('\n'),
  },
];

const CONTACTS_HEADERS = ['name', 'email', 'role', 'city'];
const CONTACTS_ROWS: string[][] = [
  ['Ada Lovelace', 'ada@analytical.io', 'Mathematician', 'London'],
  ['Grace Hopper', 'grace@compiler.org', 'Rear Admiral', 'New York'],
  ['Alan Turing', 'alan@bletchley.ac.uk', 'Computer Scientist', 'Manchester'],
  ['Margaret Hamilton', 'margaret@apollo.dev', 'Systems Engineer', 'Cambridge'],
];

const CONTACTS_RAW_CSV = [
  CONTACTS_HEADERS.join(','),
  ...CONTACTS_ROWS.map((row) => row.join(',')),
].join('\n');

export const DEFAULT_DATASOURCES: CsvDatasource[] = [
  {
    id: 'ds-contacts',
    name: 'contacts.csv',
    rawCsv: CONTACTS_RAW_CSV,
    headers: CONTACTS_HEADERS,
    rows: CONTACTS_ROWS,
    delimiter: ',',
    updatedAt: SEED_TIMESTAMP,
  },
];
