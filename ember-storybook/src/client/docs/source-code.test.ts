// @ts-expect-error ember-source doesn't type its template compiler.
import { precompile } from 'ember-source/ember-template-compiler/index.js';
import { describe, expect, test } from 'vitest';

import { componentSource, generateBlockSourceCode, resolveTemplateArgs } from './source-code';

import type { ComponentSignature } from 'ember-docgen';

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

  test('leaves values it does not know as arguments', () => {
    expect(resolveTemplateArgs('<p title={{args.title}}>{{args.body}}</p>', {})).toBe(
      '<p title={{@title}}>{{@body}}</p>'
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

  test.each([
    ['a double quote', 'Say "hi"'],
    ['an apostrophe', "it's"],
    ['markup and an entity', '<b>this &amp; that</b>'],
    ['a mustache', '{{secret}}'],
    ['a newline', 'one\ntwo']
  ])('parses with %s in a value', (_name, value) => {
    const templates = [
      componentSource('Foo', undefined, { label: value }, {}),
      resolveTemplateArgs(
        `<Foo title="{{args.v}}" data-x='{{args.v}}' @label={{args.v}}>{{args.v}}</Foo>`,
        { v: value }
      )
    ];

    for (const template of templates) {
      expect(() => precompile(template) as unknown, template).not.toThrow();
    }
  });
});
