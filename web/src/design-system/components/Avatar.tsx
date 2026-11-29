import { cn } from '@/lib/utils'

interface AvatarProps {
  /** Image URL. Falls back to initials when absent or broken. */
  src?: string | null
  /** Name used for initials fallback and alt text */
  name?: string
  /** Pixel size (default 32) */
  size?: number
  /** Optional className override */
  className?: string
}

function getInitials(name?: string): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? '?'
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Deterministic hue from name — always the same color for the same name */
function nameToHue(name?: string): number {
  if (!name) return 160
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = name.codePointAt(i)! + ((hash << 5) - hash)
  }
  return Math.abs(hash) % 360
}

export function Avatar({ src, name, size = 32, className }: Readonly<AvatarProps>) {
  const initials = getInitials(name)
  const hue = nameToHue(name)

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full',
        'bg-muted text-muted-foreground font-medium select-none overflow-hidden',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      title={name}
    >
      {src ? (
        <img
          src={src}
          alt={name ?? 'avatar'}
          className="h-full w-full object-cover"
          onError={(e) => {
            // Hide broken image, show initials fallback
            ;(e.target as HTMLImageElement).style.display = 'none'
          }}
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center text-white"
          style={{ backgroundColor: `hsl(${hue}, 55%, 45%)` }}
        >
          {initials}
        </span>
      )}
    </div>
  )
}
