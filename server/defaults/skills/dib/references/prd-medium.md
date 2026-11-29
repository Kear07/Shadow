# Medium PRD Template (STANDARD Mode)

**Use for:** Validated ideas needing structured MVP plan

**Target:** 3-page PRD in 20-30 minutes

---

## Output Format

```markdown
# PRD: [Product Name]

## 🎯 Executive Summary
- **Problem:** [1 sentence from validated research]
- **Solution:** [1 sentence]
- **Users:** [Primary persona]
- **Success:** [1 key metric]
- **Timeline:** [X weeks to MVP]

## 📊 Research Summary (from Phase 2)
**Market:** [Size, growth, trend]
**Validation:** [Key finding - e.g., "73% Reddit users report this pain"]
**Competition:** [Top 2 competitors + their gaps]
**GO Decision:** [Why we're building this]

## 🎯 Goals & Metrics

**North Star:** [The ONE metric - e.g., "Daily active users completing core flow"]

| Metric | Target | Timeline | How to Measure |
|--------|--------|----------|----------------|
| [Acquisition] | [X users] | [Week 4] | [Signup count] |
| [Activation] | [Y%] | [Week 2] | [Completed onboarding] |
| [Retention] | [Z% D7] | [Week 6] | [Return rate] |

**Out of scope (post-MVP):**
- [Feature X - why deferred]
- [Feature Y - why deferred]

---

## 🚀 Small Batches Roadmap

### Batch 1: Core Value (Week 1-2)
**Goal:** Prove core assumption with ugliest viable version

**Scope:**
- [ ] [Feature 1 - minimum to demonstrate value]
- [ ] [Feature 2 - supports Feature 1]
- [ ] [Manual workflows OK - e.g., admin panel vs automated]

**User Story:**
```
As a [persona],
I want to [core action],
So that I can [outcome].
```

**Exit Criteria:**
- [ ] 10 users complete flow
- [ ] [Success metric] > [threshold]
- [ ] Feedback collected

**Estimated:** [X days]

---

### Batch 2: Polish (Week 3-4)
**Goal:** Make core delightful + add key supporting feature

**Scope:**
- [ ] [UX improvements from Batch 1 feedback]
- [ ] [Feature 3 - enhances core value]
- [ ] [Automate 1-2 manual workflows]

**Exit Criteria:**
- [ ] 50 active users
- [ ] [Retention metric] > [threshold]
- [ ] No critical bugs

**Estimated:** [X days]

---

### Batch 3: Scale Prep (Week 5-6)
**Goal:** Ready for growth

**Scope:**
- [ ] [Onboarding flow]
- [ ] [Analytics instrumentation]
- [ ] [Performance optimization]

**Exit Criteria:**
- [ ] 100+ users
- [ ] Can handle 10x growth
- [ ] Funnel defined

**Estimated:** [X days]

---

## 🛠️ Technical Spec

**Stack:**
- Frontend: [Framework]
- Backend: [Framework]
- Database: [DB]
- Hosting: [Platform]

**Integrations:**
- [API 1] - [Purpose]
- [API 2] - [Purpose]

**Non-Functionals:**
| Requirement | Target |
|-------------|--------|
| Page Load | < 2s |
| API Response | < 500ms |
| Mobile Support | iOS/Android |

---

## 🎨 Key Flows

### Flow 1: [Core Action]
1. User [action]
2. System [response]
3. Result: [outcome]

**Edge cases:**
- [Case 1] → [How to handle]
- [Case 2] → [How to handle]

### Flow 2: [Secondary Action]
[Same structure]

---

## 📈 Analytics

**Events to track:**
| Event | Trigger | Purpose |
|-------|---------|---------|
| `signup` | Account created | Funnel |
| `core_action` | Main feature used | Engagement |
| `error` | Any error | Debug |

---

## ⚠️ Risks

| Risk | Mitigation |
|------|-----------|
| [Risk 1] | [How to prevent] |
| [Risk 2] | [How to prevent] |

---

## ✅ Next Steps

**Approve PRD?** (y/n)

If yes:
- [ ] Invoke `ralph-loops` for Batch 1 implementation
- [ ] Set up analytics
- [ ] Prepare test user recruitment

**Estimated total time to MVP:** [X weeks]
```

---

## Example (Good)

