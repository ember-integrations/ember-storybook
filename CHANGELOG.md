# Changelog

## Release (2026-12-22)

* ember-storybook 0.7.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#133](https://github.com/ember-integrations/ember-storybook/pull/133) Add support for unfolding object-typed args in the Args table ([@phndiaye](https://github.com/phndiaye))
  * [#139](https://github.com/ember-integrations/ember-storybook/pull/139) Show only the args a story passes in "Show code" ([@aklkv](https://github.com/aklkv))

#### :bug: Bug Fix
* Other
  * [#144](https://github.com/ember-integrations/ember-storybook/pull/144) Read a component's signature through its base classes ([@aklkv](https://github.com/aklkv))
* `ember-storybook`
  * [#141](https://github.com/ember-integrations/ember-storybook/pull/141) List a meta's subcomponents on the docs page instead of throwing ([@aklkv](https://github.com/aklkv))

#### :house: Internal
* `ember-storybook`
  * [#143](https://github.com/ember-integrations/ember-storybook/pull/143) Leave out meta subcomponents a later spread or computed key may replace ([@aklkv](https://github.com/aklkv))

#### Committers: 2
- Alexey Kulakov ([@aklkv](https://github.com/aklkv))
- Philippe Ndiaye ([@phndiaye](https://github.com/phndiaye))

## Release (2026-12-20)

* ember-storybook 0.6.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#122](https://github.com/ember-integrations/ember-storybook/pull/122) Support Storybook's docgen server ([@aklkv](https://github.com/aklkv))
  * [#89](https://github.com/ember-integrations/ember-storybook/pull/89) Generate Storybook's components manifest for AI agents (MCP) ([@aklkv](https://github.com/aklkv))

#### :bug: Bug Fix
* `ember-storybook`
  * [#131](https://github.com/ember-integrations/ember-storybook/pull/131) Fix inferred option values in control panel ([@tcjr](https://github.com/tcjr))
  * [#135](https://github.com/ember-integrations/ember-storybook/pull/135) Pick the route-story backend on Ember 7.5 ([@aklkv](https://github.com/aklkv))
  * [#88](https://github.com/ember-integrations/ember-storybook/pull/88) Look up a story's signature in its own component file ([@aklkv](https://github.com/aklkv))
* Other
  * [#117](https://github.com/ember-integrations/ember-storybook/pull/117) Read the params of a block typed by reference ([@aklkv](https://github.com/aklkv))

#### :memo: Documentation
* [#82](https://github.com/ember-integrations/ember-storybook/pull/82) Document large story suites and `preview.type` ([@aklkv](https://github.com/aklkv))

#### Committers: 2
- Alexey Kulakov ([@aklkv](https://github.com/aklkv))
- Tom Carter ([@tcjr](https://github.com/tcjr))

## Release (2026-11-07)

* ember-storybook 0.5.1 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#86](https://github.com/ember-integrations/ember-storybook/pull/86) Wait for the story index before building the docs data ([@aklkv](https://github.com/aklkv))
  * [#85](https://github.com/ember-integrations/ember-storybook/pull/85) Show the inherited or helper render template in "Show code" ([@aklkv](https://github.com/aklkv))
  * [#118](https://github.com/ember-integrations/ember-storybook/pull/118) Show block descriptions and yielded components' names in the Blocks table ([@aklkv](https://github.com/aklkv))
  * [#124](https://github.com/ember-integrations/ember-storybook/pull/124) Fix `{{outlet}}` for ember-beta and ember-alpha ([@gossi](https://github.com/gossi))

#### :house: Internal
* `ember-storybook`
  * [#87](https://github.com/ember-integrations/ember-storybook/pull/87) Share one @mdx-js/react with the compiled MDX pages ([@aklkv](https://github.com/aklkv))

#### Committers: 2
- Alexey Kulakov ([@aklkv](https://github.com/aklkv))
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-10-12)

* ember-storybook 0.5.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#90](https://github.com/ember-integrations/ember-storybook/pull/90) Support transition from `{{outlet}}` to `@outlet` ([@gossi](https://github.com/gossi))

#### :bug: Bug Fix
* `ember-storybook`
  * [#78](https://github.com/ember-integrations/ember-storybook/pull/78) Fix inline template lookup for multi-word story export names ([@marina-semeia](https://github.com/marina-semeia))

#### Committers: 2
- Marina Avataneo ([@marina-semeia](https://github.com/marina-semeia))
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-25)

* ember-storybook 0.4.2 (patch)

#### :memo: Documentation
* `ember-storybook`
  * [#74](https://github.com/ember-integrations/ember-storybook/pull/74) Write readme ([@gossi](https://github.com/gossi))
* Other
  * [#71](https://github.com/ember-integrations/ember-storybook/pull/71) Add Documentation Site ([@gossi](https://github.com/gossi))

#### :house: Internal
* `ember-storybook`
  * [#75](https://github.com/ember-integrations/ember-storybook/pull/75) Clean Ember peer dependencies ([@gossi](https://github.com/gossi))
* Other
  * [#73](https://github.com/ember-integrations/ember-storybook/pull/73) Enable renovate ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-09)

* ember-storybook 0.4.1 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#69](https://github.com/ember-integrations/ember-storybook/pull/69) Support Test Codegen plugin ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-09)

* ember-storybook 0.4.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#67](https://github.com/ember-integrations/ember-storybook/pull/67) Support csf-next syntax ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-07)

* ember-storybook 0.3.2 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#65](https://github.com/ember-integrations/ember-storybook/pull/65) Revert arg sorting ([@gossi](https://github.com/gossi))
  * [#63](https://github.com/ember-integrations/ember-storybook/pull/63) Fix `{{outlet}}` ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-05)

* ember-storybook 0.3.1 (patch)

#### :house: Internal
* `ember-storybook`
  * [#60](https://github.com/ember-integrations/ember-storybook/pull/60) Add Consumer/Smoke Tests ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-05)

* ember-storybook 0.3.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#58](https://github.com/ember-integrations/ember-storybook/pull/58) Support `{{outlet}}` for route stories ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-09-01)

* ember-storybook 0.2.1 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#56](https://github.com/ember-integrations/ember-storybook/pull/56) Unfold interfaces as hash block params into the docs ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-26)

* ember-storybook 0.2.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#52](https://github.com/ember-integrations/ember-storybook/pull/52) Sort args in Control alphabetically ([@gossi](https://github.com/gossi))

#### :bug: Bug Fix
* `ember-storybook`
  * [#53](https://github.com/ember-integrations/ember-storybook/pull/53) keep required types required ([@gossi](https://github.com/gossi))
  * [#51](https://github.com/ember-integrations/ember-storybook/pull/51) ArgTypes and signature merging no longer eliminate information ([@gossi](https://github.com/gossi))
  * [#49](https://github.com/ember-integrations/ember-storybook/pull/49) Unfold types in rendering the signature ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-25)

* ember-storybook 0.1.6 (patch)
* typedoc-plugin-ember 0.0.3 (patch)

#### :house: Internal
* `typedoc-plugin-ember`
  * [#43](https://github.com/ember-integrations/ember-storybook/pull/43) Add repository URL for provenance ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-25)

* ember-storybook 0.1.5 (patch)
* typedoc-plugin-ember 0.0.2 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#41](https://github.com/ember-integrations/ember-storybook/pull/41) Improve Controls and Docs page ([@gossi](https://github.com/gossi))
  * [#40](https://github.com/ember-integrations/ember-storybook/pull/40) Rework docgen ([@gossi](https://github.com/gossi))

#### :house: Internal
* `ember-storybook`
  * [#42](https://github.com/ember-integrations/ember-storybook/pull/42) Do not bundle `typedoc-plugin-ember` ([@gossi](https://github.com/gossi))
* `typedoc-plugin-ember`
  * [#36](https://github.com/ember-integrations/ember-storybook/pull/36) Release typedoc-plugin-ember ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-20)

* ember-storybook 0.1.4 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#34](https://github.com/ember-integrations/ember-storybook/pull/34) Repair the build ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-15)

* ember-storybook 0.1.3 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#23](https://github.com/ember-integrations/ember-storybook/pull/23) Fix Booting the Ember App ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-12)

* ember-storybook 0.1.2 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#21](https://github.com/ember-integrations/ember-storybook/pull/21) Fix Ember environment ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-12)

* ember-storybook 0.1.1 (patch)

#### :bug: Bug Fix
* `ember-storybook`
  * [#18](https://github.com/ember-integrations/ember-storybook/pull/18) Bugfixes for the Build ([@gossi](https://github.com/gossi))

#### :house: Internal
* [#20](https://github.com/ember-integrations/ember-storybook/pull/20) Ember Test Matrix ([@gossi](https://github.com/gossi))

#### Committers: 1
- Thomas Gossmann ([@gossi](https://github.com/gossi))

## Release (2026-08-11)

* ember-storybook 0.1.0 (minor)

#### :rocket: Enhancement
* `ember-storybook`
  * [#12](https://github.com/ember-integrations/ember-storybook/pull/12) Docgen ([@gossi](https://github.com/gossi))
  * [#11](https://github.com/ember-integrations/ember-storybook/pull/11) Story source for TOC components/stories ([@gossi](https://github.com/gossi))

#### :bug: Bug Fix
* `ember-storybook`
  * [#13](https://github.com/ember-integrations/ember-storybook/pull/13) Fix component name in story source ([@gossi](https://github.com/gossi))

#### :house: Internal
* `ember-storybook`
  * [#16](https://github.com/ember-integrations/ember-storybook/pull/16) Trigger Release ([@gossi](https://github.com/gossi))
  * [#15](https://github.com/ember-integrations/ember-storybook/pull/15) Revert "Prepare Release v0.1.0" ([@gossi](https://github.com/gossi))
  * [#9](https://github.com/ember-integrations/ember-storybook/pull/9) Prepare Release v0.1.0 ([@github-actions[bot]](https://github.com/apps/github-actions))
  * [#14](https://github.com/ember-integrations/ember-storybook/pull/14) Remove Commented code and logs ([@gossi](https://github.com/gossi))
* Other
  * [#10](https://github.com/ember-integrations/ember-storybook/pull/10) Setup tests with vitest ([@gossi](https://github.com/gossi))
  * [#8](https://github.com/ember-integrations/ember-storybook/pull/8) Setup `release-plan` ([@gossi](https://github.com/gossi))

#### Committers: 2
- GitHub Actions [Bot] ([@github-actions](https://github.com/apps/github-actions))
- Thomas Gossmann ([@gossi](https://github.com/gossi))
