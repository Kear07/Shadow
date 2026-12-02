/**
 * UserAvatarButton — Avatar do usuário no icon strip (L1) da sidebar.
 *
 * Mostra iniciais num círculo colorido.
 * Ao clicar, abre popover com info do user e da máquina.
 *
 * Usa DS Popover (portal + click outside + escape + positioning).
 */

'use client'

import { cn } from '@/lib/utils'
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  DataRow,
  Divider,
} from '@/design-system'
import { useUserProfile, getInitials } from '@/hooks/useUserProfile'

export function UserAvatarButton() {
  const profile = useUserProfile()

  if (!profile) return null

  const initials = getInitials(profile.name)

  return (
    <Popover placement="bottom-start" offset={8}>
      {({ open }) => (
        <div className="relative">
          <PopoverTrigger asChild>
            <button // ds-guardrail-ignore
              type="button"
              aria-label={`Perfil: ${profile.name}`}
              className={cn(
                'flex items-center justify-center w-8 h-8 rounded-full',
                'text-xs font-semibold select-none cursor-pointer',
                'bg-muted text-primary',
                'transition-all duration-fast',
                'ring-2 ring-transparent hover:ring-primary/40',
                'hover:scale-105 active:scale-95',
                'overflow-hidden',
                open && 'ring-primary/40',
              )}
            >
              {initials}
            </button>
          </PopoverTrigger>

          <PopoverContent width="sm" className="min-w-[200px]">
            {/* Nome + email */}
            <div className="px-3 py-2">
              <p className="text-sm font-semibold text-foreground leading-tight">
                {profile.name}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {profile.email}
              </p>
            </div>

            <Divider />

            {/* Info da máquina */}
            <div className="px-3 py-2 space-y-1">
              {profile.machine && (
                <DataRow label="Máquina" value={profile.machine} mono />
              )}
              <DataRow label="OS" value={`${profile.os}/${profile.arch}`} mono />
              <DataRow label="Shell" value={profile.shell} mono />
            </div>
          </PopoverContent>
        </div>
      )}
    </Popover>
  )
}
