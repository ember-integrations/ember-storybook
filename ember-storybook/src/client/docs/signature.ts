import { unwrapBlockParams } from './block-params';

import type { ComponentMap } from '../../node/parser';
import type { ComponentFile, EmberMeta, StoryFile } from '../../node/types';
import type { BlockInfo, BlockParam, ComponentSignature } from 'ember-docgen';

/**
 * Key used for default exports in signature/component maps. Mirrors
 * ember-docgen's `Default` sentinel — duplicated as a literal so client
 * code does not pull ember-docgen's node-only dependencies into the bundle.
 */
export const DEFAULT_EXPORT = '__DEFAULT__';

/** The meta's `subcomponents`, by the name it gives each. */
export type ListedSubcomponents = NonNullable<StoryFile['component']['subcomponents']>;

export interface SubcomponentRef {
  name: string;
  signature?: ComponentSignature;
  /** The export in the project that `signature` belongs to. */
  source?: { filePath: string; exportName: string };
  importPath?: string;
}

/**
 * Resolve the human-facing name of a referenced component export.
 *
 * Prefers the component's own declaration name over its export alias and
 * resolves the default-export sentinel to the real class name via the
 * component file's declaration map. Returns `undefined` when no better
 * name is known.
 */
function hasSignatureMap(entry: unknown): entry is ComponentFile {
  return typeof entry === 'object' && entry !== null && Object.hasOwn(entry, 'signatures');
}

export function componentDisplayName(
  ref: undefined | { filePath?: string; exportName?: string },
  data: EmberMeta
): string | undefined {
  if (!ref?.filePath || !ref.exportName) return undefined;

  const rawEntry: unknown = data[ref.filePath];

  const componentEntry = hasSignatureMap(rawEntry) ? rawEntry : undefined;

  if (!componentEntry) {
    return ref.exportName === DEFAULT_EXPORT ? undefined : ref.exportName;
  }

  // Transitive component files contribute only `signatures` (no declaration
  // map) — fall back to the name the docgen records for a default export, and
  // to the export name otherwise.
  const meta = (componentEntry as { meta?: ComponentMap }).meta;

  if (ref.exportName === DEFAULT_EXPORT) {
    const declaredName = Object.hasOwn(componentEntry.signatures, DEFAULT_EXPORT)
      ? componentEntry.signatures[DEFAULT_EXPORT].name
      : undefined;

    return meta?.[DEFAULT_EXPORT] ?? declaredName;
  }

  return meta?.[ref.exportName] ?? ref.exportName;
}

export function applyModifiers(
  signature: ComponentSignature,
  modifiers?: { name: string; typeArgs: string[] }[]
): ComponentSignature {
  if (!modifiers || modifiers.length === 0) return signature;

  const blockedKeys = new Set<string>();
  const pickedKeys = new Set<string>();

  for (const mod of modifiers) {
    if (mod.name === 'WithBoundArgs' || mod.name === 'Omit') {
      for (const key of mod.typeArgs) blockedKeys.add(key);
    }

    if (mod.name === 'Pick') {
      for (const key of mod.typeArgs) pickedKeys.add(key);
    }
  }

  const filtered =
    pickedKeys.size > 0
      ? Object.fromEntries(Object.entries(signature.args).filter(([k]) => pickedKeys.has(k)))
      : Object.fromEntries(Object.entries(signature.args).filter(([k]) => !blockedKeys.has(k)));

  return { ...signature, args: filtered };
}

/**
 * The name a yielded component goes by in the docs page's Subcomponents and
 * Blocks table: its own name, else its yield key. Local components (not
 * exported) are named by the yield key — the declaration name is an
 * implementation detail.
 */
export function subcomponentName(param: BlockParam, data: EmberMeta): string {
  return param.componentRef?.local
    ? param.name
    : (componentDisplayName(param.componentRef, data) ?? param.name);
}

/**
 * The component's Subcomponents section: those its blocks yield, then the
 * meta's `subcomponents` it doesn't yield, so a component in both shows once.
 */
export function collectSubcomponents(
  blocks: Record<string, BlockInfo>,
  data: EmberMeta,
  listed: ListedSubcomponents = {}
): SubcomponentRef[] {
  const seen = new Set<string>();
  const seenComponents = new Set<string>();

  const result: SubcomponentRef[] = [];

  for (const block of Object.values(blocks)) {
    for (const param of unwrapBlockParams(block.params)) {
      if (!param.componentRef) {
        // eslint-disable-next-line unicorn/no-break-in-nested-loop
        continue;
      }

      const { filePath, exportName, importPath, modifiers } = param.componentRef;
      const name = subcomponentName(param, data);

      if (seen.has(name)) {
        // eslint-disable-next-line unicorn/no-break-in-nested-loop
        continue;
      }

      // A component that isn't shown doesn't stand in for a listed one.
      const show = (ref: SubcomponentRef) => {
        seen.add(name);

        if (filePath) seenComponents.add(`${filePath}#${exportName}`);

        result.push(ref);
      };

      if (importPath) {
        show({ name, importPath });
      } else if (filePath && Object.hasOwn(data, filePath)) {
        const entry = data[filePath] as ComponentFile;

        if (Object.hasOwn(entry.signatures, exportName)) {
          show({
            name,
            signature: applyModifiers(entry.signatures[exportName], modifiers),
            source: { filePath, exportName }
          });
        }
      } else if (filePath) {
        // Project-local file without an extractable signature
        // (e.g. a bare template-only component) — still list it by name.
        show({ name });
      }
    }
  }

  for (const [name, { file, signatureName }] of Object.entries(listed)) {
    // A component whose file isn't known can't be told from another by it.
    const key = file && signatureName ? `${file}#${signatureName}` : undefined;

    if (!seen.has(name) && !(key && seenComponents.has(key))) {
      const entry: unknown = file ? data[file] : undefined;
      const signature =
        signatureName && hasSignatureMap(entry) && Object.hasOwn(entry.signatures, signatureName)
          ? entry.signatures[signatureName]
          : undefined;

      seen.add(name);

      if (key) seenComponents.add(key);

      result.push({
        name,
        signature,
        source:
          signature && file && signatureName
            ? { filePath: file, exportName: signatureName }
            : undefined
      });
    }
  }

  return result;
}
