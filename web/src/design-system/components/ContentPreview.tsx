import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from './Button'

/* ── Types ──────────────────────────────────────────────────────── */

export interface ContentPreviewProps {
  /** Raw text content to display (markdown, plain text, etc.) */
  content: string
  /** Number of characters before truncating. Default: 400 */
  maxLength?: number
  /** Title shown above the content block */
  title?: string
  /** Additional className for the root element */
  className?: string
}

/* ── Component ───────────────────────────────────────────────────  */

/**
 * Collapsible text preview with "ver mais" / "ver menos" toggle.
 *
 * Designed for skill content, plugin changelogs, and any card with
 * potentially long text bodies.
 *
 * - Truncates at `maxLength` chars with "… ver mais" link
 * - Fully accessible: Button instead of span for the toggle
 * - Uses `<pre>` with `font-sans` to preserve newlines without monospace
 *
 * @example
 * <ContentPreview content={skill.content} title="Conteúdo" maxLength={300} />
 */
export function ContentPreview({
  content,
  maxLength = 400,
  title,
  className,
}: Readonly<ContentPreviewProps>) {
  const [showFull, setShowFull] = useState(false)
  const isLong = content.length > maxLength
  const displayed = isLong && !showFull ? content.slice(0, maxLength) : content

  return (
    <div className={cn('space-y-1', className)}>
      {title && (
        <p className="text-xs font-medium text-muted-foreground">{title}</p>
      )}
      <pre
        className={cn(
          'text-xs text-muted-foreground whitespace-pre-wrap font-sans leading-relaxed',
          !showFull && 'max-h-[300px] overflow-y-auto',
        )}
      >
        {displayed}
        {isLong && !showFull && (
          <Button
            variant="ghost"
            size="sm"
            className="text-primary px-0 h-auto text-xs"
            onClick={() => setShowFull(true)}
          >
            {'\n'}… ver mais
          </Button>
        )}
      </pre>
      {isLong && showFull && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground px-0 h-auto text-xs"
          onClick={() => setShowFull(false)}
        >
          ver menos
        </Button>
      )}
    </div>
  )
}
