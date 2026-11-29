---
name: "DevOps & Infra"
description: >
  Patterns de DevOps, infraestrutura e operações. Docker (multi-stage builds, security,
  layer caching), CI/CD (pipelines, quality gates, deploy strategies), Kubernetes
  (pods, services, ingress, HPA, resource limits, probes, troubleshooting),
  Infrastructure as Code (Terraform, Helm), monitoring e alerting (Prometheus, Grafana,
  dashboards), incident response, runbooks. Use ao criar Dockerfile, configurar pipeline,
  debugar deploy, configurar K8s, ou resolver incidentes de infra.
  Triggers: docker, dockerfile, ci/cd, pipeline, deploy, kubernetes, k8s, helm,
  terraform, monitoring, grafana, prometheus, incident, pod, container, infra.
metadata:
  author: wolf
  version: "1.0.0"
  category: devops
  tags: docker,kubernetes,cicd,terraform,helm,monitoring,devops
---

# DevOps & Infra — Patterns Operacionais

Guia pra **não quebrar produção** e resolver rápido quando quebrar.

---

## Docker

### Multi-Stage Build (padrão)

```dockerfile
# Stage 1: Build
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --production=false
COPY . .
RUN npm run build

# Stage 2: Runtime (imagem mínima)
FROM node:22-alpine AS runtime
WORKDIR /app
RUN addgroup -g 1001 appgroup && adduser -u 1001 -G appgroup -s /bin/sh -D appuser

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./

USER appuser
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q --spider http://localhost:3000/health || exit 1

CMD ["node", "dist/server.js"]
```

### Docker Security Checklist

| Regra | Faça | Não faça |
|-------|------|---------|
| User | `USER appuser` (non-root) | Rodar como root |
| Base image | Alpine ou distroless | Ubuntu/Debian full |
| Secrets | Build args ou vault, nunca COPY | `COPY .env` ou `ENV SECRET=xxx` |
| Layer cache | `COPY package*.json` antes do source | `COPY . .` no início |
| .dockerignore | node_modules, .git, .env, tests | Sem .dockerignore |
| Healthcheck | `HEALTHCHECK` no Dockerfile | Sem health check |
| Scan | `docker scout`, Snyk, Trivy no CI | Ignorar vulnerabilidades |

### Layer Caching (ordem importa)

```dockerfile
# ✅ Ordem otimizada (invalidação mínima):
# 1. Sistema (raramente muda)
FROM node:22-alpine
RUN apk add --no-cache dumb-init

# 2. Dependências (muda com package.json)
COPY package*.json ./
RUN npm ci

# 3. Source code (muda sempre)
COPY . .
RUN npm run build
```

---

## CI/CD

### Pipeline Stages (ordem canônica)

```
┌─────────┐  ┌──────┐  ┌──────┐  ┌──────────┐  ┌────────┐  ┌────────┐
│ Install │→│ Lint  │→│ Test │→│ Security  │→│ Build  │→│ Deploy │
└─────────┘  └──────┘  └──────┘  └──────────┘  └────────┘  └────────┘
```

| Stage | O que faz | Quality Gate |
|-------|----------|--------------|
| Install | Dependências (cache entre runs) | - |
| Lint | ESLint, Ktlint, PHPStan, golangci-lint | Zero warnings |
| Test | Unit + Integration | Coverage ≥ 80% |
| Security | SAST (Semgrep/Snyk) + SCA (deps) | Zero critical/high |
| Build | Docker build + push | Build success |
| Deploy | Helm upgrade / kubectl apply | Health check pass |

### Deploy Strategies

| Estratégia | Como funciona | Risco | Rollback |
|-----------|--------------|-------|----------|
| **Rolling** | Substitui pods gradualmente | Baixo | Helm rollback |
| **Blue/Green** | 2 ambientes, switch no LB | Baixo | Switch back |
| **Canary** | 5% → 25% → 50% → 100% | Mínimo | Redirecionar 100% pro old |
| **Recreate** | Mata tudo, sobe tudo novo | Alto (downtime) | Redeploy versão anterior |

