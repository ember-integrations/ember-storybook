import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { tempFixture } from './test-support';

import {
  apiDescription,
  buildComponentsManifest,
  describeComponent,
  storyExamples,
  subcomponentFilesOf
} from './manifest';
import { Default } from './shared';

import type { StoryFile } from './parser';
import type { ComponentSignature } from 'ember-docgen';
import type { IndexEntry } from 'storybook/internal/types';

const signature: ComponentSignature = {
  args: {
    kind: {
      type: { category: 'union', raw: "'primary' | 'secondary'" },
      required: true,
      description: 'The button style'
    },
    disabled: {
      type: { category: 'boolean', raw: 'boolean' },
      required: false,
      description: '',
      defaultValue: 'false'
    }
  },
  blocks: {
    default: {
      params: [
        {
          name: 'Item',
          type: 'Invokable<(named: PrebindArgs<{ list: List }, "list">) => ComponentReturn<{}>>',
          componentRef: { filePath: './item.gts', exportName: 'Item' }
        },
        { name: 'index', type: 'number', description: 'Position in the list' }
      ]
    },
    header: { params: [], description: 'Shown above the list' }
  },
  element: 'HTMLButtonElement',
  style: { customProperties: {}, parts: {} }
};

describe('apiDescription', () => {
  test('describes args, blocks and the splattributes element', () => {
    expect(apiDescription(signature)).toBe(
      [
        '## Arguments',
        '',
        '| Name | Type | Default | Description |',
        '| --- | --- | --- | --- |',
        "| `@kind` (required) | `'primary' \\| 'secondary'` |  | The button style |",
        '| `@disabled` | `boolean` | `false` |  |',
        '',
        '## Blocks',
        '',
        '- default block',
        '  - yields `Item` (component)',
        '  - yields `index` (`number`): Position in the list',
        '- `<:header>`: Shown above the list',
        '',
        '## Element',
        '',
        '`...attributes` are applied to `HTMLButtonElement`.'
      ].join('\n')
    );
  });

  test('lists a yielded hash with name and type keys', () => {
    const params = [
      { name: { name: 'name', type: 'string' }, type: { name: 'type', type: 'number' } }
    ] as unknown as ComponentSignature['blocks'][string]['params'];

    expect(
      apiDescription({
        args: {},
        blocks: { default: { params } },
        element: undefined,
        style: signature.style
      })
    ).toBe(
      [
        '## Blocks',
        '',
        '- default block',
        '  - yields a hash:',
        '    - `name`: `string`',
        '    - `type`: `number`'
      ].join('\n')
    );
  });

  test('omits sections the signature does not declare', () => {
    expect(
      apiDescription({ args: {}, blocks: {}, element: undefined, style: signature.style })
    ).toBe('');
  });
});

function storyFile(fields: Partial<StoryFile>): StoryFile {
  return {
    meta: {},
    component: {},
    subcomponents: {},
    unreadableSubcomponents: [],
    stories: [],
    docs: { args: {}, stories: {} },
    ...fields
  };
}

const imported = (component: StoryFile['component']) =>
  describeComponent(storyFile({ component }), {}, 'Fallback').import;

const entry = (id: string, fields: Partial<IndexEntry> = {}) =>
  ({ id, name: id, type: 'story', subtype: 'story', ...fields }) as IndexEntry;

describe('subcomponentFilesOf', () => {
  test('lists the files the meta’s subcomponents come from, as absolute paths', () => {
    const parsed = storyFile({
      subcomponents: {
        NavLink: { file: './src/nav-link.gts', signatureName: 'NavLink' },
        Select: { signatureName: 'Select' }
      }
    });

    expect(subcomponentFilesOf(parsed)).toEqual([path.resolve('./src/nav-link.gts')]);
    expect(subcomponentFilesOf(undefined)).toEqual([]);
  });
});

