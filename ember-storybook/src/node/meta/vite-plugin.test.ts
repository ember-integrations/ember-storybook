import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { fakeWatcher, pluginHook, tempFixture } from '../test-support';

import { registerStoryFile } from '../shared';
import { type ComponentMeta, metaContributor } from './vite-plugin';

import type { Plugin } from 'vite';

const story = (meta: string, imports = '') =>
  `
import { Main as M } from './main.gts';
import { Link as L } from './link.gts';
${imports}
export default ${meta} satisfies Meta;
`.trim();

const fix = tempFixture({
  'main.gts': 'export const Main = <template>Main</template>;',
  'link.gts': 'export const Link = <template>Link</template>;',
  'watch.stories.gts': story('{ component: M, subcomponents: { L } }'),
  'bare.stories.gts': story('{ title: "Bare", subcomponents: { L } }')
});
const file = (name: string) => path.join(fix.base, name);

async function started() {
  const contribute = vi.fn();
  const plugin: Plugin = metaContributor({
    contribute,
    getContributions: () => new Map(),
    storyFilesReady: () => Promise.resolve()
  });
  const watcher = fakeWatcher();

  await pluginHook(plugin.buildStart)();
  pluginHook(plugin.configureServer)({ watcher });

  const components = () => {
    const call = contribute.mock.calls.findLast(([name]) => name === 'component') as [
      string,
      Record<string, ComponentMeta>
    ];

    return call[1];
  };

  return { watcher, components };
}

beforeEach(() => {
  writeFileSync(file('main.gts'), 'export const Main = <template>Main</template>;', 'utf8');
  writeFileSync(file('link.gts'), 'export const Link = <template>Link</template>;', 'utf8');
  writeFileSync(file('watch.stories.gts'), story('{ component: M, subcomponents: { L } }'), 'utf8');
  writeFileSync(file('bare.stories.gts'), story('{ title: "Bare", subcomponents: { L } }'), 'utf8');
});

afterAll(() => fix[Symbol.dispose]());

describe('metaContributor', () => {
  registerStoryFile(file('watch.stories.gts'));
  registerStoryFile(file('bare.stories.gts'));

  test('contributes the meta’s subcomponents, with a component or without', async () => {
    const { components } = await started();

    expect(components()[file('watch.stories.gts')].subcomponents).toEqual({
      L: { file: expect.stringMatching(/link\.gts$/) as string, signatureName: 'Link' }
    });
    expect(components()[file('bare.stories.gts')].subcomponents?.L.signatureName).toBe('Link');
  });

  test('syncs the stories that list a subcomponent file when it changes', async () => {
    const { watcher, components } = await started();

    // `Link` is no longer exported, so the story's `L` is all there is to call it.
    writeFileSync(file('link.gts'), 'export const Other = <template>Other</template>;', 'utf8');
    watcher.emit('change', file('link.gts'));

    expect(components()[file('watch.stories.gts')].subcomponents?.L.signatureName).toBe('L');
  });

  test('syncs the stories whose component file changes', async () => {
    const { watcher, components } = await started();

    expect(components()[file('watch.stories.gts')].signatureName).toBe('Main');

    writeFileSync(file('main.gts'), 'export const Other = <template>Other</template>;', 'utf8');
    watcher.emit('change', file('main.gts'));

    expect(components()[file('watch.stories.gts')].signatureName).toBe('M');
  });

  test('drops what a story no longer documents', async () => {
    const { watcher, components } = await started();

    expect(Object.keys(components())).toContain(file('bare.stories.gts'));

    writeFileSync(file('bare.stories.gts'), story('{ title: "Bare" }'), 'utf8');
    watcher.emit('change', file('bare.stories.gts'));

    expect(Object.keys(components())).not.toContain(file('bare.stories.gts'));
  });

  test('keeps what a story documents until its syntax error is fixed', async () => {
    const { watcher, components } = await started();
    const before = components()[file('watch.stories.gts')];

    writeFileSync(file('watch.stories.gts'), story('{ component: M, : }'), 'utf8');
    watcher.emit('change', file('watch.stories.gts'));

    expect(components()[file('watch.stories.gts')]).toEqual(before);

    writeFileSync(file('watch.stories.gts'), story('{ component: L }'), 'utf8');
    watcher.emit('change', file('watch.stories.gts'));

    expect(components()[file('watch.stories.gts')].signatureName).toBe('Link');
  });

  test('warns once about subcomponents it cannot read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(vi.fn());

    writeFileSync(
      file('watch.stories.gts'),
      story('{ component: M, subcomponents: Parts }', "import * as Parts from './parts.gts';"),
      'utf8'
    );

    const { watcher } = await started();

    watcher.emit('change', file('watch.stories.gts'));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('watch.stories.gts'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('meta.subcomponents'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not an object literal'));

    // Once the story is removed it can warn again, and so can a new plugin instance.
    watcher.emit('unlink', file('watch.stories.gts'));
    watcher.emit('change', file('watch.stories.gts'));

    expect(warn).toHaveBeenCalledTimes(2);

    await started();

    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});
