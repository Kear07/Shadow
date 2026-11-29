"use client"

import { useEffect, useState, useCallback } from "react"
import { CloudOff, LogIn } from "lucide-react"
import { Button } from "@/design-system"
import { useBackupStore } from "@/store/backupStore"
import { useSSOStore } from "@/features/sso/store/ssoStore"
import { useFlagsStore } from "@/store/flagsStore"
import { FLAGS } from "@/lib/flags/keys.generated"

// ─── DriveAuthBanner ────────────────────────────────────────────────
// Shown when the backup flag is ON, SSO is connected, but the OAuth
// token is missing the drive.appdata scope (users who logged in before
// the scope was added). Offers a one-click re-login to gain the scope.

const DISMISS_KEY = "drive-auth-banner-dismissed"

export function DriveAuthBanner() {
  const backupEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.BACKUP.key))
  const ssoStatus = useSSOStore((s) => s.status)
  const hasDriveScope = useBackupStore((s) => s.hasDriveScope)
  const checkDriveScope = useBackupStore((s) => s.checkDriveScope)
  const logout = useSSOStore((s) => s.logout)
  const startLogin = useSSOStore((s) => s.startLogin)

  const [dismissed, setDismissed] = useState(() =>
    sessionStorage.getItem(DISMISS_KEY) === "1",
  )
  const [reconnecting, setReconnecting] = useState(false)

  // Check scope when conditions are met
  useEffect(() => {
    if (backupEnabled && ssoStatus === "connected" && hasDriveScope === null) {
      void checkDriveScope()
    }
  }, [backupEnabled, ssoStatus, hasDriveScope, checkDriveScope])

  // Re-check scope after re-login (SSO status went connected again)
  useEffect(() => {
    if (reconnecting && ssoStatus === "connected") {
      setReconnecting(false)
      void checkDriveScope()
    }
  }, [ssoStatus, reconnecting, checkDriveScope])

  const handleReconnect = useCallback(() => {
    setReconnecting(true)
    try {
      logout()
      startLogin()
    } catch {
      setReconnecting(false)
    }
  }, [logout, startLogin])

  const handleDismiss = useCallback(() => {
    setDismissed(true)
    sessionStorage.setItem(DISMISS_KEY, "1")
  }, [])

  // Render conditions: flag on + SSO connected + scope explicitly false + not dismissed
  if (
    !backupEnabled ||
    ssoStatus !== "connected" ||
    hasDriveScope !== false ||
    dismissed
  ) {
    return null
  }

  return (
    <div className="shrink-0 mx-3 mt-1.5 rounded-xl bg-gradient-to-r from-warning/12 to-warning/6 border border-warning/20 p-2.5 animate-in fade-in-0 slide-in-from-top-1 duration-300">
      <div className="flex items-center gap-3">
        {/* Icon */}
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning/15">
          <CloudOff className="h-4 w-4 text-warning" />
        </div>

        {/* Text */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">
            Backup no Google Drive disponível
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Reconecte sua conta Google para autorizar o acesso ao Drive.
          </p>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="text-xs font-medium text-muted-foreground"
            onClick={handleDismiss}
          >
            Depois
          </Button>
          <Button
            size="sm"
            className="text-xs font-semibold bg-warning hover:bg-warning/90 text-primary-foreground px-3 py-1.5 rounded-lg shadow-sm gap-1.5"
            onClick={handleReconnect}
            disabled={reconnecting}
          >
            <LogIn className="h-3.5 w-3.5" />
            Reconectar Google
          </Button>
        </div>
      </div>
    </div>
  )
}