describe('describeComponent', () => {
  test('names a default export after its declaration and imports it from its package', () => {
    const parsed = storyFile({
      component: { file: './src/button.gts', signatureName: '__DEFAULT__', name: 'Button' },
      docs: { args: {}, stories: {}, description: 'Buttons start actions.' }
    });

    expect(describeComponent(parsed, { __DEFAULT__: signature }, 'Fallback')).toEqual({
      name: 'Button',
      description: 'Buttons start actions.',
      import: "import Button from 'ember-storybook/button';",
      apiDescription: apiDescription(signature),
      signature
    });
  });

  test('imports the component as the story file does', () => {
    expect(imported({ file: './src/list.gts', signatureName: 'List', importedName: 'List' })).toBe(
      "import { List } from 'ember-storybook/list';"
    );
    expect(
      imported({ file: './src/card.gts', signatureName: 'Card', importedName: 'CardExport' })
    ).toBe("import { CardExport as Card } from 'ember-storybook/card';");
    // A default import whose component file couldn't be read.
    expect(
      imported({ file: './src/button.gts', signatureName: 'Button', importedName: Default })
    ).toBe("import Button from 'ember-storybook/button';");
    expect(
      imported({ file: './src/button.gjs', signatureName: 'Button', importedName: Default })
    ).toBe("import Button from 'ember-storybook/button';");
  });

  test('binds the component to the name the story file gives it', () => {
    const parsed = storyFile({
      meta: { component: 'CardComponent' },
      component: {
        file: './src/card.gts',
        signatureName: 'CardExport',
        importedName: 'CardExport'
      },
      docs: { args: { title: 'Hi' }, stories: {} }
    });
    const component = describeComponent(parsed, {}, 'Fallback');

    expect(component.import).toBe(
      "import { CardExport as CardComponent } from 'ember-storybook/card';"
    );
    expect(storyExamples(parsed, component, [entry('card--plain')])[0]?.snippet).toBe(
      '<CardComponent @title="Hi" />'
    );
  });

  test('falls back to the title for a component the story file does not import', () => {
    expect(describeComponent(undefined, undefined, 'Button')).toEqual({
      name: 'Button',
      description: undefined,
      import: undefined,
      apiDescription: undefined,
      signature: undefined
    });
  });
});

describe('storyExamples', () => {
  test('uses a story’s own template, else invokes the component with its args', () => {
    const parsed = storyFile({
      stories: [
        { id: 'list--custom', inlineTemplate: '<List @label={{args.label}} />' }
      ] as StoryFile['stories'],
      docs: {
        args: { label: 'Fruit' },
        stories: { 'list--plain': { args: {}, argNames: [], description: 'Plain' } }
      }
    });
    const component = { name: 'List', signature: undefined };

    expect(
      storyExamples(parsed, component, [
        entry('list--custom'),
        entry('list--plain'),
        entry('list--plain:test', { subtype: 'test' }),
        entry('list--docs', { type: 'docs' })
      ])
    ).toEqual([
      {
        id: 'list--custom',
        name: 'list--custom',
        description: undefined,
        snippet: '<List @label="Fruit" />'
      },
      {
        id: 'list--plain',
        name: 'list--plain',
        description: 'Plain',
        snippet: '<List @label="Fruit" />'
      }
    ]);
  });
});

