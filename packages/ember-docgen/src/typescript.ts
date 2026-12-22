import path from 'node:path';

import { createDocgenHost } from './ember-host';

import {
  COMPONENT_BASE_NAME,
  COMPONENT_MODULE,
  GLINT_TEMPLATE_MODULE,
  GLINT_WRAPPER_EXPORTS,
  SIGNATURE_WRAPPER_EXPORTS,
  TEMPLATE_ONLY_MODULE
} from './modules';

import { unwrapBlockParams } from './block-params';
import { resolveTsconfigFile } from './config';
import { Default } from './signature';

import type {
  ArgInfo,
  ArgTypeInfo,
  BlockInfo,
  BlockParam,
  ComponentSignature,
  ComponentSignatureMap,
  DocgenOptions,
  HashBlockParam
} from './signature';
import type TS from 'typescript';

// eslint-disable-next-line @typescript-eslint/no-require-imports, unicorn/prefer-module --
// CJS interop, mirrors config.ts
const ts = require('typescript') as typeof TS;

// ── Constants ──────────────────────────────────────────────────

/** Type wrappers around block-param components that carry bound-args info. */
const BOUND_ARGS_WRAPPER = 'WithBoundArgs';

/** Component wrappers whose type argument may reference a component (`typeof X`). */
const COMPONENT_WRAPPER_NAMES = new Set(['ComponentLike', 'TOC', 'TemplateOnlyComponent', 'Invokable']);

interface ExtractContext {
  program: TS.Program;
  checker: TS.TypeChecker;
  /** tsconfig directory — anchor for relative output paths */
  base: string;
  /** Absolute declaration files the known component modules resolve to */
  knownModules: Record<'templateOnly' | 'glint' | 'component', string | undefined>;
}

// ── Program setup ──────────────────────────────────────────────

function isEmberTemplate(file: string): boolean {
  return file.endsWith('.gts') || file.endsWith('.gjs');
}

function normalizeReflectionPath(fileName: string): string {
  return fileName.replace(/\.(gts|gjs)\.ts$/, '.$1');
}

function relativeKey(ctx: ExtractContext, fileName: string): string {
  const abs = normalizeReflectionPath(fileName);
  const rel = path.isAbsolute(abs) ? path.relative(ctx.base, abs) : abs;

  return rel.split(path.sep).join('/');
}

function readCompilerOptions(
  opts?: DocgenOptions
): ReturnType<typeof ts.getParsedCommandLineOfConfigFile> {
  const file = resolveTsconfigFile(opts);

  if (!file) return undefined;

  return ts.getParsedCommandLineOfConfigFile(file, {}, ts.sys as never);
}

function rootName(file: string): string {
  return isEmberTemplate(file) ? `${file}.ts` : file;
}

function createProgram(files: string[], opts?: DocgenOptions) {
  const commandLine = readCompilerOptions(opts);

  if (!commandLine) return undefined;

  const options = commandLine.options;
  const host = createDocgenHost(ts.createCompilerHost(options, /* setParentNodes */ true), ts);

  return ts.createProgram({ rootNames: files.map(rootName), options, host });
}

type SourceFileCache = Map<string, { modified: number; sourceFile: TS.SourceFile }>;

/**
 * Hands out the same parsed source file until the file on disk changes, so the
 * next program skips parsing and binding it. A file the host can't read or
 * preprocess (deleted, or a template that doesn't parse) counts as missing
 * rather than failing the whole program.
 */
function createCachingHost(host: TS.CompilerHost, cache: SourceFileCache): TS.CompilerHost {
  const getSourceFile: TS.CompilerHost['getSourceFile'] = (fileName, ...rest) => {
    const modified = ts.sys.getModifiedTime?.(normalizeReflectionPath(fileName))?.getTime() ?? 0;
    const cached = cache.get(fileName);

    if (cached?.modified === modified) return cached.sourceFile;

    cache.delete(fileName);

    try {
      const sourceFile = host.getSourceFile(fileName, ...rest);

      if (sourceFile) cache.set(fileName, { modified, sourceFile });

      return sourceFile;
    } catch {
      return undefined;
    }
  };

  // The docgen host is a Proxy that adds members on access, which a spread would drop.
  return new Proxy(host, {
    get: (target, prop, receiver) =>
      prop === 'getSourceFile' ? getSourceFile : Reflect.get(target, prop, receiver)
  });
}

export interface DocgenSession {
  /** `parseSignatures` for these files, reusing the files earlier calls parsed. */
  parseSignatures(files: string[]): ComponentSignatureMap;
}

/**
 * For callers that ask for a few files at a time, such as a docgen server
 * extracting one component per request. Each call builds a program over the
 * files asked for, reusing the parsed and bound files of earlier calls that
 * haven't changed since; module resolution and type checking run again.
 */
export function createDocgenSession(opts?: DocgenOptions): DocgenSession | undefined {
  const tsconfig = resolveTsconfigFile(opts);
  const commandLine = readCompilerOptions(opts);

  if (!tsconfig || !commandLine) return undefined;

  const { options } = commandLine;
  const cache: SourceFileCache = new Map();

  return {
    parseSignatures(files) {
      if (files.length === 0) return {};

      // A new host each time: the Ember host keeps a template's content for its lifetime.
      const host = createCachingHost(
        createDocgenHost(ts.createCompilerHost(options, /* setParentNodes */ true), ts),
        cache
      );
      const program = ts.createProgram({ rootNames: files.map(rootName), options, host });

      return extractSignatures(program, files, path.dirname(tsconfig));
    }
  };
}

// ── Origin tracing ─────────────────────────────────────────────

type ModuleFamily = 'templateOnly' | 'glint' | 'component';

/**
 * Resolve the known component modules once per run, relative to one of the
 * entry files. Yields the absolute declaration file each specifier
 * resolves to (used for origin checks on canonical symbols).
 */
