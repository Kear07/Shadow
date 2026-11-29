---
name: "React/Next.js Expert"
description: >
  React 19 e Next.js 15 avançado. Server Components vs Client Components (decision tree),
  App Router patterns (layouts, loading, error, parallel routes), Server Actions, data fetching,
  estado (Zustand, URL state), performance (code splitting, memoization quando medir justifica),
  formulários (react-hook-form + Zod), testes (Vitest + Testing Library), acessibilidade WCAG 2.1 AA.
  Triggers: react, nextjs, next.js, component, hook, useEffect, useState, server component, app router.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: react,nextjs,typescript,frontend,components,hooks
  keywords: react,nextjs,component,hook,useState,useEffect,server component,app router,zustand
---

# React/Next.js Expert

## Server vs Client Components

```
Precisa de useState/useEffect/onClick?
  ├─ SIM → "use client"
  └─ NÃO → Server Component (default)

Precisa de dados async do servidor?
  ├─ SIM → Server Component (async function)
  └─ NÃO, mas precisa de reatividade → Client + React Query/SWR

Componente grande com parte interativa?
  └─ Quebrar: Server Component wrapper + Client Component só pra interação
```

**Regra:** Server Component por padrão. `"use client"` é opt-in, não opt-out.

```tsx
// ✅ Server Component faz fetch, Client só onde precisa
export default async function Dashboard() {
  const data = await getDashboardData();
  return (
    <div>
      <StatsGrid stats={data.stats} />       {/* server */}
      <RecentActivity items={data.recent} />  {/* server */}
      <QuickActions userId={data.userId} />   {/* "use client" */}
    </div>
  );
}
```

## Props & Types

```tsx
// type > interface pra props
type ButtonProps = {
  variant: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

// Defaults no destructuring
function Button({ variant, size = 'md', loading = false, children, ...props }: ButtonProps) {
  // ...
}

// Discriminated unions pra variantes
type AlertProps =
  | { type: 'success'; message: string }
  | { type: 'error'; message: string; retry: () => void }
  | { type: 'loading' };
```

## Estado

| Escopo | Solução | Quando |
|--------|---------|--------|
| Local | `useState` | Toggle, input, modal open |
| 2-3 componentes | Lift state up | Siblings que compartilham |
| Árvore funda | Context | Theme, auth, i18n |
| Global complexo | Zustand | App state, cache client |
| Server state | React Query / SWR | Dados do backend |
| URL state | `useSearchParams` | Filtros, paginação, tabs |

## Hooks — Quando (não) usar

### useEffect é legítimo pra:
- Sincronizar com sistema externo (WebSocket, event listener, DOM API)
- Analytics / logging
- Cleanup (return cleanup function)

### useEffect NÃO é pra:
- Derivar estado → compute no render ou `useMemo`
- Fetch de dados → Server Component ou React Query
- Resetar state quando prop muda → `key` prop no componente pai
- Transformar dados pra render → compute inline

```tsx
// ❌ useEffect pra derivar
const [filtered, setFiltered] = useState([]);
useEffect(() => {
  setFiltered(items.filter(i => i.active));
}, [items]);

// ✅ compute no render
const filtered = useMemo(() => items.filter(i => i.active), [items]);
// ou simplesmente:
const filtered = items.filter(i => i.active); // se não for caro
```

## App Router (Next.js 15)

```
app/
├── layout.tsx          # wrapper persistente (navbar, sidebar)
├── page.tsx            # rota /
├── loading.tsx         # Suspense boundary automático
├── error.tsx           # Error Boundary ("use client")
├── not-found.tsx       # 404
├── (auth)/             # group sem afetar URL
│   ├── login/page.tsx  # /login
│   └── register/page.tsx
├── dashboard/
│   ├── layout.tsx      # sub-layout
│   ├── page.tsx        # /dashboard
│   └── @modal/         # parallel route (slot)
└── api/
    └── webhook/route.ts # API route
```

### Data Fetching

```tsx
// ✅ Paralelo em Server Component
async function DashboardPage() {
  const [users, stats, alerts] = await Promise.all([
    getUsers(),
    getStats(),
    getAlerts(),
  ]);
  return <Dashboard users={users} stats={stats} alerts={alerts} />;
}
```

### Server Actions

```tsx
// ✅ Server Action com revalidação
async function createPost(formData: FormData) {
  'use server';
  const title = formData.get('title') as string;
  await db.post.create({ data: { title } });
  revalidatePath('/posts');
  redirect('/posts');
}
```

### Caching

| Estratégia | Quando | Como |
|-----------|--------|------|
| Static | Conteúdo que nunca muda | Default (sem fetch options) |
| ISR | Muda periodicamente | `{ next: { revalidate: 3600 } }` |
| Dynamic | Dados em tempo real | `{ cache: 'no-store' }` |
| On-demand | Após mutação | `revalidatePath()` / `revalidateTag()` |

## Formulários

```tsx
// react-hook-form + Zod
const schema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(8, 'Mínimo 8 caracteres'),
});

function LoginForm() {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
  });
  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <input {...register('email')} aria-invalid={!!errors.email} />
      {errors.email && <span role="alert">{errors.email.message}</span>}
      <button disabled={isSubmitting}>Entrar</button>
    </form>
  );
}
```

## Performance

- `React.lazy` + `Suspense` pra code splitting
- `next/dynamic` com `ssr: false` pra componentes client-heavy
- `next/image` pra todas imagens (auto-optimize)
- `useMemo` / `useCallback` — **só quando medir justifica** (React Profiler)
- Não memo por padrão — overhead > benefício na maioria dos casos

## Acessibilidade (WCAG 2.1 AA)

- HTML semântico: `<button>`, `<nav>`, `<main>`, `<article>`, `<section>`
- Labels em todo input: `<label htmlFor>` ou `aria-label`
- Alt text descritivo em imagens (não "image of...")
- Contraste mínimo 4.5:1 (texto normal), 3:1 (texto grande)
- Focus visible em todos interativos
- Keyboard navigation: Tab, Enter, Escape, Arrow keys
- `role="alert"` pra mensagens de erro dinâmicas
- Skip link pra conteúdo principal

## Testes (Vitest + Testing Library)

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

describe('LoginForm', () => {
  it('deve mostrar erro pra email inválido', async () => {
    render(<LoginForm />);
    const emailInput = screen.getByRole('textbox', { name: /email/i });
    await userEvent.type(emailInput, 'invalid');
    await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/email inválido/i);
  });
});
```

**Regras:**
- Query por `role` / `label` — nunca `data-testid` como primeiro recurso
- `userEvent` > `fireEvent` (simula interação real)
- Teste comportamento, não implementação
- MSW pra mock de API

## Anti-patterns

| Anti-pattern | Fix |
|-------------|-----|
| `"use client"` no layout root | Mover pra componente filho específico |
| useEffect pra derivar estado | `useMemo` ou compute no render |
| Props drilling 5+ níveis | Context, Zustand, composição |
| `any` em props/state | Tipos explícitos, generics |
| Fetch em useEffect | React Query, Server Component |
| Index como key em lista dinâmica | ID único do dado |
| Componente 500+ linhas | Composição, extract components |
| `dangerouslySetInnerHTML` | Sanitizar com DOMPurify primeiro |
| CSS global sem scope | CSS Modules, Tailwind, ou scoped classes |
