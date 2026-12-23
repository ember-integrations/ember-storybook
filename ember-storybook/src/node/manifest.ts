import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { unwrapBlockParamsShallow } from '../client/docs/block-params';
import { IDENTIFIER } from '../client/docs/extractArgTypes';
import { collectSubcomponents, subcomponentName } from '../client/docs/signature';
import { componentSource, resolveTemplateArgs } from '../client/docs/source-code';
import { byAbsolutePath, runTypeDoc, signaturesFor } from './docgen/docgen';
import { parseStoryFile, type StoryFile } from './parser';
import { Default } from './shared';
import { mergeArgs } from './static-value';

import type { EmberMeta } from './types';
import type {
  BlockInfo,
  BlockParam,
  ComponentSignature,
  ComponentSignatureMap
} from 'ember-docgen';
import type { ComponentManifest, ComponentsManifest, IndexEntry } from 'storybook/internal/types';

function cell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll(/\s*\n\s*/g, ' ');
}

function isBlockParam(param: BlockParam | Record<string, BlockParam>): param is BlockParam {
  // A yielded hash can have `name` and `type` keys too, holding block params.
  return typeof param.name === 'string' && typeof param.type === 'string';
}

/**
 * A yielded component's type is Glint's expanded `Invokable<...>`, so this
 * names the component instead, where `subcomponents` has it under another name
 * than the block yields it by.
 */
function paramType(param: BlockParam, data: EmberMeta): string {
  if (!param.componentRef) return `\`${cell(param.type)}\``;

  const name = subcomponentName(param, data);
  const { importPath } = param.componentRef;

  return [
    'component',
    ...(name === param.name ? [] : [`\`${name}\``]),
    ...(importPath ? [`from \`${importPath}\``] : [])
  ].join(' ');
}

function describeParam(param: BlockParam, data: EmberMeta): string {
  const description = param.description ? `: ${cell(param.description)}` : '';

  return `\`${param.name}\` (${paramType(param, data)})${description}`;
}

/** The entries of a yielded hash or the members of a named type, and theirs. */
function describeMembers(params: BlockInfo['params'], data: EmberMeta, depth = 2): string[] {
  return unwrapBlockParamsShallow(params).flatMap((param) => [
    `${'  '.repeat(depth)}- \`${param.name}\`: ${paramType(param, data)}`,
    ...describeMembers(param.nested ?? [], data, depth + 1)
  ]);
}

function describeBlock(name: string, block: BlockInfo, data: EmberMeta): string[] {
  const label = name === 'default' ? 'default block' : `\`<:${name}>\``;
  const lines = [`- ${label}${block.description ? `: ${cell(block.description)}` : ''}`];

  for (const param of block.params) {
    if (isBlockParam(param)) {
      lines.push(
        `  - yields ${describeParam(param, data)}`,
        ...describeMembers(param.nested ?? [], data)
      );
    } else {
      lines.push('  - yields a hash:', ...describeMembers([param], data));
    }
  }

  return lines;
}

/**
 * The signature as Markdown, in place of the props table React docgen gives
 * Storybook. `data` has the signatures of the components its blocks yield.
 */
