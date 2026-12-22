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
  render: (args) => <template>
    <ul>
      <MenuItem @title={{args.title}} @prefixBadge={{args.prefixBadge}} />
    </ul>
  </template>
};
