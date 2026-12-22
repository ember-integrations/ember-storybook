import { SourceType } from 'storybook/internal/docs-tools';
import emberData from 'virtual:ember-storybook';

import { buildArgTypes, mergeArgTypes } from './extractArgTypes';
import { sourceDecorator } from './source-decorator';

import type { ComponentFile, EmberMeta, StoryFile } from '../../node/types';
import type { EmberRenderer } from '../types';
import type { ComponentSignature } from 'ember-docgen';
import type {
  DecoratorFunction,
  Parameters,
  StoryContextForEnhancers,
  StrictArgTypes
} from 'storybook/internal/types';

const data = emberData as EmberMeta;

function resolveSig(entry: StoryFile | ComponentFile): ComponentSignature | undefined {
  if (!('component' in entry)) return undefined;

  const comp = entry.component;

  if (!comp.signatureName) return undefined;

  const compEntry = comp.file ? data[comp.file] : undefined;

  if (!compEntry || !('signatures' in compEntry)) return undefined;

  return compEntry.signatures[comp.signatureName];
}

/** Last path segment of a CSF title — used to match stories without `fileName`. */
function titleLeaf(title: string | undefined): string | undefined {
  return title?.split('/').pop();
}

let warnedSubcomponents = false;

/**
 * Storybook's Controls and ArgTypes blocks add a tab for each of the meta's
 * `subcomponents` and ask `extractArgTypes` for its args, which throws for Ember.
 * The docs page documents them itself, so Storybook gets none. `subcomponents` is
 * the meta's own object, which the prepared meta and stories share, so it is emptied
 * in place: a literal per story file keeps a shared one from ending up empty.
 * A frozen object or a module namespace can't be emptied, so its tabs survive; the
 * fallback `extractArgTypes` (see `parameters`) makes those render empty instead of
 * crashing the page, leaving only the main component's argTypes, which the second
 * enhancer below builds from the signature.
 */
function hideSubcomponents(context: StoryContextForEnhancers<EmberRenderer>): StrictArgTypes {
  const { subcomponents } = context;
  const kept = Object.keys(subcomponents ?? {}).filter(
    (name) => !Reflect.deleteProperty(subcomponents ?? {}, name)
  );

  if (kept.length > 0 && !warnedSubcomponents) {
    warnedSubcomponents = true;
    console.warn(
      `[ember-storybook] "${context.title}": meta.subcomponents can't be emptied, so Storybook lists ${kept.join(', ')} with no args. It is frozen or a module namespace: write it as an object literal.`
    );
  }

  return context.argTypes;
}

export const argTypesEnhancers: ((
  context: StoryContextForEnhancers<EmberRenderer>
) => StrictArgTypes)[] = [
  hideSubcomponents,
  (context) => {
    const filePath = (context.parameters as Record<string, unknown>).fileName as string | undefined;

    if (filePath && Object.hasOwn(data, filePath)) {
      const sig = resolveSig(data[filePath]);

      if (sig) {
        return mergeArgTypes(buildArgTypes(sig), context.argTypes) as StrictArgTypes;
      }

      return context.argTypes;
    }

    // No `parameters.fileName` — fall back to matching the CSF title leaf
    // against indexed story files instead of picking an arbitrary signature.
    const leaf = titleLeaf(context.title);

    if (leaf) {
      for (const entry of Object.values(data)) {
        if (!('meta' in entry)) continue;

        if (titleLeaf(entry.meta.title) !== leaf) continue;

        const sig = resolveSig(entry);

        if (sig) {
          return mergeArgTypes(buildArgTypes(sig), context.argTypes) as StrictArgTypes;
        }
      }
    }

    return context.argTypes;
  }
];

export const parameters: Parameters = {
  docs: {
    // Ember has no component extractor: returning nothing tells the blocks to render
    // each subcomponent tab empty rather than throwing, for the tabs `hideSubcomponents`
    // can't remove (a frozen map or a module namespace). Returning `undefined` also
    // leaves Storybook's main `enhanceArgTypes` enhancer passing the argTypes through.
    extractArgTypes: () => {
      // Returns nothing: Ember components have no extractable arg types.
    },
    source: {
      type: SourceType.DYNAMIC,
      language: 'html'
    }
  }
};

export const decorators: DecoratorFunction<EmberRenderer>[] = [sourceDecorator];
