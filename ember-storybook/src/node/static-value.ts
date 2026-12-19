/**
 * Read plain values (strings, numbers, booleans, null, and arrays and objects of
 * those) out of the Babel AST nodes Storybook's CSF parser keeps for meta and
 * story annotations. Anything computed, like a `fn()` spy, is not static.
 */

interface Node {
  type: string;
  [key: string]: unknown;
}

const NOT_STATIC = Symbol('not static');

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function propertyKey(property: Node): string | undefined {
  if (property.computed) return undefined;

  const key = property.key as Node;

  if (key.type === 'Identifier') return key.name as string;
  if (key.type === 'StringLiteral') return key.value as string;

  return undefined;
}

function evaluate(node: Node): unknown {
  switch (node.type) {
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral': {
      return node.value;
    }

    case 'NullLiteral': {
      // "Show code" leaves out null, where it binds an undefined arg.
      // eslint-disable-next-line unicorn/no-null -- the story's own value
      return null;
    }

    case 'TemplateLiteral': {
      const quasis = node.quasis as Node[];

      return (node.expressions as Node[]).length === 0
        ? (quasis[0]?.value as { cooked: string }).cooked
        : NOT_STATIC;
    }

    case 'UnaryExpression': {
      const argument = node.argument as Node;

      return node.operator === '-' && argument.type === 'NumericLiteral'
        ? -(argument.value as number)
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
        const key = property.type === 'ObjectProperty' ? propertyKey(property) : undefined;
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
    const value =
      property.type === 'ObjectProperty' ? evaluate(property.value as Node) : NOT_STATIC;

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

function staticPropertyNode(node: unknown, name: string): Node | undefined {
  if (!isNode(node) || node.type !== 'ObjectExpression') return undefined;

  for (const property of node.properties as Node[]) {
    if (property.type === 'ObjectProperty' && propertyKey(property) === name) {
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
