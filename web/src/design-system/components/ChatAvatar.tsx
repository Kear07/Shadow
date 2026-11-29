'use client'

import { cn } from '@/lib/utils'
import { User, Bot } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tooltip } from './Tooltip'
import { AvatarInfoPopover, type AgentInfo } from './AvatarInfoPopover'

type ChatAvatarVariant = 'user' | 'assistant'

interface ChatAvatarProps {
  /** Quem é o dono do avatar */
  variant: ChatAvatarVariant
  /** URL da imagem (agente com avatar customizado) */
  src?: string | null
  /** Nome do sender — exibido como tooltip */
  name?: string
  /** Slot pra imagem customizada (ex: AvatarLightbox com click-to-expand) */
  image?: ReactNode
  /** Agent info — quando presente, mostra hover card com detalhes do agente */
  agentInfo?: AgentInfo
  /** Classe extra */
  className?: string
}

/** Resolves the avatar inner content based on variant and sources. */
function AvatarContent({ isUser, src, name, image }: Readonly<{
  isUser: boolean; src?: string | null; name?: string; image?: ReactNode
}>) {
  if (isUser) {
    if (src) return <img src={src} alt={name ?? 'User'} referrerPolicy="no-referrer" className="h-full w-full object-cover" />;
    return <User className="h-3.5 w-3.5 text-primary/80" />;
  }
  if (image) return <>{image}</>;
  if (src) return <img src={src} alt={name ?? 'Agent'} referrerPolicy="no-referrer" className="h-full w-full object-cover" />;
  return <Bot className="h-3.5 w-3.5 text-muted-foreground" />;
}

/**
 * Chat sender avatar — DS component.
 *
 * Positioned beside the bubble, aligned to group bottom.
 * Shows agent info popover on hover (when agentInfo provided),
 * or simple tooltip with name.
 *
 * Visual:
 * - Circle h-8 w-8, no ring/border
 * - User: bg-primary/15 (or transparent when has photo)
 * - Assistant: bg-muted (or transparent when has image)
 */
export function ChatAvatar({
  variant,
  src,
  name,
  image,
  agentInfo,
  className,
}: Readonly<ChatAvatarProps>) {
  const isUser = variant === 'user'

  const hasImage = isUser ? !!src : !!(image || src)

  const circle = (
    <div
      className={cn(
        'h-8 w-8 rounded-full flex items-center justify-center shrink-0 overflow-hidden',
        !hasImage && (isUser ? 'bg-primary/15' : 'bg-muted'),
        className,
      )}
    >
      <AvatarContent isUser={isUser} src={src} name={name} image={image} />
    </div>
  )

  // Agent info popover takes priority over simple tooltip
  if (!isUser && agentInfo) {
    return (
      <AvatarInfoPopover agent={agentInfo}>
        {circle}
      </AvatarInfoPopover>
    )
  }

  if (name) {
    return (
      <Tooltip content={name} side={isUser ? 'left' : 'right'} delay={300}>
        {circle}
      </Tooltip>
    )
  }

  return circle
}
