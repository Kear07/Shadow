#!/usr/bin/env bash
# validate.sh — Validates skill SKILL.md frontmatter and structure
# Usage: ./scripts/validate.sh [skill-dir-or-slug]
#   No args: validates all skills in the repo's skills/ directory
#   With arg: validates a specific skill by slug (repo mode) or absolute path (standalone mode)

set -euo pipefail

# Determine skills directory: repo mode (../skills exists) or standalone
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_SKILLS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)/skills"
if [[ -d "$REPO_SKILLS_DIR" ]] && [[ -f "$REPO_SKILLS_DIR/../scripts/validate.sh" ]]; then
  SKILLS_DIR="$REPO_SKILLS_DIR"
else
  SKILLS_DIR=""
fi
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m'
ERRORS=0
WARNINGS=0
VALID=0

validate_skill() {
  local dir="$1"
  local slug
  slug="$(basename "$dir")"
  local skill_md="$dir/SKILL.md"
  local has_error=0

  # Check SKILL.md exists
  if [[ ! -f "$skill_md" ]]; then
    echo -e "${RED}✗ $slug: SKILL.md not found${NC}"
    ERRORS=$((ERRORS + 1))
    return
  fi

  # Check slug format
  if ! echo "$slug" | grep -qE '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$'; then
    echo -e "${RED}✗ $slug: Invalid slug format (must match ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}\$)${NC}"
    has_error=1
  fi

  # Extract frontmatter
  local in_frontmatter=0
  local frontmatter=""
  while IFS= read -r line; do
    if [[ "$line" == "---" ]]; then
      if [[ $in_frontmatter -eq 0 ]]; then
        in_frontmatter=1
        continue
      else
        break
      fi
    fi
    if [[ $in_frontmatter -eq 1 ]]; then
      frontmatter+="$line"$'\n'
    fi
  done < "$skill_md"

  if [[ -z "$frontmatter" ]]; then
    echo -e "${RED}✗ $slug: No frontmatter found (missing --- delimiters)${NC}"
    ERRORS=$((ERRORS + 1))
    return
  fi

  # Check required fields
  local name description version author category

  name=$(echo "$frontmatter" | grep -E '^name:' | sed 's/^name:[[:space:]]*//' | tr -d '"' | tr -d "'" || true)
  version=$(echo "$frontmatter" | grep -E '^[[:space:]]*version:' | sed 's/^[[:space:]]*version:[[:space:]]*//' | tr -d '"' | tr -d "'" || true)
  author=$(echo "$frontmatter" | grep -E '^[[:space:]]*author:' | sed 's/^[[:space:]]*author:[[:space:]]*//' | tr -d '"' | tr -d "'" || true)
  category=$(echo "$frontmatter" | grep -E '^[[:space:]]*category:' | sed 's/^[[:space:]]*category:[[:space:]]*//' | tr -d '"' | tr -d "'" || true)

  # Description: handle inline value, folded scalar (>), and literal scalar (|)
  local desc_value
  desc_value=$(echo "$frontmatter" | grep -E '^description:' | sed 's/^description:[[:space:]]*//' | tr -d '"' | tr -d "'" || true)
  if [[ "$desc_value" == ">" || "$desc_value" == "|" ]]; then
    # Block scalar — collect indented and empty lines, stop at next non-indented key
    description=$(echo "$frontmatter" | awk '
      /^description:/ { found=1; next }
      found && ( /^[[:space:]]/ || $0 == "" ) {
        line = $0; sub(/^[[:space:]]+/, "", line)
        desc = desc ? desc " " line : line
        next
      }
      found && !/^[[:space:]]/ && $0 != "" { exit }
      END { print desc }
    ')
  else
    description="$desc_value"
  fi

  if [[ -z "$name" ]]; then
    echo -e "${RED}  ✗ $slug: Missing 'name'${NC}"
    has_error=1
  fi

  if [[ -z "$description" ]]; then
    echo -e "${RED}  ✗ $slug: Missing 'description'${NC}"
    has_error=1
  fi

  if [[ -z "$version" ]]; then
    echo -e "${RED}  ✗ $slug: Missing 'metadata.version'${NC}"
    has_error=1
  elif ! echo "$version" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
    echo -e "${RED}  ✗ $slug: Invalid version '$version' (must be semver X.Y.Z)${NC}"
    has_error=1
  fi

  if [[ -z "$author" ]]; then
    echo -e "${RED}  ✗ $slug: Missing 'metadata.author'${NC}"
    has_error=1
  fi

  if [[ -z "$category" ]]; then
    echo -e "${RED}  ✗ $slug: Missing 'metadata.category'${NC}"
    has_error=1
  elif ! echo "$category" | grep -qE '^[a-z][a-z0-9-]*$'; then
    echo -e "${YELLOW}  ⚠ $slug: Category '$category' should be lowercase, one word (e.g. development, security, data)${NC}"
    WARNINGS=$((WARNINGS + 1))
  fi

  # Check scripts/ if exists
  if [[ -d "$dir/scripts" ]]; then
    local script_count
    script_count=$(find "$dir/scripts" -type f ! -name '.*' ! -name '*.pyc' | wc -l | tr -d ' ')
    if [[ "$script_count" -eq 0 ]]; then
      echo -e "${YELLOW}  ⚠ $slug: scripts/ directory exists but is empty${NC}"
      WARNINGS=$((WARNINGS + 1))
    fi
  fi

  # Check content body is not empty
  local body_lines
  body_lines=$(awk '/^---$/{n++; next} n>=2{print}' "$skill_md" | grep -c '[^[:space:]]' || true)
  if [[ "$body_lines" -lt 3 ]]; then
    echo -e "${YELLOW}  ⚠ $slug: SKILL.md body has very little content ($body_lines non-empty lines)${NC}"
    WARNINGS=$((WARNINGS + 1))
  fi

  if [[ $has_error -eq 1 ]]; then
    ERRORS=$((ERRORS + 1))
  else
    echo -e "${GREEN}✓ $slug${NC} (v$version) — $name"
    VALID=$((VALID + 1))
  fi
}

echo "🔍 Validating skills..."
echo ""

if [[ $# -ge 1 ]]; then
  # Argument can be an absolute/relative path or a slug (resolved from SKILLS_DIR)
  if [[ -d "$1" ]]; then
    target="$1"
  elif [[ -n "$SKILLS_DIR" ]] && [[ -d "$SKILLS_DIR/$1" ]]; then
    target="$SKILLS_DIR/$1"
  else
    echo -e "${RED}Skill '$1' not found${NC}"
    exit 1
  fi
  validate_skill "$target"
else
  if [[ -z "$SKILLS_DIR" ]]; then
    echo -e "${RED}No skills/ directory found. Pass a skill path as argument.${NC}"
    exit 1
  fi
  # Validate all
  for skill_dir in "$SKILLS_DIR"/*/; do
    [[ -d "$skill_dir" ]] || continue
    [[ "$(basename "$skill_dir")" == ".trash" ]] && continue
    validate_skill "$skill_dir"
  done
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo -e "  ${GREEN}Valid: $VALID${NC}  ${RED}Errors: $ERRORS${NC}  ${YELLOW}Warnings: $WARNINGS${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [[ $ERRORS -gt 0 ]]; then
  exit 1
fi
