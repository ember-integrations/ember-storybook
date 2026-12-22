import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function tempFixture(files: Record<string, string>) {
  const base = mkdtempSync(path.join(tmpdir(), 'ember-storybook-test-'));

  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(base, rel);

    mkdirSync(path.join(abs, '..'), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }

  return {
    base,
    [Symbol.dispose](): void {
      rmSync(base, { recursive: true, force: true });
    }
  };
}

/** A file watcher that emits what a test tells it to, as Vite's `server.watcher` does. */
export function fakeWatcher() {
  const listeners = new Map<string, ((file: string) => void)[]>();

  return {
    on(event: string, listener: (file: string) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    emit(event: string, file: string) {
      for (const listener of listeners.get(event) ?? []) listener(file);
    }
  };
}

/** A Vite plugin hook, whether written as a function or as an object with a handler. */
export function pluginHook(hook: unknown): (...args: unknown[]) => unknown {
  const handler = typeof hook === 'function' ? hook : (hook as { handler: () => void }).handler;

  return handler.bind({}) as (...args: unknown[]) => unknown;
}
