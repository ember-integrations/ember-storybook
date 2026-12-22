import { definePreview as definePreviewBase } from 'storybook/internal/csf';

import * as frameworkAnnotations from './config';
import * as docsAnnotations from './docs/annotations';

import type { EmberRenderer } from './types';
import type { TOC } from '@ember/component/template-only';
import type {
  AddonTypes,
  InferTypes,
  Meta,
  MetaInput,
  MetaTypes,
  Preview,
  PreviewAddonEntry,
  Story,
  StoryArgs,
  TypedMetaArgKeys,
  WithRenderArgs
} from 'storybook/internal/csf';
import type {
  Args,
  ArgsStoryFn,
  DecoratorFunction,
  ProjectAnnotations,
  StoryAnnotations
} from 'storybook/internal/types';

/**
 * The component shapes whose args `preview.meta()` infers from:
 *
 * - template-only components (`TOC<S>` / `TemplateOnlyComponent<S>`)
 * - class components (`Component<S>` — matched through the instance `args`)
 *
 * Anything else (untyped components, plain templates) falls back to loose
 * args; `preview.type<{ args: … }>()` adds args the inference can't see.
 */
type EmberComponent<TArgs extends Args> =
  TOC<{ Args: TArgs }> | (abstract new (...args: never[]) => { args: Readonly<TArgs> });

type Simplify<T> = { [K in keyof T]: T[K] };

/**
 * The framework's own preview annotations.
 *
 * In CSF Next mode Storybook bypasses the preset `previewAnnotations` entirely
 * (the generated iframe entry uses `preview.composed` alone), so `definePreview`
 * must inject them here — the same way `@storybook/react` folds its
 * `entry-preview` modules into the base factory.
 *
 * `./config` carries the renderer (`render`, `renderToCanvas`), the `renderer:
 * 'ember'` parameter and the outlet global; `./docs/annotations` carries the
 * docgen argTypes enhancers and the source decorator. The addon-docs-dependent
 * pieces (the autodocs `Page`, the patched `DocsRenderer`) are NOT imported
 * here: they arrive through the user's own `addonDocs()` registration, which
 * the preset redirects to `./docs/addon-preview` — keeping `@storybook/addon-docs`
 * out of this module's static import graph.
 */
const internalAnnotations = [frameworkAnnotations, docsAnnotations];

/**
 * The renderer type parameter all `definePreview` factories carry: the Ember
 * renderer merged with whatever types the registered addons contribute.
 *
 * `InferTypes` collapses to `never` when no addons are registered (the empty
 * array case poisons the whole intersection), so it is neutralized here.
 */
export type EmberTypes<Addons extends AddonTypes = AddonTypes> = EmberRenderer & Addons;

type InferAddonTypes<Addons extends PreviewAddonEntry[]> = [InferTypes<Addons>] extends [never]
  ? AddonTypes
  : InferTypes<Addons>;

/**
 * Type-safe preview configuration for Ember (the CSF Next entry point).
 *
 * ```ts
 * // .storybook/preview.ts
 * import { definePreview } from 'ember-storybook';
 * import addonDocs from '@storybook/addon-docs';
 *
 * export default definePreview({
 *   addons: [addonDocs()],
 *   parameters: {
 *     ember: { app: createApp },
 *   },
 * });
 * ```
 */
export function definePreview<Addons extends PreviewAddonEntry[]>(
  input: ProjectAnnotations<EmberTypes<InferAddonTypes<Addons>>> & { addons?: Addons }
): EmberPreview<EmberTypes<InferAddonTypes<Addons>>> {
  return definePreviewBase<EmberTypes<InferAddonTypes<Addons>>, Addons>({
    ...input,
    // After the user's addons so framework values (argTypes enhancers, the
    // source decorator, the renderer itself) win the merge — mirroring the
    // CSF3 order, where the preset appends them last.
    addons: [...(input.addons ?? []), ...internalAnnotations] as unknown as Addons
  }) as unknown as EmberPreview<EmberTypes<InferAddonTypes<Addons>>>;
}

