# Wolf Bridge — Comunicação com o Host

Como o plugin se comunica com o Shadow (host Electron).

## Visão Geral

O plugin UI roda num iframe dentro do Shadow. A comunicação é via `postMessage`:

```
Plugin (iframe)  ←→  Host (Electron)
     postMessage         postMessage
```

## Protocolo

### Plugin → Host

| Mensagem | Quando | Obrigatório |
|----------|--------|:-----------:|
| `ghost:plugin-ready` | No mount do React | ✅ |

```typescript
// Enviar no mount — sem isso, o host NÃO manda o tema inicial
window.parent.postMessage({ type: 'ghost:plugin-ready' }, '*');
```

### Host → Plugin

| Mensagem | Payload | Quando |
|----------|---------|--------|
| `ghost:theme` | `{ theme: 'dark' \| 'light' \| 'system' }` | Após receber `ghost:plugin-ready` e em mudanças de tema |
| `ghost:plugin-event` | `{ event: string, data: any }` | Eventos do MCP server retransmitidos pelo ghost-server |
| `ghost:message` | `{ channel: string, data: any }` | Mensagens genéricas do host |

## useGhostBridge Hook — Implementação Completa

```typescript
import { useState, useEffect, useCallback } from 'react';

export interface LogEntry {
  timestamp: string;
  message: string;
}

interface WolfBridgeState {
  connected: boolean;
  theme: 'dark' | 'light';
  logs: LogEntry[];
}

function resolveTheme(raw: unknown): 'dark' | 'light' {
  if (raw === 'light') return 'light';
  if (raw === 'dark') return 'dark';
  // "system" or undefined/invalid — check OS preference
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyThemeClass(theme: 'dark' | 'light') {
  if (theme === 'light') {
    document.documentElement.classList.add('light');
  } else {
    document.documentElement.classList.remove('light');
  }
}

function safeStringify(value: unknown): string {
  try { return JSON.stringify(value); }
  catch { return String(value); }
}

const MAX_LOGS = 200;

export function useGhostBridge() {
  const [state, setState] = useState<WolfBridgeState>({
    connected: false,
    theme: 'dark',
    logs: [],
  });

  const addLog = useCallback((message: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setState((prev) => ({
      ...prev,
      logs: [...prev.logs.slice(-MAX_LOGS + 1), { timestamp, message }],
    }));
  }, []);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      // Only accept messages from the host (parent frame)
      if (event.source !== window.parent) return;

      const { type, data } = event.data || {};

      switch (type) {
        case 'ghost:theme': {
          const resolved = resolveTheme(data?.theme);
          applyThemeClass(resolved);
          setState((prev) => ({ ...prev, connected: true, theme: resolved }));
          addLog(`Theme: ${data?.theme} → ${resolved}`);
          break;
        }
        case 'ghost:plugin-event': {
          setState((prev) => (prev.connected ? prev : { ...prev, connected: true }));
          addLog(`Event: ${data?.event} → ${safeStringify(data?.data || {})}`);
          break;
        }
        case 'ghost:message': {
          setState((prev) => (prev.connected ? prev : { ...prev, connected: true }));
          addLog(`Message [${data?.channel}]: ${safeStringify(data?.data || {})}`);
          break;
        }
        default:
          if (type) addLog(`Unknown: ${type}`);
      }
    }

    window.addEventListener('message', handleMessage);
    addLog('Plugin UI loaded');

    // Tell the host we're ready — it will reply with ghost:theme
    window.parent.postMessage({ type: 'ghost:plugin-ready' }, '*');

    return () => window.removeEventListener('message', handleMessage);
  }, [addLog]);

  return state;
}
```

## Como Usar

```tsx
import { useGhostBridge } from './hooks/useGhostBridge';

function App() {
  const { connected, theme, logs } = useGhostBridge();

  return (
    <div>
      <p>Conectado: {connected ? 'sim' : 'não'}</p>
      <p>Tema: {theme}</p>
      <p>Eventos: {logs.length}</p>
    </div>
  );
}
```

## Regras Importantes

### Tema

1. **Dark é default** — nenhuma classe no `<html>` = dark
2. **Light via `.light`** — NÃO `data-theme`, NÃO `.dark`
3. **"system" existe** — o host pode enviar `"system"` como tema. Resolver via `matchMedia("prefers-color-scheme: light")`
4. **Aplicar no `<html>`** — `document.documentElement.classList.add/remove('light')`

### Segurança

1. **Validar `event.source`** — só aceitar mensagens de `window.parent`
2. **safeStringify** — JSON.stringify pode lançar em objetos circulares
3. **MAX_LOGS** — limitar buffer de logs pra evitar memory leak (200 é um bom default)

### Handshake

```
Plugin monta → envia ghost:plugin-ready → host responde ghost:theme → plugin aplica tema
```

Sem o `ghost:plugin-ready`, o host **nunca** envia o tema inicial. O plugin fica sem tema até o usuário trocar manualmente.

### Connection State

O `connected` começa `false`. Vira `true` quando o primeiro `ghost:*` message chega do host. Isso serve como indicador visual (dot verde/vermelho na toolbar).

## Endpoints HTTP do Host

O MCP server pode se comunicar com o ghost-server do host:

| Endpoint | Método | Descrição |
|----------|--------|-----------|
| `{GHOST_HOST_URL}/health` | GET | Health check do ghost-server |
| `{GHOST_HOST_URL}/config` | GET | Configuração do ghost-server |
| `{GHOST_HOST_URL}/config` | PATCH | Atualizar configuração |

O `GHOST_HOST_URL` é passado via env var (default: `http://localhost:4071`).
