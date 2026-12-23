import path from 'node:path';

import { describe, expect, test, vi } from 'vitest';

import { tempFixture } from '../test-support';

import { parseEmberSignatures } from '../../client/docs/docgen-payload';
import { normalizeFilePath, PROJECT_ROOT } from '../shared';
import { batched, signaturesFor } from './docgen';
import { docgenPayload, emberStoryFileOf } from './provider';

import type { BlockParam, ComponentSignature, ComponentSignatureMap } from 'ember-docgen';
import type { IndexEntry } from 'storybook/internal/types';

function signature(yields: Record<string, string> = {}): ComponentSignature {
  const hash: Record<string, BlockParam> = {};

  for (const [name, filePath] of Object.entries(yields)) {
    hash[name] = { name, type: 'unknown', componentRef: { filePath, exportName: name } };
  }

  return {
    args: {},
    blocks: { default: { description: '', params: [hash] } },
    element: undefined,
    style: { customProperties: {}, parts: {} }
  };
}

const file = (relative: string) => path.resolve(PROJECT_ROOT, relative);

const entry = (fields: Partial<IndexEntry>) =>
  ({ id: 'button--docs', title: 'Button', name: 'Docs', tags: [], ...fields }) as IndexEntry;

describe('batched', () => {
  test('extracts the files asked for in one turn of the event loop together', async () => {
    const extract = vi.fn((): ComponentSignatureMap => ({}));
    const signaturesOf = batched(extract);

    await Promise.all([signaturesOf(file('a.gts')), signaturesOf(file('b.gts'))]);
    await signaturesOf(file('c.gts'));

    expect(extract.mock.calls).toEqual([[[file('a.gts'), file('b.gts')]], [[file('c.gts')]]]);
  });

  test('rejects every waiting caller when extraction throws', async () => {
    const signaturesOf = batched(() => {
      throw new Error('No program');
    });

    const [a, b] = [file('a.gts'), file('b.gts')];
    const waiting = Promise.all([signaturesOf(a), signaturesOf(b)]);

    await expect(waiting).rejects.toThrow('No program');
  });
});

describe('signaturesFor', () => {
  test('collects the files its blocks yield components from, once each', () => {
    const extracted = new Map<string, Record<string, ComponentSignature>>([
      [file('list.gts'), { List: signature({ Item: './item.gts', Other: './list.gts' }) }],
      [file('item.gts'), { Item: signature({ Missing: './missing.gts' }) }],
      [file('unrelated.gts'), { Unrelated: signature() }]
    ]);

    const collected = signaturesFor([file('list.gts')], extracted);

    expect(Object.keys(collected)).toEqual(['./list.gts', './item.gts']);
  });

  test('collects the files of the meta’s subcomponents too, with what they yield', () => {
    const extracted = new Map<string, Record<string, ComponentSignature>>([
      [file('list.gts'), { List: signature() }],
      [file('link.gts'), { NavLink: signature({ Icon: './icon.gts' }) }],
      [file('icon.gts'), { Icon: signature() }]
    ]);

    const collected = signaturesFor([file('list.gts'), file('link.gts')], extracted);

    expect(Object.keys(collected)).toEqual(['./list.gts', './link.gts', './icon.gts']);
  });
});

// Extraction keys its signatures relative to the tsconfig's directory.
const extractEach = (files: string[]): ComponentSignatureMap =>
  Object.fromEntries(
    files.map((entryPoint) => [
      path.relative(PROJECT_ROOT, entryPoint),
      { List: signature(), NavLink: signature() }
    ])
  );

describe('docgenPayload', () => {
  test('carries the signatures of the component and of the subcomponents its story lists', async () => {
    using fix = tempFixture({
      'list.gts': 'export const List = <template>List</template>;',
      'link.gts': 'export const NavLink = <template>Link</template>;',
      'list.stories.gts': `
import { List } from './list.gts';
import { NavLink } from './link.gts';
export default { component: List, title: 'List', subcomponents: { NavLink } } satisfies Meta;
`.trim()
    });

    const at = (name: string) => path.join(fix.base, name);
    const extract = vi.fn(extractEach);
    const payload = await docgenPayload(
      batched(extract),
      entry({ id: 'list--docs', title: 'List', importPath: at('list.stories.gts') }),
      at('list.stories.gts')
    );

    // One program for the component and its subcomponent.
    expect(extract.mock.calls).toEqual([[[at('list.gts'), at('link.gts')]]]);
    expect(Object.keys(parseEmberSignatures(payload))).toEqual([
      normalizeFilePath(at('list.gts')),
      normalizeFilePath(at('link.gts'))
    ]);
    expect(Object.keys(payload.subcomponents ?? {})).toEqual(['NavLink']);
    expect(payload.subcomponents?.NavLink.path).toBe(normalizeFilePath(at('link.gts')));
    // Storybook's args table would add a tab for it.
    expect(payload.subcomponents?.NavLink).not.toHaveProperty('argTypes');
  });

  test('carries the subcomponents of a component that has no file', async () => {
    using fix = tempFixture({
      'link.gts': 'export const NavLink = <template>Link</template>;',
      'list.stories.gts': `
import { List } from 'some-addon';
import { NavLink } from './link.gts';
export default { component: List, title: 'List', subcomponents: { NavLink } } satisfies Meta;
`.trim()
    });

    const story = path.join(fix.base, 'list.stories.gts');
    const payload = await docgenPayload(
      batched(extractEach),
      entry({ id: 'list--docs', title: 'List', importPath: story }),
      story
    );

    expect(Object.keys(parseEmberSignatures(payload))).toEqual([
      normalizeFilePath(path.join(fix.base, 'link.gts'))
    ]);
  });
});

describe('emberStoryFileOf', () => {
  test('takes an autodocs entry’s own story file', () => {
    expect(
      emberStoryFileOf(
        entry({ type: 'docs', importPath: './button.stories.gts', storiesImports: [] })
      )
    ).toBe('./button.stories.gts');
  });

  test('takes the story file an MDX page is attached to', () => {
    expect(
      emberStoryFileOf(
        entry({
          type: 'docs',
          importPath: './button.mdx',
          storiesImports: ['./button.stories.gts'],
          tags: ['attached-mdx']
        })
      )
    ).toBe('./button.stories.gts');
  });

  test('leaves other story files to other providers', () => {
    expect(emberStoryFileOf(entry({ type: 'story', importPath: './button.stories.tsx' }))).toBe(
      undefined
    );
    expect(
      emberStoryFileOf(entry({ type: 'docs', importPath: './intro.mdx', storiesImports: [] }))
    ).toBe(undefined);
  });
});

describe('parseEmberSignatures', () => {
  test('reads the signatures a payload carries as JSON', () => {
    const signatures = { './list.gts': { List: signature() } };
    const payload = { id: 'list', name: 'List', path: './list.stories.gts', jsDocTags: {} };

    expect(
      parseEmberSignatures({ ...payload, emberSignatures: JSON.stringify(signatures) })
    ).toEqual(signatures);
    expect(parseEmberSignatures(payload)).toEqual({});
    expect(parseEmberSignatures(undefined)).toEqual({});
  });
});
