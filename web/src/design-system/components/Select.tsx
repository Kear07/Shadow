import { cn } from '@/lib/utils'
import {
  forwardRef,
  useState,
  useMemo,
  useImperativeHandle,
  useRef,
  Children,
  isValidElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import { ChevronDown, Check } from 'lucide-react'
import { Popover, PopoverTrigger, PopoverContent } from './Popover'

interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  /** Visual size */
  selectSize?: 'sm' | 'md'
}

interface ParsedOption {
  value: string
  label: string
  group?: string
  disabled?: boolean
}

/** Walks children (option / optgroup) and flattens into a structured list. */
function parseChildren(children: ReactNode): ParsedOption[] {
  const out: ParsedOption[] = []
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    const c = child as React.ReactElement<{
      value?: string | number
      label?: string
      disabled?: boolean
      children?: ReactNode
    }>
    if (c.type === 'optgroup') {
      const groupLabel = c.props.label ?? ''
      Children.forEach(c.props.children, (sub) => {
        if (!isValidElement(sub)) return
        const s = sub as React.ReactElement<{
          value?: string | number
          disabled?: boolean
          children?: ReactNode
        }>
        if (s.type === 'option') {
          out.push({
            value: String(s.props.value ?? ''),
            label: typeof s.props.children === 'string' ? s.props.children : String(s.props.value ?? ''),
            group: groupLabel,
            disabled: s.props.disabled,
          })
        }
      })
    } else if (c.type === 'option') {
      out.push({
        value: String(c.props.value ?? ''),
        label: typeof c.props.children === 'string' ? c.props.children : String(c.props.value ?? ''),
        disabled: c.props.disabled,
      })
    }
  })
  return out
}

/**
 * Custom Select — usa Popover ao invés do `<select>` nativo, garantindo
 * que o painel de opções respeite o tema do app (sem o estilo cinza do SO).
 *
 * Mantém API compatível com `<select>`: aceita `<option>` e `<optgroup>`
 * como children, dispara `onChange` com um sintético `{ target: { value } }`.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, selectSize = 'md', children, value, defaultValue, onChange, disabled, name, id, ...props }, ref) => {
    const options = useMemo(() => parseChildren(children), [children])
    const [open, setOpen] = useState(false)
    const [internal, setInternal] = useState<string>(
      String(defaultValue ?? options[0]?.value ?? ''),
    )
    const isControlled = value !== undefined
    const current = isControlled ? String(value) : internal

    const hiddenRef = useRef<HTMLSelectElement>(null)
    useImperativeHandle(ref, () => hiddenRef.current as HTMLSelectElement)

    const selectedLabel = options.find((o) => o.value === current)?.label ?? ''

    // Group options for rendering
    const groups = useMemo(() => {
      const map = new Map<string, ParsedOption[]>()
      for (const opt of options) {
        const key = opt.group ?? ''
        if (!map.has(key)) map.set(key, [])
        map.get(key)!.push(opt)
      }
      return Array.from(map.entries())
    }, [options])

    function handleSelect(opt: ParsedOption) {
      if (opt.disabled) return
      if (!isControlled) setInternal(opt.value)
      // Dispatch native change on the hidden select for compatibility
      if (hiddenRef.current) {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLSelectElement.prototype,
          'value',
        )?.set
        setter?.call(hiddenRef.current, opt.value)
        hiddenRef.current.dispatchEvent(new Event('change', { bubbles: true }))
      }
      onChange?.({
        target: { value: opt.value, name: name ?? '' },
        currentTarget: { value: opt.value, name: name ?? '' },
      } as React.ChangeEvent<HTMLSelectElement>)
      setOpen(false)
    }

    return (
      <div className={cn('relative inline-flex w-auto', className)}>
        {/* Hidden native select — preserves form integration & ref behavior */}
        <select
          ref={hiddenRef}
          name={name}
          id={id}
          value={current}
          onChange={() => { /* controlled via custom UI */ }}
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          {...props}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <Popover open={open} onOpenChange={setOpen} placement="bottom-start" offset={4}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-haspopup="listbox"
              aria-expanded={open}
              className={cn(
                'appearance-none w-full rounded-md bg-muted/40 border border-border/50 text-foreground text-left',
                'pr-8 cursor-pointer',
                'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/50',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                'transition-colors duration-fast',
                'flex items-center',
                selectSize === 'sm' ? 'px-2 py-1 text-xs h-7' : 'px-2.5 py-1.5 text-sm h-8',
              )}
            >
              <span className="truncate flex-1">{selectedLabel}</span>
            </button>
          </PopoverTrigger>
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/60" />

          <PopoverContent>
            <div className="min-w-[var(--popover-trigger-width,12rem)] max-h-72 overflow-auto py-1">
              {groups.map(([groupName, opts], gi) => (
                <div key={groupName || `g-${gi}`}>
                  {groupName && (
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                      {groupName}
                    </div>
                  )}
                  {opts.map((opt) => {
                    const isSelected = opt.value === current
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onClick={() => handleSelect(opt)}
                        className={cn(
                          'w-full flex items-center gap-2 text-left rounded-md',
                          'transition-colors duration-fast',
                          'disabled:pointer-events-none disabled:opacity-40',
                          selectSize === 'sm' ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-sm',
                          isSelected
                            ? 'bg-primary/15 text-foreground'
                            : 'text-foreground hover:bg-muted/60',
                        )}
                      >
                        <span className="flex-1 truncate">{opt.label}</span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                        )}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    )
  },
)

Select.displayName = 'Select'