```markdown
# PRD: Gig Finder Brazil

## 🎯 Executive Summary
- **Problem:** Freelancers waste 10h/week checking 4+ platforms for gigs
- **Solution:** Aggregator with AI matching across Workana, 99designs, Upwork
- **Users:** Freelance designers/devs in Brazil
- **Success:** 70% weekly active rate (return 5+ days/week)
- **Timeline:** 6 weeks to MVP

## 📊 Research Summary
**Market:** R$ 15B freelance market, 18%/year growth
**Validation:** 68% Reddit r/freelanceBR users browse 3+ platforms daily
**Competition:** Workana (no aggregation), Freelancer.com (weak Brazil presence)
**GO Decision:** Clear pain + no aggregator exists for Brazil market

## 🎯 Goals & Metrics

**North Star:** Weekly active users completing 10+ gig views

| Metric | Target | Timeline | How |
|--------|--------|----------|-----|
| Signups | 100 users | Week 4 | Auth count |
| Activation | 60% | Week 2 | Viewed 10+ gigs |
| D7 Retention | 50% | Week 6 | Return rate |

**Out of scope:**
- Social features (chat, profiles)
- Payment processing (just links to platforms)

---

## 🚀 Batches

### Batch 1: Proof of Concept (Week 1-2)
**Goal:** Prove aggregation adds value

**Scope:**
- [ ] Scrape Workana RSS (1 platform only)
- [ ] Simple list view (no fancy UI)
- [ ] Email/password auth
- [ ] Manual filtering (no AI yet)

**User Story:**
```
As a freelance designer,
I want to see Workana gigs in a clean feed,
So I don't have to browse Workana's cluttered site.
```

**Exit:**
- [ ] 10 users sign up
- [ ] 60%+ view 10+ gigs in first session
- [ ] Feedback: "Would you use this daily?"

**Estimated:** 5 days

---

### Batch 2: Multi-Platform + Basic AI (Week 3-4)
**Scope:**
- [ ] Add 99designs + Upwork scrapers
- [ ] Basic keyword matching (user sets skills)
- [ ] Email notifications (new gigs daily)

**Exit:**
- [ ] 50 active users
- [ ] 40%+ return 3+ days/week

**Estimated:** 7 days

---

### Batch 3: Polish + Growth (Week 5-6)
**Scope:**
- [ ] Onboarding (skill selection)
- [ ] Analytics (Mixpanel)
- [ ] Performance (load < 2s)

**Exit:**
- [ ] 100+ users
- [ ] Can handle 1000 users (infra ready)

**Estimated:** 7 days

---

## 🛠️ Technical

**Stack:**
- Frontend: Next.js (SSR for SEO)
- Backend: Node.js + Puppeteer (scraping)
- DB: PostgreSQL (gig data)
- Hosting: Vercel (frontend) + DigitalOcean (scraper)

**Integrations:**
- Workana RSS
- 99designs API (if exists) or scraper
- Upwork RSS

**Non-Functionals:**
| Req | Target |
|-----|--------|
| Page load | < 2s |
| Scraper run | Every 1h |
| Mobile | Responsive |

---

## 🎨 Key Flows

### Flow: View Gigs
1. User logs in
2. System shows feed (sorted by date)
3. User clicks gig → opens in new tab (external platform)

**Edge:**
- No gigs found → "Check back in 1h"
- Scraper down → Show cached gigs + alert

---

## 📈 Analytics

| Event | Trigger | Purpose |
|-------|---------|---------|
| `signup` | Account created | Funnel |
| `gig_viewed` | Click on gig | Engagement |
| `platform_visited` | External click | Conversion |

---

## ⚠️ Risks

| Risk | Mitigation |
|------|-----------|
| Platform blocks scraper | Use proxies + rate limiting |
| Legal (terms of service) | Add disclaimer, link to platforms (fair use) |

---

## ✅ Next Steps

**Approve PRD?** (y/n)

If yes → Invoke `ralph-loops` for Batch 1

**Total MVP time:** 6 weeks (3 batches × 2 weeks)
```

---

## Quality Checklist

- [ ] Each batch delivers standalone value (not just setup)
- [ ] Exit criteria are measurable (not "users like it")
- [ ] Technical stack matches team skills
- [ ] Risks have mitigations (not just listed)
- [ ] Scope is realistic (not "build Instagram in 2 weeks")

---

## Anti-Patterns

❌ **Batch has no user value:**
```
Batch 1:
- [ ] Set up CI/CD
- [ ] Write unit tests
- [ ] Design database schema
```
(Users can't test anything = no validation)

❌ **Vague exit criteria:**
```
Exit: Users find it useful
```

✅ **Clear exit criteria:**
```
Exit:
- [ ] 10 users complete flow
- [ ] 60%+ activation rate
- [ ] 3+ positive feedback quotes
```

---

**This template balances detail (enough to build) with brevity (fits 3 pages).**