function resolveKnownModules(
  program: TS.Program,
  anchorFile: string
): ExtractContext['knownModules'] {
  const options = program.getCompilerOptions();
  const host = {
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories
  };

  const resolve = (specifier: string): string | undefined =>
    ts.resolveModuleName(specifier, anchorFile, options, host).resolvedModule?.resolvedFileName;

  // Some specifiers (notably `@ember/component/template-only`) may be
  // provided as ambient module declarations — e.g. by
  // `@glint/ember-tsc/types` — instead of resolvable packages. Locate the
  // declaring source file so origin checks still succeed.
  const checker = program.getTypeChecker();

  const resolveAmbient = (specifier: string): string | undefined => {
    for (const symbol of checker.getAmbientModules()) {
      const name = symbol.name.replaceAll('\'', '').replaceAll('"', '');

      if (name !== specifier) continue;

      return symbol.declarations?.[0]?.getSourceFile().fileName;
    }

    return undefined;
  };

  const withAmbientFallback =
    (specifier: string) =>
      (resolved: string | undefined): string | undefined =>
        resolved ?? resolveAmbient(specifier);

  return {
    templateOnly: withAmbientFallback(TEMPLATE_ONLY_MODULE)(resolve(TEMPLATE_ONLY_MODULE)),
    glint: withAmbientFallback(GLINT_TEMPLATE_MODULE)(resolve(GLINT_TEMPLATE_MODULE)),
    component: withAmbientFallback(COMPONENT_MODULE)(resolve(COMPONENT_MODULE))
  };
}

/** Follow alias symbols until the canonical declaration symbol. */
function canonicalSymbol(symbol: TS.Symbol | undefined, checker: TS.TypeChecker) {
  let current = symbol;
  const visited = new Set<TS.Symbol>();

  for (; ;) {
    if (!current || visited.has(current)) return current;

    visited.add(current);

    if ((current.flags & ts.SymbolFlags.Alias) === 0) return current;

    const aliased = checker.getAliasedSymbol(current);

    if (aliased === current) return aliased;

    current = aliased;
  }
}

function inSameDirectory(file: string | undefined, resolvedModule: string | undefined): boolean {
  if (!file || !resolvedModule) return false;

  return path.dirname(path.resolve(file)) === path.dirname(path.resolve(resolvedModule));
}

/**
 * Which known module family a canonical symbol originates from — verified
 * by its declaration's source file against the resolved module paths and
 * by its canonical export name.
 */
function originFamily(symbol: TS.Symbol | undefined, ctx: ExtractContext): ModuleFamily | undefined {
  const canonical = canonicalSymbol(symbol, ctx.checker);

  if (!canonical) return undefined;

  const exportedName = String(canonical.escapedName ?? canonical.name ?? '');

  for (const declaration of canonical.getDeclarations() ?? []) {
    const file = declaration.getSourceFile()?.fileName;

    if (
      inSameDirectory(file, ctx.knownModules.templateOnly) &&
      SIGNATURE_WRAPPER_EXPORTS.includes(exportedName)
    ) {
      return 'templateOnly';
    }

    if (
      inSameDirectory(file, ctx.knownModules.glint) &&
      GLINT_WRAPPER_EXPORTS.includes(exportedName)
    ) {
      return 'glint';
    }

    if (
      inSameDirectory(file, ctx.knownModules.component) &&
      (exportedName === COMPONENT_BASE_NAME || exportedName === 'default')
    ) {
      return 'component';
    }
  }

  return undefined;
}

function isSignatureWrapperSymbol(symbol: TS.Symbol | undefined, ctx: ExtractContext): boolean {
  const family = originFamily(symbol, ctx);

  return family === 'templateOnly' || family === 'glint';
}

/** All wrapper type-reference nodes of a variable declarator. */
function wrapperReferenceNodes(declaration: TS.VariableDeclaration): TS.TypeReferenceNode[] {
  const nodes: TS.TypeReferenceNode[] = [];

  const annotation = declaration.type;

  if (annotation && ts.isTypeReferenceNode(annotation)) {
    nodes.push(annotation);
  }

  // Walk `as` / `satisfies` chains on the initializer
  let current = declaration.initializer;

  while (current) {
    if (ts.isAsExpression(current)) {
      if (ts.isTypeReferenceNode(current.type)) {
        nodes.push(current.type);
      }

      current = current.expression;
    } else if (ts.isSatisfiesExpression(current)) {
      if (ts.isTypeReferenceNode(current.type)) {
        nodes.push(current.type);
      }

      current = current.expression;
    } else {
      break;
    }
  }

  return nodes;
}


// ── Symbol helpers ─────────────────────────────────────────────

