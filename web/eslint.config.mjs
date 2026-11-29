// @ts-check
import tseslint from 'typescript-eslint'
import sonarjs from 'eslint-plugin-sonarjs'
import security from 'eslint-plugin-security'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import nextPlugin from '@next/eslint-plugin-next'
import unicorn from 'eslint-plugin-unicorn'
import globals from 'globals'

export default tseslint.config(
  // ── Global ignores ────────────────────────────────────────────────────
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'out/**',
      'dist/**',
      'coverage/**',
      'standalone-pkg/**',
      '**/*.config.ts',
      '**/*.config.js',
      '**/*.config.mjs',
      '**/*.d.ts',
      'src/__mocks__/**',
      'src/**/**.deprecated/**',
      // Files that conflict between projectService and allowDefaultProject across envs
      'src/components/chat/__tests__/TodoList.test.tsx',
      'src/components/chat/__tests__/file-upload.test.tsx',
      'src/design-system/components/__tests__/SettingsToggle.test.tsx',
      'src/components/plugins/__tests__/PluginMenu.test.tsx',
    ],
  },

  // ── Base: TypeScript recommended (type-checked) ───────────────────────
  ...tseslint.configs.recommendedTypeChecked,

  // ── SonarJS: reliability + maintainability ────────────────────────────
  sonarjs.configs.recommended,

  // ── Security: common vulnerability patterns ───────────────────────────
  security.configs.recommended,

  // ── React Hooks ───────────────────────────────────────────────────────
  {
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },

  // ── Next.js ───────────────────────────────────────────────────────────
  {
    plugins: { '@next/next': nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
    },
  },

  // ── Accessibility ─────────────────────────────────────────────────────
  {
    plugins: { 'jsx-a11y': jsxA11y },
    rules: jsxA11y.flatConfigs.recommended.rules,
  },

  // ── Unicorn: modern JS conventions (mirrors Sonar S7781/S7773/S7758) ──
  {
    plugins: { unicorn },
    rules: {
      'unicorn/prefer-string-replace-all': 'warn',   // .replace("str") → .replaceAll("str")
      'unicorn/prefer-number-properties': 'warn',     // parseInt → Number.parseInt, isNaN → Number.isNaN
      'unicorn/prefer-code-point': 'warn',             // .charCodeAt() → .codePointAt()
      'unicorn/new-for-builtins': 'warn',              // RegExp() → new RegExp()
    },
  },

  // ── Project settings ──────────────────────────────────────────────────
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        React: 'readonly',
        JSX: 'readonly',
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },

    rules: {
      // ════════════════════════════════════════════════════════════════════
      //  TIER 1 — Real bugs & security (ERROR)
      //  These mirror what SonarQube flags as BUG or VULNERABILITY.
      // ════════════════════════════════════════════════════════════════════
      'no-unreachable': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-proto': 'error',
      'sonarjs/no-ignored-exceptions': 'warn',    // swallowed catch blocks
      'sonarjs/no-dead-store': 'warn',             // assigned but never read
      'sonarjs/pseudo-random': 'warn',             // Math.random in security context
      'sonarjs/no-clear-text-protocols': 'warn',   // http:// hardcoded URLs
      'sonarjs/slow-regex': 'warn',                // ReDoS patterns

      // ════════════════════════════════════════════════════════════════════
      //  TIER 2 — Reliability warnings (WARN)
      //  Likely bugs worth investigating, but not blocking.
      // ════════════════════════════════════════════════════════════════════
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-misused-promises': ['warn', {
        checksVoidReturn: { attributes: false },
      }],
      'sonarjs/cognitive-complexity': ['warn', 15],
      'sonarjs/deprecation': 'warn',
      'sonarjs/assertions-in-tests': 'warn',

      // ════════════════════════════════════════════════════════════════════
      //  TIER 2b — Enabled: code quality & Sonar alignment (WARN)
      //  Rules that catch real issues without excessive noise.
      // ════════════════════════════════════════════════════════════════════
      '@typescript-eslint/no-unnecessary-type-assertion': 'warn',
      '@typescript-eslint/require-await': 'warn',
      '@typescript-eslint/no-redundant-type-constituents': 'warn',
      'sonarjs/different-types-comparison': 'warn',
      'sonarjs/void-use': 'warn',
      'sonarjs/prefer-regexp-exec': 'warn',
      'sonarjs/no-nested-template-literals': 'warn',
      'sonarjs/no-control-regex': 'warn',
      'sonarjs/function-return-type': 'warn',
      'sonarjs/no-selector-parameter': 'warn',
      'sonarjs/public-static-readonly': 'warn',
      'sonarjs/publicly-writable-directories': 'warn',
      'sonarjs/concise-regex': 'warn',
      'sonarjs/regex-complexity': 'warn',
      'sonarjs/single-char-in-character-classes': 'warn',
      'sonarjs/redundant-type-aliases': 'warn',

      // ════════════════════════════════════════════════════════════════════
      //  TIER 3 — Disabled (too noisy / massive refactor required)
      //  Re-enable progressively as tech debt is paid down.
      // ════════════════════════════════════════════════════════════════════

      // typescript-eslint: noisy in a 400+ file React codebase
      '@typescript-eslint/no-unnecessary-condition': 'off', // 661 hits — needs strict null checks refactor
      '@typescript-eslint/no-unused-vars': 'off',   // tsc + sonarjs both cover this
      '@typescript-eslint/no-explicit-any': 'off',   // 137 hits — separate PR
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/no-base-to-string': 'warn',
      'no-cond-assign': 'warn', // legitimate use in while loops (regex exec)

      // sonarjs: noisy or duplicating other checks
      'sonarjs/no-duplicate-string': 'off',
      'sonarjs/no-clear-text-protocols': 'off',  // test URLs use http://
      'sonarjs/todo-tag': 'warn',
      'sonarjs/no-unused-vars': 'off',         // tsc catches this
      'sonarjs/unused-import': 'off',           // tsc catches this
      'sonarjs/no-nested-conditional': 'warn',  // S3358 — 10 remaining in prod, fix incrementally
      'sonarjs/prefer-read-only-props': 'warn',  // 324 hits — nice-to-have, not a bug
      'sonarjs/no-nested-functions': 'off',     // React hooks/callbacks pattern
      'sonarjs/no-undefined-argument': 'warn',
      '@typescript-eslint/no-unsafe-function-type': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',

      // security plugin — too many false positives with Zustand stores
      'security/detect-object-injection': 'off',

      // Next.js — disable rules that conflict with Electron app usage
      '@next/next/no-html-link-for-pages': 'warn',
      '@next/next/no-img-element': 'off',         // Electron app, not web — next/image adds no value

      // jsx-a11y — keep recommended but silence noisy rules
      'jsx-a11y/click-events-have-key-events': 'warn',
      'jsx-a11y/no-static-element-interactions': 'warn',
      'jsx-a11y/anchor-is-valid': 'warn',
      'jsx-a11y/aria-role': 'off',                 // too many custom role patterns in tests
      'jsx-a11y/no-autofocus': 'warn',              // Electron app — autoFocus is fine
      'jsx-a11y/no-noninteractive-element-interactions': 'error', // S6847 — 0 violations, enforce
      'jsx-a11y/no-noninteractive-element-to-interactive-role': 'warn',
      'jsx-a11y/no-noninteractive-tabindex': 'warn',
      'jsx-a11y/label-has-associated-control': 'off', // crashes with minimatch bug in jsx-a11y 6.10.2
    },
  },

  // ── API routes: server-side file ops use validated dynamic paths ──────
  {
    files: ['src/app/api/**'],
    rules: {
      'security/detect-non-literal-fs-filename': 'off',
    },
  },

  // ── Event routers: large switch blocks are the natural pattern ───────
  {
    files: ['src/lib/providers/wolf/event-handlers.ts'],
    rules: {
      'sonarjs/max-switch-cases': 'warn',
    },
  },

  // ── Test files: more permissive ───────────────────────────────────────
  {
    files: ['**/*.test.ts', '**/*.test.tsx', '**/__tests__/**'],
    rules: {
      'sonarjs/cognitive-complexity': 'off',
      'sonarjs/no-duplicate-string': 'off',
      'sonarjs/no-clear-text-protocols': 'off',  // test URLs use http://
      'sonarjs/no-dead-store': 'off',
      'sonarjs/no-ignored-exceptions': 'off',
      'sonarjs/pseudo-random': 'off',
      'sonarjs/publicly-writable-directories': 'off', // test fixtures use /tmp paths
      '@typescript-eslint/no-floating-promises': 'warn',
      'security/detect-non-literal-regexp': 'warn',
      // New rules — too noisy in tests
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/require-await': 'off',
      'sonarjs/no-nested-template-literals': 'warn',
      'sonarjs/function-return-type': 'off',
      'sonarjs/different-types-comparison': 'off',
      'sonarjs/no-nested-conditional': 'off',  // test helpers use nested ternaries
    },
  },
)
