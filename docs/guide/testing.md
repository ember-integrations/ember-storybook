# Testing

Stories can be tested with AAA - Arrange, Act, Assert.
The story itself arranges the scene, you add acting and assertions.

## Vitest Browser Tests

The [`@storybook/addon-vitest`](https://storybook.js.org/docs/writing-tests) addon runs all
your stories through Vitest in a real browser (Playwright), including their play functions, which functions contains the test code.

::: code-group

```sh [pnpm]
pnpm exec storybook add @storybook/addon-vitest
```

```sh [npm]
npx storybook add @storybook/addon-vitest
```

```sh [yarn]
yarn storybook add @storybook/addon-vitest
```

```sh [bun]
bun x storybook add @storybook/addon-vitest
```

:::

The wizard wires up a Vitest _project_ in your `vite.config.js`:

```ts [vite.config.js]
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vite';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // ...
  test: {
    projects: [
      {
        extends: true,
        plugins: [
          storybookTest({
            configDir: path.join(dirname, '.storybook'),
            storybookScript: 'pnpm storybook --no-open',
          }),
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            provider: playwright({}),
            headless: true,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
```

Tag your stories so the addon picks them up — in `preview.ts`:

```ts [.storybook/preview.ts]
export default {
  tags: ['vitest'],
}
```

Run them like any Vitest suite.

### Large Story Suites

Vite pre-bundles a dependency the first time it sees it. If it finds one partway through a run,
it reloads the page and the run fails. Storybook 10.3 and later give Vite the preview, every
story and each addon's preview file as entries, so it finds most of them before the run starts.
On an earlier 10.x, list the preview and stories yourself in `optimizeDeps.entries`, and add what
addons only import lazily to `optimizeDeps.include`, such as `@storybook/addon-a11y > axe-core`.

The scan doesn't follow the modules the Ember app loads from its addons, such as
`ember-page-title`'s service. When Vite says it optimized new dependencies mid-run, add them to
`optimizeDeps.include`. On a cold cache, pre-bundling can also take longer than Vitest's default
60 s browser connect timeout, so raise it:

```ts [vite.config.js]
{
  extends: true,
  plugins: [storybookTest({ /* ... */ })],
  optimizeDeps: {
    include: ['ember-page-title', 'ember-page-title/services/page-title'],
  },
  test: {
    name: 'storybook',
    browser: {
      connectTimeout: 180_000,
      // ...
    },
  },
}
```

## Interaction Tests

The `play` function is where a story describes behavior: query the canvas, fire events,
assert the result.

:::csf field.stories.gts

== CSF v3

```gts
import { expect, fn } from 'storybook/test';

import Field from './field.gts';

import type { Meta, StoryObj } from 'ember-storybook';

export default {
  title: 'Form/Field',
  component: Field
} satisfies Meta;

export const Default: StoryObj = {
  args: {
    submit: fn()
  },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'Title' }), 'abc');
    await expect(canvas.getByRole('textbox', { name: 'Slug' })).toHaveValue('abc');

    await userEvent.click(canvas.getByRole('button', { name: 'Catalog' }));
    await expect(args.submit).toBeCalled();
  }
};
```

== CSF-next 🧪

`Story.test()` attaches tests to the story itself:

```gts
import { expect, fn } from 'storybook/test';

import preview from '#storybook/preview';
import Field from './field.gts';

const meta = preview.meta({
  title: 'Form/Field',
  component: Field
});

export const Default = meta.story({
  args: {
    submit: fn()
  }
});

Default.test('derives the slug from the title', async ({ canvas, userEvent }) => {
  await userEvent.type(canvas.getByRole('textbox', { name: 'Title' }), 'abc');
  await expect(canvas.getByRole('textbox', { name: 'Slug' })).toHaveValue('abc');
});
```

:::

A play function doubles as living documentation for the interaction — anyone can watch it run in the browser.

## Visual Regression

Options that play well with this stack, from the slides' toolkit:

- [Chromatic](https://www.chromatic.com/) — Storybook's own, snapshots every story
- [Vitest visual regression](https://vitest.dev/guide/browser/visual-regression-testing.html)
  — snapshots inside the browser tests above

## Continuous Integration

As your storybook is injected as a project in `vite.config.ts`, you can run vitest from CLI and thus run it on your CI system:

::: code-group

```sh [pnpm]
pnpm vitest
```

```sh [npm]
npm vitest
```

```sh [yarn]
yarn vitest
```

```sh [bun]
bun vitest
```

:::

## Limits Worth Knowing

- Route stories render in the canvas only; portable rendering of them is not supported
  (see [Route Stories](/guide/route-stories)).
- Switching between a component story and a route story remounts the Ember application —
  state does not carry over.
