import { cn } from '@/lib/utils'

interface StatusDotProps {
  /** Cor semântica */
  color?: 'success' | 'warning' | 'error' | 'info' | 'idle' | 'primary'
  /** Tamanho — default sm (1.5 = 6px) */
  size?: 'xs' | 'sm' | 'md' | 'lg'
  /** Pulsar (ex: sessão ativa, conectando) */
  pulse?: boolean
  /** className customizado — sobrescreve color quando necessário */
  className?: string
}

const colorStyles = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-destructive',
  info: 'bg-info',
  idle: 'bg-muted-foreground/30',
  primary: 'bg-primary',
} as const

const sizeStyles = {
  xs: 'h-1 w-1',
  sm: 'h-1.5 w-1.5',
  md: 'h-2 w-2',
  lg: 'h-3 w-3',
} as const

/**
 * Dot de status — conexão, online/offline, unread, atividade.
 *
 * @example
 * <StatusDot color="success" />                 // conectado
 * <StatusDot color="warning" pulse />            // conectando
 * <StatusDot color="error" />                    // erro
 * <StatusDot className="bg-blue-400" />          // cor custom
 */
export function StatusDot({
  color = 'idle',
  size = 'sm',
  pulse = false,
  className,
}: Readonly<StatusDotProps>) {
  return (
    <span
      className={cn(
        'inline-block shrink-0 rounded-full',
        sizeStyles[size],
        colorStyles[color],
        pulse && 'animate-pulse',
        className,
      )}
      aria-hidden="true"
    />
  )
}
