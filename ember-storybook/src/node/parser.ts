import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { Preprocessor } from 'content-tag';
import { parseSync, Visitor } from 'oxc-parser';
import { sanitize, storyNameFromExport } from 'storybook/internal/csf';
import { loadCsf, type StaticMeta, type StaticStory } from 'storybook/internal/csf-tools';

import { Default, type ExportedName, normalizeFilePath } from './shared';
import {
  docsDescription,
  hidesArgs,
  hidesProperty,
  type ListedComponents,
  listedComponents,
  mergeArgs,
  propertyNames,
  readsAllArgs,
  staticProperties,
  unwrap
} from './static-value';

import type {
  AssignmentTargetProperty,
  BindingProperty,
  ExportSpecifier,
  ObjectProperty,
  Program,
  VariableDeclarator
} from 'oxc-parser';

/**
 * A map with contents of a component file:
 *
 * - `key`: The component name in the file
 * - `value`:
 *   - `string`: The exported component name
 *   - `undefined`: Not exported
 *   - `Default`: default export
 */
export type ComponentMap = Record<ExportedName, string>;

export function readAndPreprocess(filePath: string): { rawCode: string; processedCode: string } {
  const rawCode = readFileSync(filePath, 'utf8');

  if (!filePath.endsWith('.gts') && !filePath.endsWith('.gjs')) {
    return { rawCode, processedCode: rawCode };
  }

  const pp = new Preprocessor();
  const result = pp.process(rawCode, { filename: filePath });

  return { rawCode, processedCode: result.code };
}

export function parseProcessedCode(processedCode: string, filePath: string): Program {
  return parseSync(filePath, processedCode, {
    lang: filePath.endsWith('.gts') || filePath.endsWith('.ts') ? 'ts' : 'js',
    sourceType: 'module'
  }).program;
}

/**
 * Result of parsing a story file, covering all subsystem needs.
 */
export interface StoryFile {
  meta: StaticMeta;
  component: {
    /**
     * Project-relative path to the component file.
     * Set only when the component is imported from a local module.
     */
    file?: string;

    /**
     * The key to look up the component's signature in the component
     * file's signatures record. Matches TypeDoc's deriveComponentName.
     *
     * - `"Greeting"` for `export const Greeting = ...`
     * - `"Card"` for `export { Card as CardExport }`
     * - `"Button"` for `export default class Button ...`
     */
    signatureName?: string;

    /**
     * The name used to invoke the component in generated source.
     * Differs from `signatureName` for default exports, where the
     * signature is keyed by the `__DEFAULT__` sentinel but the real
     * component name (e.g. `"Button"`) is known from the component file.
     */
    name?: string;

    /**
     * What the story file imports: `Default` for a default import, else the
     * export's name. Set with `file`.
     */
    importedName?: string;
  };

  /**
   * `meta.subcomponents`, resolved like `component`, under the name the meta
   * gives each. A member (`List.Item`) has no file or signature name.
   */
  subcomponents: Record<string, StoryFile['component']>;

  /** What of `meta.subcomponents` couldn't be read, as phrases: see `listedComponents`. */
  unreadableSubcomponents: string[];

  stories: (StaticStory & { inlineTemplate?: string })[];

  /**
   * What the source states literally: the meta's and each story's static
   * `args`, and their `parameters.docs.description`. Stories are keyed by id.
   */
  docs: StoryFileDocs;
}

export interface StaticDocs {
  args: Record<string, unknown>;
  /** Every arg the annotations set, static or not; undefined when a spread hides some. */
  argNames?: string[];
  description?: string;
}

export interface StoryFileDocs extends StaticDocs {
  stories: Record<string, StaticDocs>;
}

// ── Private helpers ────────────────────────────────────────────

function firstVarExportName(declarations: VariableDeclarator[]): string | undefined {
  if (declarations.length === 0) return undefined;

  const first = declarations[0];

  if (first.id.type === 'Identifier') return first.id.name;

  return undefined;
}

function firstSpecExportName(specifiers: ExportSpecifier[]): string | undefined {
  if (specifiers.length === 0) return undefined;

  const first = specifiers[0];

  if (first.exported.type === 'Identifier') return first.exported.name;

  return undefined;
}

