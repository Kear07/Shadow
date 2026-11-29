"use client";

import { cn } from '@/lib/utils';

/**
 * DropdownBackdrop — invisible full-screen hit target that closes a dropdown on click.
 *
 * Default z-index: `z-40` (overlay). Pass `className` to override when needed
 * (e.g. `className="z-[9998]"` for elements above modals).
 *
 * Use this for popovers/selectors that should block interaction with the rest of the page.
 * For non-blocking dismiss, use `useClickOutside` instead.
 */
export function DropdownBackdrop({
  onClose,
  className,
}: Readonly<{
  onClose: () => void;
  className?: string;
}>) {
  return (
    <div
      className={cn("fixed inset-0 z-40 bg-transparent", className)}
      onClick={onClose}
      aria-hidden="true"
    />
  );
}
