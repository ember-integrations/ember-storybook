// @ts-expect-error ember-source doesn't type its template compiler.
import { _preprocess, precompile } from 'ember-source/ember-template-compiler/index.js';
import { describe, expect, test, vi } from 'vitest';

import { componentSource, generateBlockSourceCode, resolveTemplateArgs } from './source-code';

import type { ComponentSignature } from 'ember-docgen';

interface AttributeValue {
  type: string;
  chars?: string;
  path?: { type: string; value?: unknown };
}

// The value a template's root element passes as `@label`.
function labelOf(template: string): unknown {
  const ast = _preprocess(template) as {
    body: { attributes: { name: string; value: AttributeValue }[] }[];
  };
  const value = ast.body[0]?.attributes.find((attribute) => attribute.name === '@label')?.value;

  if (value?.type === 'TextNode') return value.chars;
  if (value?.path?.type === 'StringLiteral') return value.path.value;

  return undefined;
}

describe('resolveTemplateArgs', () => {
  test('fills text with the plain value', () => {
    expect(
      resolveTemplateArgs('<Button @kind={{args.kind}}>{{args.label}} ({{args.count}})</Button>', {
        kind: 'primary',
        label: 'Save',
        count: 3
      })
    ).toBe('<Button @kind="primary">Save (3)</Button>');
  });

  test('leaves out an attribute or argument bound to an unset arg, and binds unset text', () => {
    expect(
      resolveTemplateArgs(
        '<TextInput\n  @labelText={{args.labelText}}\n  @size={{args.size}}\n  data-test.id={{args.testId}}\n  placeholder={{args.placeholder}} />{{args.hint}}',
        // eslint-disable-next-line unicorn/no-null -- an arg set to null
        { labelText: 'Label', placeholder: null }
      )
    ).toBe('<TextInput\n  @labelText="Label" />{{@hint}}');
  });

  test('binds a value it cannot print, and an unset arg unless told to leave it out', () => {
    expect(
      resolveTemplateArgs('<Button @onClick={{args.onClick}} @size={{args.size}} />', {
        onClick: vi.fn()
      })
    ).toBe('<Button @onClick={{@onClick}} />');
    expect(resolveTemplateArgs('<Button @size={{args.size}} />', {}, { omitUnset: false })).toBe(
      '<Button @size={{@size}} />'
    );
  });

  test('leaves out an unset binding right after a mustache or a quote, keeping attributes apart', () => {
    expect(
      resolveTemplateArgs('<Foo {{on "click" this.go}}@a={{args.a}} @b="1"@c={{args.c}} />', {})
    ).toBe('<Foo {{on "click" this.go}} @b="1" />');
    expect(resolveTemplateArgs('<Foo @a={{args.a}}@b={{args.b}} />', { b: 1 })).toBe(
      '<Foo @b={{1}} />'
    );
  });

  test('binds an unset arg it cannot find the name of', () => {
    expect(resolveTemplateArgs('<Foo ={{args.a}} />', {})).toBe('<Foo ={{@a}} />');
  });

  test('keeps an unset arg in a quoted value, which is text', () => {
    expect(resolveTemplateArgs('<Foo title="{{args.t}}" class="a {{args.c}}" />', {})).toBe(
      '<Foo title="{{@t}}" class="a {{@c}}" />'
    );
  });

  test("reads text that isn't a tag, like a digit after <, as text", () => {
    expect(resolveTemplateArgs('<p>1 <2 and x={{args.x}}</p>', {})).toBe(
      '<p>1 <2 and x={{@x}}</p>'
    );
  });
});

describe('resolveTemplateArgs and =', () => {
  test('reads = as the start of a value only inside a tag', () => {
    expect(
      resolveTemplateArgs('<p>name={{args.name}}, count= {{args.count}}</p>', {
        name: 'Ada',
        count: 3
      })
    ).toBe('<p>name=Ada, count= 3</p>');
    expect(
      resolveTemplateArgs('<Button @label= {{args.label}} @size=\n  {{args.size}} />', {
        label: 'Save changes',
        size: 2
      })
    ).toBe('<Button @label="Save changes" @size={{2}} />');
  });

  test('reads a tag past the > and = in its quoted values and mustaches', () => {
    expect(
      resolveTemplateArgs('<a href="/?q={{args.query}}">{{args.query}}</a>', { query: 'Ada' })
    ).toBe('<a href="/?q=Ada">Ada</a>');
    expect(
      resolveTemplateArgs(
        `<Foo title="1 > 0" {{on "click" (fn this.go "a>b")}} @label={{args.label}} />`,
        { label: 'Save changes' }
      )
    ).toBe(`<Foo title="1 > 0" {{on "click" (fn this.go "a>b")}} @label="Save changes" />`);
  });
});