export function apiDescription(signature: ComponentSignature, data: EmberMeta = {}): string {
  const sections: string[] = [];
  const args = Object.entries(signature.args);

  if (args.length > 0) {
    sections.push(
      [
        '## Arguments',
        '',
        '| Name | Type | Default | Description |',
        '| --- | --- | --- | --- |',
        ...args.map(
          ([name, arg]) =>
            `| \`@${name}\`${arg.required ? ' (required)' : ''} | \`${cell(arg.type.raw)}\` | ${
              arg.defaultValue ? `\`${cell(arg.defaultValue)}\`` : ''
            } | ${cell(arg.description)} |`
        )
      ].join('\n')
    );
  }

  const blocks = Object.entries(signature.blocks);

  if (blocks.length > 0) {
    sections.push(
      [
        '## Blocks',
        '',
        ...blocks.flatMap(([name, block]) => describeBlock(name, block, data))
      ].join('\n')
    );
  }

  if (signature.element) {
    sections.push(`## Element\n\n\`...attributes\` are applied to \`${signature.element}\`.`);
  }

  return sections.join('\n\n');
}

interface PackageInfo {
  name: string;
  dir: string;
}

function findPackage(from: string): PackageInfo | undefined {
  let dir = path.dirname(from);

  while (dir !== path.dirname(dir)) {
    const file = path.join(dir, 'package.json');

    if (existsSync(file)) {
      const { name } = JSON.parse(readFileSync(file, 'utf8')) as { name?: string };

      return name ? { name, dir } : undefined;
    }

    dir = path.dirname(dir);
  }

  return undefined;
}

/**
 * `import Button from 'my-addon/components/button';`, or `import { Button }`
 * where the story file imports a named export, assuming a v2 addon's `src/`
 * maps to its exports.
 */
function importStatement(
  componentFile: string,
  name: string,
  importedName: string | undefined
): string | undefined {
  const pkg = findPackage(componentFile);

  if (!pkg) return undefined;

  const specifier = path
    .relative(pkg.dir, componentFile)
    .split(path.sep)
    .join('/')
    .replace(/^src\//, '')
    .replace(/\.g?[jt]s$/, '');

  const binding =
    importedName === undefined || importedName === Default
      ? name
      : importedName === name
        ? `{ ${name} }`
        : `{ ${importedName} as ${name} }`;

  return `import ${binding} from '${pkg.name}/${specifier}';`;
}

function componentId(storyId: string): string {
  return storyId.split('--', 1)[0] ?? storyId;
}

function storyPart(storyId: string): string | undefined {
  return storyId.split('--', 2)[1];
}

/** The absolute paths of a story file's component, then of its meta's `subcomponents`. */
export function documentedFilesOf(parsed: StoryFile | undefined): string[] {
  return [parsed?.component, ...Object.values(parsed?.subcomponents ?? {})].flatMap((component) =>
    component?.file ? [path.resolve(component.file)] : []
  );
}

/** A story file's component, as agents read it. */
export interface ComponentDocs {
  name: string;
  description?: string;
  import?: string;
  apiDescription?: string;
  subcomponents?: ComponentManifest['subcomponents'];
  signature?: ComponentSignature;
}

/**
 * A component's own name. Only a default export's needs the component file; any
 * other export is invoked by its signature name.
 */
function declaredName(component: StoryFile['component'] | undefined): string | undefined {
  const { name, signatureName } = component ?? {};

  return name ?? (signatureName === Default ? undefined : signatureName);
}

/**
 * The components the docs page has under Subcomponents, except those it only
 * names: those the blocks yield, without the args the blocks bind, and the
 * meta's `subcomponents`.
 */
function describeSubcomponents(
  parsed: StoryFile | undefined,
  signature: ComponentSignature | undefined,
  data: EmberMeta
): ComponentManifest['subcomponents'] {
  const listed = parsed?.subcomponents ?? {};
  const imports = Object.values(listed);
  const subcomponents: NonNullable<ComponentManifest['subcomponents']> = {};

  for (const { name, signature: own, source } of collectSubcomponents(
    signature?.blocks ?? {},
    data,
    listed
  )) {
    if (!own || !source) continue;

    // One that is only yielded has no import. The meta may list one under
    // another name than the block yields it by.
    const imported = imports.find(
      ({ file, signatureName }) => file === source.filePath && signatureName === source.exportName
    );
    // A key of the meta's `subcomponents` can be any text.
    const binding = IDENTIFIER.test(name) ? name : (declaredName(imported) ?? name);

    subcomponents[name] = {
      name,
      path: source.filePath,
      import: imported
        ? importStatement(path.resolve(source.filePath), binding, imported.importedName)
        : undefined,
      jsDocTags: {},
      apiDescription: apiDescription(own, data)
    };
  }

  return Object.keys(subcomponents).length > 0 ? subcomponents : undefined;
}

/**
 * `signatures` are those `signaturesFor` collects for the story file.
 * `fallbackName` names a component the story file doesn't import: the last
 * segment of its title.
 */
export function describeComponent(
  parsed: StoryFile | undefined,
  signatures: ComponentSignatureMap,
  fallbackName: string
): ComponentDocs {
  const { file, signatureName } = parsed?.component ?? {};
  const fileSignatures = file ? signatures[file] : undefined;
  const signature = signatureName ? fileSignatures?.[signatureName] : undefined;
  const name = declaredName(parsed?.component) ?? parsed?.meta.component ?? fallbackName;
  // As the docs page reads them.
  const data: EmberMeta = Object.fromEntries(
    Object.entries(signatures).map(([key, value]) => [key, { meta: {}, signatures: value }])
  );

  return {
    name,
    description: parsed?.docs.description,
    // Under the name the story file's templates use.
    import: file
      ? importStatement(
          path.resolve(file),
          parsed?.meta.component ?? name,
          parsed?.component.importedName
        )
      : undefined,
    apiDescription: signature ? apiDescription(signature, data) : undefined,
    subcomponents: describeSubcomponents(parsed, signature, data),
    signature
  };
}

export interface StoryExample {
  id: string;
  name: string;
  description?: string;
  snippet: string;
}

// The value of an arg the parser can't read: a snippet binds it as `{{@name}}`.
const notStatic = Symbol('not static');

/** Each story's example: its own template, else the component invoked with its args. */
export function storyExamples(
  parsed: StoryFile | undefined,
  component: ComponentDocs,
  entries: IndexEntry[]
): StoryExample[] {
  return (
    entries
      // `Story.test(...)` entries are tests of their parent story, not examples.
      .filter((entry) => entry.type === 'story' && entry.subtype !== 'test')
      .map((entry) => {
        const story =
          parsed?.stories.find((candidate) => candidate.id === entry.id) ??
          // Without a title the parser can't know the one Storybook infers, so
          // the story's own part of the id has to match.
          parsed?.stories.find((candidate) => storyPart(candidate.id) === storyPart(entry.id));
        const docs = parsed?.docs.stories[story?.id ?? entry.id];
        // An arg set to a value that isn't static, such as a `fn()` spy, stays a
        // binding, as every arg counts as known.
        const args = {
          ...Object.fromEntries(
            [...(parsed?.docs.argNames ?? []), ...(docs?.argNames ?? [])].map((name) => [
              name,
              notStatic
            ])
          ),
          ...mergeArgs(parsed?.docs.args ?? {}, docs?.args ?? {}, docs ? docs.argNames : [])
        };
        const argTypes = Object.fromEntries(Object.keys(args).map((name) => [name, { name }]));
        // An arg a template binds that the story doesn't set is left out, but
        // only where a spread hides none of the names it sets.
        const omitUnset = parsed?.docs.argNames !== undefined && docs?.argNames !== undefined;
        const snippet = story?.inlineTemplate
          ? resolveTemplateArgs(story.inlineTemplate, args, { omitUnset })
          : componentSource(
              parsed?.meta.component ?? component.name,
              component.signature,
              args,
              argTypes
            );

        return { id: entry.id, name: entry.name, description: docs?.description, snippet };
      })
  );
}

/** Storybook's components manifest, read by `@storybook/addon-mcp` and served at `/manifests/components.json`. */
export async function buildComponentsManifest(entries: IndexEntry[]): Promise<ComponentsManifest> {
  const byStoryFile = Map.groupBy(entries, (entry) => entry.importPath);
  const storyFiles = new Map<string, StoryFile | undefined>();

  for (const file of byStoryFile.keys()) {
    storyFiles.set(file, parseStoryFile(path.resolve(file)));
  }

  const files = new Set(storyFiles.values().flatMap(documentedFilesOf));
  const extracted = byAbsolutePath(await runTypeDoc([...files]));
  const components: Record<string, ComponentManifest> = {};

  for (const [file, group] of byStoryFile) {
    const parsed = storyFiles.get(file);
    const [first] = group as [IndexEntry, ...IndexEntry[]];

    // Docs-only pages (a standalone MDX file) document no component.
    if (group.every((entry) => entry.type !== 'story')) continue;

    const id = componentId(first.id);
    const { signature, ...component } = describeComponent(
      parsed,
      signaturesFor(documentedFilesOf(parsed), extracted),
      first.title.split('/').at(-1) ?? id
    );

    const stories = storyExamples(parsed, { ...component, signature }, group);

    // Story files can share a title: the first describes the component, and
    // each adds its stories.
    if (Object.hasOwn(components, id)) {
      components[id].stories.push(...stories);
      continue;
    }

    components[id] = { id, path: file, ...component, jsDocTags: {}, stories };
  }

  return { v: 0, components };
}
