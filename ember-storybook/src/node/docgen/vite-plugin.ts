import path from 'node:path';

import { componentFileOf, subcomponentFilesOf } from '../manifest';
import { parseStoryFile } from '../parser';
import { getStoryFiles, isComponentFile, isStoryFile } from '../shared';
import { type ContributorAPI } from '../vite-plugin-orchestrator';
import { byAbsolutePath, runTypeDoc } from './docgen';

import type { ComponentSignatureMap } from 'ember-docgen';
import type { Plugin } from 'vite';

interface ComponentRef {
  componentName: string;
  /** The component's file, if any, then the files of the meta's `subcomponents`. */
  paths: string[];
}

interface SignaturesState {
  storyToRef: Map<string, ComponentRef>;
  signatures: ComponentSignatureMap;
}

function isReferenced(state: SignaturesState, componentFile: string): boolean {
  const abs = path.resolve(componentFile);

  for (const r of state.storyToRef.values()) {
    if (r.paths.includes(abs)) return true;
  }

  return false;
}

function isExtracted(state: SignaturesState, componentFile: string): boolean {
  return byAbsolutePath(state.signatures).has(path.resolve(componentFile));
}

function resolveComponentRef(storyFilePath: string): ComponentRef | undefined {
  const result = parseStoryFile(storyFilePath);
  const componentFile = componentFileOf(result);
  const paths = [...(componentFile ? [componentFile] : []), ...subcomponentFilesOf(result)];

  if (paths.length === 0) return undefined;

  return { componentName: result?.meta.component ?? '', paths };
}

/** Extracts the component files whose signatures aren't in `signatures` yet. */
async function extractMissing(
  signatures: ComponentSignatureMap,
  componentPaths: string[]
): Promise<ComponentSignatureMap> {
  // `signatures` is keyed relative to the tsconfig's directory.
  const known = new Set(byAbsolutePath(signatures).keys());
  const missing = new Set(
    componentPaths.map((cp) => path.resolve(cp)).filter((abs) => !known.has(abs))
  );

  return missing.size > 0 ? runTypeDoc([...missing]) : {};
}

export function signaturesContributor(api: ContributorAPI): Plugin {
  let state: SignaturesState = {
    storyToRef: new Map(),
    signatures: {}
  };

  function contributeState() {
    api.contribute('signatures', state.signatures);
  }

  // Merged into the state as it is once extraction is done, not as it was when
  // it began. Whether any signatures were added.
  function addSignatures(extracted: ComponentSignatureMap): boolean {
    const entries = Object.entries(extracted);

    if (entries.length === 0) return false;

    const merged = { ...state.signatures };

    for (const [filePath, compSigs] of entries) {
      merged[filePath] = { ...merged[filePath], ...compSigs };
    }

    state = { ...state, signatures: merged };

    return true;
  }

  function discoverAll() {
    const files = getStoryFiles();

    const next = new Map<string, ComponentRef>();

    for (const file of files) {
      const ref = resolveComponentRef(file);

      if (ref) {
        next.set(file, ref);
      }
    }

    state.storyToRef = next;
  }

  async function processStoryAdd(storyFile: string) {
    const ref = resolveComponentRef(storyFile);

    if (!ref) return;

    state.storyToRef.set(storyFile, ref);

    if (addSignatures(await extractMissing(state.signatures, ref.paths))) contributeState();
  }

  async function processStoryChange(storyFile: string) {
    state.storyToRef.delete(storyFile);

    const ref = resolveComponentRef(storyFile);

    if (!ref) return;

    state.storyToRef.set(storyFile, ref);

    // The change may add a subcomponent.
    if (addSignatures(await extractMissing(state.signatures, ref.paths))) contributeState();
  }

  function processStoryUnlink(storyFile: string) {
    state.storyToRef.delete(storyFile);
    contributeState();
  }

  async function processComponentChange(componentFile: string) {
    const absFile = path.resolve(componentFile);

    // Also a file no story lists but whose signatures we hold, such as a
    // subcomponent a story stopped listing: a story may list it again.
    if (!isReferenced(state, absFile) && !isExtracted(state, absFile)) return;

    addSignatures(await runTypeDoc([absFile]));
    contributeState();
  }

  return {
    name: 'ember-storybook:signatures',

    async buildStart() {
      await api.storyFilesReady();
      discoverAll();

      const allPaths = [...new Set(Array.from(state.storyToRef.values(), (r) => r.paths).flat())];

      addSignatures(await extractMissing(state.signatures, allPaths));
      contributeState();
    },

    configureServer(server) {
      server.watcher.on('add', (changedFile) => {
        if (isStoryFile(changedFile)) {
          void processStoryAdd(changedFile);
        } else if (isComponentFile(changedFile)) {
          void processComponentChange(changedFile);
        }
      });

      server.watcher.on('change', (changedFile) => {
        if (isStoryFile(changedFile)) {
          void processStoryChange(changedFile);
        } else if (isComponentFile(changedFile)) {
          void processComponentChange(changedFile);
        }
      });

      server.watcher.on('unlink', (changedFile) => {
        if (isStoryFile(changedFile)) {
          processStoryUnlink(changedFile);
        } else if (isComponentFile(changedFile)) {
          void processComponentChange(changedFile);
        }
      });
    }
  };
}
