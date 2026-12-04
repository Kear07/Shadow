import { cn } from '@/lib/utils';

interface BadgeProps {
  variant?: 'default' | 'muted' | 'accent' | 'success' | 'warning' | 'destructive' | 'info' | 'outline';
  children: React.ReactNode;
  className?: string;
  /** Native HTML title for hover tooltip */
  title?: string;
}

const variantStyles: Record<string, string> = {
  default:     'bg-primary/10 text-primary border-primary/20',
  muted:       'bg-muted text-muted-foreground border-transparent',
  accent:      'bg-primary/15 text-primary border-primary/20',
  success:     'bg-success/10 text-success border-success/20',
  warning:     'bg-warning/10 text-warning border-warning/20',
  destructive: 'bg-destructive/10 text-destructive border-destructive/20',
  info:        'bg-info/10 text-info border-info/20',
  outline:     'bg-transparent text-foreground border-border',
};

export function Badge({ variant = 'default', children, className, title }: Readonly<BadgeProps>) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        variantStyles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}
