import { Button } from './Button'
import { IconButton } from './IconButton'
import { Input } from './Input'
import { Plus, X } from 'lucide-react'

/* ── Types ──────────────────────────────────────────────────────── */

export interface KeyValuePair {
  readonly _id: string
  readonly key: string
  readonly value: string
}

export interface KeyValueEditorProps {
  pairs: KeyValuePair[]
  onChange: (pairs: KeyValuePair[]) => void
  /** Placeholder for the key column. Default: "CHAVE" */
  keyPlaceholder?: string
  /** Placeholder for the value column. Default: "valor" */
  valuePlaceholder?: string
  /** Auto-uppercase the key field. Default: false */
  uppercaseKey?: boolean
  /** Label used in aria and empty-state messages */
  label: string
  /** When provided, renders Save + Cancel buttons */
  onSave?: () => void
  onCancel?: () => void
  /** Read-only: show keys with masked values, no editing */
  readOnly?: boolean
  /** Mask value with bullets. Default: true when readOnly */
  maskValue?: boolean
}

/* ── Factory ────────────────────────────────────────────────────── */

/** Creates a new key-value pair with a stable id. */
export function kvPair(key = '', value = ''): KeyValuePair {
  return { _id: crypto.randomUUID(), key, value }
}

/* ── Component ───────────────────────────────────────────────────  */

/**
 * Inline editor for key-value pairs (env vars, HTTP headers, config maps).
 *
 * - readOnly: shows existing pairs with masked values (no editing)
 * - edit mode: rows of key + value inputs with per-row delete
 * - optional Save/Cancel footer buttons
 *
 * @example
 * <KeyValueEditor
 *   pairs={envPairs}
 *   onChange={setEnvPairs}
 *   label="Variáveis de ambiente"
 *   uppercaseKey
 *   onSave={handleSave}
 *   onCancel={handleCancel}
 * />
 */
export function KeyValueEditor({
  pairs,
  onChange,
  keyPlaceholder = 'CHAVE',
  valuePlaceholder = 'valor',
  uppercaseKey = false,
  label,
  onSave,
  onCancel,
  readOnly = false,
  maskValue,
}: Readonly<KeyValueEditorProps>) {
  const shouldMask = maskValue ?? readOnly

  // ── Read-only view ─────────────────────────────────────────────
  if (readOnly) {
    const nonEmpty = pairs.filter((p) => p.key.trim())
    if (nonEmpty.length === 0) {
      return (
        <p className="text-xs text-muted-foreground/60 py-1">
          Nenhuma configuração de {label.toLowerCase()}.
        </p>
      )
    }
    return (
      <div className="space-y-0.5">
        {nonEmpty.map((p) => (
          <div key={p._id} className="flex items-center gap-2 text-xs">
            <span className="font-mono text-foreground">{p.key}</span>
            <span className="text-muted-foreground">=</span>
            <span className="text-muted-foreground">
              {shouldMask ? '••••••••' : p.value}
            </span>
          </div>
        ))}
      </div>
    )
  }

  // ── Edit view ──────────────────────────────────────────────────
  return (
    <div className="space-y-1.5">
      {pairs.map((pair) => (
        <div key={pair._id} className="flex items-center gap-1.5">
          <Input
            id={`kv-key-${pair._id}`}
            placeholder={keyPlaceholder}
            value={pair.key}
            onChange={(e) => {
              const val = uppercaseKey
                ? e.target.value.toUpperCase()
                : e.target.value
              onChange(pairs.map((p) => (p === pair ? { ...p, key: val } : p)))
            }}
            className="flex-1 min-w-0 px-2 py-1 h-auto text-xs font-mono"
          />
          <Input
            id={`kv-val-${pair._id}`}
            type="password"
            placeholder={valuePlaceholder}
            value={pair.value}
            onChange={(e) =>
              onChange(
                pairs.map((p) =>
                  p === pair ? { ...p, value: e.target.value } : p,
                ),
              )
            }
            className="flex-1 min-w-0 px-2 py-1 h-auto text-xs font-mono"
          />
          <IconButton
            size="xs"
            variant="ghost"
            onClick={() => onChange(pairs.filter((p) => p !== pair))}
            aria-label={`Remover par de ${label}`}
          >
            <X className="h-3 w-3" />
          </IconButton>
        </div>
      ))}

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChange([...pairs, kvPair()])}
          className="gap-1 text-xs text-primary hover:text-primary/80 px-0"
        >
          <Plus className="h-3 w-3" />
          Adicionar
        </Button>

        {onSave && onCancel && (
          <div className="flex items-center gap-1.5 ml-auto">
            <Button size="sm" variant="ghost" onClick={onCancel} className="h-6 text-xs">
              Cancelar
            </Button>
            <Button size="sm" onClick={onSave} className="h-6 text-xs">
              Salvar
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
