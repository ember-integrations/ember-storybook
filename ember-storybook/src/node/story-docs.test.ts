import { describe, expect, test } from 'vitest';

import { manifestEntriesOf } from './story-docs';

import type { IndexEntry } from 'storybook/internal/types';

const entry = (id: string, importPath: string, tags: string[]) =>
  ({ id, importPath, tags }) as IndexEntry;

describe('manifestEntriesOf', () => {
  test("keeps the file's entries tagged manifest", () => {
    const entries = [
      entry('list--shown', './list.stories.gts', ['dev', 'manifest']),
      entry('list--hidden', './list.stories.gts', ['dev']),
      entry('menu--other', './menu.stories.gts', ['manifest'])
    ];

    expect(manifestEntriesOf(entries, './list.stories.gts').map(({ id }) => id)).toEqual([
      'list--shown'
    ]);
  });
});
