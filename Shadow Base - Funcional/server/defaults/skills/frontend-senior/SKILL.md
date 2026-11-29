---
name: "Frontend Senior"
description: >
  Convenções de engenharia frontend sênior para React 19, Next.js 15 e TypeScript.
  Server Components vs Client Components, data fetching patterns, estado (Zustand/Context),
  performance (bundle size, lazy loading, memoization), formulários (react-hook-form + Zod),
  testes (Vitest + Testing Library), acessibilidade (WCAG 2.1 AA), component patterns,
  CSS-in-JS vs Tailwind vs CSS Modules. Use ao implementar, revisar ou debugar código
  frontend React/Next.js. Triggers: react, next, nextjs, frontend, componente, hook,
  server component, client component, formulário, form, estado, state, SSR, SSG, RSC.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: react,nextjs,typescript,frontend,components,hooks,senior
---

# Frontend Senior — React 19, Next.js 15, TypeScript

Patterns pra produzir frontend que **não quebra em produção**, performa bem e é manutenível.

---

## React 19 — Patterns

### Server Components vs Client Components

```
# Decision Tree:
# O componente precisa de useState, useEffect, onClick, onChange, ou browser API?
#   SIM → "use client"
#   NÃO → Server Component (default)

# O componente faz fetch de dados?
#   SIM e é async → Server Component (pode ser async function)
#   SIM e precisa de reatividade → Client Component com React Query/SWR

# O componente renderiza lista grande?
#   SIM → Server Component (HTML streamed, zero JS no client)
```

| Use Case | Server Component | Client Component |
|----------|-----------------|-----------------|
| Fetch de dados | ✅ `async function` direto | ❌ Precisa de useEffect/React Query |
| SEO content | ✅ HTML pronto no server | ❌ Renderiza depois do JS |
| Formulários interativos | ❌ | ✅ `"use client"` |
| Animações/transições | ❌ | ✅ |
| Acesso a localStorage/cookies client | ❌ | ✅ |
| Componente com 0 interatividade | ✅ (zero JS no bundle) | ❌ Desperdício |

**Regra de ouro:** Server Component por padrão. Só adiciona `"use client"` quando **precisa** de interatividade. Mova o `"use client"` pra baixo na árvore — wrapping em client component grande = bundle grande.

### Component Patterns

```tsx
// ❌ RUIM: componente God com 300 linhas
export function UserDashboard() {
  // fetch + state + forms + validation + rendering tudo aqui
}

// ✅ BOM: composição
// UserDashboard.tsx (Server Component — fetch)
export default async function UserDashboard() {
  const user = await getUser();
  return (
    <div>
      <UserHeader user={user} />
      <UserStats stats={user.stats} />
      <UserActions userId={user.id} /> {/* "use client" só aqui */}
    </div>
  );
}

// UserActions.tsx (Client Component — interatividade)
"use client"
export function UserActions({ userId }: { userId: string }) {
  const [loading, setLoading] = useState(false);
  // ...
}
```

### Props & Types

```tsx
// ❌ RUIM: props inline, sem type
function Card({ title, description, onClick, children, ...rest }) { }

// ✅ BOM: type explícito, destructured
type CardProps = {
  title: string;
  description?: string;
  variant?: 'default' | 'outlined' | 'elevated';
  onAction?: () => void;
  children: React.ReactNode;
};

function Card({ title, description, variant = 'default', onAction, children }: CardProps) {
  // ...
}
```

**Regras:**
- `type` > `interface` pra props (consistência, union types)
- Defaults no destructuring, não no `defaultProps` (deprecated)
- `children: React.ReactNode` explícito (nunca `any`)
- Discriminated unions pra variantes: `type Props = { variant: 'link'; href: string } | { variant: 'button'; onClick: () => void }`

### Hooks

```tsx
// ❌ RUIM: useEffect pra tudo
useEffect(() => {
  setFilteredItems(items.filter(i => i.name.includes(search)));
}, [items, search]);

// ✅ BOM: derivar estado (computar no render)
const filteredItems = useMemo(
  () => items.filter(i => i.name.includes(search)),
  [items, search]
);

// ❌ RUIM: useEffect pra fetch
useEffect(() => {
  fetch('/api/users').then(r => r.json()).then(setUsers);
}, []);

// ✅ BOM (Next.js): Server Component async
async function Users() {
  const users = await fetch('/api/users').then(r => r.json());
  return <UserList users={users} />;
}

// ✅ BOM (Client): React Query / SWR
function Users() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['users'],
    queryFn: () => fetch('/api/users').then(r => r.json()),
  });
}
```

**useEffect legítimos (poucos):**
- Sincronizar com sistema externo (DOM API, WebSocket, third-party lib)
- Event listeners globais (keyboard shortcuts, resize)
- Analytics/tracking
- Cleanup de recursos

