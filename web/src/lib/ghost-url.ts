/**
 * Fonte central da URL base do ghost-server.
 *
 * Prefira importar deste módulo em vez de declarar GHOST_URL localmente.
 *
 * O web roda em 3001 e o ghost-server em 4080. Quando NEXT_PUBLIC_GHOST_URL
 * vem vazio, apontando para a porta do próprio web ou para uma URL relativa
 * sem rewrite, o browser chama as rotas do ghost-server na origem do Next e
 * recebe 404 em série. A normalização fica aqui, num lugar só.
 */

const DEFAULT_GHOST_URL = 'http://127.0.0.1:4080';

/** Porta em que o próprio web roda. Nunca é a URL do ghost-server. */
const WEB_PORT = '3001';

function resolveGhostUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_GHOST_URL || '').trim();

  if (!raw) return DEFAULT_GHOST_URL;

  // URL relativa: o browser chama a origem do Next e o rewrite /ghost/*
  // do next.config.ts encaminha para o ghost-server.
  if (raw.startsWith('/')) return raw.replace(/\/+$/, '');

  // Apontar para a porta do web é sempre engano: as rotas do ghost-server
  // não existem lá e todo fetch vira 404.
  if (raw.includes(`:${WEB_PORT}`)) {
    console.warn(
      `[ghost-url] NEXT_PUBLIC_GHOST_URL aponta para a porta do web (${raw}); usando ${DEFAULT_GHOST_URL}.`,
    );
    return DEFAULT_GHOST_URL;
  }

  return raw.replace(/\/+$/, '');
}

export const GHOST_URL = resolveGhostUrl();
