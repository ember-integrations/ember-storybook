import { prepareMeta, prepareStory } from 'storybook/preview-api';
import { describe, expect, test, vi } from 'vitest';

import { argTypesEnhancers, parameters } from './annotations';

import type {
  NormalizedComponentAnnotations,
  NormalizedProjectAnnotations,
  NormalizedStoryAnnotations
} from 'storybook/internal/types';

vi.mock('virtual:ember-storybook', () => ({ default: {}, docgenServer: false }));

const NavLink = {};

// What Controls and ArgTypes read: each subcomponent is a tab, and its args come
// from `parameters.docs.extractArgTypes`, which Ember sets none of and so throws.
function prepare(enhancers: typeof argTypesEnhancers, fields = {}) {
  const component = {
    id: 'list',
    title: 'List',
    subcomponents: { NavLink },
    ...fields
  } as NormalizedComponentAnnotations;
  const project = {
    argTypesEnhancers: enhancers,
    render: () => ({})
  } as unknown as NormalizedProjectAnnotations;
  const story = { id: 'list--demo', name: 'Demo' } as NormalizedStoryAnnotations;

  return {
    meta: prepareMeta(component, project, {}),
    story: prepareStory(story, component, project)
  };
}

describe('argTypesEnhancers', () => {
  test('Storybook keeps the meta’s subcomponents, for its blocks to read', () => {
    const { meta, story } = prepare([]);

    expect(Object.keys(meta.subcomponents ?? {})).toEqual(['NavLink']);
    expect(Object.keys(story.subcomponents ?? {})).toEqual(['NavLink']);
  });

  test('leave the prepared meta and its stories none, so no block has a tab or args to extract', () => {
    const { meta, story } = prepare(argTypesEnhancers);

    expect(meta.subcomponents).toEqual({});
    expect(story.subcomponents).toEqual({});
  });

  test('warn once when they cannot empty them, as for a frozen object (a built `import * as`)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(vi.fn());

    const { meta } = prepare(argTypesEnhancers, { subcomponents: Object.freeze({ NavLink }) });

    prepare(argTypesEnhancers, { subcomponents: Object.freeze({ NavLink }) });

    expect(Object.keys(meta.subcomponents ?? {})).toEqual(['NavLink']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('NavLink'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('object literal'));
    warn.mockRestore();
  });

  test('leave the argTypes as they were', () => {
    const { meta } = prepare(argTypesEnhancers, { argTypes: { name: { control: 'text' } } });

    expect(meta.argTypes).toMatchObject({ name: { control: 'text' } });
  });

  test('give the blocks an extractor so a surviving frozen subcomponent renders empty, not crashing', () => {
    // What Controls and ArgTypes do per tab: throw without `extractArgTypes`, else use its
    // result as rows. With a frozen map the tab survives the in-place delete, so Ember's
    // no-op extractor keeps it empty instead of throwing "Args unsupported" (a built
    // `import * as`, which Storybook freezes, is the case that reaches here).
    const extractArgTypes = (parameters as { docs: Record<string, unknown> }).docs
      .extractArgTypes as (component: unknown) => unknown;

    const rows = extractArgTypes(Object.freeze({ NavLink }));

    expect(rows).toBeUndefined();
    expect(() => extractArgTypes(NavLink)).not.toThrow();
  });
});