/** Documentation summary text of a symbol. */
function symbolDescription(symbol: TS.Symbol, ctx: ExtractContext): string {
  return symbol
    .getDocumentationComment(ctx.checker)
    .filter((part) => part.kind === 'text')
    .map((part) => part.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Value of a `@default` / `@defaultValue` JSDoc tag. */
function symbolDefaultValue(symbol: TS.Symbol): string | undefined {
  for (const tag of symbol.getJsDocTags()) {
    if (tag.name === 'default' || tag.name === 'defaultValue') {
      return (tag.text ?? []).map((part) => part.text).join('').trim();
    }
  }

  return undefined;
}

function literalValue(type: TS.Type): string | undefined {
  if ((type.flags & ts.TypeFlags.Literal) !== 0) {
    return String((type as TS.LiteralType).value);
  }

  return undefined;
}

function isStringLiteralUnion(type: TS.Type): string[] | undefined {
  if ((type.flags & ts.TypeFlags.Union) === 0) return undefined;

  const values: string[] = [];

  for (const constituent of (type as TS.UnionType).types) {
    if ((constituent.flags & ts.TypeFlags.StringLiteral) === 0) return undefined;

    values.push(String((constituent as TS.LiteralType).value));
  }

  return values.length > 0 ? values : undefined;
}

function isCallable(type: TS.Type): boolean {
  return type.getCallSignatures().length > 0;
}

function isTuple(type: TS.Type): boolean {
  return (
    (type.flags & ts.TypeFlags.Object) !== 0 &&
    ((type as TS.ObjectType).objectFlags & ts.ObjectFlags.Tuple) !== 0
  );
}

function isArray(type: TS.Type): boolean {
  if (
    (type.flags & ts.TypeFlags.Object) === 0 ||
    ((type as TS.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0
  ) {
    return false;
  }

  const target = (type as TS.TypeReference).target?.symbol;

  return String(target?.escapedName ?? target?.name ?? '') === 'Array';
}

// ── Arg-type serialization ─────────────────────────────────────

const STRUCTURAL_OBJECT_FLAGS =
  ts.ObjectFlags.Class |
  ts.ObjectFlags.Interface |
  ts.ObjectFlags.Anonymous |
  ts.ObjectFlags.Mapped |
  ts.ObjectFlags.Reference;

/** An object type, or an intersection of object types (`Button & { tooltip?: … }`). */
function isStructuralObject(type: TS.Type): boolean {
  if ((type.flags & ts.TypeFlags.Intersection) !== 0) {
    return (type as TS.IntersectionType).types.every((member) => isStructuralObject(member));
  }

  return (
    (type.flags & ts.TypeFlags.Object) !== 0 &&
    ((type as TS.ObjectType).objectFlags & STRUCTURAL_OBJECT_FLAGS) !== 0
  );
}

/**
 * Declared in TypeScript's own lib files (`Date`, `HTMLElement`, …): not worth unfolding. A
 * dependency may add to one, as flatpickr adds to `HTMLElement`, so one declaration there is
 * enough. TypeScript 6's lib files no longer say `no-default-lib`, so ask the program.
 */
function isDefaultLibType(type: TS.Type, ctx: ExtractContext): boolean {
  const declarations = (type.aliasSymbol ?? type.getSymbol())?.declarations ?? [];

  return declarations.some((declaration) =>
    ctx.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
  );
}

function buildArgTypeInfo(input: TS.Type, ctx: ExtractContext, depth = 0): ArgTypeInfo {
  // Optional members carry `| undefined` — classify the underlying type
  let type = input;

  if (
    (type.flags & ts.TypeFlags.Union) !== 0 &&
    ((type as TS.UnionType).types.some((t) => (t.flags & ts.TypeFlags.Undefined) !== 0) ||
      (type as TS.UnionType).types.some((t) => (t.flags & ts.TypeFlags.Null) !== 0))
  ) {
    const stripped = ctx.checker.getNonNullableType(type);

    if (stripped !== type) {
      type = stripped;
    }
  }

  const raw = ctx.checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation);

  if ((type.flags & ts.TypeFlags.StringLike) !== 0) {
    return { category: 'string', raw };
  }

  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) {
    return { category: 'number', raw };
  }

  if ((type.flags & ts.TypeFlags.BooleanLike) !== 0) {
    return { category: 'boolean', raw };
  }

  const literals = isStringLiteralUnion(type);

  if (literals) {
    return { category: 'enum', raw, options: literals };
  }

  if (isCallable(type)) {
    return { category: 'function', raw };
  }

  if (isTuple(type)) {
    return { category: 'array', raw, elementType: { category: 'other', raw } };
  }

  if (isArray(type)) {
    const elementType = (type as TS.TypeReference).typeArguments?.[0];

    return {
      category: 'array',
      raw,
      elementType: elementType
        ? buildArgTypeInfo(elementType, ctx, depth + 1)
        : { category: 'other', raw: 'unknown' }
    };
  }

  if (depth < 3 && isStructuralObject(type) && !isDefaultLibType(type, ctx)) {
    const properties: Record<string, ArgInfo> = {};

    for (const prop of ctx.checker.getPropertiesOfType(type)) {
      if ((prop.flags & ts.SymbolFlags.Method) !== 0) continue;
      if (!prop.declarations?.[0]) continue;

      // Built like a top-level arg, so the property keeps its optionality, description and default.
      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- hoisted
      properties[prop.name] = buildArgInfo(prop, ctx, depth + 1);
    }

    if (Object.keys(properties).length > 0) {
      return { category: 'object', raw, properties };
    }
  }

  return { category: 'other', raw };
}

function symbolType(symbol: TS.Symbol, ctx: ExtractContext): TS.Type | undefined {
  const location =
    symbol.declarations?.[0] ?? ({ kind: ts.SyntaxKind.SourceFile } as unknown as TS.Node);

  return ctx.checker.getTypeOfSymbolAtLocation(symbol, location);
}

function buildArgInfo(prop: TS.Symbol, ctx: ExtractContext, depth = 0): ArgInfo {
  const type = symbolType(prop, ctx);

  return {
    type: type ? buildArgTypeInfo(type, ctx, depth) : { category: 'other', raw: 'unknown' },
    required: (prop.flags & ts.SymbolFlags.Optional) === 0,
    description: symbolDescription(prop, ctx),
    defaultValue: symbolDefaultValue(prop)
  };
}

// ── Block params ───────────────────────────────────────────────

function extractStringLiterals(node: TS.TypeNode): string[] {
  if (ts.isLiteralTypeNode(node)) {
    const literal = node.literal;

    if (ts.isStringLiteral(literal) || ts.isNoSubstitutionTemplateLiteral(literal)) {
      return [literal.text];
    }

    return [];
  }

  if (ts.isUnionTypeNode(node)) {
    return node.types.flatMap((t) => extractStringLiterals(t));
  }

  return [];
}

/** Export name under which `declaration` is visible in its own source file. */
function exportNameForDeclaration(
  sourceFile: TS.SourceFile,
  declaration: TS.Declaration,
  ctx: ExtractContext
): string | undefined {
  const moduleSymbol = ctx.checker.getSymbolAtLocation(sourceFile);

  if (!moduleSymbol) return undefined;

  for (const exported of ctx.checker.getExportsOfModule(moduleSymbol)) {
    for (const exportedDeclaration of exported.getDeclarations() ?? []) {
      if (exportedDeclaration === declaration) {
        return exported.name === 'default' ? Default : exported.name;
      }
    }
  }

  return undefined;
}

/** The class a heritage clause names, when it's declared as a class (in source or a `.d.ts`). */
function baseClassDeclaration(
  expression: TS.Expression,
  ctx: ExtractContext
): TS.ClassDeclaration | undefined {
  return canonicalSymbol(ctx.checker.getSymbolAtLocation(expression), ctx.checker)
    ?.getDeclarations()
    ?.find(ts.isClassDeclaration);
}

/**
 * The type argument a class passes to `Component<S>`, directly or through base
 * classes (`class Tabs extends TabsBase<TabsSignature>`, where `TabsBase<S>`
 * extends `Component<S>`): `null` when it extends `Component` without one, or
 * with one this can't work out, and `undefined` when it doesn't extend
 * `Component`. In a base class, its own type parameter stands for what the
 * subclass passes for it, or else its default. The checker's public API can't
 * put a type in for a parameter inside a larger type (`Component<S & Extra>`,
 * `Component<{ Args: A }>`, a default that names another parameter), so those
 * give `null` rather than the parameter's constraint.
 */
function componentTypeArgument(
  declaration: TS.ClassDeclaration,
  ctx: ExtractContext,
  typeArguments?: readonly (TS.Type | null)[],
  seen = new Set<TS.ClassDeclaration>()
): TS.Type | null | undefined {
  seen.add(declaration);

  const parameters: readonly TS.TypeParameterDeclaration[] = declaration.typeParameters ?? [];
  // By symbol, not name: a generic callback's or mapped type's own `T` isn't the class's.
  const parameterNamed = (node: TS.Node): TS.TypeParameterDeclaration | undefined => {
    if (!ts.isTypeReferenceNode(node) || node.typeArguments) return undefined;

    const declarations = ctx.checker.getSymbolAtLocation(node.typeName)?.getDeclarations();

    return parameters.find((candidate) => declarations?.includes(candidate));
  };
  const mentionsParameter = (node: TS.Node): boolean =>
    parameterNamed(node) !== undefined ||
    ts.forEachChild(node, (child) => mentionsParameter(child) || undefined) === true;
  // The type a node stands for here, or `null` where it can't be worked out.
  const typeOf = (node: TS.TypeNode): TS.Type | null => {
    if (!typeArguments) return ctx.checker.getTypeAtLocation(node);

    const parameter = parameterNamed(node);

    if (parameter) {
      const given = typeArguments[parameters.indexOf(parameter)];

      if (given !== undefined) return given;
      if (!parameter.default || mentionsParameter(parameter.default)) return null;

      return ctx.checker.getTypeAtLocation(parameter.default);
    }

    return mentionsParameter(node) ? null : ctx.checker.getTypeAtLocation(node);
  };

  for (const clause of declaration.heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;

    for (const heritageType of clause.types) {
      const args = heritageType.typeArguments ?? [];

      if (
        originFamily(ctx.checker.getSymbolAtLocation(heritageType.expression), ctx) ===
        'component'
      ) {
        return args[0] ? typeOf(args[0]) : null;
      }

      const base = baseClassDeclaration(heritageType.expression, ctx);

      if (base && !seen.has(base)) {
        return componentTypeArgument(base, ctx, args.map(typeOf), seen);
      }
    }
  }

  return undefined;
}

/** Whether a declaration is a component: class extends `Component<S>`, itself
 * or through its base classes, or a variable annotated with a signature
 * wrapper (`TOC<S>`, `ComponentLike<S>`, …). */
function isComponentLikeDeclaration(declaration: TS.Declaration, ctx: ExtractContext): boolean {
  if (ts.isClassDeclaration(declaration)) {
    return componentTypeArgument(declaration, ctx) !== undefined;
  }

  if (ts.isVariableDeclaration(declaration)) {
    for (const refNode of wrapperReferenceNodes(declaration)) {
      if (isSignatureWrapperSymbol(ctx.checker.getSymbolAtLocation(refNode.typeName), ctx)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Resolve a name node referencing a component to its source file and
 * export name, following export aliases (`typeof X` where X is imported).
 *
 * Local (non-exported) components resolve to their declaration name and are
 * marked `local` — consumers then name the subcomponent by the yield key.
 */
function resolveComponentNode(
  node: TS.Node,
  ctx: ExtractContext
): { filePath: string; exportName: string; local?: boolean } | undefined {
  const symbol = ctx.checker.getSymbolAtLocation(node);
  const resolved =
    symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0
      ? ctx.checker.getAliasedSymbol(symbol)
      : symbol;

  const declaration = resolved?.declarations?.find(
    (d) =>
      ts.isClassDeclaration(d) || ts.isVariableDeclaration(d) || ts.isExportAssignment(d)
  );

  if (!declaration) return undefined;

  // A bare template file (`<template>…</template>`) compiles to
  // `export default template_…(…)`. Its default export has no class or
  // variable name, so fall back to the module file's own basename.
  if (ts.isExportAssignment(declaration)) {
    const filePath = relativeKey(ctx, declaration.getSourceFile().fileName);

    return { filePath, exportName: Default };
  }

  const declarationFile = declaration.getSourceFile();
  const filePath = relativeKey(ctx, declarationFile.fileName);
  const exportName = exportNameForDeclaration(declarationFile, declaration, ctx);

  if (exportName) return { filePath, exportName };

  // Local (non-exported) component — `typeof X` in a block param. Only its
  // declaration name survives, and only components are worth unfolding.
  const nameNode =
    ts.isClassDeclaration(declaration) || ts.isVariableDeclaration(declaration)
      ? declaration.name
      : undefined;
  const localName = nameNode && ts.isIdentifier(nameNode) ? nameNode.text : undefined;

  if (localName && isComponentLikeDeclaration(declaration, ctx)) {
    return { filePath, exportName: localName, local: true };
  }

  return undefined;
}

/**
 * Detect component references in a block-param type node, including
 * wrappers like `WithBoundArgs<typeof X, 'a' | 'b'>` — reading the
 * declared type so the wrapper identity survives.
 */
function componentRefFromTypeNode(
  node: TS.TypeNode | undefined,
  ctx: ExtractContext
): BlockParam['componentRef'] | undefined {
  if (!node) return undefined;

  if (ts.isParenthesizedTypeNode(node)) {
    return componentRefFromTypeNode(node.type, ctx);
  }

  if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
    for (const t of node.types) {
      const inner = componentRefFromTypeNode(t, ctx);

      if (inner) return inner;
    }

    return undefined;
  }

  if (ts.isTypeQueryNode(node)) {
    return resolveComponentNode(node.exprName, ctx);
  }

  if (ts.isTypeReferenceNode(node)) {
    const args = node.typeArguments ?? [];

    // `WithBoundArgs<typeof X, 'keys'>` — verified against `@glint/template`
    // by import origin (renames transparent). The modifier keeps the
    // canonical export name.
    const boundArgsSymbol = canonicalSymbol(
      ctx.checker.getSymbolAtLocation(node.typeName),
      ctx.checker
    );
    const boundArgsName = String(boundArgsSymbol?.escapedName ?? '');

    if (
      boundArgsName === BOUND_ARGS_WRAPPER &&
      originFamily(ctx.checker.getSymbolAtLocation(node.typeName), ctx) === 'glint' &&
      args.length > 0
    ) {
      for (const arg of args) {
        const inner = componentRefFromTypeNode(arg, ctx);

        if (inner) {
          const typeArgs = args
            .filter((other) => other !== arg)
            .flatMap((other) => extractStringLiterals(other));

          return { ...inner, modifiers: [{ name: BOUND_ARGS_WRAPPER, typeArgs }] };
        }
      }

      return undefined;
    }

    // Other component wrappers (`ComponentLike<typeof X>`, `TOC<…>`,
    // `Invokable<…>`, …): unfold by walking the type arguments for the
    // referenced component. Verified by origin so local type shims named
    // like a wrapper are ignored.
    if (
      COMPONENT_WRAPPER_NAMES.has(boundArgsName) &&
      isSignatureWrapperSymbol(ctx.checker.getSymbolAtLocation(node.typeName), ctx)
    ) {
      for (const arg of args) {
        const inner = componentRefFromTypeNode(arg, ctx);

        if (inner) return inner;
      }

      return undefined;
    }

    return resolveComponentNode(node.typeName, ctx);
  }

  return undefined;
}

/** Documentation text attached directly to a syntax node (e.g. tuple members). */
function nodeDescription(node: TS.Node): string {
  const jsDoc = ts.getJSDocCommentsAndTags(node)
    .filter((n): n is TS.JSDoc => ts.isJSDoc(n))
    .map((n) => (typeof n.comment === 'string' ? n.comment : ''))
    .join(' ');

  return jsDoc.replace(/\s+/g, ' ').trim();
}

/**
 * Unfold a block-param type that references a named non-component type
 * (an interface or type alias like `FormBuilder<DATA>` or `MenuDefaultBlock`)
 * into its members. Recurses into nested non-component types, guarded against
 * cycles via `stack` of `file:name` keys.
 */
function nestedFromTypeNode(
  node: TS.TypeNode | undefined,
  ctx: ExtractContext,
  stack: Set<string>
): BlockInfo['params'] | undefined {
  if (!node) return undefined;

  if (ts.isParenthesizedTypeNode(node)) {
    return nestedFromTypeNode(node.type, ctx, stack);
  }

  if (!ts.isTypeReferenceNode(node)) return undefined;

  // Never unfold a type that is itself a component reference or a component
  // wrapper (WithBoundArgs<typeof X>, ComponentLike<...>, TOC<...>, ...) —
  // those are resolved as componentRefs instead.
  if (componentRefFromTypeNode(node, ctx)) return undefined;

  const symbol = ctx.checker.getSymbolAtLocation(node.typeName);
  const resolved =
    symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0
      ? ctx.checker.getAliasedSymbol(symbol)
      : symbol;

  const declaration = resolved?.declarations?.find(
    (d) => ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d)
  );

  if (!declaration) return undefined;

  // Components are already handled via componentRef — never unfold them here.
  if (isComponentLikeDeclaration(declaration, ctx)) return undefined;

  const key = `${declaration.getSourceFile().fileName}:${resolved!.name}`;

  if (stack.has(key)) return undefined;

  stack.add(key);

  try {
    if (ts.isTypeAliasDeclaration(declaration)) {
      return parseBlockParams(declaration.type, ctx, stack);
    }

    return paramsFromInterfaceMembers(declaration.members, ctx, stack);
  } finally {
    stack.delete(key);
  }
}

/** Build block params from a type alias RHS or interface's own members. */
function paramsFromInterfaceMembers(
  members: TS.NodeArray<TS.TypeElement>,
  ctx: ExtractContext,
  stack: Set<string>
): BlockInfo['params'] {
  const params: BlockInfo['params'] = [];

  for (const member of members) {
    if (!member.name) continue;

    const name = member.name.getText();

    if (ts.isPropertySignature(member)) {
      if (!member.type) continue;

      const symbol = ctx.checker.getSymbolAtLocation(member.name);

      params.push({
        ...blockParamFromNode(name, member.type, ctx, stack),
        description: symbol ? symbolDescription(symbol, ctx) : ''
      });
    } else if (ts.isMethodSignature(member)) {
      params.push({
        name,
        type: ctx.checker.typeToString(ctx.checker.getTypeAtLocation(member)),
        description: '',
        componentRef: undefined,
        nested: undefined
      });
    }
  }

  return params;
}

function blockParamFromNode(
  name: string,
  node: TS.TypeNode,
  ctx: ExtractContext,
  stack: Set<string>
): BlockParam {
  return {
    name,
    type: ctx.checker.typeToString(ctx.checker.getTypeAtLocation(node)),
    description: '',
    componentRef: componentRefFromTypeNode(node, ctx),
    nested: nestedFromTypeNode(node, ctx, stack)
  };
}

/**
 * Params of a single block, derived from its declared tuple/object shape.
 * `elementTypes` are the tuple's element types as a block typed by
 * reference instantiates them, with a generic declaration's type arguments
 * filled in.
 */
function parseBlockParams(
  typeNode: TS.TypeNode,
  ctx: ExtractContext,
  stack: Set<string> = new Set(),
  elementTypes?: readonly TS.Type[]
): BlockInfo['params'] {
  const params: BlockInfo['params'] = [];

  if (ts.isTupleTypeNode(typeNode)) {
    // The tuple's type flattens rest elements, so its instantiated types line
    // up with the declared elements only before the first of them
    const rest = typeNode.elements.findIndex(
      (element) =>
        ts.isRestTypeNode(element) || (ts.isNamedTupleMember(element) && element.dotDotDotToken)
    );
    const instantiated =
      rest === -1
        ? elementTypes?.length === typeNode.elements.length
          ? elementTypes
          : undefined
        : elementTypes?.slice(0, rest);
    const typeOf = (node: TS.TypeNode, index: number, optional: boolean) =>
      ctx.checker.typeToString(
        instantiatedType(node, instantiated?.[index], optional, ctx) ??
          ctx.checker.getTypeAtLocation(node)
      );

    for (const [index, element] of typeNode.elements.entries()) {
      if (ts.isNamedTupleMember(element)) {
        params.push({
          name: element.name.getText(),
          type: typeOf(element.type, index, Boolean(element.questionToken)),
          description: nodeDescription(element),
          componentRef: componentRefFromTypeNode(element.type, ctx),
          nested: nestedFromTypeNode(element.type, ctx, stack)
        });
      } else if (ts.isTypeLiteralNode(element)) {
        // Yield hash: one entry per named member
        const hash: HashBlockParam = {};

        for (const member of element.members) {
          if (!member.name || !ts.isPropertySignature(member)) continue;

          const innerType = member.type;

          if (!innerType) continue;

          const symbol = ctx.checker.getSymbolAtLocation(member.name);
          const property = instantiated?.[index]
            ? ctx.checker.getPropertyOfType(instantiated[index], member.name.getText())
            : undefined;
          const type = instantiatedType(
            innerType,
            property && ctx.checker.getTypeOfSymbol(property),
            Boolean(member.questionToken),
            ctx
          );

          hash[member.name.getText()] = {
            ...blockParamFromNode(member.name.getText(), innerType, ctx, stack),
            ...(type && { type: ctx.checker.typeToString(type) }),
            description:
              symbol && symbolDescription(symbol, ctx)
                ? symbolDescription(symbol, ctx)
                : nodeDescription(member)
          };
        }

        if (Object.keys(hash).length > 0) params.push(hash);
      } else {
        params.push({
          ...blockParamFromNode(`param${params.length}`, element, ctx, stack),
          type: typeOf(element, index, ts.isOptionalTypeNode(element))
        });
      }
    }

    return params;
  }

  // Object-style blocks (`Blocks: { content: { item: …; visible: boolean } }`)
  if (ts.isTypeLiteralNode(typeNode)) {
    for (const member of typeNode.members) {
      if (!member.name || !ts.isPropertySignature(member) || !member.type) continue;

      const symbol = ctx.checker.getSymbolAtLocation(member.name);

      params.push({
        ...blockParamFromNode(member.name.getText(), member.type, ctx, stack),
        description: symbol ? symbolDescription(symbol, ctx) : ''
      });
    }

    return params;
  }

  // A block typed by reference (`OtherSignature['Blocks']['default']`, an
  // alias): read the declaration it names
  const referenced = referencedTypeNode(typeNode, ctx);

  if (!referenced) return params;

  const key = `${referenced.getSourceFile().fileName}:${referenced.pos}`;

  if (stack.has(key)) return params;

  stack.add(key);

  try {
    return parseBlockParams(
      referenced,
      ctx,
      stack,
      elementTypes ?? tupleElementTypes(typeNode, ctx)
    );
  } finally {
    stack.delete(key);
  }
}

/**
 * The instantiated type to document for a declared type node, where the node
 * mentions a type parameter for it to fill in. An optional element's or
 * member's instantiated type has `undefined` added, which its declared type
 * doesn't show.
 */
function instantiatedType(
  node: TS.TypeNode,
  type: TS.Type | undefined,
  optional: boolean,
  ctx: ExtractContext
): TS.Type | undefined {
  if (!type || !mentionsTypeParameter(node, ctx)) return undefined;

  return optional && !(type.isUnion() && type.types.some((t) => t.flags & ts.TypeFlags.Null))
    ? ctx.checker.getNonNullableType(type)
    : type;
}

function mentionsTypeParameter(node: TS.Node, ctx: ExtractContext): boolean {
  if (ts.isTypeReferenceNode(node)) {
    const symbol = ctx.checker.getSymbolAtLocation(node.typeName);

    if (symbol && (symbol.flags & ts.SymbolFlags.TypeParameter) !== 0) return true;
  }

  return ts.forEachChild(node, (child) => mentionsTypeParameter(child, ctx) || undefined) ?? false;
}

/** A tuple type node's element types, as it instantiates them. */
function tupleElementTypes(
  typeNode: TS.TypeNode,
  ctx: ExtractContext
): readonly TS.Type[] | undefined {
  const type = ctx.checker.getTypeFromTypeNode(typeNode);

  return ctx.checker.isTupleType(type)
    ? ctx.checker.getTypeArguments(type as TS.TypeReference)
    : undefined;
}

/**
 * The declared type node a reference names: the property's for an indexed
 * access (`OtherSignature['Blocks']['default']`), the right-hand side for a
 * type alias. Its syntax keeps tuple labels and docs that the resolved
 * type loses.
 */
function referencedTypeNode(typeNode: TS.TypeNode, ctx: ExtractContext): TS.TypeNode | undefined {
  if (ts.isIndexedAccessTypeNode(typeNode)) {
    const index = typeNode.indexType;

    if (!ts.isLiteralTypeNode(index) || !ts.isStringLiteral(index.literal)) return undefined;

    const objectType = ctx.checker.getTypeFromTypeNode(typeNode.objectType);
    const declaration = ctx.checker.getPropertyOfType(objectType, index.literal.text)
      ?.declarations?.[0];

    return declaration && ts.isPropertySignature(declaration) ? declaration.type : undefined;
  }

  if (ts.isTypeReferenceNode(typeNode)) {
    const symbol = ctx.checker.getSymbolAtLocation(typeNode.typeName);
    const resolved =
      symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0
        ? ctx.checker.getAliasedSymbol(symbol)
        : symbol;

    const declaration = resolved?.declarations?.find((d) => ts.isTypeAliasDeclaration(d));

    return declaration && ts.isTypeAliasDeclaration(declaration) ? declaration.type : undefined;
  }

  return undefined;
}

function parseBlocks(blocksType: TS.Type, ctx: ExtractContext): Record<string, BlockInfo> {
  const blocks: Record<string, BlockInfo> = {};

  for (const prop of ctx.checker.getPropertiesOfType(blocksType)) {
    // Read the declared type so tuple/yield-hash structure survives
    const declaration = prop.declarations?.[0];
    const declaredType =
      declaration && ts.isPropertySignature(declaration) ? declaration.type : undefined;

    blocks[prop.name] = {
      params: declaredType ? parseBlockParams(declaredType, ctx) : [],
      description: symbolDescription(prop, ctx)
    };
  }

  return blocks;
}

// ── Signature extraction ───────────────────────────────────────

function propertyType(
  type: TS.Type,
  name: string,
  ctx: ExtractContext
): TS.Type | undefined {
  const prop = ctx.checker.getPropertyOfType(type, name);

  return prop ? symbolType(prop, ctx) : undefined;
}

function parseStyle(
  styleType: TS.Type,
  ctx: ExtractContext
): { customProperties: Record<string, string>; parts: Record<string, string> } {
  const style = { customProperties: {}, parts: {} } as {
    customProperties: Record<string, string>;
    parts: Record<string, string>;
  };

  for (const section of ['CustomProperties', 'Parts'] as const) {
    const key = section === 'Parts' ? 'parts' : 'customProperties';
    const sectionType = propertyType(styleType, section, ctx);

    if (!sectionType) continue;

    for (const prop of ctx.checker.getPropertiesOfType(sectionType)) {
      const value =
        literalValue(symbolType(prop, ctx) ?? ({} as TS.Type)) || symbolDescription(prop, ctx);

      style[key][prop.name] = value;
    }
  }

  return style;
}

function parseSignature(signatureType: TS.Type, ctx: ExtractContext): ComponentSignature {
  const args: Record<string, ArgInfo> = {};
  const argsType = propertyType(signatureType, 'Args', ctx);

  if (argsType) {
    for (const prop of ctx.checker.getPropertiesOfType(argsType)) {
      args[prop.name] = buildArgInfo(prop, ctx);
    }
  }

  let blocks: Record<string, BlockInfo> = {};
  const blocksType = propertyType(signatureType, 'Blocks', ctx);

  if (blocksType) {
    blocks = parseBlocks(blocksType, ctx);
  }

  const elementType = propertyType(signatureType, 'Element', ctx);
  const styleType = propertyType(signatureType, 'Style', ctx);

  return {
    args,
    blocks,
    element: elementType ? ctx.checker.typeToString(elementType) : undefined,
    style: styleType ? parseStyle(styleType, ctx) : { customProperties: {}, parts: {} }
  };
}

/**
 * The signature type argument referenced by a wrapper like `TOC<S>` —
 * only when the wrapper's canonical origin is a known component module.
 */
function unwrapSignatureWrapper(
  type: TS.Type | undefined,
  ctx: ExtractContext
): TS.Type | undefined {
  if (!type) return undefined;

  // Type aliases (`type TOC<T> = …`) keep their identity + arguments here,
  // regardless of how the alias body resolves (intersection, mapped, …)
  if (originFamily(type.aliasSymbol, ctx) === 'templateOnly') {
    return type.aliasTypeArguments?.[0];
  }

  // Generic interfaces/classes (`TemplateOnlyComponent<S>`, `ComponentLike<S>`)
  if (
    (type.flags & ts.TypeFlags.Object) === 0 ||
    ((type as TS.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0
  ) {
    return undefined;
  }

  const reference = type as TS.TypeReference;
  const family = originFamily(reference.target?.symbol, ctx);

  if (family === 'templateOnly' || family === 'glint') {
    return reference.aliasTypeArguments?.[0] ?? reference.typeArguments?.[0];
  }

  return undefined;
}

/** The signature type of a component-like export, when it has one. */
function signatureTypeOfExport(
  symbol: TS.Symbol,
  ctx: ExtractContext
): TS.Type | undefined {
  // Export-specifier aliases (`export { H as Header }`) and default exports
  // re-exporting a local — resolve to the underlying declaration first.
  if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
    const aliased = ctx.checker.getAliasedSymbol(symbol);

    if (aliased !== symbol) return signatureTypeOfExport(aliased, ctx);

    return undefined;
  }

  for (const declaration of symbol.getDeclarations() ?? []) {
    // Class extending `Component<Signature>`, itself or through its base
    // classes — verified against `@glimmer/component` by import origin.
    if (ts.isClassDeclaration(declaration)) {
      const signature = componentTypeArgument(declaration, ctx);

      if (signature) return signature;
    }

    // Variable typed as `TOC<Signature>` / inline `TOC<{ … }>` — either via
    // an explicit annotation or an `as` cast (resolved by the checker).
    if (ts.isVariableDeclaration(declaration)) {
      // Syntactic wrapper references — verified against their import origin
      for (const refNode of wrapperReferenceNodes(declaration)) {
        if (!isSignatureWrapperSymbol(ctx.checker.getSymbolAtLocation(refNode.typeName), ctx)) {
          continue;
        }

        const arg = refNode.typeArguments?.[0];

        if (arg) return ctx.checker.getTypeAtLocation(arg);
      }

      const declared = unwrapSignatureWrapper(
        ctx.checker.getTypeOfSymbolAtLocation(symbol, declaration),
        ctx
      );

      if (declared) return declared;
    }
  }

  return undefined;
}

// ── Public API ─────────────────────────────────────────────────

/** Source file for a tsconfig-relative componentRef path, handling the
 * virtual `.gts.ts` naming added for the ember compiler host. */
function refSourceFile(
  filePath: string,
  ctx: ExtractContext,
  program: TS.Program
): TS.SourceFile | undefined {
  const abs = path.resolve(ctx.base, filePath);

  return program.getSourceFile(abs) ?? program.getSourceFile(`${abs}.ts`);
}

/** Extract signatures for one source file: exported and local component declarations. */
function extractFileSignatures(
  sourceFile: TS.SourceFile,
  signatures: ComponentSignatureMap,
  ctx: ExtractContext
): void {
  const checker = ctx.checker;
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);

  if (!moduleSymbol) return;

  const key = relativeKey(ctx, sourceFile.fileName);
  const entry = signatures[key] ?? {};

  for (const exported of checker.getExportsOfModule(moduleSymbol)) {
    const signatureType = signatureTypeOfExport(exported, ctx);

    if (!signatureType) continue;

    // Key by the module's export name — this is what consumers
    // (story parser, source decorator) look signatures up by.
    const name = exported.name === 'default' ? Default : exported.name;
    const declaredName = name === Default ? declarationName(exported, ctx) : undefined;

    entry[name] = {
      ...(declaredName && { name: declaredName }),
      ...parseSignature(signatureType, ctx)
    };
  }

  // Local (non-exported) components referenced via `typeof X` in block
  // params — extract them so their subcomponents have content. Keyed by
  // the declaration name; block refs point at it via componentRef.
  for (const statement of sourceFile.statements) {
    const declarations: TS.Declaration[] = [];

    if (ts.isClassDeclaration(statement) && statement.name) {
      declarations.push(statement);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.name && ts.isIdentifier(declaration.name)) {
          declarations.push(declaration);
        }
      }
    }

    for (const declaration of declarations) {
      const nameNode = declaration.name;

      if (!nameNode || !ts.isIdentifier(nameNode)) continue;

      const name = nameNode.text;

      if (name === Default || exportNameForDeclaration(sourceFile, declaration, ctx) !== undefined) {
        continue;
      }

      const symbol = checker.getSymbolAtLocation(nameNode);
      const signatureType = symbol ? signatureTypeOfExport(symbol, ctx) : undefined;

      if (!signatureType) continue;

      entry[name] = parseSignature(signatureType, ctx);
    }
  }

  // Keep entries only for files that yielded at least one component, so
  // component-less files stay absent from the map.
  if (Object.keys(entry).length > 0) {
    signatures[key] = entry;
  }
}

/** The name an export is declared under (`MenuItem` for `export default class MenuItem`). */
function declarationName(exported: TS.Symbol, ctx: ExtractContext): string | undefined {
  const symbol =
    (exported.flags & ts.SymbolFlags.Alias) === 0
      ? exported
      : ctx.checker.getAliasedSymbol(exported);
  const declaration = symbol.declarations?.[0];
  const nameNode = declaration ? ts.getNameOfDeclaration(declaration) : undefined;

  return nameNode && ts.isIdentifier(nameNode) ? nameNode.text : undefined;
}

/**
 * Extract component signatures by executing the TypeScript type system:
 * the signature types are resolved through a real compiler program, so
 * composed, mapped, conditional and handcrafted types all yield their
 * fully evaluated members — no shape heuristics involved.
 */
export async function parseSignatures(
  files: string[],
  opts?: DocgenOptions
): Promise<ComponentSignatureMap> {
  if (files.length === 0) return {};

  const base = resolveTsconfigFile(opts) ? path.dirname(resolveTsconfigFile(opts)!) : undefined;

  const program = createProgram(files, opts);

  if (!program || !base) return {};

  return extractSignatures(program, files, base);
}

function extractSignatures(
  program: TS.Program,
  files: string[],
  base: string
): ComponentSignatureMap {
  const checker = program.getTypeChecker();
  const anchor = program.getSourceFile(files[0] && rootName(files[0]))?.fileName
    ?? path.resolve(base, files[0]);
  const ctx: ExtractContext = {
    program,
    checker,
    base,
    knownModules: resolveKnownModules(program, anchor)
  };
  const signatures: ComponentSignatureMap = {};

  // Breadth-first over entry points and every file referenced by a block
  // param's componentRef (transitive subcomponents), so their signatures
  // are available for the docs page.
  const visited = new Set<string>();
  const queue: TS.SourceFile[] = [];

  for (const file of files) {
    // The ember compiler host names a template file `.gts.ts`.
    const sourceFile = program.getSourceFile(rootName(file));

    if (sourceFile) queue.push(sourceFile);
  }

  while (queue.length > 0) {
    const sourceFile = queue.shift()!;
    const key = relativeKey(ctx, sourceFile.fileName);

    if (visited.has(key)) continue;

    visited.add(key);

    extractFileSignatures(sourceFile, signatures, ctx);

    const entry = signatures[key];

    if (!entry) continue;

    for (const compSig of Object.values(entry)) {
      for (const blockInfo of Object.values(compSig.blocks)) {
        for (const param of unwrapBlockParams(blockInfo.params)) {
          // External packages carry importPath and are not part of the program
          if (param.componentRef?.importPath) continue;

          const refFile = param.componentRef?.filePath;

          if (!refFile) continue;

          const refSource = refSourceFile(refFile, ctx, program);

          if (refSource) queue.push(refSource);
        }
      }
    }
  }

  return signatures;
}
