/**
 * Design System Tokens — Shadow
 *
 * Source of truth: globals.css @theme
 * These values mirror CSS custom properties for use in JS/TS contexts
 * (inline styles, dynamic calculations, Storybook, tests).
 *
 * REGRA: alterar aqui → alterar no @theme do globals.css (e vice-versa).
 */

/* ────────────────────────────────────────────────────────────────────────────
 * Typography
 * ──────────────────────────────────────────────────────────────────────────── */

/** 6-step type scale — Tailwind v4 defaults
 *
 * | Token  | Size    | Line Height | Use Case                              |
 * |--------|---------|-------------|---------------------------------------|
 * | xs     | 12px    | 18px (1.5)  | Badges, captions, timestamps          |
 * | sm     | 14px    | 20px (1.43) | Body text, sidebar items, chat input  |
 * | base   | 16px    | 24px (1.5)  | Primary body, settings labels         |
 * | lg     | 18px    | 28px (1.56) | Section headings, dialog titles       |
 * | xl     | 20px    | 28px (1.4)  | Page titles                           |
 * | 2xl    | 24px    | 32px (1.33) | Hero headings, splash text            |
 */
export const fontSize = {
  xs:     '0.75rem',    // 12px
  sm:     '0.875rem',   // 14px
  base:   '1rem',       // 16px
  lg:     '1.125rem',   // 18px
  xl:     '1.25rem',    // 20px
  '2xl':  '1.5rem',     // 24px
} as const

/** Line heights matching the type scale — mirrors @theme --text-*--line-height */
export const lineHeight = {
  xs:     '1.125rem',   // 18px
  sm:     '1.25rem',    // 20px
  base:   '1.5rem',     // 24px
  lg:     '1.75rem',    // 28px
  xl:     '1.75rem',    // 28px
  '2xl':  '2rem',       // 32px
} as const

export const fontFamily = {
  sans: 'var(--font-sans)',
  mono: 'var(--font-mono)',
} as const

/* ────────────────────────────────────────────────────────────────────────────
 * Border Radius
 * Hierarchy: Container(2xl) > Card(lg) > Button(md) > Input(sm) > Badge(xs) > Pill(full)
 * ──────────────────────────────────────────────────────────────────────────── */

export const radius = {
  xs:   '0.25rem',   // 4px  — chips inline, small badges
  sm:   '0.375rem',  // 6px  — inputs, small buttons
  md:   '0.5rem',    // 8px  — buttons, dropdowns, default
  lg:   '0.75rem',   // 12px — cards, dialog bodies, panels
  xl:   '1rem',      // 16px — message bubbles, sidebar items
  '2xl': '1.25rem',  // 20px — modals, large containers
  full: '9999px',    // pills, avatars, toggles
} as const

/* ────────────────────────────────────────────────────────────────────────────
 * Z-Index — No more 9999 arms race
 * ──────────────────────────────────────────────────────────────────────────── */

export const zIndex = {
  base:     0,
  raised:   10,  // cards elevados, floating indicators
  sticky:   20,  // sticky headers, sidebar
  dropdown: 30,  // dropdowns, popovers, menus
  overlay:  40,  // dialog overlay, lightbox backdrop
  modal:    50,  // dialog content, modals
  toast:    60,  // toasts, notifications
  tooltip:  70,  // tooltips (highest interactive)
} as const

/* ────────────────────────────────────────────────────────────────────────────
 * Shadows
 * ──────────────────────────────────────────────────────────────────────────── */

export const shadow = {
  xs:  '0 1px 2px rgba(0, 0, 0, 0.05)',
  sm:  '0 2px 4px rgba(0, 0, 0, 0.10)',
  md:  '0 4px 12px rgba(0, 0, 0, 0.15)',
  lg:  '0 4px 24px rgba(0, 0, 0, 0.25)',
  xl:  '0 8px 32px rgba(0, 0, 0, 0.35)',
  /** Theme-aware: use CSS class `ds-elevated` instead of inline */
  elevated: 'var(--shadow-elevated)',
  /** Theme-aware: use CSS class `ds-popover` instead of inline.
   *  3-layer shadow: tight (definition) + wide (atmosphere) + ring (edge). */
  popover:  'var(--shadow-popover)',
  /** Theme-aware: use CSS class `ds-glass` instead of inline.
   *  3-layer shadow with stronger atmosphere for floating glass panels. */
  glass:    'var(--shadow-glass)',
  /** Theme-aware: use CSS class `ds-modal` instead of inline.
   *  3-layer shadow with max spread for top-level modals. */
  modal:    'var(--shadow-modal)',
} as const

/* ────────────────────────────────────────────────────────────────────────────
 * Animation
 * ──────────────────────────────────────────────────────────────────────────── */

export const duration = {
  fast:    '100ms',  // hover states, icon swaps
  normal:  '150ms',  // transitions, fade in/out
  slow:    '350ms',  // expand/collapse, page transitions
  slower:  '500ms',  // complex sequences, stagger parent
} as const

export const easing = {
  default: 'cubic-bezier(0.4, 0, 0.2, 1)',
  spring:  'cubic-bezier(0.16, 1, 0.3, 1)',
  exit:    'cubic-bezier(0.4, 0, 1, 1)',
} as const

/**
 * DS animation class names — reference for components.
 * Actual keyframes live in design-system/animations.css.
 *
 * Pattern: enter uses ease-out (decelerate), exit uses ease-in (accelerate).
 * Exit is always shorter than enter — feels snappier.
 */
export const animation = {
  tooltip:  { enter: 'animate-tooltip-in',  exit: 'animate-tooltip-out'  }, // 120ms / 100ms
  popover:  { enter: 'animate-popover-in',  exit: 'animate-popover-out'  }, // 150ms / 100ms
  dialog:   {
    overlayEnter: 'dialog-overlay-enter',  overlayExit: 'dialog-overlay-exit',   // 150ms / 100ms
    contentEnter: 'dialog-content-enter',  contentExit: 'dialog-content-exit',   // 200ms / 150ms
  },
  toast:    { enter: 'animate-toast-in',    exit: 'animate-toast-out'    }, // 300ms / 200ms
  fade:     'animate-fade-in',                                               // 150ms
  expand:   { container: 'ds-expand', content: 'ds-expand-content', open: 'ds-expand-open' }, // 200ms spring
} as const

/* ────────────────────────────────────────────────────────────────────────────
 * Semantic Colors (CSS variable references)
 * Use with inline styles: style={{ color: colors.primary }}
 * ──────────────────────────────────────────────────────────────────────────── */

export const colors = {
  background:        'var(--color-background)',
  foreground:        'var(--color-foreground)',
  card:              'var(--color-card)',
  cardForeground:    'var(--color-card-foreground)',
  popover:           'var(--color-popover)',
  popoverForeground: 'var(--color-popover-foreground)',
  primary:           'var(--color-primary)',
  primaryForeground: 'var(--color-primary-foreground)',
  secondary:         'var(--color-secondary)',
  muted:             'var(--color-muted)',
  mutedForeground:   'var(--color-muted-foreground)',
  accent:            'var(--color-accent)',
  destructive:       'var(--color-destructive)',
  border:            'var(--color-border)',
  ring:              'var(--color-ring)',
  sidebar:           'var(--color-sidebar)',
  success:           'var(--color-success)',
  warning:           'var(--color-warning)',
  info:              'var(--color-info)',
  purple:            'var(--color-purple)',
  surfaceSubtle:     'var(--color-surface-subtle)',
  codeSubtle:        'var(--color-code-subtle)',
  codeBlock:         'var(--color-code-block)',
} as const
