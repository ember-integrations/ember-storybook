import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { tempFixture } from './test-support';

import { parseStoryFile, type StoryFile } from './parser';

describe('parseStoryFile docs', () => {
  test('reads static args and docs descriptions from the meta and stories', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { fn } from 'storybook/test';
import { Greeting } from './greeting.gts';

export default {
  title: 'Greeting',
  component: Greeting,
  args: { name: 'Ada', count: 2, onGreet: fn() },
  parameters: { docs: { description: { component: 'Says hello.' } } }
} satisfies Meta;

export const Loud: StoryObj = {
  args: { loud: true, tags: ['a', \`b\`], size: -1, extra: null },
  parameters: { docs: { description: { story: 'Shouts.' } } }
};

export const Plain: StoryObj = {};

export const WithLongName: StoryObj = { args: { name: 'Grace', count: undefined } };

const shared = { loud: false };

export const Spread: StoryObj = { args: { ...shared, name: 'Grace' } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.docs.args).toEqual({ name: 'Ada', count: 2 });
    expect(result.docs.argNames).toEqual(['name', 'count', 'onGreet']);
    expect(result.docs.description).toBe('Says hello.');

    const idOf = (name: string) => result.stories.find((story) => story.name === name)?.id ?? '';

    expect(result.docs.stories[idOf('Loud')]).toEqual({
      args: { loud: true, tags: ['a', 'b'], size: -1, extra: undefined },
      argNames: ['loud', 'tags', 'size', 'extra'],
      description: 'Shouts.'
    });
    expect(result.docs.stories[idOf('Plain')]).toEqual({
      args: {},
      argNames: [],
      description: undefined
    });
    // Strict, so `count: undefined` is there to override the meta's count.
    expect(result.docs.stories[idOf('With Long Name')]).toStrictEqual({
      args: { name: 'Grace', count: undefined },
      argNames: ['name', 'count'],
      description: undefined
    });
    expect(result.docs.stories[idOf('Spread')]).toEqual({
      args: { name: 'Grace' },
      argNames: undefined,
      description: undefined
    });
  });

  test('gives stories the args they inherit through extend()', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { fn } from 'storybook/test';
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({ component: Greeting, title: 'Greetings', args: { name: 'Ada' } });
const Hidden = meta.story({ args: { count: 3 } });
export const Base = meta.story({ args: { count: 2, onGreet: fn() } });
export const Renamed = Base.extend({ args: { name: 'Bob' } });
export const Same = Renamed.extend({});
export const FromHidden = Hidden.extend({ args: { name: 'Zoey' } });
export const Spy = Base.extend({ args: { count: fn() } });
const shared = { count: 9 };
export const Shared = Base.extend({ args: { ...shared } });
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const docs = (id: string) => {
      const { args, argNames } = result.docs.stories[id] ?? {};

      return { args, argNames };
    };

    expect(docs('greetings--renamed')).toEqual({
      args: { count: 2, name: 'Bob' },
      argNames: ['count', 'onGreet', 'name']
    });
    // through a chain of extends
    expect(docs('greetings--same')).toEqual({
      args: { count: 2, name: 'Bob' },
      argNames: ['count', 'onGreet', 'name']
    });
    // a story without docs hides its args' names
    expect(docs('greetings--from-hidden')).toEqual({ args: { name: 'Zoey' }, argNames: undefined });
    // set again to a value it can't read, or maybe through a spread
    expect(docs('greetings--spy')).toEqual({ args: {}, argNames: ['count', 'onGreet'] });
    expect(docs('greetings--shared')).toEqual({ args: {}, argNames: undefined });
  });

  test("doesn't name the args a spread story brings in", () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { title: 'Greetings', component: Greeting };
export const Base = { args: { count: 2 } };
export const Copy = { ...Base };
export const Own = { ...Base, args: { name: 'Bob' } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.docs.stories['greetings--copy'].argNames).toBeUndefined();
    // its own args replace the spread's
    expect(result.docs.stories['greetings--own'].argNames).toEqual(['name']);
  });
});
