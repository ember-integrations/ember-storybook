import { rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { tempFixture } from './test-support';

import { createDocgenSession, Default, parseSignatures } from '../src';

import type { HashBlockParam } from '../src';

const TSCONFIG = `
{
  "compilerOptions": {
    "strict": true,
    "target": "esnext",
    "module": "esnext",
    "moduleResolution": "bundler",
    "skipLibCheck": true,
    "lib": ["esnext", "dom"]
  },
  "include": ["app/**/*"]
}
`.trim();

function fixture(files: Record<string, string>) {
  return tempFixture({
    'tsconfig.json': TSCONFIG,
    ...Object.fromEntries(Object.entries(files).map(([file, content]) => [`app/${file}`, content]))
  });
}

describe('parseSignatures', () => {
  test('executes a composed signature (hokulea button shape)', async () => {
    using fix = fixture({
      '-button.ts': `
/** Args of pressed buttons */
export interface PressedButtonArgs {
  /** Whether the button is pressed */
  pressed?: boolean;
}

export interface ButtonArgs {
  intent?: string;
  importance?: 'normal' | 'supreme';
}

export interface ButtonBlocks {
  /** The label for the button */
  default: [];

  /** A slot in front of the label */
  before: [];
}
`.trim(),
      'button.gts': `
import type { TOC } from '@ember/component/template-only';
import { type ButtonArgs, type ButtonBlocks, type PressedButtonArgs } from './-button';

type Simplify<T> = { [K in keyof T]: T[K] };

export interface PushArgs {
  push?: () => void;
  href?: string;
}

type ToggleFn = (value: boolean) => void;

export interface ButtonSignature {
  Element: HTMLButtonElement | HTMLAnchorElement | HTMLSpanElement;
  Args: Simplify<
    Omit<PushArgs, 'push'> & Omit<PressedButtonArgs, 'push'> & ButtonArgs & { push?: ToggleFn }
  >;
  Blocks: ButtonBlocks;
}

export const Button = {} as unknown as TOC<ButtonSignature>;
`.trim()
    });

    const file = path.join(fix.base, 'app/button.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const sig = sigs['app/button.gts'].Button;

    // Executed through the checker — no matter how the signature is composed
    expect(Object.keys(sig.args).sort()).toEqual([
      'href',
      'importance',
      'intent',
      'pressed',
      'push'
    ]);

    expect(sig.args.href).toMatchObject({
      required: false,
      type: { category: 'string', raw: 'string' }
    });
    expect(sig.args.pressed).toMatchObject({
      required: false,
      description: 'Whether the button is pressed'
    });
    expect(sig.args.push).toMatchObject({ required: false, type: { category: 'function' } });
    expect(sig.args.importance).toMatchObject({
      type: { category: 'enum', options: ['normal', 'supreme'] }
    });

    expect(Object.keys(sig.blocks).sort()).toEqual(['before', 'default']);
    expect(sig.blocks.default.description).toBe('The label for the button');
    expect(sig.blocks.before.description).toBe('A slot in front of the label');
    expect(sig.element).toBe('HTMLButtonElement | HTMLAnchorElement | HTMLSpanElement');
  });

  test('executes handcrafted types heuristics cannot cover', async () => {
    using fix = fixture({
      'filter.gts': `
import type { TOC } from '@ember/component/template-only';

interface Data {
  name: string;
  age: number;
  greet(): void;
}

/** Keeps only non-function members */
type DataValues<T> = {
  [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K];
};

type IsString<T> = T extends string ? true : false;

export interface FilterSignature {
  Element: HTMLElement;
  Args: {
    data: DataValues<Data>;
    /**
     * Whether names match
     *
     * @defaultValue false
     */
    strict: IsString<string>;
    query: \`\${'a' | 'b'}-suffix\`;
  };
  Blocks: { default: [] };
}

export const Filter = {} as unknown as TOC<FilterSignature>;
`.trim()
    });

    const file = path.join(fix.base, 'app/filter.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const args = sigs['app/filter.gts'].Filter.args;

    // Conditional/mapped types executed by the checker
    expect(args.data.type.category).toBe('object');
    expect(args.data.type.properties).toHaveProperty('name');
    expect(args.data.type.properties).toHaveProperty('age');
    expect(args.data.type.properties).not.toHaveProperty('greet');

    expect(args.strict.type.raw).toBe('true');
    expect(args.strict.defaultValue).toBe('false');
    expect(args.strict.description).toBe('Whether names match');

    expect(args.query.type.raw).toBe('"a-suffix" | "b-suffix"');
  });

  test('supports inline TOC<{ ... }> signatures', async () => {
    using fix = fixture({
      'section.gts': `
import type { TOC } from '@ember/component/template-only';

export const Section = {} as unknown as TOC<{
  Element: HTMLElement;
  Args: {
    title?: string;
    /**
     * The level of the component, 1-6 as in h1 to h6
     *
     * @defaultValue 2
     */
    level?: string;
  };
  Blocks: {
    default: [];
  };
}>;
`.trim()
    });

    const file = path.join(fix.base, 'app/section.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const sig = sigs['app/section.gts'].Section;

    expect(Object.keys(sig.args).sort()).toEqual(['level', 'title']);
    expect(sig.args.level.defaultValue).toBe('2');
    expect(sig.args.level.description).toBe('The level of the component, 1-6 as in h1 to h6');
    expect(Object.keys(sig.blocks)).toEqual(['default']);
    expect(sig.element).toBe('HTMLElement');
  });

  test('extracts block param componentRefs with WithBoundArgs modifiers', async () => {
    using fix = fixture({
      'option.gts': `
import Component from '@glimmer/component';

import type { WithBoundArgs } from '@glint/template';

export interface OptionSignature {
  Element: HTMLOptionElement;
  Args: { value: string };
}

export default class Option extends Component<OptionSignature> {}
`.trim(),
      'list.gts': `
import Component from '@glimmer/component';

import type { WithBoundArgs } from '@glint/template';

import Option from './option';

interface ListSignature {
  Element: HTMLDivElement;
  Blocks: {
    default: [
      {
        /** An option row */
        Option: WithBoundArgs<typeof Option, 'isSelected' | 'registerItem'>;
      }
    ];
  };
}

export default class List extends Component<ListSignature> {}
`.trim()
    });

    const files = ['list.gts', 'option.gts'].map((f) => path.join(fix.base, 'app', f));
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    const list = sigs['app/list.gts'][/* default */ 'List'] ?? sigs['app/list.gts']['__DEFAULT__'];
    const blockParam = (list.blocks.default!.params[0] as HashBlockParam).Option!;

    expect(blockParam.name).toBe('Option');
    expect(blockParam.description).toBe('An option row');
    expect(blockParam.componentRef).toMatchObject({
      filePath: 'app/option.gts',
      exportName: '__DEFAULT__'
    });
    expect(blockParam.componentRef?.modifiers).toEqual([
      { name: 'WithBoundArgs', typeArgs: ['isSelected', 'registerItem'] }
    ]);
  });

  test('handles class components and generic passthrough', async () => {
    using fix = fixture({
      'list.gts': `
import Component from '@glimmer/component';

interface ListSignature<V> {
  Element: HTMLDivElement;
  Args: {
    items: V[];
    activateItem: (value: V) => void;
  };
}

export default class List<V> extends Component<ListSignature<V>> {}
`.trim()
    });

    const file = path.join(fix.base, 'app/list.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const sig = sigs['app/list.gts'][/* default */ '__DEFAULT__'];

    expect(sig.args.items.required).toBe(true);
    expect(sig.args.items.type.category).toBe('array');
    expect(sig.args.activateItem.type.category).toBe('function');
    expect(sig.element).toBe('HTMLDivElement');
  });

  test('reads the signature a class passes through base classes of its own', async () => {
    using fix = fixture({
      '-base.ts': `
import Component from '@glimmer/component';

export interface BaseArgs {
  /** Called with the new index */
  onChange?: (index: number) => void;
}

export default class Base<
  S extends { Args: BaseArgs } = { Args: BaseArgs },
> extends Component<S> {}

export class Middle<S extends { Args: BaseArgs }> extends Base<S> {}
`.trim(),
      'tabs.gts': `
import Base, { Middle, type BaseArgs } from './-base';

export interface TabsSignature {
  Element: HTMLDivElement;
  Args: BaseArgs & {
    /** The selected tab */
    selectedIndex?: number;
  };
  Blocks: { default: [] };
}

export default class Tabs extends Base<TabsSignature> {}

export class Leaf extends Middle<TabsSignature> {}

export class Plain extends Base {}
`.trim()
    });

    const files = ['tabs.gts', '-base.ts'].map((f) => path.join(fix.base, 'app', f));
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const tabs = sigs['app/tabs.gts']['__DEFAULT__'];

    expect(Object.keys(tabs.args).sort()).toEqual(['onChange', 'selectedIndex']);
    expect(tabs.args.selectedIndex.description).toBe('The selected tab');
    expect(tabs.element).toBe('HTMLDivElement');
    expect(Object.keys(tabs.blocks)).toEqual(['default']);
    expect(Object.keys(sigs['app/tabs.gts'].Leaf.args).sort()).toEqual([
      'onChange',
      'selectedIndex'
    ]);
    // Without a type argument, a base's type parameter is its default.
    expect(Object.keys(sigs['app/tabs.gts'].Plain.args)).toEqual(['onChange']);
  });

  test("gives no signature where a base passes its type parameter inside a larger type", async () => {
    using fix = fixture({
      'wrapped.gts': `
import Component from '@glimmer/component';

interface BaseArgs {
  onChange?: () => void;
}

interface OwnSignature {
  Element: HTMLDivElement;
  Args: BaseArgs & { own?: number };
}

class Inter<S extends { Args: BaseArgs }> extends Component<S & { Blocks: { default: [] } }> {}

class Wrapped<A extends BaseArgs> extends Component<{ Args: A }> {}

class Middle<T extends BaseArgs> extends Wrapped<T & { middle?: boolean }> {}

class Dep<A extends BaseArgs = BaseArgs, S = { Args: A }> extends Component<S> {}

export class ThroughIntersection extends Inter<OwnSignature> {}

export class ThroughObject extends Wrapped<BaseArgs & { own?: number }> {}

export class ThroughMiddle extends Middle<BaseArgs & { own?: number }> {}

export class ThroughDefault extends Dep<BaseArgs & { own?: number }> {}

export class Direct extends Component<OwnSignature> {}
`.trim()
    });

    const sigs = await parseSignatures([path.join(fix.base, 'app', 'wrapped.gts')], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    // Their constraint's args would leave out `own`, so they get none.
    for (const name of ['ThroughIntersection', 'ThroughObject', 'ThroughMiddle', 'ThroughDefault']) {
      expect(sigs['app/wrapped.gts']).not.toHaveProperty(name);
    }

    expect(Object.keys(sigs['app/wrapped.gts'].Direct.args).sort()).toEqual(['onChange', 'own']);
  });

  test("reads a signature that only reuses a base's type parameter name", async () => {
    using fix = fixture({
      'shadowed.gts': `
import Component from '@glimmer/component';

class Base<T> extends Component<{
  Element: HTMLDivElement;
  Args: { identity?: <T>(value: T) => T; flags?: { [T in 'a' | 'b']?: T } };
}> {}

export class Leaf extends Base<string> {}
`.trim()
    });

    const sigs = await parseSignatures([path.join(fix.base, 'app', 'shadowed.gts')], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(Object.keys(sigs['app/shadowed.gts'].Leaf.args).sort()).toEqual(['flags', 'identity']);
  });

  test('rejects a class whose base extends a local Component lookalike', async () => {
    using fix = fixture({
      'fake-component.ts': `
export default class Component<S> {
  readonly args!: S;
}
`.trim(),
      'local.gts': `
import Component from './fake-component';

class Base<S> extends Component<S> {}

interface LocalSignature {
  Element: HTMLElement;
  Args: { label: string };
}

export default class Local extends Base<LocalSignature> {}
`.trim()
    });

    const files = ['local.gts', 'fake-component.ts'].map((f) => path.join(fix.base, 'app', f));
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs).toEqual({});
  });

  test('returns empty map for files without components', async () => {
    using fix = fixture({
      'util.ts': `
export function add(a: number, b: number): number {
  return a + b;
}
`.trim()
    });

    const file = path.join(fix.base, 'app/util.ts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs).toEqual({});
  });

  test('rejects a local type named TOC (no import origin)', async () => {
    using fix = fixture({
      'lookalike.gts': `
// A local shim — NOT imported from '@ember/component/template-only'
type TOC<T> = { [K in keyof T]: T[K] };

export interface LookalikeSignature {
  Element: HTMLElement;
  Args: { label: string };
}

export const Lookalike = {} as unknown as TOC<LookalikeSignature>;
`.trim()
    });

    const file = path.join(fix.base, 'app/lookalike.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs).toEqual({});
  });

  test('accepts renamed imports of the canonical wrapper', async () => {
    using fix = fixture({
      'renamed.gts': `
import type { TOC as TemplateOnlyComponent } from '@ember/component/template-only';

export interface RenamedSignature {
  Element: HTMLElement;
  Args: { label: string };
}

export const Renamed = {} as unknown as TemplateOnlyComponent<RenamedSignature>;
`.trim()
    });

    const file = path.join(fix.base, 'app/renamed.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const sig = sigs['app/renamed.gts'].Renamed;

    expect(sig.args.label).toMatchObject({ required: true });
    expect(sig.element).toBe('HTMLElement');
  });

  test('rejects a class extending a local Component lookalike', async () => {
    using fix = fixture({
      'fake-component.ts': `
export default class Component<S> {
  readonly args!: S;
}
`.trim(),
      'local.gts': `
import Component from '../fake-component';

interface LocalSignature {
  Element: HTMLElement;
  Args: { label: string };
}

export default class Local extends Component<LocalSignature> {}
`.trim()
    });

    const files = ['local.gts', 'fake-component.ts'].map((f) => path.join(fix.base, 'app', f));
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs).toEqual({});
  });

  test('extracts modifiers from a renamed WithBoundArgs import', async () => {
    using fix = fixture({
      'option.gts': `
import Component from '@glimmer/component';

export interface OptionSignature {
  Element: HTMLOptionElement;
  Args: { value: string };
}

export default class Option extends Component<OptionSignature> {}
`.trim(),
      'list.gts': `
import Component from '@glimmer/component';

import type { WithBoundArgs as Bound } from '@glint/template';

import Option from './option';

interface ListSignature {
  Blocks: {
    default: [
      {
        Option: Bound<typeof Option, 'isSelected'>;
      }
    ];
  };
}

export default class List extends Component<ListSignature> {}
`.trim()
    });

    const files = ['list.gts', 'option.gts'].map((f) => path.join(fix.base, 'app', f));
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    const list = sigs['app/list.gts']['__DEFAULT__'];
    const param = (list.blocks.default!.params[0] as HashBlockParam).Option!;

    expect(param.componentRef).toMatchObject({
      filePath: 'app/option.gts',
      exportName: '__DEFAULT__'
    });
    expect(param.componentRef?.modifiers).toEqual([
      { name: 'WithBoundArgs', typeArgs: ['isSelected'] }
    ]);
  });

  test('rejects TOC imported from an invalid location', async () => {
    using fix = fixture({
      // A resolvable, export-compatible module — but the WRONG origin
      'lookalike.ts': `
export interface LookalikeSignature {
  Element: HTMLElement;
  Args: { label: string };
}

export type TOC<T> = { [K in keyof T]: T[K] };

export const Lookalike = {} as unknown as TOC<LookalikeSignature>;
`.trim(),
      'consumer.gts': `
import type { TOC } from '../lookalike';

export interface ConsumerSignature {
  Element: HTMLElement;
  Args: { label: string };
}

export const Consumer = {} as unknown as TOC<ConsumerSignature>;
`.trim()
    });

    const files = ['consumer.gts', 'lookalike.ts'].map((f) => path.join(fix.base, 'app', f));
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs['app/consumer.gts']).toBeUndefined();
  });

  test('rejects non-wrapper exports from the canonical module', async () => {
    // `TOC` is a wrapper; other exports of @ember/component/template-only
    // must not turn a variable into a component.
    using fix = fixture({
      'misuse.gts': `
import type { EmptyObject } from '@ember/component/template-only';

export interface MisuseSignature {
  Element: HTMLElement;
}

export const Misuse = {} as unknown as EmptyObject<MisuseSignature>;
`.trim()
    });

    const file = path.join(fix.base, 'app/misuse.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs).toEqual({});
  });

  test('resolves componentRefs for template-only subcomponents in a yield hash', async () => {
    using fix = fixture({
      // A template-only component defined as an inline TOC var
      'sectioned-page.gts': `
import type { TOC } from '@ember/component/template-only';

export interface SectionSignature {
  Element: HTMLDivElement;
  Args: { title?: string };
  Blocks: { default: [] };
}

export const Section = {} as unknown as TOC<SectionSignature>;

export interface SectionedPageSignature {
  Element: HTMLElement;
  Args: {};
  Blocks: {
    default: [{ Section: typeof Section }];
  };
}

export const SectionedPage = {} as unknown as TOC<SectionedPageSignature>;
`.trim()
    });

    const file = path.join(fix.base, 'app/sectioned-page.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const page = sigs['app/sectioned-page.gts'].SectionedPage;
    const param = (page.blocks.default!.params[0] as HashBlockParam).Section!;

    expect(param.componentRef).toBeDefined();
    expect(param.componentRef).toMatchObject({
      filePath: 'app/sectioned-page.gts',
      exportName: 'Section'
    });
  });

  test('resolves componentRefs for template-only subcomponents imported from another file', async () => {
    using fix = fixture({
      'section.gts': `
<template>
  <div ...attributes>{{yield}}</div>
</template>
`.trim(),
      'sectioned-page.gts': `
import type { TOC } from '@ember/component/template-only';

import Section from './section.gts';

export interface SectionedPageSignature {
  Element: HTMLElement;
  Args: {};
  Blocks: {
    default: [{ Section: typeof Section }];
  };
}

export const SectionedPage = {} as unknown as TOC<SectionedPageSignature>;
`.trim()
    });

    const files = ['section.gts', 'sectioned-page.gts'].map((f) =>
      path.join(fix.base, 'app', f)
    );
    const sigs = await parseSignatures(files, {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const page = sigs['app/sectioned-page.gts'].SectionedPage;
    const param = (page.blocks.default!.params[0] as HashBlockParam).Section!;

    expect(param.componentRef).toBeDefined();
  });

  test('extracts signature through `satisfies TOC<Signature>` with alias export', async () => {
    using fix = fixture({
      'header.gts': `
import type { TOC } from '@ember/component/template-only';

export interface Signature {
  Args: {
    user?: { name: string };
    login: () => void;
    logout: () => void;
  };
}

const H = <template>
  <header>Welcome</header>
</template> satisfies TOC<Signature>;

export { H as Header };
`.trim()
    });

    const file = path.join(fix.base, 'app/header.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const sig = sigs['app/header.gts'].Header;

    expect(Object.keys(sig.args).sort()).toEqual(['login', 'logout', 'user']);
    expect(sig.args.user.required).toBe(false);
    expect(sig.args.login.type.category).toBe('function');
  });

  test('keys aliased re-exports by their export name', async () => {
    using fix = fixture({
      'card.gts': `
import type { TOC } from '@ember/component/template-only';

export interface CardSignature {
  Element: HTMLDivElement;
  Blocks: {
    header?: [];
    body?: [];
  };
}

const Card: TOC<CardSignature> = <template>
  <div class="card">{{yield}}</div>
</template>;

export { Card as CardExport };
`.trim()
    });

    const file = path.join(fix.base, 'app/card.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    // Keyed by the EXPORT name (`CardExport`), not the internal name (`Card`)
    expect(sigs['app/card.gts'].CardExport).toBeDefined();
    expect(sigs['app/card.gts'].CardExport.blocks).toHaveProperty('header');
  });

  test('keys plain re-exports by their export name', async () => {
    using fix = fixture({
      'greeting.gts': `
import type { TOC } from '@ember/component/template-only';

interface GreetingSignature {
  Element: HTMLDivElement;
  Args: {
    name: string;
  };
}

const Greeting: TOC<GreetingSignature> = <template>
  <div>Hello {{@name}}</div>
</template>;

export { Greeting };
`.trim()
    });

    const file = path.join(fix.base, 'app/greeting.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const sig = sigs['app/greeting.gts'].Greeting;

    expect(sig.args.name.required).toBe(true);
    expect(sig.args.name.type.category).toBe('string');
    expect(sig.element).toBe('HTMLDivElement');
  });

  // https://github.com/ember-integrations/ember-storybook/issues/46
  describe('unfolds local (non-exported) components in block params', () => {
    test('resolves a local class referenced via WithBoundArgs<typeof X> and extracts its signature', async () => {
      using fix = fixture({
        'radio-button-group.gts': `
import Component from '@glimmer/component';

import type { WithBoundArgs } from '@glint/template';

interface RadioButtonSignature {
  Element: HTMLButtonElement;
  Args: {
    value: string;
    register: () => void;
    isSelected: () => boolean;
  };
}

class RadioButton extends Component<RadioButtonSignature> {}

interface RadioButtonGroupSignature {
  Element: HTMLDivElement;
  Blocks: {
    default: [
      {
        Button: WithBoundArgs<typeof RadioButton, 'register' | 'isSelected'>;
      }
    ];
  };
}

export default class RadioButtonGroup extends Component<RadioButtonGroupSignature> {}
`.trim()
      });

      const file = path.join(fix.base, 'app/radio-button-group.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const group = sigs['app/radio-button-group.gts'][Default];
      const blockParam = (group.blocks.default!.params[0] as HashBlockParam).Button!;

      // Unfolds the local component: marked `local`, pointing at the local name
      expect(blockParam.componentRef).toMatchObject({
        filePath: 'app/radio-button-group.gts',
        exportName: 'RadioButton',
        local: true
      });
      expect(blockParam.componentRef?.modifiers).toEqual([
        { name: 'WithBoundArgs', typeArgs: ['register', 'isSelected'] }
      ]);

      // Local component signature is extracted so the subcomponent has content
      expect(sigs['app/radio-button-group.gts'].RadioButton).toBeDefined();
      expect(Object.keys(sigs['app/radio-button-group.gts'].RadioButton.args).sort()).toEqual([
        'isSelected',
        'register',
        'value'
      ]);
    });

    test('resolves a local TOC const referenced via typeof X and extracts its signature', async () => {
      using fix = fixture({
        'navigation-list.gts': `
import type { TOC } from '@ember/component/template-only';

const Title: TOC<{ Blocks: { default: [] } }> = <template>
  <span part="title">{{yield}}</span>
</template>;

export interface NavigationListSignature {
  Element: HTMLElement;
  Blocks: {
    default?: [{ Title: typeof Title }];
  };
}

export const NavigationList: TOC<NavigationListSignature> = <template>
  <nav>{{yield (hash Title=Title)}}</nav>
</template>;
`.trim()
      });

      const file = path.join(fix.base, 'app/navigation-list.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const blockParam = (sigs['app/navigation-list.gts'].NavigationList.blocks.default!.params[0] as HashBlockParam)
        .Title!;

      expect(blockParam.componentRef).toMatchObject({
        filePath: 'app/navigation-list.gts',
        exportName: 'Title',
        local: true
      });

      expect(sigs['app/navigation-list.gts'].Title).toBeDefined();
      expect(Object.keys(sigs['app/navigation-list.gts'].Title.blocks)).toEqual(['default']);
    });

    test('unfolds ComponentLike<typeof X> in a block param', async () => {
      using fix = fixture({
        'app-header.gts': `
import type { TOC } from '@ember/component/template-only';
import type { ComponentLike } from '@glint/template';

const NavItem: TOC<{ Args: { label: string } }> = <template>
  {{yield}}
</template>;

export interface AppHeaderSignature {
  Element: HTMLElement;
  Blocks: {
    aux?: [{ Item: ComponentLike<typeof NavItem> }];
  };
}

export const AppHeader: TOC<AppHeaderSignature> = <template>
  <header>{{yield (hash Item=NavItem) to="aux"}}</header>
</template>;
`.trim()
      });

      const file = path.join(fix.base, 'app/app-header.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const blockParam = (sigs['app/app-header.gts'].AppHeader.blocks.aux!.params[0] as HashBlockParam).Item!;

      expect(blockParam.componentRef).toMatchObject({
        filePath: 'app/app-header.gts',
        exportName: 'NavItem',
        local: true
      });
    });

    test('does not unfold a local wrapper shim named like a component wrapper', async () => {
      using fix = fixture({
        'shim.gts': `
import type { TOC } from '@ember/component/template-only';

// A LOCAL type alias — NOT the canonical wrapper from
// '@ember/component/template-only'
type ComponentLike<T> = { [K in keyof T]: T[K] };

const Item: TOC<{ Args: { label: string } }> = <template>
  {{yield}}
</template>;

export interface ShimSignature {
  Blocks: {
    default?: [{ Item: ComponentLike<typeof Item> }];
  };
}

export const Shim: TOC<ShimSignature> = <template>
  {{yield (hash Item=Item)}}
</template>;
`.trim()
      });

      const file = path.join(fix.base, 'app/shim.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const blockParam = (sigs['app/shim.gts'].Shim.blocks.default!.params[0] as HashBlockParam).Item!;

      // The local `ComponentLike` shim must not be treated as a wrapper
      expect(blockParam.componentRef).toBeUndefined();
    });

    test('extracts the signature of a cross-file component referenced via typeof X', async () => {
      using fix = fixture({
        'nav-link.gts': `
import type { TOC } from '@ember/component/template-only';

export interface NavLinkSignature {
  Element: HTMLAnchorElement;
  Args: { href?: string };
}

export const NavLink: TOC<NavLinkSignature> = <template>
  <a ...attributes>{{yield}}</a>
</template>;
`.trim(),
        'navigation-list.gts': `
import type { TOC } from '@ember/component/template-only';

import { NavLink } from './nav-link.gts';

export interface NavigationListSignature {
  Element: HTMLElement;
  Blocks: {
    default?: [{ Item: typeof NavLink }];
  };
}

export const NavigationList: TOC<NavigationListSignature> = <template>
  <nav>{{yield (hash Item=NavLink)}}</nav>
</template>;
`.trim()
      });

      // Only the story component is an entry point — NavLink is transitive
      const file = path.join(fix.base, 'app/navigation-list.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const blockParam = (sigs['app/navigation-list.gts'].NavigationList.blocks.default!.params[0] as HashBlockParam)
        .Item!;

      // Cross-file refs keep the component's own name (not `local`)
      expect(blockParam.componentRef).toMatchObject({
        filePath: 'app/nav-link.gts',
        exportName: 'NavLink'
      });
      expect(blockParam.componentRef?.local).toBeUndefined();

      // The referenced file's signature is extracted so NavLink isn't empty
      expect(sigs['app/nav-link.gts'].NavLink).toBeDefined();
      expect(sigs['app/nav-link.gts'].NavLink.element).toBe('HTMLAnchorElement');
    });
  });

  describe('unfolds named non-component types in block params', () => {
    test('unfolds a type alias of a single-component hash (MenuDefaultBlock)', async () => {
      using fix = fixture({
        'menu.gts': `
import Component from '@glimmer/component';
import type { WithBoundArgs } from '@glint/template';

export type MenuDefaultBlock = {
  Item: WithBoundArgs<typeof MenuItem, 'registerItem' | 'unregisterItem'>;
};

interface MenuItemSignature {
  Element: HTMLButtonElement;
  Args: { registerItem: (item: unknown) => void };
}

class MenuItem extends Component<MenuItemSignature> {}

export interface MenuSignature {
  Element: HTMLDivElement;
  Blocks: { default: [MenuDefaultBlock] };
}

export class Menu extends Component<MenuSignature> {}
`.trim()
      });

      const file = path.join(fix.base, 'app/menu.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const block = sigs['app/menu.gts'].Menu.blocks.default!;
      // The whole `MenuDefaultBlock` reference becomes one param, unfolded.
      expect(block.params).toHaveLength(1);

      const param = block.params[0] as { nested: { name: string; componentRef?: unknown }[] };

      // The member is folded into `nested`
      expect(param.nested).toHaveLength(1);

      const item = param.nested[0] as {
        name: string;
        componentRef?: { filePath: string; exportName: string; modifiers?: { name: string }[] };
      };

      expect(item.name).toBe('Item');
      expect(item.componentRef).toMatchObject({
        filePath: 'app/menu.gts',
        exportName: 'MenuItem'
      });
      expect(item.componentRef?.modifiers).toEqual([
        { name: 'WithBoundArgs', typeArgs: ['registerItem', 'unregisterItem'] }
      ]);
    });

    test('unfolds an interface with component, nested-interface and plain members (FormBuilder)', async () => {
      using fix = fixture({
        'form.gts': `
import Component from '@glimmer/component';
import type { WithBoundArgs } from '@glint/template';

interface BoundField<DATA> {
  label: string;
  value: DATA;
}

export interface FormBuilder<DATA> {
  Checkbox: WithBoundArgs<typeof CheckboxField, 'Field'>;
  Field: BoundField<DATA>;
  Submit: typeof Submit;
  invalid: boolean;
  submit: () => void;
}

interface FieldSignature {
  Element: HTMLInputElement;
  Args: { Field: unknown };
}

class CheckboxField extends Component<FieldSignature> {}

class Submit extends Component<{ Element: HTMLButtonElement; Args: {} }> {}

export interface FormSignature<DATA> {
  Element: HTMLFormElement;
  Blocks: { default: [FormBuilder<DATA>] };
}

export class Form<DATA> extends Component<FormSignature<DATA>> {}
`.trim()
      });

      const file = path.join(fix.base, 'app/form.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const block = sigs['app/form.gts'].Form.blocks.default!;
      expect(block.params).toHaveLength(1);

      const builder = block.params[0] as {
        nested: {
          name: string;
          componentRef?: { exportName: string; modifiers?: { name: string }[] };
          nested?: { name: string }[];
        }[];
      };

      const byName = Object.fromEntries(builder.nested.map((m) => [m.name, m]));

      // Component member resolves to a componentRef
      expect(byName.Checkbox.componentRef?.exportName).toBe('CheckboxField');
      expect(byName.Checkbox.componentRef?.modifiers).toEqual([
        { name: 'WithBoundArgs', typeArgs: ['Field'] }
      ]);

      // Component member (typeof X)
      expect(byName.Submit.componentRef?.exportName).toBe('Submit');

      // Nested interface member is itself unfolded
      expect(byName.Field.nested).toBeDefined();
      expect(byName.Field.nested).toHaveLength(2);

      // Plain-value members have no componentRef and no nested
      expect(byName.invalid.componentRef).toBeUndefined();
      expect(byName.invalid.nested).toBeUndefined();
      expect(byName.submit.componentRef).toBeUndefined();
      expect(byName.submit.nested).toBeUndefined();
    });

    test('extracts signatures of components referenced inside unfolded types', async () => {
      using fix = fixture({
        'checkbox.gts': `
import Component from '@glimmer/component';

export interface CheckboxSignature {
  Element: HTMLInputElement;
  Args: { name: string };
}

export class CheckboxField extends Component<CheckboxSignature> {}
`.trim(),
        'form.gts': `
import Component from '@glimmer/component';

import { CheckboxField } from './checkbox.gts';

import type { WithBoundArgs } from '@glint/template';

export interface FormBuilder {
  Checkbox: WithBoundArgs<typeof CheckboxField, 'name'>;
  invalid: boolean;
}

export interface FormSignature {
  Element: HTMLFormElement;
  Blocks: { default: [FormBuilder] };
}

export class Form extends Component<FormSignature> {}
`.trim()
      });

      // Only form.gts is an entry point — checkbox.gts is reached solely
      // through a componentRef nested inside the unfolded FormBuilder.
      const file = path.join(fix.base, 'app/form.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      expect(sigs['app/checkbox.gts']?.CheckboxField).toBeDefined();
      expect(Object.keys(sigs['app/checkbox.gts'].CheckboxField.args)).toEqual(['name']);
    });

    test('guards against cyclic type references', async () => {
      using fix = fixture({
        'cycle.gts': `
import Component from '@glimmer/component';

export interface Node {
  label: string;
  child?: Node;
}

export interface CycleSignature {
  Element: HTMLDivElement;
  Blocks: { default: [Node] };
}

export class Cycle extends Component<CycleSignature> {}
`.trim()
      });

      const file = path.join(fix.base, 'app/cycle.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const block = sigs['app/cycle.gts'].Cycle.blocks.default!;
      const root = block.params[0] as { nested?: unknown[] };

      // The self-referential `child?: Node` member is NOT unfolded again.
      expect(root.nested).toBeDefined();
      const child = (root.nested as { child?: { nested?: unknown[] } }[])[0];
      expect(child.child?.nested).toBeUndefined();
    });

    test('does not unfold a name that is both an interface and a component class', async () => {
      using fix = fixture({
        'widget.gts': `
import Component from '@glimmer/component';

export interface Widget {
  label: string;
  count: number;
}

export interface WidgetSignature {
  Element: HTMLDivElement;
  Blocks: { default: [Widget] };
}

export class Widget extends Component<WidgetSignature> {
  count = 0;
  <template><div>{{yield}}</div></template>
}
`.trim()
      });

      const file = path.join(fix.base, 'app/widget.gts');
      const sigs = await parseSignatures([file], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      const block = sigs['app/widget.gts'].Widget.blocks.default!;
      const param = block.params[0] as { nested?: unknown[]; componentRef?: unknown };

      // Declaration merging: the merged symbol resolves to the component
      // class, so the type reference is treated as a componentRef — not unfolded.
      expect(param.componentRef).toBeDefined();
      expect(param.nested).toBeUndefined();
    });
  });

  describe('unfolds object-typed args', () => {
    async function argsOf(source: string) {
      using fix = fixture({ 'option.gts': source.trim() });
      const sigs = await parseSignatures([path.join(fix.base, 'app/option.gts')], {
        tsconfigFile: path.join(fix.base, 'tsconfig.json')
      });

      return sigs['app/option.gts'].Option.args;
    }

    test('keeps the optionality, description and default of nested properties', async () => {
      const args = await argsOf(`
import type { TOC } from '@ember/component/template-only';

interface WidgetArgs {
  /** Label of the widget */
  label: string;
  /** Shown for extra details about the widget */
  subtitle?: string;
  /**
   * Size of the widget
   *
   * @defaultValue 'md'
   */
  size?: 'sm' | 'md' | 'lg';
}

export const Option = {} as unknown as TOC<{
  Args: {
    widget: WidgetArgs;
    additionalWidgets?: WidgetArgs[];
  };
}>;
`);

      const widgetProperties = {
        label: { type: { category: 'string' }, required: true, description: 'Label of the widget' },
        subtitle: { type: { category: 'string' }, required: false, description: 'Shown for extra details about the widget' },
        size: {
          type: { category: 'enum', options: ['sm', 'md', 'lg'] },
          required: false,
          description: 'Size of the widget',
          defaultValue: "'md'"
        }
      };

      expect(args.widget.type).toMatchObject({
        category: 'object',
        raw: 'WidgetArgs',
        properties: widgetProperties
      });
      expect(args.additionalWidgets.type).toMatchObject({
        category: 'array',
        elementType: { category: 'object', properties: widgetProperties }
      });
    });

    test('unfolds an intersection of object types', async () => {
      const args = await argsOf(`
import type { TOC } from '@ember/component/template-only';

type IconSpec = { icon: string } & {
  tooltip?: {
    /** Text of the tooltip */
    title: string;
  };
};

export const Option = {} as unknown as TOC<{
  Args: { icon: IconSpec };
}>;
`);

      expect(args.icon.type).toMatchObject({
        category: 'object',
        raw: 'IconSpec',
        properties: {
          icon: { type: { category: 'string' }, required: true },
          tooltip: {
            type: {
              category: 'object',
              properties: {
                title: {
                  type: { category: 'string' },
                  required: true,
                  description: 'Text of the tooltip'
                }
              }
            },
            required: false
          }
        }
      });
    });

    test('unfolds an args interface another component exports', async () => {
      using fix = fixture({
        'badge.gts': `
import type { TOC } from '@ember/component/template-only';

export interface BadgeArgs {
  /** Text of the badge */
  label: string;
  skin?: 'neutral' | 'success' | 'danger';
}

export const Badge = {} as unknown as TOC<{ Args: BadgeArgs }>;
`.trim(),
        'menu-item.gts': `
import type { TOC } from '@ember/component/template-only';
import type { BadgeArgs } from './badge.gts';

export const MenuItem = {} as unknown as TOC<{
  Args: { title: string; prefixBadge?: BadgeArgs };
}>;
`.trim()
      });

      const sigs = await parseSignatures(
        [path.join(fix.base, 'app/badge.gts'), path.join(fix.base, 'app/menu-item.gts')],
        { tsconfigFile: path.join(fix.base, 'tsconfig.json') }
      );
      const badgeArgs = sigs['app/badge.gts'].Badge.args;

      expect(Object.keys(badgeArgs)).toEqual(['label', 'skin']);
      expect(sigs['app/menu-item.gts'].MenuItem.args.prefixBadge).toMatchObject({
        required: false,
        type: {
          category: 'object',
          raw: 'BadgeArgs',
          properties: {
            label: { type: badgeArgs.label.type, required: true, description: 'Text of the badge' },
            skin: { type: badgeArgs.skin.type, required: false }
          }
        }
      });
    });
  });
});

describe('packages installed by pnpm', () => {
  const STORE = 'node_modules/.pnpm';

  /** `ui` in the store, with a dependency of its own that the app doesn't have. */
  function pnpmFixture(files: Record<string, string>) {
    const fix = fixture({
      [`../${STORE}/ui@1.0.0/node_modules/ui/package.json`]: '{ "name": "ui", "types": "index.d.ts" }',
      [`../${STORE}/floating@1.0.0/node_modules/floating/package.json`]:
        '{ "name": "floating", "types": "index.d.ts" }',
      [`../${STORE}/floating@1.0.0/node_modules/floating/index.d.ts`]:
        "export type Placement = 'top' | 'bottom';",
      ...files
    });

    for (const [name, link] of [
      ['ui', 'node_modules/ui'],
      ['floating', `${STORE}/ui@1.0.0/node_modules/floating`]
    ]) {
      symlinkSync(
        path.join(fix.base, STORE, `${name}@1.0.0`, 'node_modules', name),
        path.join(fix.base, link),
        'junction'
      );
    }

    return fix;
  }

  const placement = { type: { category: 'enum', options: ['top', 'bottom'] } };

  test("reads types that a package's own dependencies declare", async () => {
    using fix = pnpmFixture({
      [`../${STORE}/ui@1.0.0/node_modules/ui/index.d.ts`]: "export type { Placement } from 'floating';",
      'popover.gts': `
import type { TOC } from '@ember/component/template-only';
import type { Placement } from 'ui';

export const Popover = {} as unknown as TOC<{ Args: { placement?: Placement } }>;
`.trim()
    });
    const sigs = await parseSignatures([path.join(fix.base, 'app/popover.gts')], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs['app/popover.gts'].Popover.args).toMatchObject({ placement });
  });

  test("reads a package's template once, with types of its own dependencies", async () => {
    using fix = pnpmFixture({
      [`../${STORE}/ui@1.0.0/node_modules/ui/index.d.ts`]: "export { Tab } from './tab.gts';",
      [`../${STORE}/ui@1.0.0/node_modules/ui/tab.gts`]: `
import type { TOC } from '@ember/component/template-only';
import type { Placement } from 'floating';

export const Tab = {} as unknown as TOC<{ Args: { placement?: Placement } }>;
`.trim(),
      'tabs.gts': `
import type { TOC } from '@ember/component/template-only';
import { Tab } from 'ui/tab.gts';
import { Tab as SameTab } from 'ui';

export const Tabs = {} as unknown as TOC<{
  Blocks: { default: [Tab: typeof Tab, SameTab: typeof SameTab] };
}>;
`.trim()
    });
    const sigs = await parseSignatures([path.join(fix.base, 'app/tabs.gts')], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const { 'app/tabs.gts': tabs, ...others } = sigs;

    expect(Object.keys(tabs)).toEqual(['Tabs']);
    expect(Object.values(others)).toMatchObject([{ Tab: { args: { placement } } }]);
  });
});

describe('default exports', () => {
  test('records the name a default export is declared under', async () => {
    using fix = fixture({
      'menu-item.gts': `
import Component from '@glimmer/component';

export default class MenuItem extends Component<{ Element: HTMLLIElement }> {}

export class MenuItemDivider extends Component<{ Element: HTMLLIElement }> {}
`.trim()
    });

    const file = path.join(fix.base, 'app/menu-item.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });

    expect(sigs['app/menu-item.gts'][Default].name).toBe('MenuItem');
    expect(sigs['app/menu-item.gts'].MenuItemDivider).not.toHaveProperty('name');
  });
});

describe('createDocgenSession', () => {
  const greeting = (args: string) => `
import type { TOC } from '@ember/component/template-only';

export interface GreetingSignature {
  Args: { ${args} };
}

export const Greeting: TOC<GreetingSignature> = <template>Hello {{@name}}</template>;
`;

  test('extracts what parseSignatures does, a file at a time', async () => {
    using fix = fixture({
      'greeting.gts': greeting('name: string'),
      'farewell.gts': greeting('name: string; until?: string').replaceAll('Greeting', 'Farewell')
    });

    const tsconfigFile = path.join(fix.base, 'tsconfig.json');
    const files = ['app/greeting.gts', 'app/farewell.gts'].map((file) => path.join(fix.base, file));
    const session = createDocgenSession({ tsconfigFile })!;

    for (const file of files) {
      expect(session.parseSignatures([file])).toEqual(
        await parseSignatures([file], { tsconfigFile })
      );
    }
  });

  test('extracts a file again once it changes', () => {
    using fix = fixture({ 'greeting.gts': greeting('name: string') });

    const file = path.join(fix.base, 'app/greeting.gts');
    const session = createDocgenSession({ tsconfigFile: path.join(fix.base, 'tsconfig.json') })!;
    const argNames = () => Object.keys(session.parseSignatures([file])['app/greeting.gts']!.Greeting!.args);

    expect(argNames()).toEqual(['name']);

    writeFileSync(file, greeting('name: string; polite?: boolean'));
    // A later modification time, in case the write lands within the last one's resolution.
    utimesSync(file, new Date(), new Date(Date.now() + 2000));

    expect(argNames()).toEqual(['name', 'polite']);
  });

  test('keeps extracting after a file it read stops parsing or is deleted', () => {
    using fix = fixture({
      'greeting.gts': greeting('name: string'),
      'farewell.gts': `
import type { TOC } from '@ember/component/template-only';
import type { GreetingSignature } from './greeting.gts';

export interface FarewellSignature {
  Args: GreetingSignature['Args'];
}

export const Farewell: TOC<FarewellSignature> = <template>Bye {{@name}}</template>;
`
    });

    const greetingFile = path.join(fix.base, 'app/greeting.gts');
    const farewell = path.join(fix.base, 'app/farewell.gts');
    const session = createDocgenSession({ tsconfigFile: path.join(fix.base, 'tsconfig.json') })!;
    const extracted = (file: string) => Object.keys(session.parseSignatures([file]));

    expect(extracted(farewell)).toEqual(['app/farewell.gts']);

    writeFileSync(greetingFile, 'export const Greeting = <template>Hello');
    utimesSync(greetingFile, new Date(), new Date(Date.now() + 2000));

    expect(extracted(greetingFile)).toEqual([]);
    expect(extracted(farewell)).toEqual(['app/farewell.gts']);

    rmSync(greetingFile);

    expect(extracted(greetingFile)).toEqual([]);
    expect(extracted(farewell)).toEqual(['app/farewell.gts']);
  });
});

describe('blocks typed by reference', () => {
  test("reads another signature's block, aliases and their type arguments", async () => {
    using fix = fixture({
      'types.ts': `
export type Row = [row: string];
`.trim(),
      'menu.gts': `
import Component from '@glimmer/component';

import type { Row } from './types';

class Item extends Component<{ Element: HTMLLIElement }> {}

export interface MenuSignature {
  Blocks: {
    default: [item: typeof Item, index?: number];
    actions: [{ label?: string; kind: 'primary' | 'secondary' }];
  };
}

export class Menu extends Component<MenuSignature> {}

interface ListSignature<T> {
  Blocks: {
    default: [item: T, index: number];
    option: [item?: T];
    hash: [{ value?: T; label: string }];
  };
}

type Pair<T> = [first: T, second: T];

type Rest<T> = [first: T, ...rest: string[]];

// Circular, which mustn't hang the docgen
type Loop = Loop2;
type Loop2 = Loop;

export interface MenuButtonSignature {
  Blocks: {
    default: MenuSignature['Blocks']['default'];
    actions: MenuSignature['Blocks']['actions'];
    row: Row;
    list: ListSignature<string>['Blocks']['default'];
    option: ListSignature<string>['Blocks']['option'];
    hash: ListSignature<string>['Blocks']['hash'];
    pair: Pair<number>;
    rest: Rest<number>;
    loop: Loop;
  };
}

export class MenuButton extends Component<MenuButtonSignature> {}
`.trim()
    });

    const file = path.join(fix.base, 'app/menu.gts');
    const sigs = await parseSignatures([file], {
      tsconfigFile: path.join(fix.base, 'tsconfig.json')
    });
    const menu = sigs['app/menu.gts'].Menu.blocks.default!;
    const blocks = sigs['app/menu.gts'].MenuButton.blocks;

    expect(blocks.default!.params).toEqual(menu.params);
    expect(blocks.default!.params).toMatchObject([
      { name: 'item' },
      { name: 'index', type: 'number' }
    ]);
    expect(blocks.actions!.params).toEqual(
      sigs['app/menu.gts'].Menu.blocks.actions!.params
    );
    expect(blocks.actions!.params).toMatchObject([
      { label: { type: 'string' }, kind: { type: '"primary" | "secondary"' } }
    ]);
    expect(blocks.row!.params).toMatchObject([{ name: 'row', type: 'string' }]);
    expect(blocks.list!.params).toMatchObject([
      { name: 'item', type: 'string' },
      { name: 'index', type: 'number' }
    ]);
    expect(blocks.option!.params).toMatchObject([{ name: 'item', type: 'string' }]);
    expect(blocks.hash!.params).toMatchObject([
      { value: { type: 'string' }, label: { type: 'string' } }
    ]);
    expect(blocks.pair!.params).toMatchObject([
      { name: 'first', type: 'number' },
      { name: 'second', type: 'number' }
    ]);
    expect(blocks.rest!.params).toMatchObject([
      { name: 'first', type: 'number' },
      { name: 'rest', type: 'string[]' }
    ]);
    expect(blocks.loop!.params).toEqual([]);
  });
});
