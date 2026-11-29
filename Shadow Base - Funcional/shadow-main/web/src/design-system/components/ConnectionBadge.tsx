import { cn } from '@/lib/utils'
import { Wifi, WifiOff, Key, Loader2 } from 'lucide-react'
import { Badge } from './Badge'
import { StatusDot } from './StatusDot'

type ConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'connecting'
  | 'error'
  | 'auth_required'

interface ConnectionBadgeProps {
  status: ConnectionStatus
  /** Show icon (default true) */
  showIcon?: boolean
  /** Show dot instead of icon */
  dotOnly?: boolean
  /** Override the default status label */
  label?: string
  className?: string
}

const CONFIG: Record<
  ConnectionStatus,
  {
    label: string
    variant: 'success' | 'warning' | 'destructive' | 'outline'
    dotColor: 'success' | 'warning' | 'error' | 'idle'
    Icon: React.ElementType
  }
> = {
  connected: { label: 'Conectado', variant: 'success', dotColor: 'success', Icon: Wifi },
  disconnected: { label: 'Desconectado', variant: 'outline', dotColor: 'idle', Icon: WifiOff },
  connecting: { label: 'Conectando...', variant: 'warning', dotColor: 'warning', Icon: Loader2 },
  error: { label: 'Erro', variant: 'destructive', dotColor: 'error', Icon: WifiOff },
  auth_required: { label: 'Autenticação', variant: 'warning', dotColor: 'warning', Icon: Key },
}

/**
 * Badge de status de conexão — unifica 3 implementações (ConnectorsTab, MCPTab, ConnectorsTabContent).
 *
 * @example
 * <ConnectionBadge status="connected" />
 * <ConnectionBadge status="connecting" dotOnly />
 */
export function ConnectionBadge({
  status,
  showIcon = true,
  dotOnly = false,
  label: labelOverride,
  className,
}: Readonly<ConnectionBadgeProps>) {
  const cfg = CONFIG[status]
  const displayLabel = labelOverride ?? cfg.label

  if (dotOnly) {
    return (
      <StatusDot
        color={cfg.dotColor}
        pulse={status === 'connecting'}
        className={className}
      />
    )
  }

  return (
    <Badge variant={cfg.variant} className={cn('gap-1', className)}>
      {showIcon && (
        <cfg.Icon
          className={cn(
            'h-3 w-3',
            status === 'connecting' && 'ds-spin',
          )}
        />
      )}
      {displayLabel}
    </Badge>
  )
}
