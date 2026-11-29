# PRD Template - Small Batches & CI/CD Approach

Use this template to create Output 4 (Product Requirements Document) based on validated research.

---

## PRD Structure

### 1. Executive Summary

**Product:** [Name]  
**Problem:** [One-sentence problem statement]  
**Solution:** [One-sentence solution]  
**Target:** [Primary persona]  
**Success Metric:** [Key metric that defines success]

---

### 2. Problem Statement (from validated research)

**User Pain Points** (from Output 3):
- [Pain 1] - Frequency: [daily/weekly/monthly], Severity: [critical/high/medium/low]
- [Pain 2] - ...
- [Pain 3] - ...

**Evidence:**
- [Quote/stat from research]
- [Source: Reddit/review/interview]

**Current Workarounds:**
- [How users solve this today]
- Limitations: [Why workarounds fail]

---

### 3. Goals & Success Metrics

**North Star Metric:** [The ONE metric that matters most]

**Supporting Metrics:**
| Metric | Target | Timeline | Measurement Method |
|--------|--------|----------|-------------------|
| [Metric 1] | [Value] | [When] | [How to measure] |
| [Metric 2] | [Value] | [When] | [How to measure] |
| [Metric 3] | [Value] | [When] | [How to measure] |

**Non-Goals** (what we're NOT solving in MVP):
- [Out of scope item 1]
- [Out of scope item 2]

---

### 4. User Personas (from Output 3)

**Primary Persona:**
- **Name/Archetype:** [e.g., "Busy Manager Maria"]
- **Context:** [Job, goals, constraints]
- **Pain:** [Specific problem this persona faces]
- **Gain:** [What success looks like for them]

**Secondary Personas** (if applicable):
- [Persona 2]
- [Persona 3]

---

### 5. Solution Overview

**Core Value Proposition:**
[One paragraph: What the product does and why it's 10x better]

**Key Features (MVP Scope):**
1. **[Feature 1]** - [Why it's critical for MVP]
2. **[Feature 2]** - [Why it's critical for MVP]
3. **[Feature 3]** - [Why it's critical for MVP]

**Deferred Features** (post-MVP):
- [Feature X] - Reason for deferral
- [Feature Y] - Reason for deferral

---

### 6. Small Batches Roadmap

**Philosophy:** Ship value incrementally. Each batch should be usable and testable.

#### Batch 1: Core Value (Week 1-2)
**Goal:** Prove core assumption works

**Scope:**
- [ ] [Minimum feature to demonstrate value]
- [ ] [Basic UX - can be ugly]
- [ ] [Manual workflows OK if they validate concept]

**Success Criteria:**
- [Metric/feedback that proves this works]

**User Story:**
```
As a [persona],
I want to [action],
So that I can [outcome].
```

**Exit Criteria:**
- [ ] 10 users complete core flow
- [ ] [Success metric] > [threshold]
- [ ] Feedback collected and categorized

---

#### Batch 2: Polish & Expand (Week 3-4)
**Goal:** Make core flow delightful + add supporting features

**Scope:**
- [ ] [Improve UX based on Batch 1 feedback]
- [ ] [Add feature 2 that supports core value]
- [ ] [Automate manual workarounds from Batch 1]

**Success Criteria:**
- [Engagement metric improves X%]

**Exit Criteria:**
- [ ] 50 users actively using
- [ ] [Retention metric] > [threshold]
- [ ] No critical bugs

---

#### Batch 3: Scale Readiness (Week 5-6)
**Goal:** Prepare for growth + add differentiation

**Scope:**
- [ ] [Feature 3 from MVP list]
- [ ] [Performance optimization]
- [ ] [Onboarding flow]
- [ ] [Analytics instrumentation]

**Success Criteria:**
- [Growth metric or virality coefficient]

**Exit Criteria:**
- [ ] 200+ users
- [ ] [Conversion funnel] defined and instrumented
- [ ] Infrastructure can handle 10x growth

---

### 7. Functional Requirements

For each MVP feature:

#### Feature: [Feature Name]

**Description:** [What it does]

**User Flow:**
1. User [action 1]
2. System [response 1]
3. User [action 2]
4. System [response 2]
5. Result: [outcome]

**Business Rules:**
- [Rule 1: e.g., "Max 3 free projects per user"]
- [Rule 2]

**Edge Cases:**
- [Edge case 1 + how to handle]
- [Edge case 2 + how to handle]

**Acceptance Criteria:**
- [ ] Given [context], when [action], then [outcome]
- [ ] Given [context], when [action], then [outcome]

---

### 8. Technical Requirements

**Stack Recommendation:**
- **Frontend:** [Framework - e.g., React, Next.js]
- **Backend:** [Framework - e.g., Node.js, PocketBase, Django]
- **Database:** [DB choice - e.g., PostgreSQL, SQLite]
- **Hosting:** [Platform - e.g., Vercel, DigitalOcean]

**Non-Functional Requirements:**
| Requirement | Target | Priority |
|-------------|--------|----------|
| Page Load | < 2s | P0 |
| API Response | < 500ms | P0 |
| Uptime | 99%+ | P1 |
| Mobile Support | iOS/Android | P0 |
| Browser Support | Chrome, Safari, Firefox | P0 |

**Integrations:**
- [External API 1] - Purpose: [why needed]
- [External API 2] - Purpose: [why needed]

**Security & Compliance:**
- [ ] User authentication (OAuth or email/password)
- [ ] Data encryption at rest/transit
- [ ] GDPR/LGPD compliance (if applicable)
- [ ] Rate limiting

---

### 9. CI/CD Approach

**Deployment Pipeline:**

```
Code → Tests → Staging → Production
         ↓        ↓          ↓
      Automated  Manual   Automated
       (fast)   (verify) (rollback)
```

**Testing Strategy:**
- **Unit Tests:** [Coverage target: 70%+]
- **Integration Tests:** Critical flows (auth, core feature)
- **E2E Tests:** [Key user journeys]
- **Manual QA:** Before each batch deployment

**Release Cadence:**
- **Batch 1:** Manual deploy after validation
- **Batch 2+:** Automated deploy on merge to `main`
- **Hotfixes:** Immediate deploy with manual approval

**Rollback Plan:**
- Git-based rollback (revert commit)
- Database migrations reversible
- Feature flags for risky changes

---

### 10. UX/UI Guidelines

**Design Principles:**
1. [Principle 1 - e.g., "Speed over features"]
2. [Principle 2 - e.g., "Mobile-first"]
3. [Principle 3 - e.g., "Zero learning curve"]

**Key Screens/Flows:**
- [ ] Onboarding (first-time user)
- [ ] Core feature flow
- [ ] Settings/profile
- [ ] Error states

**Accessibility:**
- [ ] WCAG 2.1 AA compliance
- [ ] Keyboard navigation
- [ ] Screen reader support

---

### 11. Analytics & Instrumentation

**Events to Track:**

| Event | Trigger | Purpose |
|-------|---------|---------|
| `user_signup` | Account created | Funnel analysis |
| `feature_used` | Core action completed | Engagement |
| `error_occurred` | Any error | Debugging |
| `batch_completed` | User finishes flow | Success metric |

**Dashboards:**
- **Daily Metrics:** Active users, signups, core actions
- **Funnel:** Signup → Activation → Retention
- **Performance:** Load times, error rates

---

### 12. Risks & Mitigations

| Risk | Impact | Probability | Mitigation |
|------|--------|-------------|------------|
| [Risk 1] | [High/Med/Low] | [High/Med/Low] | [How to prevent/respond] |
| [Risk 2] | [High/Med/Low] | [High/Med/Low] | [How to prevent/respond] |

**Assumptions to Validate:**
- [ ] [Assumption 1 - e.g., "Users will pay $X/month"]
- [ ] [Assumption 2 - e.g., "API Y will remain free tier"]

---

### 13. Open Questions

- [ ] [Question 1 - needs answer before Batch 2]
- [ ] [Question 2 - needs research/validation]

---

## Small Batches Best Practices

### ✅ Do:
- Ship something usable every 1-2 weeks
- Test each batch with real users before next
- Automate repetitive tasks after proving value manually
- Keep batches independent (no hard dependencies)
- Celebrate small wins (shipped = learned)

### ❌ Don't:
- Build all features before first deploy
- Perfect UX before validating core value
- Automate before proving manual flow works
- Skip user feedback between batches
- Add "nice to have" features in MVP

---

## Integration with Ralph Loops

When using `ralph-loops` skill for implementation:

1. **Requirements Interview:** Use this PRD as input
2. **Planning:** Ralph breaks Batch 1 into granular tasks
3. **Building:** Ralph implements with tests + deploy
4. **Iteration:** Validate → adjust → repeat for Batch 2

**Prompt for Ralph:**
```
Use PRD at [path/to/prd.md] as requirements.
Focus on Batch 1 only.
Target: Deployable prototype in 1 week.
```

---

## Quality Checklist

Before finalizing PRD:

- [ ] Success metrics are measurable (not vague)
- [ ] Each batch delivers standalone value
- [ ] User stories follow "As a X, I want Y, so that Z" format
- [ ] Non-goals clearly stated (prevent scope creep)
- [ ] Technical stack matches team skills
- [ ] Risks have mitigations (not just listed)
- [ ] Open questions flagged (don't assume answers)

---

## Example: Good vs Bad Batch Definition

### ❌ Bad Batch 1:
```
Scope:
- Build full authentication system
- Design beautiful UI
- Implement all features
- Set up monitoring

Problem: Too much, no clear value, can't test assumptions
```

### ✅ Good Batch 1:
```
Goal: Prove users will manually upload files to get value

Scope:
- Login with email (no OAuth yet)
- Upload one file (any format)
- Show basic analysis result (even if manual backend)

Success: 10 users upload files and find value in results

Problem solved: Validates core assumption with minimum code
```

---

Use this template to create actionable, testable specs that drive iterative delivery.
