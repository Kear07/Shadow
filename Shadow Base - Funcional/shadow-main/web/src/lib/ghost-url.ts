/**
 * Fonte central da URL base do ghost-server.
 *
 * Prefira importar deste módulo em vez de declarar GHOST_URL localmente.
 * Migração gradual em andamento — alguns arquivos ainda declaram localmente.
 */
export const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';