/**
 * The CSF Next `Preview` specialized for Ember: `preview.meta()` infers story
 * args from the component's signature.
 */
export interface EmberPreview<TRenderer extends EmberRenderer> extends Omit<
  Preview<TRenderer>,
  'meta' | 'type'
> {
  /**
   * Narrows or extends the inferred annotation types, e.g. to add args that
   * the component signature cannot provide:
   *
   * ```ts
   * const meta = preview.type<{ args: { theme: 'light' | 'dark' } }>().meta({
   *   component: Button,
   * });
   * ```
   */
  type<R>(): EmberPreview<TRenderer & R>;

  /**
   * Creates the component meta for a story file. Args set here are optional
   * in its stories; the component's other required args must be set in each
   * story. A typed `render` adds the args it declares beyond the component's.
   *
   * ```ts
   * const meta = preview.meta({ component: Button });
   * export const Primary = meta.story({ args: { label: 'Click me' } });
   * ```
   */
  meta<
    TArgs extends Args,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches any decorator, as Storybook's renderers do
    Decorators extends DecoratorFunction<TRenderer, any>,
    TRenderArgs = unknown,
    TMetaArgKeys extends PropertyKey = never
  >(
    input: MetaInput<TRenderer, WithRenderArgs<TArgs, TRenderArgs>, Decorators, TMetaArgKeys> & {
      component: EmberComponent<TArgs>;
      render?: ArgsStoryFn<TRenderer, NoInfer<TArgs> & TRenderArgs & TRenderer['args']>;
    }
  ): EmberMeta<
    MetaTypes<TRenderer, WithRenderArgs<TArgs, TRenderArgs>, Decorators, TMetaArgKeys>,
    TMetaArgKeys
  >;

  meta<
    TArgs extends Args,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches any decorator, as Storybook's renderers do
    Decorators extends DecoratorFunction<TRenderer, any>,
    TMetaArgKeys extends PropertyKey = never
  >(
    input: MetaInput<TRenderer, TArgs, Decorators, TMetaArgKeys> & {
      component?: unknown;
      render?: ArgsStoryFn<TRenderer, TArgs & TRenderer['args']>;
    }
  ): EmberMeta<MetaTypes<TRenderer, TArgs, Decorators, TMetaArgKeys>, TMetaArgKeys>;
}

/**
 * The meta returned by `preview.meta()`. Args set in meta are optional in its
 * stories; the other required args must be set in each story.
 */
export interface EmberMeta<
  TRenderer extends EmberRenderer,
  TMetaArgKeys extends PropertyKey = never
> extends Meta<TRenderer, TMetaArgKeys> {
  /** Creates a story whose render takes no args, so it needs none. */
  story<
    TInput extends
      | (() => TRenderer['storyResult'])
      | (StoryAnnotations<TRenderer, TRenderer['args']> & {
          render: () => TRenderer['storyResult'];
        })
  >(
    story: TInput
  ): Story<TRenderer, TInput extends () => TRenderer['storyResult'] ? { render: TInput } : TInput>;

  /** Creates a story. It must set the required args that meta didn't set. */
  story<
    TInput extends Simplify<
      StoryAnnotations<TRenderer, TRenderer['args'], StoryArgs<TRenderer['args'], TMetaArgKeys>>
    >
  >(
    story: TInput
  ): Story<TRenderer, TInput>;

  /** Creates a story without annotations, when meta sets every required arg. */
  story(
    ..._args: Partial<TRenderer['args']> extends StoryArgs<TRenderer['args'], TMetaArgKeys>
      ? []
      : [never]
  ): Story<TRenderer, Record<string, never>>;

  /**
   * Adds types to the stories created from this meta, such as an arg that
   * only one story has:
   * `meta.type<{ args: { icon: string } }>().story({ args: { icon: 'star' } })`.
   */
  type<S>(): EmberMeta<TRenderer & S, TypedMetaArgKeys<TMetaArgKeys, S>>;
}
