import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface FormFieldProps {
  /** Label text */
  label: string
  /** Description below label */
  description?: string
  /** Error message */
  error?: string
  /** Required marker */
  required?: boolean
  /** className on outer wrapper */
  className?: string
  /** Form control (Input, Textarea, Select, or custom) */
  children: ReactNode
}

/**
 * Label + form control + description/error wrapper.
 *
 * @example
 * <FormField label="Nome" required>
 *   <Input value={name} onChange={...} />
 * </FormField>
 *
 * <FormField label="URL" error={urlError} description="Endereço do servidor MCP">
 *   <Input value={url} onChange={...} />
 * </FormField>
 */
export function FormField({
  label,
  description,
  error,
  required,
  className,
  children,
}: Readonly<FormFieldProps>) {
  return (
    <div className={cn('space-y-1', className)}>
      <label className="text-xs font-medium text-muted-foreground block">
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </label>
      {children}
      {error && (
        <p className="text-xs text-destructive">{error}</p>
      )}
      {!error && description && (
        <p className="text-xs text-muted-foreground/70">{description}</p>
      )}
    </div>
  )
}
