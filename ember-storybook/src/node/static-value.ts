/**
 * Read plain values (strings, numbers, booleans, null, undefined, and arrays and
 * objects of those) out of the ESTree nodes Storybook's CSF parser keeps for
 * meta and story annotations. Anything computed, like a `fn()` spy or `void 0`,
 * is not static.
 */

interface Node {
  type: string;
  [key: string]: unknown;
}

const NOT_STATIC = Symbol('not static');

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && 'type' in value;
}

// A string, number, boolean or null literal; not a regular expression or a bigint.
function isPlainLiteral(node: Node): boolean {
  return node.type === 'Literal' && node.regex == undefined && node.bigint == undefined;
}

// `key: value`, not a method, getter or setter.
function isValueProperty(property: Node): boolean {
  return property.type === 'Property' && property.kind === 'init' && !property.method;
}

function propertyKey(property: Node): string | undefined {
  if (property.computed) return undefined;

  const key = property.key as Node;

  if (key.type === 'Identifier') return key.name as string;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;

  return undefined;
}

function evaluate(node: Node): unknown {
  switch (node.type) {
    case 'Literal': {
      return isPlainLiteral(node) ? node.value : NOT_STATIC;
    }

    case 'Identifier': {
      // A story can unset a meta's arg.
      return node.name === 'undefined' ? undefined : NOT_STATIC;
    }

    case 'TemplateLiteral': {
      const quasis = node.quasis as Node[];

      return (node.expressions as Node[]).length === 0
        ? (quasis[0]?.value as { cooked: string }).cooked
        : NOT_STATIC;
    }

    case 'UnaryExpression': {
      const argument = node.argument as Node;

      return node.operator === '-' &&
        argument.type === 'Literal' &&
        typeof argument.value === 'number'
        ? -argument.value
        : NOT_STATIC;
    }

    case 'ArrayExpression': {
      const values = (node.elements as (Node | null)[]).map((element) =>
        element ? evaluate(element) : NOT_STATIC
      );

      return values.includes(NOT_STATIC) ? NOT_STATIC : values;
    }

    case 'ObjectExpression': {
      const result: Record<string, unknown> = {};

      for (const property of node.properties as Node[]) {
        const key = isValueProperty(property) ? propertyKey(property) : undefined;
        const value = key === undefined ? NOT_STATIC : evaluate(property.value as Node);

        if (key === undefined || value === NOT_STATIC) return NOT_STATIC;

        result[key] = value;
      }

      return result;
    }

    default: {
      return NOT_STATIC;
    }
  }
}

// An object literal's properties in order: a value that isn't static takes
// its key out, and a spread or computed key that isn't static, every key.
function assignStatic(result: Map<string, unknown>, node: Node): Map<string, unknown> {
  for (const property of node.properties as Node[]) {
    if (property.type === 'SpreadElement') {
      const argument = property.argument as Node;

      if (argument.type === 'ObjectExpression') assignStatic(result, argument);
      else result.clear();
      continue;
    }

    const key = propertyKey(property);
    const value = isValueProperty(property) ? evaluate(property.value as Node) : NOT_STATIC;

    if (key === undefined) result.clear();
    else if (value === NOT_STATIC) result.delete(key);
    else result.set(key, value);
  }

  return result;
}

/** The properties of an object literal whose values are static; the rest are left out. */
export function staticProperties(node: unknown): Record<string, unknown> {
  return isNode(node) && node.type === 'ObjectExpression'
    ? Object.fromEntries(assignStatic(new Map(), node))
    : {};
}

/**
 * The names of an object literal's properties, static or not: undefined when a
 * spread or computed key hides some.
 */
export function propertyNames(node: unknown): string[] | undefined {
  if (node === undefined) return [];
  if (!isNode(node) || node.type !== 'ObjectExpression') return undefined;

  const names = new Set<string>();

  for (const property of node.properties as Node[]) {
    const keys =
      property.type === 'SpreadElement'
        ? propertyNames(property.argument)
        : [propertyKey(property)];

    if (keys === undefined) return undefined;

    for (const key of keys) {
      if (key === undefined) return undefined;

      names.add(key);
    }
  }

  return [...names];
}

// The expression inside `satisfies`, `as`, `!` and parentheses.
export function unwrap<T>(node: T): T {
  let current: unknown = node;

  while (
    isNode(current) &&
    [
      'TSSatisfiesExpression',
      'TSAsExpression',
      'TSNonNullExpression',
      'TSTypeAssertion',
      'ParenthesizedExpression'
    ].includes(current.type)
  ) {
    current = current.expression;
  }

  return current as T;
}

/**
 * Whether a meta or story object may set the property `key` where csf-tools,
 * which reads only identifier keys, misses it: through a spread or a computed
 * key after it, or a quoted one.
 */
export function hidesProperty(node: unknown, key: string): boolean {
  if (!isNode(node) || node.type !== 'ObjectExpression') return false;

  let hidden = false;

  for (const property of node.properties as Node[]) {
    if (property.type === 'SpreadElement' || property.computed) hidden = true;
    else if (propertyKey(property) === key) {
      hidden = (property.key as Node).type !== 'Identifier';
    }
  }

  return hidden;
}

