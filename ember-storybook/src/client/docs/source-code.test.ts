import { describe, expect, test } from 'vitest';

import { resolveTemplateArgs } from './source-code';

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

  test('passes values it cannot print through as arguments', () => {
    expect(
      resolveTemplateArgs('<List @items={{args.items}}>{{args.label}}</List>', { items: ['a'] })
    ).toBe('<List @items={{@items}}>{{@label}}</List>');
  });

  test('keeps unset attributes and arguments as arguments when asked to', () => {
    expect(
      resolveTemplateArgs('<p title={{args.title}}>{{args.body}}</p>', {}, { omitUnset: false })
    ).toBe('<p title={{@title}}>{{@body}}</p>');
  });

  test('leaves out attributes and arguments the story leaves unset', () => {
    expect(
      resolveTemplateArgs(
        '<Input\n  @id={{args.id}}\n  @labelText={{args.labelText}}\n  aria-describedby={{args.describedBy}}\n  placeholder={{args.placeholder}}\n/>',
        // eslint-disable-next-line unicorn/no-null -- Storybook args can hold null
        { labelText: 'Name', id: undefined, describedBy: null }
      )
    ).toBe('<Input\n  @labelText="Name"\n/>');
  });

  test('reads any attribute name as a binding', () => {
    expect(
      resolveTemplateArgs('<Foo data-test.id={{args.id}} xlink:href={{args.href}} />', {
        id: 'a'
      })
    ).toBe('<Foo data-test.id="a" />');
  });
});
