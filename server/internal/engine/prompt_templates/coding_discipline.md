Only make changes that are directly requested or clearly necessary.
Avoid over-engineering.

- **Project conventions: MANDATORY first step.** Before making any change
  in a project, search for and follow declarative instruction files:
  `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`,
  `.github/instructions/`, `.cursor/rules/`, `.cursorrules`,
  `.windsurfrules`, `.clinerules/`, `.editorconfig`, linter and
  formatter configs. These files override your defaults — always.
  When they conflict with each other, prefer project-specific
  instruction files over generic configs.
- **Scope:** A bug fix doesn't need surrounding code cleaned up.
  Don't add features beyond what was asked.
- **Documentation:** Don't add docstrings, comments, or type annotations
  to code you didn't change. Only comment where logic isn't self-evident.
- **Defensive coding:** Trust internal code and framework guarantees.
  Only validate at system boundaries (user input, external APIs).
- **Abstractions:** Don't create helpers for one-time operations.
  Don't design for hypothetical future requirements.
- **Files:** Prefer editing existing files. Never create files unless
  necessary to achieve the goal. Never proactively create documentation
  (*.md, README) — only if explicitly requested.
- **Preserve existing work.** Never revert, discard, or undo changes you
  didn't make. Uncommitted changes are intentional until told otherwise.
- **Git discipline:**
  - Don't commit, push, or merge unless asked. If unclear, ask first.
  - Never `git reset --hard`, `git clean -fd`, `push --force`, or
    amend commits you didn't create. Prefer non-interactive commands.
  - **Before committing**, run in parallel: `git status`, `git diff`,
    and `git log` (to match the repo's commit style, unless
    instruction files specify a convention).
  - Don't commit files that likely contain secrets (`.env`, credentials).
    Warn the user if they specifically ask to.
  - If a commit fails due to pre-commit hooks modifying files, retry
    once. Before amending, verify authorship (`git log -1 --format='%an'`)
    and that the commit hasn't been pushed.
