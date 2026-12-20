import { Default } from 'ember-docgen';
import { describe, expect, test } from 'vitest';

import { applyModifiers, collectSubcomponents, componentDisplayName } from './signature';

import type { EmberMeta } from '../../node/types';
import type { BlockParam, ComponentSignature } from 'ember-docgen';

const OPTION_FULL: ComponentSignature = {
  args: {
    value: { type: { category: 'other', raw: 'V' }, required: true, description: '' },
    isSelected: {
      type: { category: 'function', raw: '(option: V) => boolean' },
      required: true,
      description: ''
    },
    registerItem: {
      type: { category: 'function', raw: '(item: V) => void' },
      required: true,
      description: ''
    },
    unregisterItem: {
      type: { category: 'function', raw: '(item: V) => void' },
      required: true,
      description: ''
    }
  },
  blocks: { default: { params: [], description: '' } },
  element: 'HTMLOptionElement',
  style: { customProperties: {}, parts: {} }
};

describe('applyModifiers', () => {
  test('returns signature unchanged when no modifiers', () => {
    const result = applyModifiers(OPTION_FULL, undefined);

    expect(result.args).toEqual(OPTION_FULL.args);
  });

  test('WithBoundArgs removes specified keys from args', () => {
    const result = applyModifiers(OPTION_FULL, [
      { name: 'WithBoundArgs', typeArgs: ['isSelected', 'registerItem', 'unregisterItem'] }
    ]);

    expect(Object.keys(result.args)).toEqual(['value']);
    expect(result.args.value).toEqual(OPTION_FULL.args.value);
  });

  test('Omit removes specified keys from args', () => {
    const result = applyModifiers(OPTION_FULL, [
      { name: 'Omit', typeArgs: ['registerItem', 'unregisterItem'] }
    ]);

    expect(Object.keys(result.args)).toEqual(['value', 'isSelected']);
  });

  test('Pick keeps only specified keys from args', () => {
    const result = applyModifiers(OPTION_FULL, [
      { name: 'Pick', typeArgs: ['value', 'isSelected'] }
    ]);

    expect(Object.keys(result.args)).toEqual(['value', 'isSelected']);
  });

  test('multiple modifiers chain correctly: WithBoundArgs + extra Omit', () => {
    const sig: ComponentSignature = {
      args: {
        a: { type: { category: 'string', raw: 'string' }, required: true, description: '' },
        b: { type: { category: 'string', raw: 'string' }, required: true, description: '' },
        c: { type: { category: 'string', raw: 'string' }, required: true, description: '' }
      },
      blocks: {},
      element: undefined,
      style: { customProperties: {}, parts: {} }
    };

    const result = applyModifiers(sig, [
      { name: 'WithBoundArgs', typeArgs: ['a'] },
      { name: 'Omit', typeArgs: ['b'] }
    ]);

    expect(Object.keys(result.args)).toEqual(['c']);
  });

  test('Pick takes precedence over Omit/WithBoundArgs', () => {
    const sig: ComponentSignature = {
      args: {
        a: { type: { category: 'string', raw: 'string' }, required: true, description: '' },
        b: { type: { category: 'string', raw: 'string' }, required: true, description: '' },
        c: { type: { category: 'string', raw: 'string' }, required: true, description: '' }
      },
      blocks: {},
      element: undefined,
      style: { customProperties: {}, parts: {} }
    };

    const result = applyModifiers(sig, [
      { name: 'Pick', typeArgs: ['a'] },
      { name: 'Omit', typeArgs: ['a'] }
    ]);

    // Pick captures 'a', Omit is ignored when Pick is present
    expect(Object.keys(result.args)).toEqual(['a']);
  });
});

