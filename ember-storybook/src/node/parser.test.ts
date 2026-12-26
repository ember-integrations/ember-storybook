import path from 'node:path';

import { sanitize } from 'storybook/internal/csf';
import { describe, expect, test } from 'vitest';

import { tempFixture } from './test-support';

import { type ComponentMap, parseComponentFile, parseStoryFile, type StoryFile } from './parser';
import { Default } from './shared';

function findStory(
  stories: { id: string; name?: string; localName?: string; inlineTemplate?: string }[],
  name: string
) {
  return stories.find(
    (s) => s.localName === name || s.name === name || s.id.endsWith(`--${sanitize(name)}`)
  );
}

describe('parseStoryFile', () => {
  test('resolves component name from deferred meta variable', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
const meta = { component: Greeting } satisfies Meta;
export default meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.meta.component).toBe('Greeting');
    expect(result.component.signatureName).toBe('Greeting');
  });

  test('resolves component from inline default export', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { component: Greeting, title: 'Test' } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.meta.component).toBe('Greeting');
    expect(result.component.signatureName).toBe('Greeting');
  });

  test('strips TS type assertions from the default export', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Button } from './button.gts';
export default { component: Button, title: 'Test' } satisfies Meta;
export const Primary: StoryObj = {
  render: (args) => <template><Button /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.meta.component).toBe('Button');
  });

  test('resolves component name from an actual component file', () => {
    using fix = tempFixture({
      'greeting.gts': `export const Greeting = <template><div>Hello</div></template>;`,
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { component: Greeting } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.component.file).toMatch(/greeting\.gts$/);
    expect(result.meta.component).toBe('Greeting');
    expect(result.component.signatureName).toBe('Greeting');
  });

  test('resolves component name from an export-specifier component file', () => {
    using fix = tempFixture({
      'greeting.gts': `const G = <template><div>Hello</div></template>;\nexport { G as Greeting };`,
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { component: Greeting } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.component.file).toMatch(/greeting\.gts$/);
    expect(result.meta.component).toBe('Greeting');
    expect(result.component.signatureName).toBe('Greeting');
  });

  test('resolves component name from a default export in component file', () => {
    using fix = tempFixture({
      // 'greeting.gts': `import Component from '@glimmer/component';\nexport default class Greeting extends Component<Signature> {}`,
      'test.stories.gts': `
import Greeting from './greeting.gts';
export default { component: Greeting } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    // expect(result.component.file).toMatch(/greeting\.gts$/);
    expect(result.meta.component).toBe('Greeting');
    expect(result.component.signatureName).toBe('Greeting');
  });

  test('does not resolve an aliased import into a component file path', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import Outer from '#app/templates/outer.gts';
export default { component: Outer } satisfies Meta;
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    // `#app/*` can only be resolved through the project's import map. Joining it
    // onto the story's directory would hand TypeDoc a path that does not exist,
    // which aborts signature extraction for *every* story in the batch.
    expect(result.component.file).toBeUndefined();
    expect(result.component.signatureName).toBe('Outer');
    expect(result.meta.component).toBe('Outer');
  });

  test('resolves component name from a default export in component file with multiple components', () => {
    using fix = tempFixture({
      'greeting.gts': `import Component from '@glimmer/component';
const Logo = <template>logo</template>;
export default class Greeting extends Component<Signature> {}
`,
      'test.stories.gts': `
import Greeting from './greeting.gts';
export default { component: Greeting } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.component.file).toMatch(/greeting\.gts$/);
    expect(result.meta.component).toBe('Greeting');
    expect(result.component.signatureName).toBe(Default);
  });

  test('resolves all three names when component uses separate var + specifier export', () => {
    using fix = tempFixture({
      'card.gts': `const Card = <template><div>Hello</div></template>;\nexport { Card as CardExport };`,
      'test.stories.gts': `
import { CardExport as CardComponent } from './card.gts';
export default { component: CardComponent } satisfies Meta;
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.component.file).toMatch(/card\.gts$/);
    expect(result.meta.component).toBe('CardComponent');
    expect(result.component.signatureName).toBe('CardExport');
  });

  test('resolves all three names when component uses export var + specifier re-export', () => {
    using fix = tempFixture({
      'card.gts': `export const Card = <template><div>Hello</div></template>;\nexport { Card as CardExport };`,
      'test.stories.gts': `
import { CardExport as CardComponent } from './card.gts';
export default { component: CardComponent } satisfies Meta;
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.component.file).toMatch(/card\.gts$/);
    expect(result.meta.component).toBe('CardComponent');
    expect(result.component.signatureName).toBe('CardExport');
  });

  test('extracts inline template for a story with render()', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { component: Greeting } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;
    const story = findStory(result.stories, 'LTR');

    expect(story?.inlineTemplate).toBe('<Greeting @name={{args.name}} />');
  });

  test('extracts inline template for a story with a multi-word export name', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { component: Greeting, title: 'Greetings' } satisfies Meta;
export const WithLongName: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    // Storybook splits the export name into words for the id: `with-long-name`
    const story = result.stories.find((s) => s.id === 'greetings--with-long-name');

    expect(story?.inlineTemplate).toBe('<Greeting @name={{args.name}} />');
  });

  test("shows what a story renders, not its decorators' templates", () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { RenderStory } from 'ember-storybook';
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({
  component: Greeting,
  render: (args) => <template><Greeting /></template>
});
export const Own = meta.story({
  decorators: [(Story) => <template><div><RenderStory @story={{Story}} /></div></template>],
  render: (args) => <template><Greeting @name={{args.name}} /></template>
});
export const Inherited = meta.story({
  decorators: [(Story) => <template><div><RenderStory @story={{Story}} /></div></template>]
});
export const Extended = Own.extend({
  decorators: [(Story) => <template><div><RenderStory @story={{Story}} /></div></template>]
});
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(findStory(result.stories, 'Own')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
    expect(findStory(result.stories, 'Inherited')?.inlineTemplate).toBe('<Greeting />');
    expect(findStory(result.stories, 'Extended')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
  });

  test('handles stories without inline template', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default { component: Greeting } satisfies Meta;
export const LTR: StoryObj = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
export const Plain: StoryObj = {
  render: (args) => args
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    const story = findStory(result.stories, 'LTR');

    expect(story?.inlineTemplate).toBe('<Greeting @name={{args.name}} />');

    const plain = findStory(result.stories, 'Plain');

    expect(plain?.inlineTemplate).toBeUndefined();
  });

  test("gives stories without a render the default export's render template", () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Greeting } from './greeting.gts';
export default {
  component: Greeting,
  title: 'Greetings',
  render: (args) => <template><Greeting @name={{args.name}} /></template>
} satisfies Meta;
export const Default: StoryObj = {};
export const WithLongName: StoryObj = { args: { name: 'Zoey' } };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.stories.find((s) => s.id === 'greetings--default')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
    expect(result.stories.find((s) => s.id === 'greetings--with-long-name')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
  });

  test('handles multiple inline templates', () => {
    using fix = tempFixture({
      'test.stories.gts': `
export default { component: X } satisfies Meta;
export const A: StoryObj = {
  render: (args) => <template><X @a={{args.a}} /></template>
};
export const B: StoryObj = {
  render: (args) => <template><Y>{{args.b}}</template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;
    const a = findStory(result.stories, 'A');

    expect(a?.inlineTemplate).toBe('<X @a={{args.a}} />');

    const b = findStory(result.stories, 'B');

    expect(b?.inlineTemplate).toBe('<Y>{{args.b}}');
  });

  test('gives each story in one export its own template', () => {
    using fix = tempFixture({
      'test.stories.gts': `
export default { component: X } satisfies Meta;
export const A: StoryObj = {
    render: (args) => <template><X @a={{args.a}} /></template>
  },
  B: StoryObj = {
    render: (args) => <template><Y>{{args.b}}</template>
  };
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(findStory(result.stories, 'A')?.inlineTemplate).toBe('<X @a={{args.a}} />');
    expect(findStory(result.stories, 'B')?.inlineTemplate).toBe('<Y>{{args.b}}');
  });

  test('skips non-template call expressions', () => {
    using fix = tempFixture({
      'test.stories.gts': `
export default { component: X } satisfies Meta;
export const Story: StoryObj = {
  render: (args) => <template><X /></template>
};
console.log(template_xxx(\`ignored\`));
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;
    const story = findStory(result.stories, 'Story');

    expect(story?.inlineTemplate).toBe('<X />');
  });

  test('parses pure-JS .gjs files without type annotations', () => {
    using fix = tempFixture({
      'test.stories.gjs': `
import { Greeting } from './greeting.gts';
export default { component: Greeting };
export const LTR = {
  render: (args) => <template><Greeting @name={{args.name}} /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gjs');
    const result = parseStoryFile(storyPath) as StoryFile;
    const story = findStory(result.stories, 'LTR');

    expect(story?.inlineTemplate).toBe('<Greeting @name={{args.name}} />');
  });

  test('falls back to import identifier when component file is missing', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import { Missing } from './does-not-exist.gts';
export default { component: Missing } satisfies Meta;
export const Story: StoryObj = {
  render: (args) => <template><Missing /></template>
};
`.trim()
    });

    const storyPath = path.join(fix.base, 'test.stories.gts');
    const result = parseStoryFile(storyPath) as StoryFile;

    expect(result.meta.component).toBe('Missing');
    expect(result.component.signatureName).toBe('Missing');
  });
});

describe('parseStoryFile — CSF Next factory syntax', () => {
  test('resolves the component from preview.meta()', () => {
    using fix = tempFixture({
      'greeting.gts': `export const Greeting = <template><div>Hello</div></template>;`,
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({ component: Greeting, title: 'Greetings' });
export const LTR = meta.story({
  render: (args) => <template><Greeting @name={{args.name}} /></template>
});
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.meta.component).toBe('Greeting');
    expect(result.meta.title).toBe('Greetings');
    expect(result.component.file).toMatch(/greeting\.gts$/);
    expect(result.component.signatureName).toBe('Greeting');
  });

  test('extracts inline template from meta.story()', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({ component: Greeting, title: 'Greetings' });
export const LTR = meta.story({
  render: (args) => <template><Greeting @name={{args.name}} /></template>
});
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const story = findStory(result.stories, 'LTR');

    expect(story?.id).toBe('greetings--ltr');
    expect(story?.inlineTemplate).toBe('<Greeting @name={{args.name}} />');
  });

  test('matches a renamed story by its sanitized export id, not display name', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({ component: Greeting, title: 'Greetings' });
export const RTL = meta.story({
  name: 'Right To Left',
  render: (args) => <template><Greeting @name={{args.name}} dir="rtl" /></template>
});
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const story = findStory(result.stories, 'RTL');

    expect(story?.name).toBe('Right To Left');
    expect(story?.id).toBe('greetings--rtl');
    expect(story?.inlineTemplate).toBe('<Greeting @name={{args.name}} dir="rtl" />');
  });

  test('gives .extend() child stories the template of the story they extend', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({ component: Greeting, title: 'Greetings' });
export const LTR = meta.story({
  render: (args) => <template><Greeting @name={{args.name}} /></template>
});
export const RTL = LTR.extend({
  args: { dir: 'rtl' }
});
export const Shouting = RTL.extend({
  args: { name: 'WORLD' }
});
export const Own = LTR.extend({
  render: (args) => <template><Greeting @name={{args.name}} dir="ltr" /></template>
});
export const Cast = LTR.extend({}) as typeof LTR;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(result.stories.map((s) => s.id)).toEqual([
      'greetings--ltr',
      'greetings--rtl',
      'greetings--shouting',
      'greetings--own',
      'greetings--cast'
    ]);
    expect(findStory(result.stories, 'Cast')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
    expect(findStory(result.stories, 'RTL')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
    // through a chain of extends
    expect(findStory(result.stories, 'Shouting')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
    expect(findStory(result.stories, 'Own')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} dir="ltr" />'
    );
  });

  test("gives stories without a render the meta's render template", () => {
    using fix = tempFixture({
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({
  component: Greeting,
  title: 'Greetings',
  decorators: [(Story) => <template><div class="frame"><Story /></div></template>],
  render: (args) => {
    const greeting = 'Hello';
    return <template><Greeting @name={{args.name}} @greeting={{greeting}} /></template>;
  }
});
export const Default = meta.story();
export const WithName = meta.story({ args: { name: 'Zoey' } });
export const Own = meta.story({
  render: (args) => <template><Greeting @name={{args.name}} /></template>
});
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    // the render's template, not the decorator's
    const metaTemplate = '<Greeting @name={{args.name}} @greeting={{greeting}} />';

    expect(findStory(result.stories, 'Default')?.inlineTemplate).toBe(metaTemplate);
    expect(result.stories.find((s) => s.id === 'greetings--with-name')?.inlineTemplate).toBe(
      metaTemplate
    );
    expect(findStory(result.stories, 'Own')?.inlineTemplate).toBe(
      '<Greeting @name={{args.name}} />'
    );
  });

  test('follows a render that refers to a helper in the same file', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
function renderGreeting(args) {
  return <template><Greeting @name={{args.name}} /></template>;
}
const renderWithDir = (dir) => (args) =>
  <template><Greeting @name={{args.name}} @dir={{dir}} /></template>;
const Base = meta.story({
  render: (args) => <template><Greeting @name={{args.name}} @base={{true}} /></template>
});
const meta = preview.meta({ component: Greeting, title: 'Greetings', render: renderGreeting });
export const Default = meta.story();
export const Named = meta.story({ render: renderGreeting });
export const RightToLeft = meta.story({ render: renderWithDir('rtl') });
export const FromBase = Base.extend({ args: { name: 'Zoey' } });
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;
    const template = (id: string) => result.stories.find((s) => s.id === id)?.inlineTemplate;

    // the meta's render is a helper too
    expect(template('greetings--default')).toBe('<Greeting @name={{args.name}} />');
    expect(template('greetings--named')).toBe('<Greeting @name={{args.name}} />');
    expect(template('greetings--right-to-left')).toBe(
      '<Greeting @name={{args.name}} @dir={{dir}} />'
    );
    // extends a story that isn't exported
    expect(template('greetings--from-base')).toBe(
      '<Greeting @name={{args.name}} @base={{true}} />'
    );
  });

  test('leaves stories without a template when neither they nor the meta render one', () => {
    using fix = tempFixture({
      'test.stories.gts': `
import preview from '../.storybook/preview';
import { Greeting } from './greeting.gts';
const meta = preview.meta({ component: Greeting, title: 'Greetings' });
export const Default = meta.story({ args: { name: 'Zoey' } });
export const Extended = Default.extend({ args: { name: 'Tomster' } });
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'test.stories.gts')) as StoryFile;

    expect(findStory(result.stories, 'Default')?.inlineTemplate).toBeUndefined();
    expect(findStory(result.stories, 'Extended')?.inlineTemplate).toBeUndefined();
  });
});

describe('parseStoryFile — meta.subcomponents', () => {
  test('resolves each subcomponent like the component, under the name the meta gives it', () => {
    using fix = tempFixture({
      'list.gts': `export const List = <template>List</template>;`,
      'link.gts': `export const NavLink = <template>Link</template>;`,
      'item.gts': `export default class Item {}`,
      'card.gts': `const Card = <template>Card</template>;\nexport { Card as CardExport };`,
      'list.stories.gts': `
import { List } from './list.gts';
import { NavLink } from './link.gts';
import Item from './item.gts';
import { CardExport as Aliased } from './card.gts';
export default {
  component: List,
  subcomponents: { NavLink, 'List item': Item, Card: Aliased }
} satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

    expect(Object.keys(result.subcomponents)).toEqual(['NavLink', 'List item', 'Card']);
    expect(result.subcomponents.NavLink).toMatchObject({
      file: expect.stringMatching(/link\.gts$/) as string,
      signatureName: 'NavLink'
    });
    expect(result.subcomponents['List item']).toMatchObject({
      file: expect.stringMatching(/item\.gts$/) as string,
      signatureName: Default,
      name: 'Item'
    });
    expect(result.subcomponents.Card).toMatchObject({
      file: expect.stringMatching(/card\.gts$/) as string,
      signatureName: 'CardExport'
    });
  });

  test('reads them from preview.meta() and a deferred meta variable', () => {
    using fix = tempFixture({
      'link.gts': `export const NavLink = <template>Link</template>;`,
      'next.stories.gts': `
import preview from '../.storybook/preview';
import { NavLink } from './link.gts';
const meta = preview.meta({ component: NavLink, subcomponents: { NavLink } });
`.trim(),
      'meta.stories.gts': `
import { NavLink } from './link.gts';
const meta = { component: NavLink, subcomponents: { Link: NavLink } } satisfies Meta;
export default meta;
`.trim()
    });

    const next = parseStoryFile(path.join(fix.base, 'next.stories.gts')) as StoryFile;
    const deferred = parseStoryFile(path.join(fix.base, 'meta.stories.gts')) as StoryFile;

    expect(next.subcomponents.NavLink.signatureName).toBe('NavLink');
    expect(deferred.subcomponents.Link.signatureName).toBe('NavLink');
  });

  test('reads the object through `as` and `satisfies`', () => {
    using fix = tempFixture({
      'link.gts': `export const NavLink = <template>Link</template>;`,
      'list.stories.gts': `
import { NavLink } from './link.gts';
export default {
  component: NavLink,
  subcomponents: ({ Link: NavLink as typeof NavLink }) as const satisfies Record<string, unknown>
} satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

    expect(result.subcomponents.Link.signatureName).toBe('NavLink');
    expect(result.unreadableSubcomponents).toEqual([]);
  });

  test('keeps what it cannot resolve by name, a member without a file, and reports what it cannot read', () => {
    using fix = tempFixture({
      'list.gts': `export const List = <template>List</template>;`,
      'list.stories.gts': `
import { List } from './list.gts';
import { Select } from 'some-addon';
const local = <template>Local</template>;
export default {
  component: List,
  subcomponents: { ...others, call: make(), render() {}, Select, local, Item: List.Item }
} satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

    expect(result.subcomponents).toEqual({
      Select: { signatureName: 'Select' },
      local: { signatureName: 'local' },
      Item: {}
    });
    expect(result.unreadableSubcomponents).toEqual([
      'a spread',
      '`call` (not a component name)',
      '`render` (not a component name)'
    ]);
  });

  test.each([
    ['{ Link: List, ...others, Item: List }', 'a spread and the names before it'],
    ['{ Link: List, [key]: List, Item: List }', 'a computed key and the names before it'],
    ['{ Link: List, Link: make(), Item: List }', '`Link` (not a component name)']
  ])('leaves out what may have replaced a name: %s', (subcomponents, unreadable) => {
    using fix = tempFixture({
      'list.gts': `export const List = <template>List</template>;`,
      'list.stories.gts': `
import { List } from './list.gts';
export default { component: List, subcomponents: ${subcomponents} } satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

    expect(Object.keys(result.subcomponents)).toEqual(['Item']);
    expect(result.subcomponents.Item.signatureName).toBe('List');
    expect(result.unreadableSubcomponents).toEqual([unreadable]);
  });

  test.each([
    [
      '{ component: List, subcomponents: { Item: List }, ...extra }',
      ['a spread or key after it in the meta, which may replace it'],
      []
    ],
    [
      '{ component: List, subcomponents: { Item: List }, [key]: {} }',
      ['a spread or key after it in the meta, which may replace it'],
      []
    ],
    [
      "{ component: List, subcomponents: { Item: List }, 'subcomponents': {} }",
      ['a spread or key after it in the meta, which may replace it'],
      []
    ],
    ['{ ...extra, component: List, subcomponents: { Item: List } }', [], ['Item']]
  ])(
    'leaves out what the meta may replace after `subcomponents`: %s',
    (meta, unreadable, names) => {
      using fix = tempFixture({
        'list.gts': `export const List = <template>List</template>;`,
        'list.stories.gts': `
import { List } from './list.gts';
const extra = {};
const key = 'subcomponents';
export default ${meta} satisfies Meta;
`.trim(),
        'factory.stories.gts': `
import preview from '../.storybook/preview';
import { List } from './list.gts';
const extra = {};
const key = 'subcomponents';
const meta = preview.meta(${meta});
export const Plain = meta.story({});
`.trim()
      });

      for (const file of ['list.stories.gts', 'factory.stories.gts']) {
        const result = parseStoryFile(path.join(fix.base, file)) as StoryFile;

        expect(Object.keys(result.subcomponents)).toEqual(names);
        expect(result.unreadableSubcomponents).toEqual(unreadable);
      }
    }
  );

  test('reports a subcomponents value that is not an object literal', () => {
    using fix = tempFixture({
      'list.gts': `export const List = <template>List</template>;`,
      'list.stories.gts': `
import { List } from './list.gts';
import * as Parts from './parts.gts';
export default { component: List, subcomponents: Parts } satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

    expect(result.subcomponents).toEqual({});
    expect(result.unreadableSubcomponents).toEqual(['not an object literal']);
  });

  test.each(['undefined', 'null', '(undefined as undefined)'])(
    'has none, and nothing to report, for `subcomponents: %s`',
    (value) => {
      using fix = tempFixture({
        'list.gts': `export const List = <template>List</template>;`,
        'list.stories.gts': `
import { List } from './list.gts';
export default { component: List, subcomponents: ${value} } satisfies Meta;
`.trim()
      });

      const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

      expect(result.subcomponents).toEqual({});
      expect(result.unreadableSubcomponents).toEqual([]);
    }
  );

  test('has none without meta.subcomponents', () => {
    using fix = tempFixture({
      'list.gts': `export const List = <template>List</template>;`,
      'list.stories.gts': `
import { List } from './list.gts';
export default { component: List } satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'list.stories.gts')) as StoryFile;

    expect(result.subcomponents).toEqual({});
    expect(result.unreadableSubcomponents).toEqual([]);
  });
});

describe('parseComponentFile', () => {
  test('returns all declarations: exported, default, and internal', () => {
    using fix = tempFixture({
      'multi.gts': `import Component from '@glimmer/component';
const Logo = <template>logo</template>;
export const Header = <template><Logo /></template>;
export default class Page extends Component<Signature> {}
`
    });

    const compPath = path.join(fix.base, 'multi.gts');
    const meta = parseComponentFile(compPath) as ComponentMap;

    expect(meta.Header).toBe('Header');
    expect(meta[Default]).toBe('Page');
    expect(meta.Logo).toBeUndefined();
    expect(Object.keys(meta)).toHaveLength(2);
  });

  test('records directly exported class components', () => {
    using fix = tempFixture({
      'list.gts': `import Component from '@glimmer/component';
export class Option extends Component<OptionSignature> {}
export class List extends Component<ListSignature> {}
`
    });

    const compPath = path.join(fix.base, 'list.gts');
    const meta = parseComponentFile(compPath) as ComponentMap;

    expect(meta.Option).toBe('Option');
    expect(meta.List).toBe('List');
  });

  test('handles specifier re-export: internal name ≠ export name', () => {
    const fixture = tempFixture({
      'card.gts': `const Card = <template><div>Hello</div></template>;\nexport { Card as CardExport };`
    });

    const compPath = path.join(fixture.base, 'card.gts');
    const meta = parseComponentFile(compPath) as ComponentMap;

    expect(meta.CardExport).toBe('Card');
    expect(Object.keys(meta)).toHaveLength(1);
    fixture[Symbol.dispose]();
  });

  test('returns undefined for file with no declarations', () => {
    const fixture = tempFixture({
      'empty.gts': `import { something } from 'somewhere';\n`
    });

    const compPath = path.join(fixture.base, 'empty.gts');
    const meta = parseComponentFile(compPath);

    expect(meta).toBeUndefined();
    fixture[Symbol.dispose]();
  });
});

describe('unified key behavior', () => {
  test('default import yields Default signatureName matching ComponentSignatureMap key', () => {
    using fix = tempFixture({
      'comp.gts': `import Component from '@glimmer/component';
export default class MyComp extends Component<Signature> {}
`,
      'comp.stories.gts': `
import MyComp from './comp.gts';
export default { component: MyComp } satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'comp.stories.gts')) as StoryFile;

    expect(result.component.signatureName).toBe(Default);
    expect(result.component.name).toBe('MyComp');
  });

  test('specifier re-export import yields export name matching ComponentSignatureMap key', () => {
    using fix = tempFixture({
      'comp.gts': `const Internal = <template>Hello</template>;
export { Internal as PublicName };
`,
      'comp.stories.gts': `
import { PublicName } from './comp.gts';
export default { component: PublicName } satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'comp.stories.gts')) as StoryFile;

    expect(result.component.signatureName).toBe('PublicName');
  });

  test('re-export with alias import yields export name matching ComponentSignatureMap key', () => {
    using fix = tempFixture({
      'comp.gts': `const Card = <template>Hello</template>;
export { Card as CardExport };
`,
      'comp.stories.gts': `
import { CardExport as CardComponent } from './comp.gts';
export default { component: CardComponent } satisfies Meta;
`.trim()
    });

    const result = parseStoryFile(path.join(fix.base, 'comp.stories.gts')) as StoryFile;

    expect(result.component.signatureName).toBe('CardExport');
  });
});
