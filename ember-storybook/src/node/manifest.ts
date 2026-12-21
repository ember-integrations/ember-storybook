import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { componentSource, resolveTemplateArgs } from '../client/docs/source-code';
import { byAbsolutePath, runTypeDoc } from './docgen/docgen';
import { parseStoryFile, type StoryFile } from './parser';
import { Default } from './shared';
import { mergeArgs } from './static-value';

import type { BlockInfo, BlockParam, ComponentSignature } from 'ember-docgen';
import type { ComponentManifest, ComponentsManifest, IndexEntry } from 'storybook/internal/types';

function cell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll(/\s*\n\s*/g, ' ');
}

function isBlockParam(param: BlockParam | Record<string, BlockParam>): param is BlockParam {
  // A yielded hash can have `name` and `type` keys too, holding block params.
  return typeof param.name === 'string' && typeof param.type === 'string';
}

// A yielded component's type is Glint's expanded `Invokable<...>`; name the component instead.
function paramType(param: BlockParam): string {
  return param.componentRef ? 'component' : `\`${cell(param.type)}\``;
}

function describeParam(param: BlockParam): string {
  const description = param.description ? `: ${cell(param.description)}` : '';

  return `\`${param.name}\` (${paramType(param)})${description}`;
}

function describeBlock(name: string, block: BlockInfo): string[] {
  const label = name === 'default' ? 'default block' : `\`<:${name}>\``;
  const lines = [`- ${label}${block.description ? `: ${cell(block.description)}` : ''}`];

  for (const param of block.params) {
    if (isBlockParam(param)) {
      lines.push(`  - yields ${describeParam(param)}`);
    } else {
      lines.push('  - yields a hash:');

      for (const [key, entry] of Object.entries(param)) {
        lines.push(`    - \`${key}\`: ${paramType(entry)}`);
      }
    }
  }

  return lines;
}

/** The signature as Markdown, in place of the props table React docgen gives Storybook. */
export function apiDescription(signature: ComponentSignature): string {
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
      ['## Blocks', '', ...blocks.flatMap(([name, block]) => describeBlock(name, block))].join('\n')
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

/** The absolute path of the component a story file documents, if it imports one. */
export function componentFileOf(parsed: StoryFile | undefined): string | undefined {
  return parsed?.component.file ? path.resolve(parsed.component.file) : undefined;
}

/** The absolute paths of the files the meta's `subcomponents` come from. */
export function subcomponentFilesOf(parsed: StoryFile | undefined): string[] {
  return Object.values(parsed?.subcomponents ?? {}).flatMap(({ file }) =>
    file ? [path.resolve(file)] : []
  );
}

/** A story file's component, as agents read it. */
export interface ComponentDocs {
  name: string;
  description?: string;
  import?: string;
  apiDescription?: string;
  signature?: ComponentSignature;
}

/**
 * `signatures` are those of the component's file. `fallbackName` names a
 * component the story file doesn't import: the last segment of its title.
 */
export function describeComponent(
  parsed: StoryFile | undefined,
  signatures: Record<string, ComponentSignature> | undefined,
  fallbackName: string
): ComponentDocs {
  const componentFile = componentFileOf(parsed);
  const signatureName = parsed?.component.signatureName;
  const signature = signatureName ? signatures?.[signatureName] : undefined;
  // Only a default export's real name needs the component file; any other
  // export is invoked by its signature name.
  const name =
    parsed?.component.name ??
    (signatureName && signatureName !== Default ? signatureName : undefined) ??
    parsed?.meta.component ??
    fallbackName;

  return {
    name,
    description: parsed?.docs.description,
    // Under the name the story file's templates use.
    import: componentFile
      ? importStatement(
          componentFile,
          parsed?.meta.component ?? name,
          parsed?.component.importedName
        )
      : undefined,
    apiDescription: signature ? apiDescription(signature) : undefined,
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

  const componentFiles = new Set(storyFiles.values().map(componentFileOf).filter(Boolean));
  const signatures = byAbsolutePath(
    await runTypeDoc(componentFiles.values().toArray() as string[])
  );
  const components: Record<string, ComponentManifest> = {};

  for (const [file, group] of byStoryFile) {
    const parsed = storyFiles.get(file);
    const [first] = group as [IndexEntry, ...IndexEntry[]];

    // Docs-only pages (a standalone MDX file) document no component.
    if (group.every((entry) => entry.type !== 'story')) continue;

    const id = componentId(first.id);
    const componentFile = componentFileOf(parsed);
    const { signature, ...component } = describeComponent(
      parsed,
      componentFile ? signatures.get(componentFile) : undefined,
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