**useEffect NÃO é pra:**
- Derivar estado (use `useMemo` ou compute no render)
- Fetch de dados (use Server Component, React Query, ou `use()`)
- Resetar state quando prop muda (use `key` prop)

### Estado

| Escopo | Solução | Quando |
|--------|---------|--------|
| Local (1 componente) | `useState` | Formulário, toggle, accordion |
| Compartilhado (2-3 componentes) | Lift state up + props | Pai-filho próximo |
| Compartilhado (árvore funda) | `Context` | Tema, auth, i18n |
| Global complexo | `Zustand` | Carrinho, filtros, dashboard state |
| Server state | React Query / SWR | Dados de API com cache/revalidation |
| URL state | `useSearchParams` | Filtros, paginação, sorting |

**Regra:** URL é o melhor estado pra filtros/paginação — compartilhável, bookmarkable, sobrevive refresh.

---

## Next.js 15 — Patterns

### App Router

```
app/
├── layout.tsx              # Root layout (nav, providers)
├── page.tsx                # Home (/)
├── loading.tsx             # Loading UI (Suspense boundary automático)
├── error.tsx               # Error boundary ("use client")
├── not-found.tsx           # 404
├── users/
│   ├── page.tsx            # /users (Server Component — lista)
│   ├── [id]/
│   │   ├── page.tsx        # /users/:id (Server Component — detalhe)
│   │   └── edit/
│   │       └── page.tsx    # /users/:id/edit (Client pra form)
│   └── new/
│       └── page.tsx        # /users/new
├── api/
│   └── users/
│       └── route.ts        # API Route (GET, POST)
└── _components/            # Shared components (não é rota)
```

**Convenções:**
- `page.tsx` = rota pública
- `layout.tsx` = wrapper persistente (não re-renderiza em navegação)
- `loading.tsx` = Suspense boundary automático
- `error.tsx` = Error Boundary (obrigatório `"use client"`)
- `_prefixo/` = pasta ignorada pelo router (pra componentes privados)
- `(group)/` = agrupamento sem afetar URL

### Data Fetching

```tsx
// ✅ Server Component — fetch direto
export default async function UsersPage() {
  const users = await fetch('https://api.example.com/users', {
    next: { revalidate: 60 }, // ISR: revalida a cada 60s
  }).then(r => r.json());

  return <UserList users={users} />;
}

// ✅ Múltiplos fetches em paralelo
export default async function Dashboard() {
  const [users, stats, alerts] = await Promise.all([
    getUsers(),
    getStats(),
    getAlerts(),
  ]);
  // ...
}

// ❌ RUIM: fetch sequencial sem necessidade
const users = await getUsers();
const stats = await getStats(); // não depende de users!
```

### Server Actions

```tsx
// ✅ Form com Server Action (sem API route)
// app/users/new/page.tsx
import { createUser } from './actions';

export default function NewUserPage() {
  return (
    <form action={createUser}>
      <input name="email" type="email" required />
      <input name="name" required />
      <button type="submit">Criar</button>
    </form>
  );
}

// app/users/new/actions.ts
'use server'
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export async function createUser(formData: FormData) {
  const email = formData.get('email') as string;
  const name = formData.get('name') as string;

  // Validar
  if (!email || !name) throw new Error('Campos obrigatórios');

  // Persistir
  await db.user.create({ data: { email, name } });

  // Revalidar cache e redirecionar
  revalidatePath('/users');
  redirect('/users');
}
```

### Caching

| Estratégia | Config | Use Case |
|-----------|--------|----------|
| Static (SSG) | `fetch()` sem options | Conteúdo que nunca muda |
| ISR | `{ next: { revalidate: 60 } }` | Dados que mudam a cada X segundos |
| Dynamic | `{ cache: 'no-store' }` | Dados em tempo real |
| On-demand | `revalidatePath()` / `revalidateTag()` | Após mutation |

---

## Formulários

### react-hook-form + Zod (padrão)

```tsx
"use client"
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

const schema = z.object({
  email: z.string().email('Email inválido'),
  name: z.string().min(2, 'Mínimo 2 caracteres').max(100),
  role: z.enum(['admin', 'user', 'viewer']),
});

type FormData = z.infer<typeof schema>;

export function UserForm({ onSubmit }: { onSubmit: (data: FormData) => Promise<void> }) {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div>
        <label htmlFor="email">Email</label>
        <input id="email" {...register('email')} />
        {errors.email && <span role="alert">{errors.email.message}</span>}
      </div>
      <button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Salvando...' : 'Salvar'}
      </button>
    </form>
  );
}
```

