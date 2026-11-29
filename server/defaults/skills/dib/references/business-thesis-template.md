# Business Thesis Template

Use this template to structure Output 1 (Business Thesis) from raw product ideas.

---

## Output 1: Structured Business Thesis

### 1. Contexto
**Panorama de mercado, relevância do tema e cenário atual**

- Tamanho do mercado (TAM/SAM/SOM se aplicável)
- Tendências relevantes (crescimento, mudanças regulatórias, tech shifts)
- Players principais (incumbentes, startups, gaps)
- Momento atual (por que esse problema está em foco agora)

**Formato:**
```
O mercado de [SEGMENTO] movimenta [VALOR] e cresce [%] a.a. 
[TENDÊNCIA 1] está mudando [ASPECTO]. 
Players como [EMPRESA A, B, C] dominam [NICHO], mas deixam gaps em [ÁREA].
```

---

### 2. Problema/Dor
**Clareza na dor ou necessidade específica**

- Quem sofre o problema? (persona primária)
- Qual a dor específica? (não genérica: "perda de tempo" → "3h/dia em planilhas manuais")
- Frequência (diária, semanal, pontual?)
- Severidade (blocker crítico, fricção tolerável, nice-to-have?)
- Workarounds atuais (como as pessoas resolvem hoje?)

**Formato:**
```
[PERSONA] enfrenta [DOR ESPECÍFICA] ao [CONTEXTO].
Isso acontece [FREQUÊNCIA] e gera [IMPACTO MENSURÁVEL].
Hoje, eles resolvem com [WORKAROUND], que tem limitações: [LIMITAÇÕES].
```

---

### 3. Solução Proposta
**Descrição objetiva da solução**

- O que é? (produto/serviço em 1 frase)
- Como funciona? (mecânica principal em 2-3 passos)
- Diferencial vs alternativas? (o que faz diferente/melhor)

**Formato:**
```
[PRODUTO] é um [CATEGORIA] que [AÇÃO PRINCIPAL].
Funciona assim: (1) [PASSO 1], (2) [PASSO 2], (3) [RESULTADO].
Diferente de [ALTERNATIVA], nossa solução [DIFERENCIAL].
```

---

### 4. Por que agora?
**Justificativa temporal e estratégica**

- Mudança de mercado (nova regulação, tech enabler, shift comportamental)
- Janela de oportunidade (timing: por que não 5 anos atrás nem daqui 5 anos?)
- Fatores convergentes (2+ tendências se encontrando)

**Formato:**
```
Agora é o momento porque:
1. [FATOR 1 - ex: nova API X liberou acesso a dados antes privados]
2. [FATOR 2 - ex: pandemia acelerou adoção de trabalho remoto]
3. [FATOR 3 - ex: custo de infraestrutura cloud caiu 80%]
```

---

### 5. Proposta de Valor
**3 frases curtas para explicar ao cliente o valor**

Use formato: **Benefício** para **Persona** que **Contexto**.

**Exemplos:**
```
1. "Reduza 70% do tempo em relatórios manuais — automação inteligente faz o trabalho pesado."
2. "Visibilidade em tempo real de toda a operação — decisões baseadas em dados, não achismos."
3. "Integra com suas ferramentas atuais — zero migração, setup em 5 minutos."
```

**Formato para Output 1:**
```
1. [BENEFÍCIO 1] — [COMO ENTREGA]
2. [BENEFÍCIO 2] — [COMO ENTREGA]
3. [BENEFÍCIO 3] — [COMO ENTREGA]
```

---

### 6. Métricas de Validação (opcional mas recomendado)
**Como medir se a tese está correta?**

- Métrica de problema (ex: "50%+ de usuários reportam dor X")
- Métrica de solução (ex: "Redução de 30%+ em tempo de tarefa Y")
- Métrica de adoção (ex: "100 early adopters em 30 dias")

---

## Output 2: Research Prompt for Gemini

**Objetivo:** Criar prompt único para deep research que valide a tese acima.

