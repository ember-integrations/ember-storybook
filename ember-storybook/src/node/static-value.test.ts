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

export const Anonymous: StoryObj = { args: { name: undefined } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.docs.args).toEqual({ name: 'Ada', count: 2 });
    expect(result.docs.argNames).toEqual(['name', 'count', 'onGreet']);
    expect(result.docs.description).toBe('Says hello.');

    const idOf = (name: string) => result.stories.find((story) => story.name === name)?.id ?? '';

    expect(result.docs.stories[idOf('Loud')]).toEqual({
      // eslint-disable-next-line unicorn/no-null -- the story's own value
      args: { loud: true, tags: ['a', 'b'], size: -1, extra: null },
      argNames: ['loud', 'tags', 'size', 'extra'],
      description: 'Shouts.'
    });
    expect(result.docs.stories[idOf('Plain')]).toEqual({
      args: {},
      argNames: [],
      description: undefined
    });
    expect(result.docs.stories[idOf('With Long Name')]).toEqual({
      args: { name: 'Grace' },
      argNames: ['name'],
      description: undefined
    });
    // A story can unset the meta's arg.
    expect(result.docs.stories[idOf('Anonymous')].args).toStrictEqual({ name: undefined });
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
    const docsOf = (name: string) =>
      result.docs.stories[result.stories.find((story) => story.name === name)?.id ?? ''];

    expect(docsOf('Unknown')).toMatchObject({ args: { loud: true }, argNames: undefined });
    expect(docsOf('Literal')).toMatchObject({
      args: { name: 'Grace' },
      argNames: ['name', 'count']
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
export const Wrapped = Base.extend({ ...shared }) as typeof Base;
export const Cast = Base.extend({}) as typeof Base;
export const Plain = meta.story({}), Second = Base.extend({ args: { name: 'Cy' } });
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
    // Through a chain of extends.
    expect(docs('greetings--same')).toEqual({
      args: { count: 2, name: 'Bob' },
      argNames: ['count', 'onGreet', 'name']
    });
    // A story without docs hides its args' names.
    expect(docs('greetings--from-hidden')).toEqual({ args: { name: 'Zoey' }, argNames: undefined });
    // Set again to a value it can't read, or maybe through a spread.
    expect(docs('greetings--spy')).toEqual({ args: {}, argNames: ['count', 'onGreet'] });
    expect(docs('greetings--shared')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--wrapped')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--cast')).toEqual({ args: { count: 2 }, argNames: ['count', 'onGreet'] });
    // A story after the first in its export.
    expect(docs('greetings--second')).toEqual({
      args: { count: 2, name: 'Cy' },
      argNames: ['count', 'onGreet', 'name']
    });
  });

  test("doesn't name the args a spread story brings in", () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { title: 'Greetings', component: Greeting };
export const Base = { args: { count: 2 } };
export const Copy = { ...Base };
export const Own = { ...Base, args: { name: 'Bob' } };
export const Satisfies = { ...Base } satisfies StoryObj;
export const As = ({ ...Base }) as StoryObj;
export const ArgsFirst = { args: { size: 'lg' }, ...Base };
export const Quoted = { ...Base, 'args': { size: 'lg' } };
export const First = { args: { name: 'Ada' } }, Second = { ...Base };
const Listed = { args: { name: 'Bob' } };
export { Listed };
export const Alias = Base;
export const Typed = { args: { name: 'Ada' } } satisfies StoryObj;
export const Computed = { args: { name: 'Ada' }, ['args']: { name: 'Bob' } };
export const ComputedFirst = { ['args']: { name: 'Bob' }, args: { name: 'Ada' } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const docs = (id: string) => {
      const { args, argNames } = result.docs.stories[id] ?? {};

      return { args, argNames };
    };

    expect(docs('greetings--copy')).toEqual({ args: {}, argNames: undefined });
    // Its own args replace the spread's.
    expect(docs('greetings--own')).toEqual({ args: { name: 'Bob' }, argNames: ['name'] });
    expect(docs('greetings--satisfies')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--as')).toEqual({ args: {}, argNames: undefined });
    // The spread's args replace its own.
    expect(docs('greetings--args-first')).toEqual({ args: {}, argNames: undefined });
    // csf-tools reads only an identifier `args` key.
    expect(docs('greetings--quoted')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--first')).toEqual({ args: { name: 'Ada' }, argNames: ['name'] });
    expect(docs('greetings--second')).toEqual({ args: {}, argNames: undefined });
    // Where it can't see the story's object.
    expect(docs('greetings--listed')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--alias')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--typed')).toEqual({ args: { name: 'Ada' }, argNames: ['name'] });
    // A computed key may set args again.
    expect(docs('greetings--computed')).toEqual({ args: {}, argNames: undefined });
    expect(docs('greetings--computed-first')).toEqual({
      args: { name: 'Ada' },
      argNames: ['name']
    });
  });

  test('reads the args a CSF 2 story sets after bind()', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { title: 'Greetings', component: Greeting };
const Template = (args) => ({ args });
export const Plain = Template.bind(null);
Plain.args = { name: 'Ada' };
export const Bound = Template.bind({ ...Plain });
Bound.args = { count: 2 };
export const Spread = Template.bind({});
Spread.args = { ...Plain.args, count: 2 };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const docs = (id: string) => {
      const { args, argNames } = result.docs.stories[id] ?? {};

      return { args, argNames };
    };

    expect(docs('greetings--plain')).toEqual({ args: { name: 'Ada' }, argNames: ['name'] });
    // `bind()` takes a `this`, not the story's args.
    expect(docs('greetings--bound')).toEqual({ args: { count: 2 }, argNames: ['count'] });
    expect(docs('greetings--spread')).toEqual({ args: { count: 2 }, argNames: undefined });
  });

  test("doesn't name the args of a story another function makes", () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { title: 'Greetings', component: Greeting };
const makeStory = (args) => ({ args });
export const Made = makeStory({ name: 'Ada' });
export const MadeEmpty = makeStory();
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.docs.stories['greetings--made']).toMatchObject({ args: {}, argNames: undefined });
    expect(result.docs.stories['greetings--made-empty']).toMatchObject({
      args: {},
      argNames: undefined
    });
  });

  test("doesn't name the meta's args where a spread may set them", () => {
    using fix = tempFixture({
      'spread.stories.gts': `
import { Greeting } from './greeting.gts';
const base = { args: { name: 'Ada' } };
export default { ...base, title: 'Spread', component: Greeting };
export const Plain = {};
`.trim(),
      'factory.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const base = { args: { name: 'Ada' } };
const meta = preview.meta({ args: { count: 2 }, ...base, component: Greeting, title: 'Factory' });
export const Plain = meta.story({});
`.trim(),
      'own.stories.gts': `
import { Greeting } from './greeting.gts';
const base = { args: { name: 'Ada' } };
export default { ...base, title: 'Own', component: Greeting, args: { count: 2 } } satisfies Meta;
export const Plain = {};
`.trim()
    });

    const docsOf = (file: string) => {
      const { args, argNames } = (parseStoryFile(path.join(fix.base, file)) as StoryFile).docs;

      return { args, argNames };
    };

    expect(docsOf('spread.stories.gts')).toEqual({ args: {}, argNames: undefined });
    expect(docsOf('factory.stories.gts')).toEqual({ args: {}, argNames: undefined });
    expect(docsOf('own.stories.gts')).toEqual({ args: { count: 2 }, argNames: ['count'] });
  });

  test('reads only plain values, under plain keys', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { title: 'Greeting', component: Greeting } satisfies Meta;
export const Values: StoryObj = {
  args: {
    'quoted key': 'q',
    pattern: /x/,
    big: 10n,
    negative: -1n,
    get computed() { return 1; },
    method() {},
    kept: 'k'
  }
};
export const NumericKey: StoryObj = { args: { a: 1, 1: 'x', b: 2 } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const docsOf = (name: string) => {
      const id = result.stories.find((story) => story.name === name)?.id ?? '';
      const { args, argNames } = result.docs.stories[id] ?? {};

      return { args, argNames };
    };

    expect(docsOf('Values')).toEqual({
      args: { 'quoted key': 'q', kept: 'k' },
      argNames: ['quoted key', 'pattern', 'big', 'negative', 'computed', 'method', 'kept']
    });
    // A key that isn't a name may replace any arg before it.
    expect(docsOf('Numeric Key')).toEqual({ args: { b: 2 }, argNames: undefined });
  });
});
