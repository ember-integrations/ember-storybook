import { describe, expect, test } from 'vitest';

import { generateBlockSourceCode, resolveTemplateArgs } from './source-code';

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
