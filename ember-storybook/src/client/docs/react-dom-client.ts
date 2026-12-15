// Storybook's `renderElement` and `unmountElement`, from
// `code/renderers/react/src/react-dom-client.tsx` at v11.0.5.
// `@storybook/react-dom-shim` exported them until Storybook 11, which
// inlines them into addon-docs instead.
import { createElement, useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

import type { ReactElement } from 'react';
import type { Root, RootOptions } from 'react-dom/client';

interface RootState {
  root: Root;
  pendingRenders: Set<() => void>;
}

const nodes = new Map<Element, RootState>();

function WithCallback({ callback, children }: { callback: () => void; children: ReactElement }) {
  const once = useRef<() => void>(undefined);

  useLayoutEffect(() => {
    if (once.current === callback) {
      return;
    }

    once.current = callback;
    callback();
  }, [callback]);

  return children;
}

function settlePendingRenders({ pendingRenders }: RootState) {
  for (const resolve of pendingRenders) {
    resolve();
  }

  pendingRenders.clear();
}

export async function renderElement(
  node: ReactElement,
  el: Element,
  rootOptions?: RootOptions
): Promise<void> {
  let state = nodes.get(el);

  if (!state) {
    state = { root: createRoot(el, rootOptions), pendingRenders: new Set() };
    nodes.set(el, state);
  }

  settlePendingRenders(state);

  if ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT) {
    state.root.render(node);

    return;
  }

  const { promise, resolve } = Promise.withResolvers<undefined>();
  const rendering = state;
  const onCommit = () => {
    rendering.pendingRenders.delete(onCommit);
    resolve(undefined);
  };

  rendering.pendingRenders.add(onCommit);
  rendering.root.render(createElement(WithCallback, { callback: onCommit, children: node }));

  return promise;
}

export function unmountElement(el: Element): void {
  const state = nodes.get(el);

  if (state) {
    state.root.unmount();
    settlePendingRenders(state);
    nodes.delete(el);
  }
}
