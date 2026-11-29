---
name: Navegação na Web
description: >
  Navegar na web, interagir com páginas, extrair dados e tirar screenshots
  usando Playwright MCP. Tools disponíveis: browser_navigate, browser_snapshot,
  browser_click, browser_type, browser_fill_form, browser_take_screenshot,
  browser_evaluate, browser_wait_for, browser_tabs, browser_press_key,
  browser_select_option, browser_hover, browser_drag, browser_file_upload,
  browser_console_messages, browser_network_requests, browser_new_session.
  Use para automação web, scraping, preenchimento de formulários, testes visuais.
metadata:
  author: ghost
  category: development
  version: "2.0.0"
  tags: browser,web,playwright,scraping,automation
---

# Browser Automation with Playwright MCP

O Shadow tem Playwright MCP configurado como server per-session. As tools são chamadas diretamente pelo agente — não precisa de CLI.

## Workflow básico

1. **Navegar**: `playwright__browser_navigate` com URL
2. **Snapshot**: `playwright__browser_snapshot` (accessibility tree com refs como `ref="e1"`)
3. **Interagir**: Usar refs pra clicar, preencher, selecionar
4. **Re-snapshot**: Depois de qualquer ação que muda a página, pegar refs novos

## Tools disponíveis

### Navegação
| Tool | O que faz |
|------|-----------|
| `playwright__browser_navigate` | Abrir URL |
| `playwright__browser_navigate_back` | Voltar |
| `playwright__browser_tabs` | Listar, criar, fechar, selecionar abas |
| `playwright__browser_close` | Fechar página |
| `playwright__browser_new_session` | Reset completo (limpa cookies, estado) |

### Observação
| Tool | O que faz |
|------|-----------|
| `playwright__browser_snapshot` | Accessibility tree com refs — USAR ANTES DE INTERAGIR |
| `playwright__browser_take_screenshot` | Screenshot (viewport, fullPage, ou elemento) |
| `playwright__browser_console_messages` | Mensagens do console |
| `playwright__browser_network_requests` | Requests de rede |

### Interação
| Tool | O que faz | Params principais |
|------|-----------|-------------------|
| `playwright__browser_click` | Clicar | `ref`, `element` |
| `playwright__browser_type` | Digitar texto | `ref`, `text`, `submit` |
| `playwright__browser_fill_form` | Preencher múltiplos campos | `fields[]` |
| `playwright__browser_select_option` | Selecionar dropdown | `ref`, `values[]` |
| `playwright__browser_hover` | Hover | `ref` |
| `playwright__browser_drag` | Drag and drop | `startRef`, `endRef` |
| `playwright__browser_press_key` | Tecla (Enter, Tab, etc) | `key` |
| `playwright__browser_file_upload` | Upload de arquivo | `paths[]` |

### Espera
| Tool | O que faz |
|------|-----------|
| `playwright__browser_wait_for` | Esperar texto aparecer/sumir ou tempo |

### Avançado
| Tool | O que faz |
|------|-----------|
| `playwright__browser_evaluate` | Executar JavaScript na página |
| `playwright__browser_resize` | Redimensionar viewport |
| `playwright__browser_handle_dialog` | Aceitar/rejeitar alert/confirm/prompt |

## Regras importantes

- **Sempre fazer snapshot antes de interagir** — os refs (`ref="e1"`) são necessários pra clicar/preencher
- **Refs invalidam quando a página muda** — sempre re-snapshot após navegação ou ação que altera DOM
- **`element` é descrição humana** (pra permissão), `ref` é o identificador técnico do snapshot
- **Snapshot > Screenshot** — snapshot retorna dados estruturados (accessibility tree), screenshot é imagem
- **`browser_new_session`** reseta tudo (cookies, storage, estado) — usar pra trocar login ou recuperar de bug

## Padrões úteis

### Extrair conteúdo de página
```
1. playwright__browser_navigate → URL
2. playwright__browser_wait_for → text ou time
3. playwright__browser_snapshot → ler conteúdo
```

### Preencher formulário
```
1. playwright__browser_navigate → URL do form
2. playwright__browser_snapshot → pegar refs dos campos
3. playwright__browser_fill_form → preencher campos
4. playwright__browser_click → submit button
5. playwright__browser_wait_for → confirmação
```

### Extrair dados com JavaScript
```
1. playwright__browser_navigate → URL
2. playwright__browser_evaluate → function retornando dados
   Ex: () => JSON.stringify(Array.from(document.querySelectorAll('a')).map(a => ({text: a.textContent, href: a.href})))
```

### Screenshot de elemento específico
```
1. playwright__browser_snapshot → pegar ref do elemento
2. playwright__browser_take_screenshot → ref + element description
```

## Instalação

Playwright MCP vem pré-configurado no `opencode.json`:

```json
"mcp": {
  "playwright": {
    "command": "npx",
    "args": ["@playwright/mcp@latest"],
    "perSession": true
  }
}
```

Se o browser não estiver instalado, chamar `playwright__browser_install`.
