// Template source for "Show code" and the components manifest. Pure, so the
// node side can use it as well as the docs decorator.
import { unwrapBlockParamsShallow } from './block-params';

import type { BlockInfo, ComponentSignature } from 'ember-docgen';
import type { Args, ArgTypes } from 'storybook/internal/types';

// A Handlebars string literal, which a template renders as the text it holds.
// Handlebars has no escape for a backslash, so a literal can't end in one.
function stringLiteral(value: string): string | undefined {
  return value.endsWith('\\') ? undefined : `{{"${value.replaceAll('"', String.raw`\"`)}"}}`;
}

// An attribute or argument value: quoted, unless a quote, an entity or a
// mustache in it would change what it says.
function attributeValue(value: string): string | undefined {
  return /["&]|\{\{/.test(value) ? stringLiteral(value) : `"${value}"`;
}

// A value as a template writes it after `=`, if it can.
function writtenValue(value: unknown): string | undefined {
  if (typeof value === 'string') return attributeValue(value);
  if (typeof value === 'number' || typeof value === 'boolean') return `{{${String(value)}}}`;

  return undefined;
}

// An arg without a value: an attribute or argument bound to it is left out.
function isUnset(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

export function toArgument(key: string, value: unknown, argTypes: ArgTypes): string | undefined {
  if (isUnset(value)) return undefined;

  const written = writtenValue(value);

  if (written !== undefined) return `@${key}=${written}`;

  // A value it can't print, like a `fn()` spy, stays a binding if it's known.
  return Object.hasOwn(argTypes, key) ? `@${key}={{@${key}}}` : undefined;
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

// Where the mustache starting at `start` ends, past any `}}` in its strings.
function mustacheEnd(template: string, start: number): number {
  const comment = template.startsWith('{{!--', start)
    ? '--}}'
    : template.startsWith('{{!', start)
      ? '}}'
      : undefined;

  if (comment) {
    const end = template.indexOf(comment, start);

    return end === -1 ? template.length : end + comment.length;
  }

  for (let index = start + 2; index < template.length; index++) {
    const char = template[index];

    if (char === '"' || char === "'") {
      // Only a backslash before the string's own quote escapes it.
      index += 1;

      while (index < template.length && template[index] !== char) {
        index += template[index] === '\\' && template[index + 1] === char ? 2 : 1;
      }
    } else if (template.startsWith('}}', index)) {
      return index + (template[index + 2] === '}' ? 3 : 2);
    }
  }

  return template.length;
}

// A value as text, or in a quoted attribute value.
function textValue(key: string, value: unknown): string {
  if (typeof value === 'string') {
    // A string literal keeps markup, entities and quotes, which can also end
    // an attribute the text sits in, as the story renders them.
    return /[<&"']|\{\{/.test(value) ? (stringLiteral(value) ?? `{{@${key}}}`) : value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  return `{{@${key}}}`;
}

// Text, inside a tag, or inside a tag's quoted attribute value.
type Context = 'text' | 'tag' | '"' | "'";

// The context after the character at `index`.
function contextAfter(context: Context, template: string, index: number): Context {
  if (context === 'text') {
    // A tag name starts with a letter, `@` or `:`, as in HTML and Glimmer.
    return /^<\/?[a-z:@]/i.test(template.slice(index, index + 3)) ? 'tag' : 'text';
  }

  const char = template[index];

  if (context === 'tag') {
    if (char === '"' || char === "'") return char;

    return char === '>' ? 'text' : 'tag';
  }

  return char === context ? 'tag' : context;
}

/**
 * Fill a story template's `{{args.name}}` with the story's values: as an
 * attribute or argument value (`@name="Ada"`) or as text (`Hello, Ada`). A
 * value it can't print stays `{{@name}}`. An attribute or argument bound to an
 * arg without a value is left out, unless `omitUnset` is false.
 */
export function resolveTemplateArgs(
  template: string,
  args: Args,
  { omitUnset = true }: { omitUnset?: boolean } = {}
): string {
  const arg = /\{\{args\.(\w+)\}\}/y;
  let context: Context = 'text';
  let output = '';
  let index = 0;

  while (index < template.length) {
    if (template.startsWith('{{', index)) {
      arg.lastIndex = index;

      const match = arg.exec(template);

      if (match) {
        const [whole, key = ''] = match;
        const value = (args as Record<string, unknown>)[key];

        index += whole.length;

        // An `=` before it in a tag starts an attribute or argument value.
        if (context === 'tag' && /=\s*$/.test(output)) {
          const name =
            omitUnset && isUnset(value)
              ? /(\s*)(?<=[\s"'}])[^\s"'<>/={}]+\s*=\s*$/.exec(output)
              : undefined;

          if (name) {
            // Another attribute right after it needs the space before it.
            const next = template[index] ?? '>';

            output = output.slice(0, name.index) + (name[1] && !/[\s/>]/.test(next) ? ' ' : '');
          } else {
            output = output.trimEnd() + (writtenValue(value) ?? `{{@${key}}}`);
          }
        } else {
          output += textValue(key, value);
        }
      } else {
        const end = mustacheEnd(template, index);

        output += template.slice(index, end);
        index = end;
      }

      continue;
    }

    if (context === 'text' && template.startsWith('<!--', index)) {
      const end = template.indexOf('-->', index);
      const next = end === -1 ? template.length : end + 3;

      output += template.slice(index, next);
      index = next;
      continue;
    }

    context = contextAfter(context, template, index);
    output += template[index] ?? '';
    index += 1;
  }

  return output;
}

// Whether the component takes `key` as an argument. A story's argTypes can add
// args that only serve the story. A signature that lists none may be one that
// can't be read, so then every arg counts.
function takesArg(sig: ComponentSignature | undefined, key: string): boolean {
  if (!sig) return true;
  if (Object.hasOwn(sig.blocks, key)) return false;

  return Object.keys(sig.args).length === 0 || Object.hasOwn(sig.args, key);
}

/**
 * An invocation of the component with the given args, for a story without its
 * own template: only the args the component's signature says it takes.
 */
export function componentSource(
  name: string,
  sig: ComponentSignature | undefined,
  args: Args,
  argTypes: ArgTypes
): string {
  const propsArray = Object.entries(args)
    .filter(([k]) => takesArg(sig, k))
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