describe('resolveTemplateArgs as text', () => {
  test('keeps markup, entities and quotes as a string literal', () => {
    expect(
      resolveTemplateArgs('<p title="Hi {{args.name}}">{{args.label}} {{args.plain}}</p>', {
        name: 'Ada "Lovelace"',
        label: '<strong>Save</strong>',
        plain: 'and close'
      })
    ).toBe(
      String.raw`<p title="Hi {{"Ada \"Lovelace\""}}">{{"<strong>Save</strong>"}} and close</p>`
    );
  });
});

// A signature that takes the given args, as strings.
function takingArgs(args: string[]): ComponentSignature {
  return {
    args: Object.fromEntries(
      args.map((name) => [
        name,
        { type: { category: 'string', raw: 'string' }, required: false, description: '' }
      ])
    ),
    blocks: {},
    element: undefined,
    style: { customProperties: {}, parts: {} }
  };
}

describe('componentSource', () => {
  test('passes only the args the component takes', () => {
    expect(componentSource('Button', takingArgs(['label']), { label: 'Save', count: 3 }, {})).toBe(
      '<Button @label="Save" />'
    );
  });

  test('passes every arg without a signature, or with one that lists none', () => {
    expect(componentSource('Button', undefined, { label: 'Save', count: 3 }, {})).toBe(
      '<Button @label="Save" @count={{3}} />'
    );
    expect(componentSource('Button', takingArgs([]), { label: 'Save' }, {})).toBe(
      '<Button @label="Save" />'
    );
  });

  test('leaves out an unset arg', () => {
    expect(
      componentSource(
        'Button',
        takingArgs(['label', 'size']),
        { label: 'Save', size: undefined },
        {
          size: {}
        }
      )
    ).toBe('<Button @label="Save" />');
  });
});

describe('generateBlockSourceCode', () => {
  test('binds the entries of a yielded hash with name and type keys', () => {
    const signature = {
      args: {},
      blocks: {
        default: {
          params: [
            { name: { name: 'name', type: 'string' }, type: { name: 'type', type: 'string' } }
          ]
        }
      },
      element: undefined,
      style: { customProperties: {}, parts: {} }
    } as unknown as ComponentSignature;

    expect(generateBlockSourceCode(signature, {}, '')).toBe(
      '  <:default as |name type|>{{yield name, type}}</:default>'
    );
  });
});

describe('generated source', () => {
  test('quotes an argument with a quote in it as a string literal', () => {
    expect(componentSource('Foo', undefined, { label: 'Say "hi"' }, {})).toBe(
      String.raw`<Foo @label={{"Say \"hi\""}} />`
    );
  });

  test('binds a value no literal can hold', () => {
    expect(
      componentSource('Foo', undefined, { label: 'path&\\' }, { label: { name: 'label' } })
    ).toBe('<Foo @label={{@label}} />');
    expect(resolveTemplateArgs('<Foo @label={{args.v}}>{{args.v}}</Foo>', { v: 'path&\\' })).toBe(
      '<Foo @label={{@v}}>{{@v}}</Foo>'
    );
  });

  test.each([
    ['a double quote', 'Say "hi"'],
    ['an apostrophe', "it's"],
    ['markup and an entity', '<b>this &amp; that</b>'],
    ['a mustache', '{{secret}}'],
    ['a newline', 'one\ntwo'],
    ['a backslash before a quote', String.raw`a\"b & c`],
    ['a trailing backslash', 'C:\\path\\']
  ])('parses with %s in a value, and keeps it', (_name, value) => {
    const templates = [
      componentSource('Foo', undefined, { label: value }, {}),
      resolveTemplateArgs(
        `<Foo title="{{args.v}}" data-x='{{args.v}}' @label={{args.v}}>{{args.v}}</Foo>`,
        { v: value }
      )
    ];

    for (const template of templates) {
      expect(() => precompile(template) as unknown, template).not.toThrow();
      expect(labelOf(template), template).toBe(value);
    }
  });
});
