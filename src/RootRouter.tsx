import React, { Suspense, lazy, useCallback, useState } from 'react';
import { isBlogRoutePath } from './blogData';
import BlogRouteApp from './components/BlogRouteApp';

const CHUNK_RELOAD_GUARD_KEY = 'casaarthi_chunk_reload_ts';

function isDynamicImportError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror')
  );
}

function tryGuardedReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    const lastReload = lastReloadRaw ? Number(lastReloadRaw) : 0;
    const now = Date.now();
    if (!Number.isFinite(lastReload) || now - lastReload > 30000) {
      window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    // Ignore storage restriction errors in sandboxed iframes
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (tryGuardedReload()) {
      event.preventDefault();
    }
  });
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const retryDelaysMs = [450, 1100, 2000];
    let lastError: unknown;

    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        const mod = await importer();
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.removeItem(CHUNK_RELOAD_GUARD_KEY);
          } catch {
            // ignore
          }
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err)) {
          throw err;
        }
        if (attempt < retryDelaysMs.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        }
      }
    }

    if (isDynamicImportError(lastError) && tryGuardedReload()) {
      return new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}

const FullWorkspaceApp = lazyWithRetry(() => import('./App'));

interface AppLaunchOptions {
  openSignIn?: boolean;
  mountWorkspace?: boolean;
}

const LayoutStableShellFallback: React.FC = () => (
  <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] flex flex-col">
    <header className="sticky top-0 z-40 border-b border-[var(--border-color)] bg-[var(--bg-header)]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-color)]" />
          <div className="h-5 w-32 rounded bg-[var(--bg-subtle)]" />
        </div>
        <div className="h-8 w-24 rounded-lg bg-[var(--bg-subtle)]" />
      </div>
    </header>
    <main className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 flex-1">
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-6 sm:p-10 min-h-[420px] space-y-4">
        <div className="h-4 w-40 rounded bg-[var(--bg-subtle)]" />
        <div className="h-9 w-2/3 max-w-xl rounded bg-[var(--bg-subtle)]" />
        <div className="h-4 w-full max-w-2xl rounded bg-[var(--bg-subtle)]" />
        <div className="h-4 w-5/6 max-w-xl rounded bg-[var(--bg-subtle)]" />
      </div>
    </main>
  </div>
);

export const RootRouter: React.FC = () => {
  const initialPathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const [useBlogShell, setUseBlogShell] = useState<boolean>(() => isBlogRoutePath(initialPathname));
  const [launchOptions, setLaunchOptions] = useState<AppLaunchOptions>({});

  const handleEnterFullApp = useCallback((targetPath: string, options?: AppLaunchOptions) => {
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setLaunchOptions(options || {});
    setUseBlogShell(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (useBlogShell) {
    return <BlogRouteApp initialPath={initialPathname} onEnterFullApp={handleEnterFullApp} />;
  }

  return (
    <Suspense fallback={<LayoutStableShellFallback />}>
      <FullWorkspaceApp
        initialOpenSignIn={launchOptions.openSignIn}
        initialMountWorkspace={launchOptions.mountWorkspace}
      />
    </Suspense>
  );
};

export default RootRouter;
