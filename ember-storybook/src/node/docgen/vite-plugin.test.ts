import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { fakeWatcher, pluginHook, tempFixture } from '../test-support';

import { registerStoryFile } from '../shared';
import { resolveTsconfigBase, runTypeDoc } from './docgen';
import { signaturesContributor } from './vite-plugin';

import type { ComponentSignature } from 'ember-docgen';
import type { Plugin } from 'vite';

vi.mock('./docgen', async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();

  return { ...actual, runTypeDoc: vi.fn() };
});

const story = (subcomponents: string) =>
  `
import { A } from './a.gts';
import { B } from './b.gts';
export default { component: A, title: 'Watch/A'${subcomponents} } satisfies Meta;
`.trim();

const fix = tempFixture({
  'a.gts': 'export const A = <template>A</template>;',
  'b.gts': 'export const B = <template>B</template>;',
  'watch.stories.gts': story('')
});
const storyFile = path.join(fix.base, 'watch.stories.gts');
const file = (name: string) => path.join(fix.base, name);

// What extraction keys its signatures by: relative to the tsconfig's directory.
const base = resolveTsconfigBase() ?? process.cwd();
let element = 'HTMLDivElement';

const signature = (): ComponentSignature => ({
  args: {},
  blocks: {},
  element,
  style: { customProperties: {}, parts: {} }
});

const extracted = (files: string[]) =>
  Object.fromEntries(
    files.map((abs) => [
      path.relative(base, abs),
      { [path.basename(abs, '.gts').toUpperCase()]: signature() }
    ])
  );

async function started() {
  const contribute = vi.fn();
  const plugin: Plugin = signaturesContributor({
    contribute,
    getContributions: () => new Map(),
    storyFilesReady: () => Promise.resolve()
  });
  const watcher = fakeWatcher();

  await pluginHook(plugin.buildStart)();
  pluginHook(plugin.configureServer)({ watcher });

  const contributed = () => {
    const [, signatures] = contribute.mock.lastCall as [string, Record<string, unknown>];

    return Object.keys(signatures).toSorted((a, b) => a.localeCompare(b));
  };

  return { watcher, contribute, contributed };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  element = 'HTMLDivElement';
  writeFileSync(storyFile, story(''), 'utf8');
  vi.mocked(runTypeDoc).mockReset();
  vi.mocked(runTypeDoc).mockImplementation((files) => Promise.resolve(extracted(files)));
});

afterAll(() => fix[Symbol.dispose]());

describe('signaturesContributor', () => {
  registerStoryFile(storyFile);

  test('extracts a file once: saving a story that lists it extracts and contributes nothing', async () => {
    writeFileSync(storyFile, story(', subcomponents: { B }'), 'utf8');

    const { watcher, contribute, contributed } = await started();

    expect(vi.mocked(runTypeDoc).mock.calls).toEqual([[[file('a.gts'), file('b.gts')]]]);

    watcher.emit('change', storyFile);
    await settle();

    expect(runTypeDoc).toHaveBeenCalledTimes(1);
    expect(contribute).toHaveBeenCalledTimes(1);
    expect(contributed()).toEqual(
      ['a.gts', 'b.gts'].map((name) => path.relative(base, file(name)))
    );
  });

  test('extracts a subcomponent a saved story newly lists', async () => {
    const { watcher, contributed } = await started();

    writeFileSync(storyFile, story(', subcomponents: { B }'), 'utf8');
    watcher.emit('change', storyFile);

    await vi.waitFor(() => {
      expect(contributed()).toContain(path.relative(base, file('b.gts')));
    });
    expect(vi.mocked(runTypeDoc).mock.calls.at(-1)).toEqual([[file('b.gts')]]);
  });

  test('extracts again once a story with a syntax error is fixed', async () => {
    const { watcher, contributed } = await started();

    writeFileSync(storyFile, story(', :'), 'utf8');
    watcher.emit('change', storyFile);
    await settle();

    writeFileSync(storyFile, story(', subcomponents: { B }'), 'utf8');
    watcher.emit('change', storyFile);

    await vi.waitFor(() => {
      expect(contributed()).toContain(path.relative(base, file('b.gts')));
    });
  });

  test('merges what it extracted into the state as it is by then', async () => {
    const { watcher, contribute } = await started();
    const pending = Promise.withResolvers<undefined>();

    vi.mocked(runTypeDoc).mockImplementation(async (files) => {
      // The story's new subcomponent takes a while; the component's own file doesn't.
      if (files.includes(file('b.gts'))) await pending.promise;

      return extracted(files);
    });

    writeFileSync(storyFile, story(', subcomponents: { B }'), 'utf8');
    watcher.emit('change', storyFile);

    element = 'HTMLSpanElement';
    watcher.emit('change', file('a.gts'));

    await vi.waitFor(() => {
      expect(contribute).toHaveBeenCalledTimes(2);
    });
    pending.resolve(undefined);
    await vi.waitFor(() => {
      expect(contribute).toHaveBeenCalledTimes(3);
    });

    const [, signatures] = contribute.mock.lastCall as [
      string,
      Record<string, Record<string, ComponentSignature>>
    ];

    expect(signatures[path.relative(base, file('a.gts'))].A.element).toBe('HTMLSpanElement');
    expect(signatures[path.relative(base, file('b.gts'))].B).toBeDefined();
  });

  test('refreshes a subcomponent a story stopped listing, for when one lists it again', async () => {
    writeFileSync(storyFile, story(', subcomponents: { B }'), 'utf8');

    const { watcher, contribute } = await started();

    writeFileSync(storyFile, story(''), 'utf8');
    watcher.emit('change', storyFile);
    await settle();

    element = 'HTMLSpanElement';
    watcher.emit('change', file('b.gts'));
    await settle();

    writeFileSync(storyFile, story(', subcomponents: { B }'), 'utf8');
    watcher.emit('change', storyFile);
    await settle();

    const [, signatures] = contribute.mock.lastCall as [
      string,
      Record<string, Record<string, ComponentSignature>>
    ];

    expect(signatures[path.relative(base, file('b.gts'))].B.element).toBe('HTMLSpanElement');
  });

  test("adds a story's component without extracting it again", async () => {
    const { watcher, contribute } = await started();

    watcher.emit('add', storyFile);
    await settle();

    expect(runTypeDoc).toHaveBeenCalledTimes(1);
    expect(contribute).toHaveBeenCalledTimes(1);
  });
});
