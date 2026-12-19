// Template source for "Show code" and the components manifest. Pure, so the
// node side can use it as well as the docs decorator.
import { unwrapBlockParamsShallow } from './block-params';

import type { BlockInfo, ComponentSignature } from 'ember-docgen';
import type { Args, ArgTypes } from 'storybook/internal/types';

// A Handlebars string literal, which a template renders as the text it holds.
function stringLiteral(value: string): string {
  return `{{"${value.replaceAll('"', String.raw`\"`)}"}}`;
}

// An attribute or argument value: quoted, unless a quote, an entity or a
// mustache in it would change what it says.
function attributeValue(value: string): string {
  return /["&]|\{\{/.test(value) ? stringLiteral(value) : `"${value}"`;
}

export function toArgument(key: string, value: unknown, argTypes: ArgTypes): string | undefined {
  if (value !== undefined && value !== null) {
    if (typeof value === 'string') {
      return `@${key}=${attributeValue(value)}`;
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
      return `@${key}={{${String(value)}}}`;
    }

    if (Object.hasOwn(argTypes, key)) {
      return `@${key}={{@${key}}}`;
    }

    return undefined;
  }

  if (value === undefined && Object.hasOwn(argTypes, key)) {
    return `@${key}={{@${key}}}`;
  }

  return undefined;
}

function generateBlockContent(blockInfo: BlockInfo): string {
  if (blockInfo.params.length === 0) {
    return '...';
  }

  const paramNames = unwrapBlockParamsShallow(blockInfo.params)
    .map((p) => p.name)
    .join(', ');

  return `{{yield ${paramNames}}}`;
}

export function generateBlockSourceCode(
  sig: ComponentSignature,
  args: Args,
  indent: string
): string {
  const blockNames = Object.keys(sig.blocks);

  if (blockNames.length === 0) return '';

  const blocks: string[] = [];

  for (const blockName of blockNames) {
    const blockInfo = sig.blocks[blockName];
    const arg = (args as Record<string, unknown>)[blockName];

    if (arg === undefined && blockInfo.params.length === 0) {
      continue;
    }

    const params = unwrapBlockParamsShallow(blockInfo.params)
      .map((p) => p.name)
      .join(' ');
    const slotBindings = params ? ` as |${params}|` : '';

    const content = generateBlockContent(blockInfo);

    if (blockName === 'default' && !slotBindings) {
      blocks.push(content);
    } else {
      blocks.push(`${indent}  <:${blockName}${slotBindings}>${content}</:${blockName}>`);
    }
  }

  return blocks.join('\n');
}

/**
 * Fill a story template's `{{args.name}}` with the story's values: as an
 * attribute or argument value (`@name="Ada"`) or as text (`Hello, Ada`).
 */
export function resolveTemplateArgs(template: string, args: Args): string {
  return template.replaceAll(
    /(=\s*)?\{\{args\.(\w+)\}\}/g,
    (_match, equals: string | undefined, key: string, offset: number) => {
      // An `=` starts an attribute or argument value only inside a tag.
      const assign =
        equals !== undefined &&
        template.lastIndexOf('<', offset) > template.lastIndexOf('>', offset);
      const text = assign ? '' : (equals ?? '');
      const value = (args as Record<string, unknown>)[key];

      if (typeof value === 'string') {
        if (assign) return `=${attributeValue(value)}`;

        // As text, a string literal keeps markup, entities and quotes, which
        // can also end an attribute the text sits in, as the story renders them.
        return text + (/[<&"']|\{\{/.test(value) ? stringLiteral(value) : value);
      }

      if (typeof value === 'number' || typeof value === 'boolean') {
        return assign ? `={{${String(value)}}}` : text + String(value);
      }

      return `${assign ? '=' : text}{{@${key}}}`;
    }
  );
}

/** An invocation of the component with the given args, for a story without its own template. */
export function componentSource(
  name: string,
  sig: ComponentSignature | undefined,
  args: Args,
  argTypes: ArgTypes
): string {
  const propsArray = Object.entries(args)
    .filter(([k]) => !sig || !Object.hasOwn(sig.blocks, k))
    .map(([k, v]) => toArgument(k, v, argTypes))
    .filter(Boolean);

  const blockCode = sig ? generateBlockSourceCode(sig, args, '') : '';

  const propsStr = propsArray.join(' ');

  if (!blockCode) {
    if (propsArray.length === 0) {
      return `<${name} />`;
    }

    if (propsArray.length > 3) {
      return `<${name}\n  ${propsArray.join('\n  ')}\n/>`;
    }

    return `<${name} ${propsStr} />`;
  }

  if (propsArray.length === 0) {
    return `<${name}>\n${blockCode}\n</${name}>`;
  }

  return `<${name} ${propsStr}>\n${blockCode}\n</${name}>`;
}
