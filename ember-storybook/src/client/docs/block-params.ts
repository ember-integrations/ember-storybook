import type { BlockInfo, BlockParam, HashBlockParam } from 'ember-docgen';

function isBlockParam(param: BlockParam | HashBlockParam): param is BlockParam {
  // A yielded hash can have `name` and `type` keys too, holding block params.
  return typeof param.name === 'string' && typeof param.type === 'string';
}

/**
 * Unwrap every block param: yield hashes expand to their named entries and
 * unfolded named types descend into all members — the whole param tree. Use
 * wherever every referenced component must be found (subcomponent
 * collection, ref rewriting).
 */
export function unwrapBlockParams(params: BlockInfo['params']): BlockParam[] {
  const result: BlockParam[] = [];

  for (const param of params) {
    if (isBlockParam(param)) {
      result.push(param);

      const nested = param.nested;

      if (nested && nested.length > 0) {
        result.push(...unwrapBlockParams(nested));
      }
    } else {
      result.push(...unwrapBlockParams(Object.values(param)));
    }
  }

  return result;
}
