import { Badge } from './badge.gts';

import type { BadgeArgs } from './badge.gts';
import type { TOC } from '@ember/component/template-only';

export interface MenuItemSignature {
  Element: HTMLLIElement;
  Args: {
    /** Title of the item */
    title: string;
    /** Badge displayed before the title */
    prefixBadge?: BadgeArgs;
  };
}

export const MenuItem: TOC<MenuItemSignature> = <template>
  <li class="menu-item" ...attributes>
    {{#if @prefixBadge}}
      <Badge
        @label={{@prefixBadge.label}}
        @skin={{@prefixBadge.skin}}
        @size={{@prefixBadge.size}}
      />
    {{/if}}
    {{@title}}
  </li>
</template>;
