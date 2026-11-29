"use client"

import { useRef, useState, type DragEvent, type ChangeEvent } from 'react'
import { cn } from '@/lib/utils'
import { Upload } from 'lucide-react'
import { Pressable } from './Pressable'

/* ── Types ──────────────────────────────────────────────────────── */

export interface FileDropZoneProps {
  /** Accepted file extensions, e.g. ".zip,.tar.gz". Default: "*" */
  accept?: string
  /** Called when the user selects or drops a valid file */
  onFile: (file: File) => void
  /** Currently selected file (controlled) */
  file?: File | null
  /** Slot rendered when a file is selected — replaces the default icon */
  filePreview?: (file: File) => React.ReactNode
  /** Placeholder text shown when no file selected */
  placeholder?: string
  /** Disabled state */
  disabled?: boolean
  className?: string
}

/* ── Helpers ─────────────────────────────────────────────────────── */

/** Resolve border color for the drop zone */
function dropZoneBorderColor(dragOver: boolean, hasFile: boolean): string {
  if (dragOver) return 'border-primary bg-primary/5'
  if (hasFile) return 'border-success/50 bg-success/5'
  return 'border-border hover:border-muted-foreground/30 hover:bg-muted/30'
}

/** Render file preview or default file info */
function FileDropZonePreview({ file, filePreview }: Readonly<{
  file: File; filePreview?: (file: File) => React.ReactNode;
}>) {
  if (filePreview) return <>{filePreview(file)}</>
  return (
    <div className="flex flex-col items-center gap-1">
      <Upload className="h-5 w-5 text-success" />
      <span className="text-xs text-foreground font-medium">{file.name}</span>
      <span className="text-xs text-muted-foreground">
        {(file.size / 1024).toFixed(1)} KB
      </span>
    </div>
  )
}

/* ── Component ───────────────────────────────────────────────────  */

/**
 * Drag-and-drop / click-to-browse file zone.
 *
 * Design tokens:
 * - Idle: `border-border`
 * - Drag-over: `border-primary bg-primary/5`
 * - File selected: `border-success/50 bg-success/5`
 * - Transition: `duration-fast`
 *
 * @example
 * <FileDropZone
 *   accept=".zip"
 *   file={selectedFile}
 *   onFile={setSelectedFile}
 *   placeholder="Arraste ou clique para selecionar um .zip"
 *   filePreview={(f) => <span>{f.name}</span>}
 * />
 */
export function FileDropZone({
  accept = '*',
  onFile,
  file,
  filePreview,
  placeholder = 'Arraste ou clique para selecionar',
  disabled = false,
  className,
}: Readonly<FileDropZoneProps>) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    if (!disabled) setDragOver(true)
  }

  const handleDragLeave = () => setDragOver(false)

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    setDragOver(false)
    if (disabled) return
    const dropped = e.dataTransfer.files[0]
    if (dropped) onFile(dropped)
  }

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0]
    if (picked) onFile(picked)
  }

  return (
    <Pressable
      aria-label={placeholder}
      disabled={disabled}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => !disabled && fileInputRef.current?.click()}
      className={cn(
        'border-2 border-dashed rounded-lg p-6 text-center',
        'transition-colors duration-fast',
        dropZoneBorderColor(dragOver, !!file),
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={handleChange}
        className="hidden"
        disabled={disabled}
      />

      {file ? (
        <FileDropZonePreview file={file} filePreview={filePreview} />
      ) : (
        <div className="flex flex-col items-center gap-1">
          <Upload className="h-5 w-5 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">{placeholder}</span>
        </div>
      )}
    </Pressable>
  )
}
