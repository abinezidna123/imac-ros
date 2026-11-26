import { Play } from 'lucide-react';

// Tahap 2C stub — full side panel workspace UI will replace this component.

export function App() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="flex items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white">
          <Play className="h-4 w-4" />
        </span>
        <div>
          <h1 className="text-sm font-semibold leading-tight">iMacRos</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chrome MV3 Extension Foundation
          </p>
        </div>
      </header>
    </main>
  );
}

export default App;
