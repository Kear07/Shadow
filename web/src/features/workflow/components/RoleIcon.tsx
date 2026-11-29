import {
  ClipboardList, Palette, Code, FlaskConical, Search,
  ShieldCheck, Settings, type LucideIcon,
} from 'lucide-react';
import { STEP_ROLES, type StepRole } from '../types';

const ICON_MAP: Record<string, LucideIcon> = {
  'clipboard-list': ClipboardList,
  'palette': Palette,
  'code': Code,
  'flask-conical': FlaskConical,
  'search': Search,
  'shield-check': ShieldCheck,
  'settings': Settings,
};

export function RoleIcon({ role, className = 'h-4 w-4' }: { role: StepRole | string; className?: string }) {
  const info = STEP_ROLES[role as StepRole];
  const Icon = info ? ICON_MAP[info.icon] : Settings;
  if (!Icon) return <Settings className={className} />;
  return <Icon className={`${className} ${info?.color ?? ''}`} />;
}

/** Returns "label" string for dropdowns (no emoji). */
export function roleLabel(role: StepRole | string): string {
  const info = STEP_ROLES[role as StepRole];
  return info?.label ?? role;
}
