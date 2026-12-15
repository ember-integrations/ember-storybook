import { enhanceArgTypes } from 'storybook/internal/docs-tools';

import { OUTLET_GLOBAL_KEY } from '../outlet-key';

import type { ArgTypesEnhancer, Globals, GlobalTypes, Parameters } from 'storybook/internal/types';

export { render, renderToCanvas } from './render';

export const parameters: Parameters = {
  renderer: 'ember',
  docs: {
    story: { inline: true }
  }
};

/**
 * The "Ember" toolbar menu: how a route story should render `{{outlet}}`.
 *
 * No `toolbar` here: the menu UI (with the Ember brand icon) is a custom tool
 * in `src/manager`, because Storybook only resolves toolbar icons against its
 * fixed built-in icon map.
 */
export const globalTypes: GlobalTypes = {
  [OUTLET_GLOBAL_KEY]: {
    description: 'How a route story renders {{outlet}}'
  }
};

/**
 * Storybook merges a project's `initialGlobals` over these, so a project can
 * still start with `initialGlobals: { outlet: 'placeholder' }`.
 */
export const initialGlobals: Globals = {
  [OUTLET_GLOBAL_KEY]: 'hole'
};

export const argTypesEnhancers: ArgTypesEnhancer[] = [enhanceArgTypes];
