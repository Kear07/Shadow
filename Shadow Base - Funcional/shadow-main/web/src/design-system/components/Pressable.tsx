import { cn } from '@/lib/utils';
import { forwardRef, type HTMLAttributes, useCallback } from 'react';

interface PressableProps extends HTMLAttributes<HTMLDivElement> {
  /** Disabled state — applies aria-disabled and blocks interactions */
  disabled?: boolean;
}

/**
 * Pressable — unstyled interactive container.
 *
 * Renders a `<div role="button">` with keyboard accessibility (Enter/Space)
 * and focus management without imposing visual constraints.
 *
 * Unlike a native `<button>`, this allows nesting other interactive elements
 * (buttons, links) without violating HTML spec (`<button>` cannot contain `<button>`).
 */
export const Pressable = forwardRef<HTMLDivElement, PressableProps>(
  ({ className, onClick, onKeyDown, tabIndex = 0, role = 'button', disabled, ...props }, ref) => {
    const handleClick = useCallback(
      (e: React.MouseEvent<HTMLDivElement>) => {
        if (disabled) return;
        onClick?.(e);
      },
      [disabled, onClick],
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (!disabled && onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick(e as unknown as React.MouseEvent<HTMLDivElement>);
        }
        onKeyDown?.(e);
      },
      [disabled, onClick, onKeyDown],
    );

    return (
      <div
        ref={ref}
        role={role}
        tabIndex={disabled ? -1 : tabIndex}
        aria-disabled={disabled || undefined}
        className={cn(
          'appearance-none bg-transparent border-0 p-0 m-0 text-left text-inherit font-inherit',
          'cursor-pointer w-full outline-none',
          'focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1',
          disabled && 'pointer-events-none opacity-50',
          className,
        )}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        {...props}
      />
    );
  },
);

Pressable.displayName = 'Pressable';
