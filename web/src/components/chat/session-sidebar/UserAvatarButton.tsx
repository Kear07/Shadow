/**
 * UserAvatarButton — Avatar do usuário no icon strip (L1) da sidebar.
 *
 * Mostra iniciais num círculo colorido (ou foto SSO).
 * Ao clicar, abre popover com info do user, badge SSO e ações.
 *
 * Usa DS Popover (portal + click outside + escape + positioning).
 */

'use client'

import { useCallback } from 'react'
import { cn } from '@/lib/utils'
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  Button,
  DataRow,
  Divider,
} from '@/design-system'
import { useUserProfile, getInitials } from '@/hooks/useUserProfile'
import { emitLogout } from '@/lib/settings-events'
import { useSSOStore } from '@/features/sso/store/ssoStore'
import { getElectronAPI } from '@/store/settingsStore'

export function UserAvatarButton() {
  const profile = useUserProfile()

  // SSO state
  const ssoEnabled = useSSOStore((s) => s.enabled)
  const ssoStatus = useSSOStore((s) => s.status)
  const ssoUser = useSSOStore((s) => s.user)
  const ssoLogout = useSSOStore((s) => s.logout)

  const isConnected = ssoStatus === 'connected'

  const handleQuit = useCallback(async () => {
    try {
      if (ssoEnabled && isConnected) {
        ssoLogout()
        const api = getElectronAPI()
        await api?.ssoClearToken?.()
      }
    } catch (err) {
      console.warn('[SSO] erro ao desconectar durante logout:', err)
    }
    emitLogout()
  }, [ssoEnabled, isConnected, ssoLogout])

  if (!profile) return null

  const initials = getInitials(profile.name)

  return (
    <Popover placement="bottom-start" offset={8}>
      {({ open, setOpen }) => (
        <div className="relative">
          <PopoverTrigger asChild>
            <button // ds-guardrail-ignore
              type="button"
              aria-label={`Perfil: ${profile.name}`}
              className={cn(
                'flex items-center justify-center w-8 h-8 rounded-full',
                'text-xs font-semibold select-none cursor-pointer',
                !ssoUser?.picture && 'bg-muted text-primary',
                'transition-all duration-fast',
                'ring-2 ring-transparent hover:ring-primary/40',
                'hover:scale-105 active:scale-95',
                'overflow-hidden',
                open && 'ring-primary/40',
              )}
            >
              {ssoUser?.picture ? (
                <img
                  src={ssoUser.picture}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                initials
              )}
            </button>
          </PopoverTrigger>

          {/* SSO badge indicator */}
          {ssoEnabled && (
            <div
              className={cn(
                'absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full',
                'border-2 border-background pointer-events-none',
                isConnected ? 'bg-success' : 'bg-muted-foreground/40',
              )}
              title={isConnected ? 'SSO conectado' : 'SSO desconectado'}
            />
          )}

          <PopoverContent width="sm" className="min-w-[200px]">
            {/* Nome + email */}
            <div className="px-3 py-2">
              <p className="text-sm font-semibold text-foreground leading-tight">
                {profile.name}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {profile.email}
              </p>

              {/* SSO badge */}
              {ssoEnabled && (
                <div className="mt-2 flex items-center gap-1.5">
                  <div
                    className={cn(
                      'w-1.5 h-1.5 rounded-full shrink-0',
                      isConnected ? 'bg-success' : 'bg-muted-foreground/40',
                    )}
                  />
                  <span className="text-xs text-muted-foreground">
                    {isConnected
                      ? `SSO: ${ssoUser?.email ?? 'conectado'}`
                      : 'SSO: desconectado'}
                  </span>
                </div>
              )}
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

            {/* Sair — só quando SSO está ativo */}
            {ssoEnabled && (
              <>
                <Divider />
                <div className="p-1">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setOpen(false)
                      void handleQuit()
                    }}
                    className={cn(
                      'w-full justify-start px-2 py-1.5 text-xs font-medium',
                      'text-destructive hover:bg-destructive/10',
                    )}
                  >
                    Sair
                  </Button>
                </div>
              </>
            )}
          </PopoverContent>
        </div>
      )}
    </Popover>
  )
}
