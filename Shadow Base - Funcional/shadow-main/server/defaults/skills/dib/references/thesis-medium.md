# Medium Business Thesis Template (STANDARD Mode)

**Use for:** Moderate complexity, some validation needed, B2C/prosumer products

**Target:** 2-page spec in 10-15 minutes

---

## Output Format

```markdown
# [Product Name]

## 📊 Quick Facts
- **Market:** [Size/trend in 1 line - e.g., "$5B, growing 20%/year"]
- **Problem:** [Pain + frequency - e.g., "Freelancers spend 10h/week finding gigs"]
- **Solution:** [What + how in 2 lines]
- **Why now:** [1-2 catalysts - e.g., "Remote work spike + gig economy growth"]

## 👤 Primary Persona
**Name/Type:** [Archetype - e.g., "Busy Freelance Designer"]
- **Context:** [Job, income, tools used]
- **Pain:** [Specific daily/weekly frustration]
- **Goal:** [What success looks like for them]

## 🎯 Value Proposition (3 bullets)
1. **[Benefit 1]** — [How delivered in 5-7 words]
2. **[Benefit 2]** — [How delivered in 5-7 words]
3. **[Benefit 3]** — [How delivered in 5-7 words]

## 🔍 Key Questions for Research
**Must validate before building:**
1. [Question 1 - market size/demand]
2. [Question 2 - willingness to pay/pricing]
3. [Question 3 - competitive gaps/differentiation]

**Research target:** 30-45 min focused search

---

**Approve research?** (y/n)
```

---

## Research Prompt (Generated After Approval)

After user approves thesis, auto-generate:

```markdown
## Research Brief

**Objective:** Validate [Product Name] thesis

**Focus Areas:**
1. **Market validation** - Is [market size claim] accurate? Growing?
2. **Problem validation** - Do users report [pain point]? How severe?
3. **Competition** - Who are top 3 competitors? What gaps exist?

**Sources to check:**
- Reddit: r/[relevant subreddit]
- Reviews: [competitor] on app stores / Trustpilot
- Trends: Google Trends for "[keyword]"
- Communities: [industry forum/Slack/Discord]

**Deliverable:** Executive summary (1 page) with GO/NO-GO

**Time budget:** 30-45 min

---

Proceed with research? (y/n)
```

---

## Example (Good)

```markdown
# Gig Finder Brazil

## 📊 Quick Facts
- **Market:** Freelance market in Brazil = R$ 15B, growing 18%/year
- **Problem:** Designers/devs spend 10h/week browsing 5+ platforms for gigs
- **Solution:** Aggregator that searches WorkanaFreelancer, 99designs, Upwork → 1 feed with AI matching
- **Why now:** Remote work normalization + Brazil has 2M+ freelancers (2023 data)

## 👤 Primary Persona
**Name/Type:** "Multitasking Maria" - Freelance Designer
- **Context:** 3 years freelancing, earns R$ 6k/month, uses Figma/Adobe, juggles 3-4 clients
- **Pain:** Wastes 2h daily checking 4 platforms, misses good gigs posted on Workana while browsing Upwork
- **Goal:** See all relevant gigs in 1 place, spend < 30min/day on gig search

## 🎯 Value Proposition
1. **Save 70% search time** — AI filters + 1 unified feed
2. **Never miss opportunities** — Real-time alerts across all platforms
3. **Higher match quality** — ML learns your skills + rates

## 🔍 Key Questions for Research
**Must validate:**
1. Do freelancers actually use 3+ platforms simultaneously? (frequency/pain level)
2. Would they pay R$ 30-50/month for aggregation? (pricing validation)
3. What do WorkanaFreelancer, Trampos.co charge? (competitive landscape)

**Research target:** 30-45 min

---

**Approve research?** (y/n)
```

---

## Quality Checklist

Before presenting to user:

- [ ] Market size has source/justification (not invented)
- [ ] Problem has frequency + severity (not generic "it's hard")
- [ ] Solution is 2 lines max (not 2 paragraphs)
- [ ] Persona has concrete details (not "35-45 years old, likes coffee")
- [ ] Value props use customer language (not jargon)
- [ ] Research questions are specific (not "is this a good idea?")

---

## Output Formatting Tips

### Use Tables for Comparisons
```markdown
## 🏆 Competitors
| Name | Strength | Gap |
|------|----------|-----|
| Workana | Large Brazil user base | No cross-platform search |
| Freelancer.com | Global reach | Weak in Brazil, high fees |
```

### Use Emojis for Hierarchy
- 📊 = Data/facts
- 👤 = Persona
- 🎯 = Value/goals
- 🔍 = Questions/research
- ⚠️ = Risks/warnings

### Lead with Numbers
❌ "The market is growing significantly"
✅ "Market growing 18%/year (R$ 15B → R$ 18B by 2025)"

---

## Anti-Patterns

❌ **Too detailed (save for Full mode):**
```
Market: [5 paragraphs about TAM/SAM/SOM, Porter's 5 Forces, etc.]
```

❌ **No concrete data:**
```
Market: Big and growing
Problem: People have issues
```

❌ **Vague value props:**
```
1. Better experience
2. Easier to use
3. More features
```

✅ **Just right:**
```
Market: $2B, 15%/year growth
Problem: 3h/day wasted on manual task X
Value: Cut time by 70% via automation
```

---

## Research Scope (After Approval)

**DO research:**
- Market size validation (1-2 credible sources)
- User pain evidence (Reddit posts, reviews, forums)
- Top 3 competitors (pricing, features, reviews)

**DON'T research:**
- Deep persona psychographics (save for Full mode)
- Extensive regulatory analysis (flag if relevant)
- 10+ competitors (just top 3)

**Output format:** Executive summary (1 page), not full report.

---

**Next step after thesis approval:** Execute 30-45 min targeted research → present GO/NO-GO summary.
