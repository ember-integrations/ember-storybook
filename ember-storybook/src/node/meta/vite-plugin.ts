import path from 'node:path';

import { parseComponentFile, parseStoryFile } from '../parser';
import {
  getStoryFiles,
  isComponentFile,
  isStoryFile,
  normalizeFilePath,
  PROJECT_ROOT
} from '../shared';
import { type ContributorAPI } from '../vite-plugin-orchestrator';

import type { ComponentMap, StoryFile } from '../parser';
import type { StaticMeta } from 'storybook/internal/csf-tools';
import type { Plugin } from 'vite';

export interface ComponentMeta {
  file?: string;
  signatureName?: string;
  name?: string;
  subcomponents?: Record<string, { file?: string; signatureName?: string }>;
}

function hasSubcomponents(storyResult: StoryFile): boolean {
  return Object.keys(storyResult.subcomponents).length > 0;
}

// `meta.subcomponents`, left out when there are none.
function subcomponentsOf(storyResult: StoryFile): Pick<ComponentMeta, 'subcomponents'> {
  const entries = Object.entries(storyResult.subcomponents).map(
    ([name, { file, signatureName }]) => [name, { file, signatureName }] as const
  );

  return entries.length > 0 ? { subcomponents: Object.fromEntries(entries) } : {};
}

// `warned` is what each story file last warned about, so a resync doesn't repeat it.
function warnUnreadable(warned: Map<string, string>, file: string, unreadable: string[]) {
  const problems = unreadable.join(', ');

  if (warned.get(file) === problems) return;

  if (problems) {
    warned.set(file, problems);
    console.warn(
      `[ember-storybook] ${normalizeFilePath(file)}: can't read all of meta.subcomponents (${problems}), so those aren't documented. Write it as an object literal of imported components, after any spread in the meta.`
    );
  } else {
    warned.delete(file);
  }
}

function computeDataForStory(
  file: string,
  warned: Map<string, string>
): {
  meta: Record<string, StaticMeta>;
  component: Record<string, ComponentMeta>;
  componentMap: Record<string, ComponentMap>;
} {
  const storyResult = parseStoryFile(file);

  warnUnreadable(warned, file, storyResult?.unreadableSubcomponents ?? []);

  // Subcomponents are documented with the component, or without one.
  if (!storyResult || !(storyResult.meta.component || hasSubcomponents(storyResult))) {
    return { meta: {}, component: {}, componentMap: {} };
  }

  const compPath = storyResult.component.file;
  const compMeta = compPath ? parseComponentFile(path.resolve(PROJECT_ROOT, compPath)) : undefined;

  return {
    meta: { [file]: storyResult.meta },
    component: {
      [file]: {
        file: storyResult.component.file,
        signatureName: storyResult.component.signatureName,
        name: storyResult.component.name,
        ...subcomponentsOf(storyResult)
      }
    },
    // The declaration map of the referenced component file. Contributed
    // under the `meta` name so it merges into the component file's entry,
    // alongside `signatures`.
    componentMap: compPath && compMeta ? { [compPath]: compMeta } : {}
  };
}

export function metaContributor(api: ContributorAPI): Plugin {
  let fileMeta: Record<string, StaticMeta> = {};
  let fileComponent: Record<string, ComponentMeta> = {};
  let fileComponentMaps: Record<string, ComponentMap> = {};

  const warned = new Map<string, string>();

  function recontribute() {
    // Story metas and component declaration maps share the `meta`
    // contribution (their keys never collide).
    api.contribute('meta', { ...fileMeta, ...fileComponentMaps });
    api.contribute('component', { ...fileComponent });
  }

  function syncAll() {
    let meta: Record<string, StaticMeta> = {};
    let component: Record<string, ComponentMeta> = {};
    let componentMaps: Record<string, ComponentMap> = {};

    for (const file of getStoryFiles()) {
      const data = computeDataForStory(file, warned);

      meta = { ...meta, ...data.meta };
      component = { ...component, ...data.component };
      componentMaps = { ...componentMaps, ...data.componentMap };
    }

    fileMeta = meta;
    fileComponent = component;
    fileComponentMaps = componentMaps;
    recontribute();
  }

  // The stories that have the file as their component, or as one of their subcomponents.
  function storiesForComponent(compPath: string): string[] {
    const file = normalizeFilePath(compPath);

    return Object.entries(fileComponent)
      .filter(([, v]) =>
        [v, ...Object.values(v.subcomponents ?? {})].some((component) => component.file === file)
      )
      .map(([k]) => k);
  }

  // Drops what the story file documented.
  function forget(storyPath: string) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete fileMeta[storyPath];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete fileComponent[storyPath];
  }

  function syncStory(storyPath: string) {
    let data;

    try {
      data = computeDataForStory(storyPath, warned);
    } catch {
      // A syntax error, which Vite reports. Keep what it documented until it's fixed.
      return;
    }

    // It may document less than before, or nothing.
    forget(storyPath);
    fileMeta = { ...fileMeta, ...data.meta };
    fileComponent = { ...fileComponent, ...data.component };
    fileComponentMaps = { ...fileComponentMaps, ...data.componentMap };
  }

  return {
    name: 'ember-storybook:meta',

    async buildStart() {
      await api.storyFilesReady();
      syncAll();
    },

    configureServer(server) {
      server.watcher.on('add', (changedPath) => {
        // eslint-disable-next-line unicorn/prefer-early-return
        if (isStoryFile(changedPath)) {
          syncStory(changedPath);
          recontribute();
        }
      });

      server.watcher.on('change', (changedPath) => {
        if (isStoryFile(changedPath)) {
          syncStory(changedPath);
          recontribute();
        } else if (isComponentFile(changedPath)) {
          for (const storyPath of storiesForComponent(changedPath)) {
            syncStory(storyPath);
          }

          recontribute();
        }
      });

      server.watcher.on('unlink', (changedPath) => {
        if (!(isStoryFile(changedPath) || isComponentFile(changedPath))) {
          return;
        }

        forget(changedPath);
        warned.delete(changedPath);
        recontribute();
      });
    }
  };
}
