import { useOf } from '@storybook/addon-docs/blocks';
import { isValidElement, type ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { SubcomponentsArea } from './blocks/subcomponents';
import Page, { addSignature } from './page';

import type { EmberMeta } from '../../node/types';
import type { ComponentSignature } from 'ember-docgen';

// The page's own state and effects need a renderer; its output is what these tests read.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useReducer: () => [0, vi.fn()],
  useEffect: vi.fn()
}));
// Storybook's docs blocks need a DOM to load; the page only places them.
vi.mock('@storybook/addon-docs/blocks', async () => {
  const { createContext } = await import('react');

  return {
    Controls: 'controls',
    Description: 'description',
    DocsContext: createContext(undefined),
    Heading: 'h2',
    Markdown: 'span',
    Primary: 'primary',
    PureArgsTable: 'table',
    Stories: 'stories',
    Subheading: 'h3',
    Subtitle: 'subtitle',
    Title: 'title',
    useOf: vi.fn()
  };
});

const virtualData = vi.hoisted((): Record<string, unknown> => ({}));

vi.mock('virtual:ember-storybook', () => ({ default: virtualData, docgenServer: false }));

const NO_BLOCKS: ComponentSignature = {
  args: {},
  blocks: {},
  element: 'HTMLDivElement',
  style: { customProperties: {}, parts: {} }
};

const data: EmberMeta = {
  './nav-link.gts': {
    meta: {},
    signatures: { NavLink: { ...NO_BLOCKS, element: 'HTMLAnchorElement' } }
  }
};

function subcomponentNames(children: ReactNode[]): string[] | undefined {
  const area = children.find(
    (child) => isValidElement(child) && child.type === SubcomponentsArea
  ) as undefined | { props: { components: { name: string }[] } };

  return area?.props.components.map((component) => component.name);
}

describe('addSignature', () => {
  test('shows the meta’s subcomponents for a component without blocks', () => {
    const children = addSignature(NO_BLOCKS, data, undefined, {
      NavLink: { file: './nav-link.gts', signatureName: 'NavLink' }
    });

    expect(subcomponentNames(children)).toEqual(['NavLink']);
  });

  test('has no Subcomponents section without any', () => {
    expect(subcomponentNames(addSignature(NO_BLOCKS, data))).toBeUndefined();
  });
});

describe('Page', () => {
  const storyFile = './list.stories.gts';

  function pageChildren(): ReactNode[] {
    vi.mocked(useOf).mockReturnValue({
      preparedMeta: { id: 'list', parameters: { fileName: storyFile } }
    } as unknown as ReturnType<typeof useOf>);

    return (Page() as unknown as { props: { children: ReactNode[] } }).props.children;
  }

  afterEach(() => {
    for (const key of Object.keys(virtualData)) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete virtualData[key];
    }
  });

  test('shows the meta’s subcomponents when its component has no signature', () => {
    Object.assign(virtualData, data, {
      [storyFile]: {
        meta: {},
        component: {
          signatureName: 'Local',
          subcomponents: { NavLink: { file: './nav-link.gts', signatureName: 'NavLink' } }
        }
      }
    });

    expect(subcomponentNames(pageChildren())).toEqual(['NavLink']);
  });

  test('has no Subcomponents section for a component without a signature or a list', () => {
    Object.assign(virtualData, data, {
      [storyFile]: { meta: {}, component: { signatureName: 'Local' } }
    });

    expect(subcomponentNames(pageChildren())).toBeUndefined();
  });
});
