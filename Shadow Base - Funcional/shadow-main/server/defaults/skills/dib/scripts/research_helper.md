# Research Helper Guide

This guide explains how to execute deep research (Phase 2) using existing OpenClaw skills.

## Using gemini-search Skill

The `gemini-search` skill provides web research with Google Search grounding and citations.

### Basic Usage

When you have Output 2 (Research Prompt) validated, use `gemini-search` skill directly:

```markdown
Execute research using the following prompt:

[Paste entire Output 2 here]

Use gemini-search skill with both Portuguese and English queries.
```

### Bilingual Research Strategy

Execute research in **two passes** for comprehensive coverage:

#### Pass 1: Portuguese (PT-BR)
```
Queries:
- "[problema] Brasil"
- "[solução] review"
- "[mercado] tendências"
- "[persona] dor reddit"
```

#### Pass 2: English
```
Queries:
- "[problem] market size"
- "[solution] alternatives"
- "[industry] trends"
- "[persona] pain points reddit"
```

### Research Workflow

1. **Read gemini-search SKILL.md** to understand available options
2. **Execute first query** (start broad, then narrow)
3. **Collect citations** (gemini-search returns sources with links)
4. **Follow up** with specific queries based on initial findings
5. **Cross-reference** PT-BR and EN results for consistency
6. **Synthesize** into Output 3 format

### Example Research Execution

```markdown
# Research: Habit Tracking App

## Query 1 (PT-BR): "app rastreamento hábitos Brasil mercado"
[Execute with gemini-search]

## Query 2 (EN): "habit tracking app market size growth"
[Execute with gemini-search]

## Query 3 (PT-BR): "hábitos diários dificuldades reddit"
[Execute with gemini-search - social validation]

## Query 4 (EN): "habit tracker app reviews reddit"
[Execute with gemini-search - competitor analysis]

## Synthesis:
- Market: [findings from Query 1 + 2]
- Problem: [findings from Query 3 + 4]
- Competitors: [identified from reviews]
- GO/NO-GO: [recommendation]
```

---

## Alternative: Manual Research (if gemini-search unavailable)

If `gemini-search` skill is not available, use `web_fetch` + manual synthesis:

### Step 1: Identify Sources

```bash
# Google Trends
web_fetch "https://trends.google.com/trends/explore?q=[keyword]"

# Reddit search
web_fetch "https://www.reddit.com/search/?q=[keyword]"

# Specific subreddit
web_fetch "https://www.reddit.com/r/[subreddit]/search/?q=[keyword]"
```

### Step 2: Fetch Key Pages

```bash
# Industry reports
web_fetch "https://[industry-publication]/[article-url]"

# Competitor reviews
web_fetch "https://www.g2.com/products/[product]/reviews"
web_fetch "https://www.trustpilot.com/review/[domain]"

# App store
web_fetch "https://play.google.com/store/apps/details?id=[package]"
```

### Step 3: Synthesize Findings

Manually combine insights into Output 3 format.

**Note:** This approach is more time-consuming and less comprehensive than gemini-search.

---

## Output 3 Format

After research, structure findings as:

```markdown
# Deep Research Report: [Product Name]

## Executive Summary
[2-3 sentences: GO or NO-GO + key reasons]

## 1. Market Validation
**Size & Growth:**
- [Market size data with source]
- [Growth trends with source]

**Competitive Landscape:**
- [Player 1]: [positioning, strengths, weaknesses]
- [Player 2]: [positioning, strengths, weaknesses]
- **White Space**: [Gaps in current solutions]

**Sources:**
- [Citation 1]
- [Citation 2]

## 2. Problem Validation
**Evidence of Pain:**
- [Quote/stat 1 with source]
- [Quote/stat 2 with source]

**Frequency & Severity:**
- [How often problem occurs]
- [Impact when it occurs]

**Current Workarounds:**
- [What people do today + limitations]

**Sources:**
- [Citation 1]
- [Citation 2]

## 3. Solution Validation
**Existing Alternatives:**
| Product | Strengths | Weaknesses | Price |
|---------|-----------|------------|-------|
| [Alt 1] | [...] | [...] | [...] |
| [Alt 2] | [...] | [...] | [...] |

**Differentiation Opportunities:**
- [Gap 1: what competitors miss]
- [Gap 2: ...]

**Sources:**
- [Citation 1]
- [Citation 2]

## 4. Timing Validation
**Catalysts (Why Now):**
- [Recent event/trend 1]
- [Recent event/trend 2]

**Timeline Analysis:**
- Google Trends: [rising/falling/stable]
- Social mentions: [growing/shrinking]

**Sources:**
- [Citation 1]
- [Citation 2]

## 5. Personas
### Persona 1: [Name/Archetype]
- **Demographics**: [age, location, job, income]
- **Psychographics**: [values, motivations, lifestyle]
- **Jobs to be Done**: [what they're trying to accomplish]
- **Pain Points**: [specific frustrations]
- **Goals**: [what success looks like]
- **Channels**: [where they spend time online]

[Repeat for Personas 2-5]

## 6. Recommendation

### GO / NO-GO: [Decision]

**Justification:**
1. [Reason 1 with evidence]
2. [Reason 2 with evidence]
3. [Reason 3 with evidence]

**Confidence Level**: [High/Medium/Low]

**Key Assumptions to Validate:**
- [ ] [Assumption 1]
- [ ] [Assumption 2]

**Next Steps if GO:**
1. [Action 1]
2. [Action 2]

---

**Research Date**: [Date]
**Languages Covered**: Portuguese, English
**Sources Count**: [Number of citations]
```

---

## Tips for Effective Research

### Quality Over Quantity
- 10 high-authority sources > 100 random blog posts
- Prioritize: Industry reports > Reddit threads > random articles

### Validate Across Sources
- If only one source says something, flag as "needs validation"
- If 3+ independent sources agree, high confidence

### Recent > Old
- Prefer last 12 months (especially for trends/market data)
- Older OK for foundational concepts

### Community Recognition
- Reddit upvotes, HN points, Twitter engagement = signals
- Check author credibility (blue check, industry role, track record)

### Avoid Confirmation Bias
- Actively search for contradictory evidence
- Include "why this might fail" in queries
- Don't cherry-pick positive signals

---

## Common Research Queries by Category

### Market Size
```
- "[industry] market size [year]"
- "[category] TAM SAM SOM"
- "[segment] revenue growth"
```

### Problem Evidence
```
- "[problem] reddit"
- "[pain point] complaints"
- "[context] struggles forum"
- "why is [task] so hard"
```

### Competitors
```
- "[category] alternatives"
- "best [solution type] [year]"
- "[competitor] reviews"
- "[competitor] vs [competitor]"
```

### Trends
```
- "[keyword] trends"
- "[industry] future"
- "[technology] adoption"
- "state of [domain] [year]"
```

### Personas
```
- "[role] day in the life"
- "[persona] pain points"
- "[job title] challenges"
- "what do [users] want"
```

---

Use this guide to execute thorough, unbiased research that validates (or invalidates) your business thesis.