function firstSpecLocalName(specifiers: ExportSpecifier[]): string | undefined {
  if (specifiers.length === 0) return undefined;

  const first = specifiers[0];

  if (first.local.type === 'Identifier') return first.local.name;

  return undefined;
}

// ── Signature name resolution ──────────────────────────────────

function findSignatureName(
  compMeta: ComponentMap | undefined,
  importedName: string | undefined
): string | undefined {
  if (!compMeta) return undefined;
  if (importedName === Default) return Default;

  return importedName !== undefined && Object.hasOwn(compMeta, importedName)
    ? importedName
    : undefined;
}

// ── Public API ─────────────────────────────────────────────────

/**
 * Parse a component file and return a map of all declarations.
 *
 * Each key is the internal variable/class name, each value is:
 * - `string` for named exports (the export name)
 * - `Default` for `export default`
 * - `undefined` for non-exported declarations
 */
export function parseComponentFile(compPath: string): ComponentMap | undefined {
  let program: Program;

  try {
    const { processedCode } = readAndPreprocess(compPath);

    program = parseProcessedCode(processedCode, compPath);
  } catch {
    return undefined;
  }

  const result: ComponentMap = {};
  const handled = new Set<string>();

  const visitor = new Visitor({
    ExportNamedDeclaration(node) {
      if (node.declaration?.type === 'VariableDeclaration') {
        const name = firstVarExportName(node.declaration.declarations);

        if (name && !handled.has(name)) {
          handled.add(name);
          result[name] = name;
        }
      }

      // Directly exported class components (`export class Foo …`)
      if (
        node.declaration?.type === 'ClassDeclaration' &&
        node.declaration.id?.type === 'Identifier'
      ) {
        const name = node.declaration.id.name;

        if (!handled.has(name)) {
          handled.add(name);
          result[name] = name;
        }
      }

      if (node.specifiers.length > 0) {
        const specExported = firstSpecExportName(node.specifiers);
        const specLocal = firstSpecLocalName(node.specifiers);

        if (specLocal && specExported) {
          handled.add(specLocal);
          result[specExported] = specLocal;
        } else if (specExported) {
          handled.add(specExported);
          result[specExported] = specExported;
        }
      }
    },

    VariableDeclaration(node) {
      const name = firstVarExportName(node.declarations);

      if (name && !handled.has(name)) {
        handled.add(name);
        // result[name] = undefined;
      }
    },

    ExportDefaultDeclaration(node) {
      const decl = node.declaration;

      let internalName: string | undefined;

      if (decl.type === 'ClassDeclaration' && decl.id?.type === 'Identifier') {
        internalName = decl.id.name;
      } else if (decl.type === 'Identifier') {
        internalName = decl.name;
      }

      if (internalName && !handled.has(internalName)) {
        handled.add(internalName);
        result[Default] = internalName;
      }
    }
  });

  visitor.visit(program);

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Resolve a component import to a file on disk.
 *
 * Only relative specifiers can be resolved here: subpath aliases (e.g.
 * `#app/templates/outer.gts`) and bare package specifiers need the project's
 * `tsconfig` `paths` / `imports` map, which this parser does not load. Returning
 * `undefined` is important — feeding an unresolved path to TypeDoc as an entry
 * point aborts extraction for *every* story, not just this one.
 */
function resolveLocalComponentFile(storyPath: string, source: string): string | undefined {
  if (!source.startsWith('.')) {
    return undefined;
  }

  const resolved = path.resolve(path.dirname(storyPath), source);

  return existsSync(resolved) ? normalizeFilePath(resolved) : undefined;
}

type AnyProperty = ObjectProperty | AssignmentTargetProperty | BindingProperty;

function isKey(node: AnyProperty, name: string): boolean {
  return !node.computed && node.key.type === 'Identifier' && node.key.name === name;
}

/** Whether an object property is a `render` (`render: …` or `render() { … }`). */
function isRenderKey(node: AnyProperty): boolean {
  return isKey(node, 'render');
}

/**
 * The local function a `render` refers to: `render: renderX` → `renderX`,
 * `render: makeRender(…)` → `makeRender`.
 */
function referencedFunctionName(node: unknown): string | undefined {
  let current = node;

  // Unwrap calls, curried ones included: `makeRender(a)(b)` → `makeRender`
  while (
    typeof current === 'object' &&
    current !== null &&
    'type' in current &&
    current.type === 'CallExpression' &&
    'callee' in current
  ) {
    current = current.callee;
  }

  if (
    typeof current === 'object' &&
    current !== null &&
    'type' in current &&
    current.type === 'Identifier' &&
    'name' in current &&
    typeof current.name === 'string'
  ) {
    return current.name;
  }

  return undefined;
}

/** The component a story file's `localName` is imported as: its file and the key of its signature. */
function resolveComponent(
  storyPath: string,
  localName: string,
  importMap: Map<string, { source: string; importedName: string | undefined }>
): StoryFile['component'] {
  const importInfo = importMap.get(localName);
  const compPath = importInfo && resolveLocalComponentFile(storyPath, importInfo.source);

  if (!importInfo || !compPath) {
    // Not a local relative import (alias or bare specifier), or the file does not
    // exist. No signature can be extracted from it, so report the local name.
    return { signatureName: localName };
  }

  const compMeta = parseComponentFile(compPath);
  const signatureName = findSignatureName(compMeta, importInfo.importedName);

  return {
    file: compPath,
    signatureName: signatureName ?? localName,
    name: signatureName === Default ? (compMeta?.[Default] ?? localName) : undefined,
    importedName: importInfo.importedName
  };
}

/**
 * Parse a story file and return metadata about the component it references,
 * including template sources for each named story export.
 */
export function parseStoryFile(storyPath: string): StoryFile | undefined {
  const { processedCode } = readAndPreprocess(storyPath);

  // ── 1. CSF parsing — gives meta, story IDs, local names ──
  let meta: StaticMeta | undefined = {};
  let stories: (StaticStory & { inlineTemplate?: string })[] = [];
  // The meta's variable (`const meta = preview.meta({ … })`), its `render`, and
  // the annotations each story export sets itself.
  let metaVariableName: string | undefined;
  let metaRender: unknown;
  let storyAnnotations: Record<string, Record<string, unknown> | undefined> = {};
  let docs: StoryFileDocs = { args: {}, stories: {} };
  let metaSubcomponents: ListedComponents = { components: {}, unreadable: [] };

  try {
    const csf = loadCsf(processedCode, {
      fileName: storyPath,
      makeTitle: (userTitle: string | undefined) => userTitle ?? 'unknown'
    });
    const parsed = csf.parse();

    meta = parsed.meta;
    stories = parsed.stories;
    metaVariableName = csf._metaVariableName;
    metaRender = csf._metaAnnotations.render;
    metaSubcomponents = listedComponents(csf._metaAnnotations.subcomponents);

    // A spread, a computed key or a quoted `'subcomponents'` after it may
    // replace all of it.
    if ('subcomponents' in csf._metaAnnotations && hidesProperty(csf._metaNode, 'subcomponents')) {
      metaSubcomponents = {
        components: {},
        unreadable: ['a spread or key after it in the meta, which may replace it']
      };
    }

    storyAnnotations = csf._storyAnnotations;

    const metaHidesArgs = hidesArgs(csf._metaNode);

    docs = {
      args: metaHidesArgs ? {} : staticProperties(csf._metaAnnotations.args),
      argNames: metaHidesArgs ? undefined : propertyNames(csf._metaAnnotations.args),
      description: docsDescription(csf._metaAnnotations.parameters, 'component'),
      // Keyed by export name: a story's `name` is its display name
      // (`WithLayer` -> "With Layer").
      stories: Object.fromEntries(
        Object.entries(csf._stories).map(([exportName, story]) => {
          const annotations = csf._storyAnnotations[exportName] ?? {};
          const readsAll = readsAllArgs(csf._storyExports[exportName]);

          return [
            story.id,
            {
              args: readsAll ? staticProperties(annotations.args) : {},
              argNames: readsAll ? propertyNames(annotations.args) : undefined,
              description: docsDescription(annotations.parameters, 'story')
            }
          ];
        })
      )
    };
  } catch {
    // CSF parsing failed — return partial result
  }

  // ── 2. Oxc walk — imports + inline templates ──
  const program = parseProcessedCode(processedCode, storyPath);
  const importMap = new Map<string, { source: string; importedName: string | undefined }>();
  const exportStack: ((StaticStory & { inlineTemplate?: string }) | undefined)[] = [];
  const storiesByExport = new Map<string, StaticStory & { inlineTemplate?: string }>();
  // `export const RTL = LTR.extend({ … })` → RTL → LTR
  const extendedStories = new Map<string, string>();
  // Each exported declaration's story, which the templates inside it are for
  const exportedDeclarators = new Map<
    VariableDeclarator,
    (StaticStory & { inlineTemplate?: string }) | undefined
  >();
  // Inside the meta's declaration (`export default { … }` or the meta variable),
  // and inside its `render`
  let metaDepth = 0;
  let metaRenderDepth = 0;
  // Inside `decorators`, whose templates only wrap what a story renders
  let decoratorsDepth = 0;
  let metaTemplate: string | undefined;

  // Top-level declarations a `render` can refer to (`function renderX(args) { … }`,
  // `const makeRender = (…) => (args) => …`, a non-exported story), with the
  // first template each contains.
  const helpers: { name: string; start: number; end: number }[] = [];
  const helperTemplates = new Map<string, string>();

  for (const statement of program.body) {
    if (statement.type === 'FunctionDeclaration' && statement.id) {
      helpers.push({ name: statement.id.name, start: statement.start, end: statement.end });
    } else if (statement.type === 'VariableDeclaration') {
      for (const declarator of statement.declarations) {
        if (declarator.id.type === 'Identifier') {
          helpers.push({ name: declarator.id.name, start: declarator.start, end: declarator.end });
        }
      }
    }
  }

  const isMetaDeclarator = (node: VariableDeclarator) =>
    metaVariableName !== undefined &&
    node.id.type === 'Identifier' &&
    node.id.name === metaVariableName;

  const visitor = new Visitor({
    ImportDeclaration(node) {
      for (const spec of node.specifiers) {
        const importedName =
          spec.type === 'ImportDefaultSpecifier'
            ? Default
            : spec.type === 'ImportSpecifier'
              ? spec.imported.type === 'Identifier'
                ? spec.imported.name
                : spec.imported.value
              : undefined;

        importMap.set(spec.local.name, { source: node.source.value, importedName });
      }
    },

    ExportNamedDeclaration(node) {
      if (node.declaration?.type !== 'VariableDeclaration') return;

      for (const declarator of node.declaration.declarations) {
        if (declarator.id.type !== 'Identifier') continue;

        const name = (declarator.id as { name: string }).name;
        // Storybook builds the story id from the export name split into words
        // (`WithLongName` -> `with-long-name`), not from the raw export name.
        const suffix = `--${sanitize(storyNameFromExport(name))}`;
        const story = stories.find(
          (s) => (s.localName ?? s.name) === name || s.id.endsWith(suffix)
        );

        if (story) storiesByExport.set(name, story);

        const init = unwrap(declarator.init);

        if (
          init?.type === 'CallExpression' &&
          init.callee.type === 'MemberExpression' &&
          !init.callee.computed &&
          init.callee.object.type === 'Identifier' &&
          init.callee.property.type === 'Identifier' &&
          init.callee.property.name === 'extend'
        ) {
          extendedStories.set(name, init.callee.object.name);
        }

        exportedDeclarators.set(declarator, story);
      }
    },

    ExportDefaultDeclaration() {
      metaDepth++;
    },

    'ExportDefaultDeclaration:exit'() {
      metaDepth--;
    },

    VariableDeclarator(node) {
      if (isMetaDeclarator(node)) metaDepth++;
      if (exportedDeclarators.has(node)) exportStack.push(exportedDeclarators.get(node));
    },

    'VariableDeclarator:exit'(node) {
      if (isMetaDeclarator(node)) metaDepth--;
      if (exportedDeclarators.has(node)) exportStack.pop();
    },

    Property(node) {
      if (metaDepth > 0 && isRenderKey(node)) metaRenderDepth++;
      if (isKey(node, 'decorators')) decoratorsDepth++;
    },

    'Property:exit'(node) {
      if (metaDepth > 0 && isRenderKey(node)) metaRenderDepth--;
      if (isKey(node, 'decorators')) decoratorsDepth--;
    },

    CallExpression(node) {
      if (node.callee.type !== 'Identifier') return;
      if (!node.callee.name.startsWith('template_')) return;
      if (node.arguments.length === 0) return;
      if (decoratorsDepth > 0) return;

      const firstArg = node.arguments[0];

      if (firstArg.type !== 'TemplateLiteral') return;

      const raw = firstArg.quasis[0]?.value?.raw;

      if (!raw) return;

      if (metaDepth > 0) {
        if (metaRenderDepth > 0) metaTemplate ??= raw;

        return;
      }

      const currentStory = exportStack.at(-1);

      if (currentStory) {
        currentStory.inlineTemplate ??= raw;

        return;
      }

      const helper = helpers.find((h) => node.start >= h.start && node.end <= h.end);

      if (helper && !helperTemplates.has(helper.name)) helperTemplates.set(helper.name, raw);
    }
  });

  visitor.visit(program);

  // A `render` that refers to a helper (`render: renderX`, `render: makeRender(…)`)
  const helperTemplate = (render: unknown) => {
    const name = referencedFunctionName(render);

    return name === undefined ? undefined : helperTemplates.get(name);
  };

  // A story renders its own `render`, or else the one it inherits: from the
  // story it `extend()`s, or else from the meta. Show that template.
  const inheritedTemplate = (name: string, seen: Set<string>): string | undefined => {
    const story = storiesByExport.get(name);

    if (story?.inlineTemplate) return story.inlineTemplate;
    // A story declared without an export, extended by an exported one
    if (!story && helperTemplates.has(name)) return helperTemplates.get(name);

    const render = storyAnnotations[name]?.render;

    if (render) return helperTemplate(render);

    const base = extendedStories.get(name);

    if (base && !seen.has(base)) {
      seen.add(base);

      return inheritedTemplate(base, seen);
    }

    return metaRender ? (metaTemplate ?? helperTemplate(metaRender)) : undefined;
  };

  for (const [name, story] of storiesByExport) {
    story.inlineTemplate ??= inheritedTemplate(name, new Set([name]));
  }

  // A story's args include those it inherits through `extend()`. Their names
  // are unknown where a spread, or a story without docs, hides some.
  const inheritedArgs = (name: string, seen: Set<string>): StaticDocs => {
    const id = storiesByExport.get(name)?.id;

    if (id === undefined || !Object.hasOwn(docs.stories, id)) return { args: {} };

    const own = docs.stories[id];
    const base = extendedStories.get(name);

    if (!base || seen.has(base)) return { args: own.args, argNames: own.argNames };

    const inherited = inheritedArgs(base, seen.add(base));

    return {
      args: mergeArgs(inherited.args, own.args, own.argNames),
      argNames:
        inherited.argNames && own.argNames
          ? [...new Set([...inherited.argNames, ...own.argNames])]
          : undefined
    };
  };

  const storyArgs = [...storiesByExport]
    .filter(([, story]) => Object.hasOwn(docs.stories, story.id))
    .map(([name, story]) => [story.id, inheritedArgs(name, new Set([name]))] as const);

  for (const [id, { args, argNames }] of storyArgs) {
    Object.assign(docs.stories[id], { args, argNames });
  }

  // ── 3. Resolve component ──
  const subcomponents = Object.fromEntries(
    Object.entries(metaSubcomponents.components).map(([name, localName]) => [
      name,
      localName === undefined ? {} : resolveComponent(storyPath, localName, importMap)
    ])
  );

  return {
    meta,
    component: meta.component ? resolveComponent(storyPath, meta.component, importMap) : {},
    subcomponents,
    unreadableSubcomponents: metaSubcomponents.unreadable,
    stories,
    docs
  };
}
