import { expect } from 'storybook/test';

import preview from '../../.storybook/preview';
import { MenuItem } from './menu-item.gts';

const meta = preview.meta({
  title: 'MenuItem',
  component: MenuItem,
  args: {
    title: 'Settings',
    prefixBadge: { label: 'New', skin: 'success' }
  }
});

export const Default = meta.story({
  render: (args) => <template>
    <ul>
      <MenuItem @title={{args.title}} @prefixBadge={{args.prefixBadge}} />
    </ul>
  </template>
});

// https://github.com/ember-integrations/ember-storybook/issues/132
// eslint-disable-next-line unicorn/no-top-level-side-effects -- CSF Next attaches tests to stories
Default.test('unfolds an object-typed arg in the args table', async () => {
  await expect(Default.composed.argTypes.prefixBadge?.table?.type?.detail).toBe(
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
});