**Regra:** Canary > Blue/Green > Rolling > Recreate. Sempre tenha rollback automático.

### Git Flow pra Deploy

```
main (produção)
  ↑ merge (via PR + approval)
develop
  ↑ merge (via PR)
feat/xxx, fix/xxx
```

- `feat/*` → PR pra `develop` → CI completo
- `develop` → PR pra `main` → CI + deploy staging → approval → deploy prod
- Hotfix: `fix/*` → PR direto pra `main` → CI + deploy

---

## Kubernetes

### Pod Spec — Configuração Mínima

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-app
spec:
  replicas: 3
  selector:
    matchLabels:
      app: my-app
  template:
    spec:
      containers:
        - name: my-app
          image: ghcr.io/org/my-app:v1.2.3
          ports:
            - containerPort: 3000

          # ✅ OBRIGATÓRIO: Resource limits
          resources:
            requests:
              cpu: "100m"      # 0.1 CPU — mínimo garantido
              memory: "128Mi"  # mínimo garantido
            limits:
              cpu: "500m"      # 0.5 CPU — máximo
              memory: "512Mi"  # máximo (OOMKilled se exceder)

          # ✅ OBRIGATÓRIO: Probes
          livenessProbe:       # "Tá vivo?" — restart se falhar
            httpGet:
              path: /health
              port: 3000
            initialDelaySeconds: 15
            periodSeconds: 10
            failureThreshold: 3

          readinessProbe:      # "Tá pronto pra receber tráfego?" — remove do service se falhar
            httpGet:
              path: /health/ready
              port: 3000
            initialDelaySeconds: 5
            periodSeconds: 5
            failureThreshold: 3

          startupProbe:        # "Já inicializou?" — dá tempo pro boot
            httpGet:
              path: /health
              port: 3000
            failureThreshold: 30
            periodSeconds: 2   # 30 * 2s = 60s pra inicializar

          # ✅ OBRIGATÓRIO: Env vars via ConfigMap/Secret
          envFrom:
            - configMapRef:
                name: my-app-config
            - secretRef:
                name: my-app-secrets

      # ✅ Security context
      securityContext:
        runAsNonRoot: true
        runAsUser: 1001
```

### HPA (Horizontal Pod Autoscaler)

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: my-app
  minReplicas: 3
  maxReplicas: 20
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70   # Scale up quando CPU > 70%
```

**Regras:**
- `minReplicas ≥ 3` (tolerância a falha de AZ)
- Scale on CPU ou custom metrics (requests/s, queue depth)
- Cool-down period: 300s pra evitar flapping
- Resource requests = base pro HPA calcular utilização

### Troubleshooting K8s (decision tree)

```
Pod não sobe?
├── Status: ImagePullBackOff
│   └── Imagem não existe ou sem permissão no registry
├── Status: CrashLoopBackOff
│   └── kubectl logs <pod> → app crashando no boot
│       ├── Exit code 1 → erro de aplicação (config, DB connection)
│       ├── Exit code 137 → OOMKilled (aumentar memory limit)
│       └── Exit code 143 → SIGTERM (graceful shutdown falhou)
├── Status: Pending
│   └── kubectl describe pod → Events
│       ├── Insufficient cpu/memory → aumentar node pool ou reduzir requests
│       └── No nodes match → labels/taints incorretos
├── Status: Running mas não recebe tráfego
│   └── readinessProbe falhando → kubectl logs + testar /health/ready
└── Status: Running mas lento
    └── kubectl top pod → verificar CPU/memory
        ├── CPU throttled → aumentar limits
        └── Memory próximo do limit → memory leak ou limit baixo
```

### Comandos úteis