/** Whether a meta or story object may set args that csf-tools misses. */
export function hidesArgs(node: unknown): boolean {
  return hidesProperty(node, 'args');
}

function isMethodCall(node: Node, name: string): boolean {
  const callee = node.callee;

  return (
    isNode(callee) &&
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    isNode(callee.property) &&
    callee.property.type === 'Identifier' &&
    callee.property.name === name
  );
}

/**
 * Whether csf-tools reads every arg a story sets, from the story's declaration:
 * not where it can't see the story's object (in `export { … }`, an alias of
 * another story, or a story a function other than `story()` or `extend()`
 * makes), or where the object hides some.
 */
export function readsAllArgs(declaration: unknown): boolean {
  if (!isNode(declaration)) return false;
  if (declaration.type === 'FunctionDeclaration') return true;

  let node = declaration.type === 'VariableDeclarator' ? unwrap(declaration.init) : undefined;

  if (isNode(node) && node.type === 'CallExpression') {
    // CSF 2's `Template.bind({})` takes a `this`; the story's args are set
    // after it (`Story.args = { … }`), where csf-tools reads them.
    if (isMethodCall(node, 'bind')) return true;

    // Only `meta.story({ … })` and `Base.extend({ … })` take the story's
    // annotations; a story another function makes can set any args.
    if (!isMethodCall(node, 'story') && !isMethodCall(node, 'extend')) return false;

    const [annotations] = node.arguments as unknown[];

    if (annotations === undefined) return true;

    node = unwrap(annotations);
  }

  if (!isNode(node)) return false;
  if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return true;

  return node.type === 'ObjectExpression' && !hidesArgs(node);
}

/**
 * `base`'s args under the story's own, without those the story sets (`names`)
 * to a value that isn't static. Where a spread hides the names, any of the
 * base's could be set again, so only the story's own are left.
 */
export function mergeArgs(
  base: Record<string, unknown>,
  own: Record<string, unknown>,
  names: string[] | undefined
): Record<string, unknown> {
  if (names === undefined) return own;

  return {
    ...Object.fromEntries(Object.entries(base).filter(([name]) => !names.includes(name))),
    ...own
  };
}

const TYPE_WRAPPERS = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion'
]);

/** The expression inside `(…)`, `as`, `satisfies` and `!`. */
function unwrapTypes(node: Node): Node {
  return TYPE_WRAPPERS.has(node.type) ? unwrapTypes(node.expression as Node) : node;
}

export interface ListedComponents {
  /**
   * The identifier each name refers to: `{ Foo, 'Bar baz': Qux }`. A member
   * (`List.Item`) is listed with no identifier, as there is no import to follow.
   */
  components: Record<string, string | undefined>;
  /** What couldn't be read, as a phrase for a warning. */
  unreadable: string[];
}

/** The components an object literal such as a meta's `subcomponents` lists. */
export function listedComponents(node: unknown): ListedComponents {
  const result: ListedComponents = { components: {}, unreadable: [] };

  if (!isNode(node)) return result;

  const object = unwrapTypes(node);

  // `subcomponents: undefined` and `null` list nothing.
  if (
    (isPlainLiteral(object) && object.value === null) ||
    (object.type === 'Identifier' && object.name === 'undefined')
  ) {
    return result;
  }

  if (object.type !== 'ObjectExpression') {
    result.unreadable.push('not an object literal');

    return result;
  }

  // In order, as `assignStatic` reads args: a spread or a computed key may
  // replace any name before it, and anything else that isn't a component
  // takes its own name out.
  const components = new Map<string, string | undefined>();

  for (const property of object.properties as Node[]) {
    const key = property.type === 'SpreadElement' ? undefined : propertyKey(property);
    const value = isValueProperty(property) ? unwrapTypes(property.value as Node) : undefined;

    if (key === undefined) {
      const what = property.type === 'SpreadElement' ? 'a spread' : 'a computed key';

      result.unreadable.push(components.size > 0 ? `${what} and the names before it` : what);
      components.clear();
    } else if (value?.type === 'Identifier') {
      components.set(key, value.name as string);
    } else if (
      value?.type === 'MemberExpression' ||
      (value?.type === 'ChainExpression' &&
        unwrapTypes(value.expression as Node).type === 'MemberExpression')
    ) {
      components.set(key, undefined);
    } else {
      components.delete(key);
      result.unreadable.push(`\`${key}\` (not a component name)`);
    }
  }

  result.components = Object.fromEntries(components);

  return result;
}

function staticPropertyNode(node: unknown, name: string): Node | undefined {
  if (!isNode(node) || node.type !== 'ObjectExpression') return undefined;

  for (const property of node.properties as Node[]) {
    if (isValueProperty(property) && propertyKey(property) === name) {
      return property.value as Node;
    }
  }

  return undefined;
}

/** `parameters.docs.description.<kind>`, when it's a string literal. */
export function docsDescription(
  parameters: unknown,
  kind: 'component' | 'story'
): string | undefined {
  const docs = staticPropertyNode(parameters, 'docs');
  const description = staticPropertyNode(docs, 'description');
  const value = staticProperties(description)[kind];

  return typeof value === 'string' ? value : undefined;
}