**Regras:**
- Schema Zod = single source of truth (valida form E API)
- `isSubmitting` desabilita botão (previne duplo-click)
- Erros inline ao lado do campo (não toast genérico)
- `role="alert"` em mensagens de erro (acessibilidade)

---

## Performance

### Bundle Size

```tsx
// ❌ RUIM: importar lib inteira
import { format, parse, addDays, subDays, isAfter } from 'date-fns';

// ✅ BOM: importar só o que usa (tree-shakeable)
import { format } from 'date-fns/format';

// ❌ RUIM: componente pesado no bundle principal
import HeavyChart from './HeavyChart';

// ✅ BOM: lazy load
const HeavyChart = lazy(() => import('./HeavyChart'));

// Em Next.js:
import dynamic from 'next/dynamic';
const HeavyChart = dynamic(() => import('./HeavyChart'), {
  loading: () => <ChartSkeleton />,
  ssr: false, // se não precisa de SSR
});
```

### Memoization — Quando (NÃO) Usar

```tsx
// ❌ RUIM: memo em tudo
const MemoButton = React.memo(Button); // Button é barato, memo tem overhead

// ✅ BOM: memo em componente com render caro + props estáveis
const MemoDataGrid = React.memo(DataGrid); // renderiza 1000+ linhas

// ❌ RUIM: useMemo pra operação barata
const fullName = useMemo(() => `${first} ${last}`, [first, last]);

// ✅ BOM: computar direto
const fullName = `${first} ${last}`;

// ✅ BOM: useMemo pra operação cara
const sorted = useMemo(
  () => items.toSorted((a, b) => a.score - b.score),
  [items]
);
```

**Regra:** Não otimize sem medir. Profiler do React DevTools > intuição.

### Images (Next.js)

```tsx
// ❌ RUIM
<img src="/photo.jpg" />

// ✅ BOM: next/image (lazy load, responsive, WebP automático)
import Image from 'next/image';
<Image src="/photo.jpg" alt="Descrição" width={800} height={600} />

// Pra imagens de hero/above the fold:
<Image src="/hero.jpg" alt="..." width={1200} height={600} priority />
```

---

## Testes

### Vitest + Testing Library

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';

describe('UserForm', () => {
  it('deve mostrar erro quando email é inválido', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(<UserForm onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Email'), 'invalid');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Email inválido');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('deve submeter com dados válidos', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(<UserForm onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Email'), 'test@test.com');
    await user.type(screen.getByLabelText('Nome'), 'John');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        email: 'test@test.com',
        name: 'John',
        role: expect.any(String),
      });
    });
  });
});
```

**Regras:**
- Query por role/label (como o usuário vê), não por test-id ou classe CSS
- `userEvent` > `fireEvent` (simula interação real)
- Não testar implementação (state interno, re-renders)
- Teste o comportamento: "quando clico X, vejo Y"
- Mock de API: MSW (Mock Service Worker) > `vi.mock`

---

## Acessibilidade (WCAG 2.1 AA)

| Regra | Faça | Não faça |
|-------|------|---------|
| Semântica | `<button>`, `<nav>`, `<main>`, `<article>` | `<div onClick>`, `<span>` pra tudo |
| Labels | `<label htmlFor="id">` em todo input | Placeholder como label |
| Alt text | Descritivo: "Gráfico de vendas mensais" | "image1.png" ou vazio |
| Contraste | 4.5:1 texto normal, 3:1 texto grande | Cinza claro em fundo branco |
| Focus | `:focus-visible` em todos interativos | Remover outline sem substituir |
| Keyboard | Tab order lógico, Enter/Space ativa | Só funciona com mouse |
| Aria | `aria-label` em icon buttons | `aria-label` em tudo |
| Live regions | `aria-live="polite"` pra updates async | Mudar conteúdo sem avisar screen reader |

---

## Anti-patterns Frontend

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| `"use client"` no layout root | Todo o app vira Client Component | Mover pra componente específico |
| useEffect pra derivar estado | Render extra desnecessário, bugs | `useMemo` ou compute no render |
| Props drilling 5+ níveis | Ilegível, frágil | Context, Zustand, ou composição |
| `any` em props/state | Zero type safety | Tipos explícitos |
| Fetch em useEffect | Race conditions, no-cache, no-loading | React Query, Server Component, ou `use()` |
| Inline styles pra tudo | Não cacheable, sem pseudo-classes | Tailwind, CSS Modules, ou styled |
| Index como key em lista dinâmica | Re-renders incorretos, estado perdido | ID único do dado |
| `console.log` em produção | Poluição, possível leak de dados | Logger condicional ou remover |
| Componente 500+ linhas | Impossível de manter/testar | Composição, extract components |
| CSS global sem scoping | Conflitos em escala | CSS Modules, Tailwind, ou `@layer` |
