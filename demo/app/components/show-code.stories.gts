import { fn } from 'storybook/test';

import Button from './button.gts';

import type { Meta, StoryObj } from 'ember-storybook';

// What "Show code" prints for the args a story passes. Each story's snippet
// follows its controls: change one and the snippet changes with it.
export default {
  title: 'Example/Show code',
  component: Button,
  argTypes: {
    caption: {
      control: 'text',
      description: "Text a story shows by the button. Button doesn't take it."
    }
  },
  args: { push: fn() }
} satisfies Meta;

export const UnsetArgs: StoryObj = {
  parameters: {
    docs: {
      description: {
        story:
          'The template binds every arg Button takes, but the story sets only `label`, so "Show code" leaves the others out. `@push` stays bound: it\'s a `fn()` spy, which has no value to print. Set **size** or **primary** to see them come in.'
      }
    }
  },
  args: { label: 'Save' },
  render: (args) => <template>
    <Button
      @label={{args.label}}
      @size={{args.size}}
      @primary={{args.primary}}
      @backgroundColor={{args.backgroundColor}}
      @push={{args.push}}
    />
  </template>
};

export const WithoutATemplate: StoryObj = {
  parameters: {
    docs: {
      description: {
        story:
          'A story without a template renders its component with all of its args. "Show code" passes only the ones the component takes, so `caption`, which only the stories here use, stays out.'
      }
    }
  },
  args: { label: 'Save', primary: true, caption: 'Not one of Button’s args' }
};

export const Text: StoryObj = {
  parameters: {
    docs: {
      description: {
        story:
          'An arg used as text shows as the text itself. One the story leaves unset shows as `{{@caption}}`, since text has no attribute to leave out.'
      }
    }
  },
  args: { label: 'Save', caption: 'Saved a minute ago' },
  render: (args) => <template>
    <p>{{args.caption}}</p>
    <Button @label={{args.label}} @push={{args.push}} />
  </template>
};
