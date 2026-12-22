---
status: draft
date: 2026-07-12
decision-makers: [gossi]
consulted: []
informed: []
---

# Generate Story Source from Runtime Args

## Context and Problem Statement

The source decorator generates Ember component invocation code for the docs panel (e.g., `<Greeting @name="Alice" />`). Given a story file without an inline `<template>` in `render()`, the decorator must construct a plausible invocation from the component's available arguments.

Storybook provides two data sources: `args` (current argument values, merged from meta-level defaults and story-level overrides) and `argTypes` (the complete set of available controls, including those without current values). The decorator must decide which arguments to include in the generated source and in what format.

## Decision Drivers

- Show args that the user has explicitly set (whether at meta or story level)
- Avoid generating invalid syntax — bare `@key` is not valid Ember/Glimmer
- Action functions (non-serializable values) must appear as pass-through references, not be silently dropped
- Keep the generated source concise — don't bloat it with every possible control

## Considered Options

- **Only `args` entries** — Iterate `Object.entries(args)` and format each known value; skip keys that only exist in `argTypes`.
- **Union of `args` + `argTypes`** — Show every possible control as either a formatted value or a bare `@key` / `@key={{@key}}` passthrough.
- **Only `args` entries, with explicit show-all-controls opt-in** — Same as first option, but add a `showDefaultControls` parameter for users who want all controls in the source.

## Decision Outcome

Chosen option: **Only `args` entries**.

`args` already contains merged defaults from meta.args plus any per-story overrides. Anything in `args` has a value the user cares about. Keys only in `argTypes` are irrelevant for source display — they'd produce noisy output with no meaningful values.

Only `args` entries are iterated, and with the component's signature, only the args it takes: a story's argTypes can add args that only serve the story (#66). A signature that lists no args counts every arg, as it may be one that couldn't be read. Each entry is formatted as follows:

| Value type | Format |
|---|---|
| `string` | `@key="value"` |
| `number` / `boolean` | `@key={{42}}` / `@key={{true}}` |
| Function / object (in argTypes) | `@key={{@key}}` (passthrough reference) |
| Function / object (not in argTypes) | omitted |
| `undefined` / `null` | omitted |

Inline templates (`render()` with `<template>`) follow the same resolution logic via `resolveTemplateArgs`: `{{args.key}}` is substituted with the actual value, or with `{{@key}}` for a value it can't print. An attribute or argument bound to an arg without a value is left out (#136, #138), even where passing an attribute `undefined` removes the component's own: Storybook drops undefined args as controls change, so a cleared arg and an unset one look the same. Text, and a quoted attribute value, keep `{{@key}}` for an arg without a value. The components manifest reads args from source, and leaves one out only where it can name every arg the story and its meta set, inherited ones included. A spread after an object's own `args`, a quoted `'args'` key, or a story whose object it can't see (in `export { … }`, or an alias of another story) hides them.

### Consequences

- Good, because the generated source is minimal — only args the user has actually configured appear.
- Bad, because the manifest can't see args set in `.storybook/preview`, so it leaves out what's bound to them, and a signature docgen reads only in part leaves out the args it misses.
- Bad, because users who want to see all available controls in the source (e.g., for documentation) have no built-in way to opt in.
- Neutral, because the `allKeys` union approach was explored and discarded — it produced noise and required reverting.

### Confirmation

`generateSource` iterates `Object.entries(args)` — verified by unit tests. The `toArgument` helper returns `@key={{@key}}` for any arg value that isn't string/number/boolean, undefined or null but has a matching key in `argTypes`. Both callers, the source decorator and the components manifest, pass every key in `args` as known, so such an arg is always bound: Storybook 11 keeps `argTypes` out of the story context, and Storybook 10 inferred one for every initial arg.

## More Information

This decision was refined through several iterations in a single session:

1. Initially actions were filtered out (returning `undefined`) — discarded because actions are valid Ember arguments.
2. The `allKeys` union of `args` + `argTypes` was tried — discarded because it produced noisy output including controls with no meaningful values.
3. Bare `@key` was tried for argTypes-only keys — discarded because bare `@key` is invalid Ember/Glimmer syntax.
4. Then: show only `args` entries, use `@key={{@key}}` for non-serializable values, skip everything else.
5. #138 settled on printing values with no switch between values and bindings: args without a value are left out, as are args the component doesn't take (#66).
