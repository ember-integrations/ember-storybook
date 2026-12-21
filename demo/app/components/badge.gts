import type { TOC } from '@ember/component/template-only';

export interface BadgeArgs {
  /** Text of the badge */
  label: string;
  /** Color of the badge */
  skin?: 'neutral' | 'success' | 'danger';
  /** Size of the badge */
  size?: 'sm' | 'md' | 'lg';
}

export interface BadgeSignature {
  Element: HTMLSpanElement;
  Args: BadgeArgs;
}

export const Badge: TOC<BadgeSignature> = <template>
  <span class="badge" data-skin={{@skin}} data-size={{@size}} ...attributes>{{@label}}</span>
</template>;