**Estrutura:**

```
# Deep Research Request: [NOME DO PRODUTO/SOLUÇÃO]

## Context (resumo do Output 1)
[Copiar seções 1-5 do Output 1 de forma condensada]

## Research Objectives

Validate the following and provide GO/NO-GO recommendation:

1. **Market Validation**
   - Market size, growth trends, competitive landscape
   - Is the market real and growing?
   - Sources: industry reports, Google Trends, recognized publications

2. **Problem Validation**
   - User pain points: frequency, severity, workarounds
   - Are people actively complaining/searching for solutions?
   - Sources: Reddit, forums, social media (X, TikTok, YouTube), reviews (app stores, Reclame Aqui)

3. **Solution Validation**
   - Existing alternatives and their limitations
   - White space and differentiation opportunities
   - Sources: competitor analysis, user reviews, product comparisons

4. **Timing Validation**
   - Recent events, regulatory changes, tech enablers
   - Is now the right time?
   - Sources: news, industry publications, Google Trends timeline

5. **Personas**
   - Define 5 primary personas with:
     - Demographics, psychographics
     - Jobs to be done
     - Pain points and goals
     - Preferred channels/platforms

## Research Scope

- **Languages**: Portuguese AND English (broader coverage)
- **Sources Priority**:
  - Tier 1: Recognized publications (TechCrunch, G1, Valor, niche industry media)
  - Tier 2: Active communities (Reddit r/[relevant], specialized forums)
  - Tier 3: Social listening (X trends, YouTube videos, TikTok trends)
  - Tier 4: Reviews & sentiment (Reclame Aqui, app stores, Trustpilot)
- **Weighting**: Community recognition > volume (authority matters)

## Deliverables

1. Market size & trends summary (with sources)
2. Problem evidence (quotes, stats, sentiment analysis)
3. Competitive landscape (players, gaps, positioning map)
4. Timing factors (catalysts, barriers, urgency)
5. 5 personas (detailed profiles)
6. **GO/NO-GO Recommendation** with justification

## Search Strategy

Use queries like:
- "[problema] reddit" / "[problem] reddit"
- "[solução] review" / "[solution] review"
- "[mercado] trends Brasil" / "[market] trends"
- "[persona] pain points"

Weight results by:
- Source credibility (established media > random blog)
- Recency (last 12 months > older)
- Engagement (upvotes, comments, shares)

---

Execute this research using `gemini-search` skill with both PT-BR and EN queries.
```

**Customization Instructions:**

1. Replace [NOME DO PRODUTO/SOLUÇÃO] with actual product name
2. Fill context section with condensed Output 1 content
3. Adjust personas count if needed (default: 5)
4. Add industry-specific sources if applicable
5. Modify search queries based on domain (B2B vs B2C, etc.)

---

## Quality Checks

Before finalizing Output 1 & 2:

- [ ] All 5 sections of Output 1 filled (no TODOs)
- [ ] Proposta de valor uses customer language (not internal jargon)
- [ ] "Por que agora" has concrete, verifiable factors
- [ ] Research prompt includes both PT-BR and EN scope
- [ ] Search queries are specific (not generic like "market research")
- [ ] Deliverables are actionable (not just "analyze X")

---

## Examples

### Bad Proposta de Valor:
```
1. "Solução inovadora que revoluciona o mercado"
2. "Tecnologia de ponta com IA avançada"
3. "Melhor custo-benefício do setor"
```
❌ Generic, buzzwords, no concrete benefit

### Good Proposta de Valor:
```
1. "Corte 70% do tempo em aprovações — workflows automáticos substituem 15 emails"
2. "Zero erro em compliance — validação em tempo real vs 3 semanas de auditoria manual"
3. "ROI em 60 dias — clientes economizam R$ 50k/ano em retrabalho"
```
✅ Specific, measurable, customer language

---

Use this template as a strict guide. If information is missing from user's raw idea, infer plausible context but flag assumptions clearly.
