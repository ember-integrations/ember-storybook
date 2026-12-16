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

export const WithLongName: StoryObj = { args: { name: 'Grace' } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.docs.args).toEqual({ name: 'Ada', count: 2 });
    expect(result.docs.description).toBe('Says hello.');

    const idOf = (name: string) => result.stories.find((story) => story.name === name)?.id ?? '';

    expect(result.docs.stories[idOf('Loud')]).toEqual({
      // eslint-disable-next-line unicorn/no-null -- the story's own value
      args: { loud: true, tags: ['a', 'b'], size: -1, extra: null },
      description: 'Shouts.'
    });
    expect(result.docs.stories[idOf('Plain')]).toEqual({ args: {}, description: undefined });
    expect(result.docs.stories[idOf('With Long Name')]).toEqual({
      args: { name: 'Grace' },
      description: undefined
    });
  });

  test('leaves out what a spread may have replaced', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { fn } from 'storybook/test';
import { Greeting } from './greeting.gts';

const overrides = { name: 'Grace' };

export default { title: 'Greeting', component: Greeting } satisfies Meta;

export const Unknown: StoryObj = { args: { name: 'Ada', ...overrides, loud: true } };

export const Literal: StoryObj = {
  args: { name: 'Ada', count: 1, ...{ name: 'Grace', count: fn() } }
};
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const argsOf = (name: string) =>
      result.docs.stories[result.stories.find((story) => story.name === name)?.id ?? ''].args;

    expect(argsOf('Unknown')).toEqual({ loud: true });
    expect(argsOf('Literal')).toEqual({ name: 'Grace' });
  });
});