```bash
# Logs do pod
kubectl logs <pod> -f --tail=100

# Logs do pod anterior (que crashou)
kubectl logs <pod> --previous

# Descrever pod (events, conditions)
kubectl describe pod <pod>

# Exec no pod (debug)
kubectl exec -it <pod> -- /bin/sh

# Resource usage
kubectl top pods
kubectl top nodes

# Rollback
helm rollback <release> <revision>
kubectl rollout undo deployment/<name>

# Port forward (debug local)
kubectl port-forward svc/<service> 8080:3000
```

---

## Helm

### Values structure

```yaml
# values.yaml (defaults)
replicaCount: 3
image:
  repository: ghcr.io/org/my-app
  tag: latest
  pullPolicy: IfNotPresent

resources:
  requests:
    cpu: 100m
    memory: 128Mi
  limits:
    cpu: 500m
    memory: 512Mi

# values.qa.yaml (override pra QA)
replicaCount: 1
resources:
  limits:
    cpu: 250m
    memory: 256Mi

# values.prod.yaml (override pra prod)
replicaCount: 5
resources:
  limits:
    cpu: "1"
    memory: "1Gi"
```

**Regra:** `values.yaml` = defaults seguros. Overrides por ambiente.

---

## Monitoring & Alerting

### Dashboard Essencial (4 painéis)

| Painel | Métricas | Pra quê |
|--------|---------|---------|
| **Request Rate** | requests/s por status code | Volume e distribuição |
| **Error Rate** | 5xx/total em % | Saúde do serviço |
| **Latency** | p50, p95, p99 | Performance |
| **Saturation** | CPU, Memory, Connections | Capacidade |

### SLI/SLO/SLA

| Conceito | Definição | Exemplo |
|----------|----------|---------|
| **SLI** (indicator) | Métrica medida | % requests com latência < 200ms |
| **SLO** (objective) | Target interno | 99.9% das requests < 200ms |
| **SLA** (agreement) | Contrato com cliente | 99.5% uptime mensal |
| **Error Budget** | 100% - SLO | 0.1% = ~43min downtime/mês |

---

## Incident Response

### Severidades

| Sev | Critério | Tempo de resposta | Exemplo |
|-----|----------|-------------------|---------|
| **SEV1** | Serviço core down, impacto financeiro | 15min | Pagamentos não processando |
| **SEV2** | Feature major degradada | 30min | Consulta de saldo lento (> 10s) |
| **SEV3** | Feature minor impactada | 4h | Relatório não exporta |
| **SEV4** | Incômodo, sem impacto real | 24h | Typo no dashboard |

### Runbook Template

```markdown
# Runbook: [Nome do Alerta]

## Descrição
O que esse alerta significa e por que dispara.

## Impacto
O que está sendo afetado (users, revenue, funcionalidade).

## Diagnóstico
1. Verificar [métrica/log/dashboard]
2. Se X → provável causa A → ir pra "Fix A"
3. Se Y → provável causa B → ir pra "Fix B"

## Fix A: [causa comum 1]
```bash
kubectl logs -l app=my-app --tail=50
# Se OOM: kubectl rollout restart deployment/my-app
```

## Fix B: [causa comum 2]
[passos]

## Escalação
Se nada resolver em 30min → chamar @team-lead no Slack #incidents
```

---

## Anti-patterns DevOps

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| `latest` tag em prod | Não sabe o que tá rodando | Tags semver (`v1.2.3`) |
| Sem resource limits | Pod come todo o node | Sempre requests + limits |
| Sem health probes | K8s não sabe se tá vivo | Liveness + readiness + startup |
| Deploy manual | Inconsistente, erro humano | Pipeline automatizada |
| Secrets em ConfigMap | Visível em plaintext | K8s Secrets + encryption at rest |
| Logs só em stdout | Perdem quando pod morre | Log aggregation (ELK/Loki) |
| Sem rollback plan | "Vamos rezar" | Helm rollback testado |
| Alert sem runbook | Alerta dispara, ninguém sabe o que fazer | Runbook obrigatório |
| Dockerfile root | Vulnerabilidade de segurança | `USER appuser` |
| Build sem cache | CI lento (10min+) | Layer caching, dependency stage |
