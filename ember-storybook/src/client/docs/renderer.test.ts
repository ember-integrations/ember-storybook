import { renderElement } from '@storybook/react-dom-shim';
import { beforeEach, expect, test, vi } from 'vitest';

import { DocsRenderer } from './renderer';

import type { ReactElement } from 'react';
import type { DocsContextProps } from 'storybook/internal/types';

vi.mock('@storybook/react-dom-shim', () => ({
  renderElement: vi.fn(() => Promise.resolve()),
  unmountElement: vi.fn()
}));
// Storybook's docs blocks need a DOM to load.
vi.mock('@storybook/addon-docs/blocks', () => ({
  AnchorMdx: 'a',
  CodeOrSourceMdx: 'code',
  Docs: 'docs',
  HeadersMdx: {}
}));

const element = {} as HTMLElement;
const renderer = new DocsRenderer();

/** The key React tells the rendered page apart by. */
async function keyOf(context: DocsContextProps) {
  await renderer.render(context, {}, element);

  const [page] = vi.mocked(renderElement).mock.lastCall ?? [];

  return (page as ReactElement).key;
}

beforeEach(() => {
  vi.mocked(renderElement).mockClear();
});

test('a page keeps its key when it renders again, so its canvases stay', async () => {
  const context = {} as DocsContextProps;
  const key = await keyOf(context);

  expect(key).not.toBeNull();
  expect(await keyOf(context)).toBe(key);
});

test('another page gets a key of its own, so nothing of the last one stays', async () => {
  expect(await keyOf({} as DocsContextProps)).not.toBe(await keyOf({} as DocsContextProps));
});
