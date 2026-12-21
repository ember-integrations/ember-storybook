import { expect } from 'storybook/test';

import { MenuItem } from './menu-item.gts';

import type { Meta, StoryObj } from 'ember-storybook';

export default {
  title: 'MenuItem',
  component: MenuItem,
  args: {
    title: 'Settings',
    prefixBadge: { label: 'New', skin: 'success' }
  }
} satisfies Meta;

export const Default: StoryObj = {
  tags: ['argtypes-in-context'],
  render: (args) => <template>
    <ul>
      <MenuItem @title={{args.title}} @prefixBadge={{args.prefixBadge}} />
    </ul>
  </template>,
  // https://github.com/ember-integrations/ember-storybook/issues/132
  play: async (context) => {
    await expect(context.argTypes.prefixBadge?.table?.type?.detail).toBe(
      [
        '{',
        '  /** Text of the badge */',
        '  label: string;',
        '  /** Color of the badge */',
        '  skin?: "neutral" | "success" | "danger";',
        '  /** Size of the badge */',
        '  size?: "sm" | "md" | "lg";',
        '}'
      ].join('\n')
    );
  }
};