describe('collectSubcomponents', () => {
  test('WithBoundArgs modifier filters args on the subcomponent', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Option',
            type: 'Invokable',
            componentRef: {
              filePath: './app/components/list.gts',
              exportName: 'Option',
              modifiers: [
                {
                  name: 'WithBoundArgs',
                  typeArgs: ['isSelected', 'registerItem', 'unregisterItem']
                }
              ]
            }
          }
        ]
      }
    };

    const data: EmberMeta = {
      './app/components/list.gts': {
        meta: {},
        signatures: { Option: OPTION_FULL }
      }
    };

    const result = collectSubcomponents(blocks, data);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Option');

    const signature = result[0].signature;

    expect(signature).toBeDefined();
    expect(Object.keys(signature?.args ?? {})).toEqual(['value']);
    expect(signature?.element).toBe('HTMLOptionElement');
    expect(signature?.blocks.default).toBeDefined();
  });

  test('deduplicates params with same name', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Option',
            type: 'Invokable',
            componentRef: {
              filePath: './app/components/list.gts',
              exportName: 'Option',
              modifiers: [{ name: 'WithBoundArgs', typeArgs: ['isSelected'] }]
            }
          },
          {
            name: 'Option',
            type: 'Invokable',
            componentRef: {
              filePath: './app/components/list.gts',
              exportName: 'Option',
              modifiers: [{ name: 'WithBoundArgs', typeArgs: ['isSelected'] }]
            }
          }
        ]
      }
    };

    const data: EmberMeta = {
      './app/components/list.gts': {
        meta: {},
        signatures: { Option: OPTION_FULL }
      }
    };

    const result = collectSubcomponents(blocks, data);

    expect(result).toHaveLength(1);
  });

  test('external importPath subcomponent returns import info', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Button',
            type: 'Invokable',
            componentRef: {
              filePath: './node_modules/@ui-lib/button.d.ts',
              exportName: 'Button',
              importPath: '@ui-lib'
            }
          }
        ]
      }
    };

    const result = collectSubcomponents(blocks, {});

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Button');
    expect(result[0].importPath).toBe('@ui-lib');
    expect(result[0].signature).toBeUndefined();
  });

  test('names subcomponent by its own declaration name when the yield-hash key differs', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Items',
            type: 'Invokable',
            componentRef: {
              filePath: './app/components/list.gts',
              exportName: 'Option'
            }
          }
        ]
      }
    };

    const data: EmberMeta = {
      './app/components/list.gts': {
        meta: { Option: 'Option' },
        signatures: { Option: OPTION_FULL }
      }
    };

    const result = collectSubcomponents(blocks, data);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Option');
  });

  test('resolves the Default sentinel to the class name via the component map', () => {
    const ref = { filePath: './app/components/card.gts', exportName: Default };

    const data: EmberMeta = {
      './app/components/card.gts': {
        meta: { [Default]: 'Card' },
        signatures: {}
      }
    };

    expect(componentDisplayName(ref, data)).toBe('Card');
  });

  test('resolves export aliases to the internal declaration name', () => {
    const ref = { filePath: './app/components/card.gts', exportName: 'CardExport' };

    const data: EmberMeta = {
      './app/components/card.gts': {
        meta: { CardExport: 'Card' },
        signatures: {}
      }
    };

    expect(componentDisplayName(ref, data)).toBe('Card');
  });

  test('falls back to the export name for transitive files without a declaration map', () => {
    const ref = { filePath: './app/components/nav-link.gts', exportName: 'NavLink' };

    // Transitive subcomponents contribute only `signatures`, no `meta`
    const data = {
      './app/components/nav-link.gts': {
        signatures: { NavLink: OPTION_FULL }
      }
    } as unknown as EmberMeta;

    expect(componentDisplayName(ref, data)).toBe('NavLink');
  });

  test('names a default export in a transitive file by its declared name', () => {
    const ref = { filePath: './app/components/menu-item.gts', exportName: Default };

    // The docgen records the declaration name a default export has
    const data = {
      './app/components/menu-item.gts': {
        signatures: { [Default]: { ...OPTION_FULL, name: 'MenuItem' } }
      }
    } as unknown as EmberMeta;

    expect(componentDisplayName(ref, data)).toBe('MenuItem');
  });

  test('lists template-only subcomponents without a signature by name only', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Section',
            type: 'Invokable',
            componentRef: { filePath: './app/components/section.gts', exportName: Default }
          }
        ]
      }
    };

    const result = collectSubcomponents(blocks, {});

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Section');
    expect(result[0].signature).toBeUndefined();
  });

  // https://github.com/ember-integrations/ember-storybook/issues/46
  test('names local (non-exported) subcomponents by the yield-key name', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Button',
            type: 'Invokable<(named: ...) => ComponentReturn<...>>',
            componentRef: {
              filePath: './app/components/radio-button-group.gts',
              exportName: 'RadioButton',
              local: true,
              modifiers: [
                {
                  name: 'WithBoundArgs',
                  typeArgs: ['isSelected', 'registerItem', 'unregisterItem']
                }
              ]
            }
          }
        ]
      }
    };

    const data: EmberMeta = {
      './app/components/radio-button-group.gts': {
        meta: {},
        signatures: { RadioButton: OPTION_FULL }
      }
    };

    const result = collectSubcomponents(blocks, data);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Button');

    const signature = result[0].signature;

    expect(signature).toBeDefined();
    expect(Object.keys(signature?.args ?? {})).toEqual(['value']);
  });

  // https://github.com/ember-integrations/ember-storybook/issues/55
  test('unfolds nested named-type block params into their subcomponents', () => {
    const blocks: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'param0',
            type: 'FormBuilder',
            description: '',
            nested: [
              {
                name: 'Checkbox',
                type: 'WithBoundArgs<typeof CheckboxField, "Field">',
                componentRef: {
                  filePath: './app/components/form.gts',
                  exportName: 'CheckboxField',
                  modifiers: [{ name: 'WithBoundArgs', typeArgs: ['Field'] }]
                }
              },
              { name: 'invalid', type: 'boolean', description: '' }
            ]
          }
        ]
      }
    };

    const data: EmberMeta = {
      './app/components/form.gts': {
        meta: {},
        signatures: { CheckboxField: OPTION_FULL }
      }
    };

    const result = collectSubcomponents(blocks, data);

    // Only the nested component member (CheckboxField) surfaces; `invalid` is skipped.
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('CheckboxField');
    expect(result[0].signature).toBeDefined();
  });

  describe('with the meta’s subcomponents', () => {
    const yielded: Record<string, { params: BlockParam[] }> = {
      default: {
        params: [
          {
            name: 'Option',
            type: 'Invokable',
            componentRef: { filePath: './app/components/list.gts', exportName: 'Option' }
          }
        ]
      }
    };

    const data: EmberMeta = {
      './app/components/list.gts': { meta: {}, signatures: { Option: OPTION_FULL } },
      './app/components/nav-link.gts': {
        meta: {},
        signatures: { NavLink: { ...OPTION_FULL, element: 'HTMLAnchorElement' } }
      },
      './app/components/other.gts': {
        meta: {},
        signatures: { Option: { ...OPTION_FULL, element: 'HTMLSpanElement' } }
      }
    };

    test('adds them after the yielded ones, each with its signature', () => {
      const result = collectSubcomponents(yielded, data, {
        NavLink: { file: './app/components/nav-link.gts', signatureName: 'NavLink' }
      });

      expect(result.map((s) => s.name)).toEqual(['Option', 'NavLink']);
      expect(result[1].signature?.element).toBe('HTMLAnchorElement');
    });

    test('lists them for a component that yields nothing', () => {
      const result = collectSubcomponents({}, data, {
        NavLink: { file: './app/components/nav-link.gts', signatureName: 'NavLink' }
      });

      expect(result.map((s) => s.name)).toEqual(['NavLink']);
    });

    test('shows a component both yielded and listed once, under its yielded name', () => {
      const result = collectSubcomponents(yielded, data, {
        'List option': { file: './app/components/list.gts', signatureName: 'Option' },
        Option: { file: './app/components/other.gts', signatureName: 'Option' },
        Link: { file: './app/components/nav-link.gts', signatureName: 'NavLink' },
        'Same link': { file: './app/components/nav-link.gts', signatureName: 'NavLink' }
      });

      expect(result.map((s) => s.name)).toEqual(['Option', 'Link']);
      // The listed `Option` from another file is dropped: the yielded one wins.
      expect(result[0].signature?.element).toBe('HTMLOptionElement');
    });

    test('shows a default export both yielded and listed once', () => {
      const blocks: Record<string, { params: BlockParam[] }> = {
        default: {
          params: [
            {
              name: 'Item',
              type: 'Invokable',
              componentRef: { filePath: './app/components/item.gts', exportName: Default }
            }
          ]
        }
      };
      const result = collectSubcomponents(
        blocks,
        {
          './app/components/item.gts': {
            meta: { [Default]: 'ListItem' },
            signatures: { [Default]: OPTION_FULL }
          }
        },
        { 'The item': { file: './app/components/item.gts', signatureName: Default } }
      );

      expect(result.map((s) => s.name)).toEqual(['ListItem']);
    });

    test('still lists a listed component when the yielded one has nothing to show', () => {
      const blocks: Record<string, { params: BlockParam[] }> = {
        default: {
          params: [
            {
              name: 'Gone',
              type: 'Invokable',
              componentRef: { filePath: './app/components/nav-link.gts', exportName: 'Gone' }
            }
          ]
        }
      };
      // The file is known, but it has no `Gone` to show for the yielded one.
      const result = collectSubcomponents(blocks, data, {
        Gone: { file: './app/components/nav-link.gts', signatureName: 'Gone' },
        'Same gone': { file: './app/components/nav-link.gts', signatureName: 'Gone' }
      });

      expect(result).toEqual([{ name: 'Gone', signature: undefined }]);
    });

    test('keeps one it has no signature for, by name', () => {
      const result = collectSubcomponents({}, data, {
        Select: { signatureName: 'Select' },
        Other: { signatureName: 'Other' },
        Missing: { file: './app/components/missing.gts', signatureName: 'Missing' }
      });

      expect(result).toEqual([
        { name: 'Select', signature: undefined },
        { name: 'Other', signature: undefined },
        { name: 'Missing', signature: undefined }
      ]);
    });
  });
});
