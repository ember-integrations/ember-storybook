import { Badge } from './badge.gts';

import type { Meta, StoryObj } from 'ember-storybook';

export default {
  title: 'Badge',
  component: Badge,
  args: {
    label: 'New',
    skin: 'success'
  }
} satisfies Meta;

export const Default: StoryObj = {
  render: (args) => <template>
    <Badge @label={{args.label}} @skin={{args.skin}} @size={{args.size}} />
  </template>
};
