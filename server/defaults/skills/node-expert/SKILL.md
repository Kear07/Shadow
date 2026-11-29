---
name: "Node/TypeScript Expert"
description: >
  Node.js e TypeScript modernos. ESM, async patterns (Promise.all, AbortController),
  error handling tipado, Zod validation, dependency injection, streaming, testing com Vitest,
  monorepo patterns, package.json scripts, debugging. Use ao escrever, revisar ou debugar código Node/TS.
  Triggers: node, typescript, npm, pnpm, yarn, express, fastify, nestjs, vitest, jest, zod.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: node,typescript,javascript,backend,frontend,testing
  keywords: node,typescript,npm,pnpm,express,fastify,nestjs,vitest,jest,zod,esm
---

# Node/TypeScript Expert

## TypeScript Strictness

```json
// tsconfig.json — mínimo aceitável
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true
  }
}
```

**Regras:**
- `any` é proibido — use `unknown` e narrowe com type guards
- `as` cast é code smell — prefira discriminated unions
- `type` > `interface` pra objetos (consistência, unions, intersections)
- Index signatures: `Record<string, T>` > `{ [key: string]: T }`
- Enums: `as const` objects > `enum` (melhor tree-shaking, mais flexível)

```typescript
// ❌ enum
enum Status { Active, Inactive }

// ✅ as const
const Status = { Active: 'active', Inactive: 'inactive' } as const;
type Status = typeof Status[keyof typeof Status];
```

## Error Handling

```typescript
// Erros tipados com classe base
class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 500,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

class NotFoundError extends AppError {
  constructor(resource: string, id: string) {
    super('NOT_FOUND', `${resource} ${id} not found`, 404);
  }
}

// Middleware centralizado (Express)
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
  }
  logger.error('unhandled', { err, requestId: req.id });
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal error' } });
});
```

## Async Patterns

```typescript
// ❌ sequencial desnecessário
const user = await getUser(id);
const orders = await getOrders(id); // não depende de user!

// ✅ paralelo
const [user, orders] = await Promise.all([getUser(id), getOrders(id)]);

// ✅ falhas parciais OK
const results = await Promise.allSettled(items.map(process));
const succeeded = results.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled');

// ✅ cancelamento
const controller = new AbortController();
setTimeout(() => controller.abort(), 5000);
const res = await fetch(url, { signal: controller.signal });
```

**Regras:**
- Toda `Promise` precisa de `await` ou `.catch()`
- `Promise.all` pra deps paralelas (fail fast)
- `Promise.allSettled` pra operações independentes
- `AbortController` pra timeouts e cancelamento
- Nunca `new Promise` quando `async/await` resolve

## Validation (Zod)

```typescript
import { z } from 'zod';

const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  role: z.enum(['admin', 'user', 'viewer']),
  age: z.number().int().min(18).max(120).optional(),
});

type CreateUserInput = z.infer<typeof CreateUserSchema>;

// No handler
const parsed = CreateUserSchema.safeParse(req.body);
if (!parsed.success) {
  return res.status(400).json({ error: parsed.error.flatten() });
}
const { email, name, role } = parsed.data; // fully typed
```

## ESM

```typescript
// ✅ ESM imports
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// package.json: "type": "module"
// tsconfig: "module": "nodenext", "moduleResolution": "nodenext"
```

- `node:` prefix pra built-ins
- `.js` extension nos imports (mesmo em .ts)
- `__dirname` → `import.meta.dirname` (Node 21+) ou `fileURLToPath`

## Testing (Vitest)

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('UserService', () => {
  let service: UserService;
  let mockRepo: MockUserRepo;

  beforeEach(() => {
    mockRepo = { findById: vi.fn(), save: vi.fn() };
    service = new UserService(mockRepo);
  });

  it('deve retornar usuário por ID', async () => {
    mockRepo.findById.mockResolvedValue({ id: '1', name: 'Test' });
    const user = await service.getById('1');
    expect(user.name).toBe('Test');
    expect(mockRepo.findById).toHaveBeenCalledWith('1');
  });

  it('deve lançar NotFoundError se usuário não existe', async () => {
    mockRepo.findById.mockResolvedValue(null);
    await expect(service.getById('999')).rejects.toThrow(NotFoundError);
  });
});
```

**Regras:**
- `vi.fn()` pra mocks, `vi.spyOn()` pra espiar
- `mockResolvedValue` / `mockRejectedValue` pra async
- MSW pra mock de API HTTP
- Nomes de testes em português
- Arrange → Act → Assert

## Dependency Injection

```typescript
// Sem framework — constructor injection
class UserService {
  constructor(
    private readonly repo: UserRepository,
    private readonly mailer: Mailer,
    private readonly logger: Logger,
  ) {}
}

// Factory
function createUserService(deps: { repo: UserRepository; mailer: Mailer; logger: Logger }) {
  return new UserService(deps.repo, deps.mailer, deps.logger);
}
```

## Anti-patterns

| Anti-pattern | Fix |
|-------------|-----|
| `any` | `unknown` + type guard |
| `console.log` em prod | Logger estruturado (pino) |
| `require()` em runtime | `import` estático |
| Global state mutável | DI, closures |
| `process.exit()` em lib | Throw error |
| `== null` sem strict | `=== null \|\| === undefined` ou `??` |
| Callback hell | async/await |
| `try {} catch(e) {}` vazio | Log + re-throw ou handle |
| Barrel files gigantes | Import direto do módulo |
