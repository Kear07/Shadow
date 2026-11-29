/**
 * useUserProfile — Carrega o perfil do usuário do ghost-server (GET /setup/status).
 *
 * Faz fetch uma única vez no mount e cacheia no state.
 * Retorna nome, email, username, máquina, OS/arch, shell.
 */

import { useState, useEffect } from 'react';
import { GHOST_URL } from '@/lib/ghost-url';

export interface UserProfile {
  name: string;
  email: string;
  username: string;
  os: string;
  arch: string;
  shell: string;
  machine: string;
  role?: string;
}

/** Cache do módulo — evita re-fetch entre re-mounts */
let cachedProfile: UserProfile | null = null;
let fetchPromise: Promise<UserProfile | null> | null = null;

async function fetchProfile(): Promise<UserProfile | null> {
  try {
    const res = await fetch(`${GHOST_URL}/setup/status`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.profile) {
      cachedProfile = data.profile as UserProfile;
      return cachedProfile;
    }
    return null;
  } catch {
    return null;
  }
}

export function useUserProfile(): UserProfile | null {
  const [profile, setProfile] = useState<UserProfile | null>(cachedProfile);

  useEffect(() => {
    if (cachedProfile) {
      setProfile(cachedProfile);
      return;
    }

    // Flag de cancelamento — evita setState em componente desmontado
    let cancelled = false;

    // Deduplica requests paralelos
    if (!fetchPromise) {
      fetchPromise = fetchProfile().finally(() => { fetchPromise = null; });
    }

    void fetchPromise.then((p) => {
      if (p && !cancelled) setProfile(p);
    });

    return () => { cancelled = true; };
  }, []);

  return profile;
}

/**
 * Extrai iniciais do nome (máx 2 caracteres).
 * "Luiz Schmidt" → "LS", "Luiz" → "LU", "" → "?"
 */
export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