describe('storyExamples and args a story sets', () => {
  const template =
    '<List @label={{args.label}} @onSelect={{args.onSelect}} @title={{args.title}} />';
  const examples = (stories: StoryFile['docs']['stories']) =>
    storyExamples(
      storyFile({
        stories: Object.keys(stories)
          .filter((id) => id.endsWith('template'))
          .map((id) => ({ id, inlineTemplate: template })) as StoryFile['stories'],
        docs: { args: { label: 'Fruit' }, argNames: ['label', 'onSelect'], stories }
      }),
      { name: 'List', signature: undefined },
      Object.keys(stories).map((id) => entry(id))
    ).map((example) => example.snippet);

  test('binds an arg set to a value it cannot read, over the meta’s', () => {
    expect(
      examples({
        'list--template': { args: {}, argNames: [] },
        'list--spy-template': { args: {}, argNames: ['label'] },
        'list--plain': { args: {}, argNames: [] },
        'list--spy': { args: {}, argNames: ['label'] }
      })
    ).toEqual([
      '<List @label="Fruit" @onSelect={{@onSelect}} />',
      '<List @label={{@label}} @onSelect={{@onSelect}} />',
      '<List @label="Fruit" @onSelect={{@onSelect}} />',
      '<List @label={{@label}} @onSelect={{@onSelect}} />'
    ]);
  });

  test('drops the meta’s values where a spread hides what the story sets', () => {
    expect(examples({ 'list--spread': { args: { title: 'Mine' } } })).toEqual([
      '<List @label={{@label}} @onSelect={{@onSelect}} @title="Mine" />'
    ]);
  });

  test('leaves out an arg the story unsets, and binds unset ones where a spread hides names', () => {
    expect(
      examples({
        'list--unset-template': { args: { label: undefined }, argNames: ['label'] },
        // eslint-disable-next-line unicorn/no-null -- an arg set to null
        'list--null-template': { args: { label: null }, argNames: ['label'] },
        'list--spread-template': { args: {} }
      })
    ).toEqual([
      '<List @onSelect={{@onSelect}} />',
      '<List @onSelect={{@onSelect}} />',
      '<List @label={{@label}} @onSelect={{@onSelect}} @title={{@title}} />'
    ]);
  });

  test('binds unset args where a spread hides the meta’s names', () => {
    const parsed = storyFile({
      stories: [{ id: 'list--template', inlineTemplate: template }] as StoryFile['stories'],
      docs: { args: {}, stories: { 'list--template': { args: {}, argNames: [] } } }
    });

    expect(
      storyExamples(parsed, { name: 'List', signature: undefined }, [entry('list--template')]).map(
        (example) => example.snippet
      )
    ).toEqual(['<List @label={{@label}} @onSelect={{@onSelect}} @title={{@title}} />']);
  });
});

describe('storyExamples without a template', () => {
  test('shows only the args the component takes', () => {
    const parsed = storyFile({
      stories: [{ id: 'button--plain' }] as StoryFile['stories'],
      docs: {
        args: { kind: 'primary', storyOnly: true },
        argNames: ['kind', 'storyOnly'],
        stories: { 'button--plain': { args: {}, argNames: [] } }
      }
    });

    expect(
      storyExamples(parsed, { name: 'Button', signature }, [entry('button--plain')]).map(
        (example) => example.snippet
      )
    ).toEqual([
      '<Button @kind="primary">\n  <:default as |Item index|>{{yield Item, index}}</:default>\n</Button>'
    ]);
  });
});

describe('storyExamples without a title', () => {
  test('finds the story by its own part of the id, and binds args it cannot print', () => {
    const parsed = storyFile({
      stories: [{ id: 'unknown--logged-in' }] as StoryFile['stories'],
      docs: {
        args: {},
        stories: {
          'unknown--logged-in': { args: { user: { name: 'Jane Doe' } }, description: 'Signed in' }
        }
      }
    });

    expect(
      storyExamples(parsed, { name: 'Header', signature: undefined }, [
        entry('example-header--logged-in')
      ])
    ).toEqual([
      {
        id: 'example-header--logged-in',
        name: 'example-header--logged-in',
        description: 'Signed in',
        snippet: '<Header @user={{@user}} />'
      }
    ]);
  });
});

describe('buildComponentsManifest', () => {
  test('gathers the stories of files that share a title', async () => {
    using fix = tempFixture({
      'one.stories.js': "export default { title: 'List' };\nexport const One = {};\n",
      'two.stories.js': "export default { title: 'List' };\nexport const Two = {};\n"
    });

    const entries = ['one', 'two'].map((name) =>
      entry(`list--${name}`, { title: 'List', importPath: `${fix.base}/${name}.stories.js` })
    );
    const { components } = await buildComponentsManifest(entries);

    expect(Object.keys(components)).toEqual(['list']);
    expect(components.list.stories.map((story) => story.id)).toEqual(['list--one', 'list--two']);
  });
});
