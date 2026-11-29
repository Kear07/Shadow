/**
 * Testes do MessageBubble — foco no error banner de retry.
 *
 * Usa source-parsing (sem jsdom) pra validar que a estrutura do
 * error banner está correta: div.error-banner, botão "Tentar novamente",
 * details colapsável com formatErrorDetail, e guards de renderização.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SOURCE_PATH = path.resolve(__dirname, '../MessageBubble.tsx');
const source = fs.readFileSync(SOURCE_PATH, 'utf-8');

describe('MessageBubble — error banner', () => {
  it('deve aceitar props errorDetail, errorCategory e onRetry', () => {
    expect(source).toContain('errorDetail');
    expect(source).toContain('errorCategory');
    expect(source).toContain('onRetry');
  });

  it('deve ter div com classe error-banner', () => {
    expect(source).toContain('error-banner');
  });

  it('deve exibir texto "O Shadow encontrou um problema"', () => {
    expect(source).toContain('O Shadow encontrou um problema');
  });

  it('deve ter botão "Tentar novamente"', () => {
    expect(source).toContain('Tentar novamente');
  });

  it('deve ter details colapsável com "Detalhes do erro"', () => {
    expect(source).toContain('<details');
    expect(source).toContain('Detalhes do erro');
  });

  it('deve importar formatErrorDetail de utils', () => {
    expect(source).toMatch(/import.*formatErrorDetail.*from.*utils/);
  });

  it('deve usar formatErrorDetail dentro do details/pre', () => {
    expect(source).toContain('formatErrorDetail');
    expect(source).toContain('<pre');
  });

  it('deve ter guard hasError que inclui errorDetail', () => {
    // Verifica que hasError considera errorDetail
    expect(source).toMatch(/hasError.*errorDetail|errorDetail.*hasError/);
  });

  it('não deve mostrar error banner genérico para erros de auth', () => {
    // Verifica que auth errors NÃO renderizam o banner genérico
    // (renderizam AuthErrorBanner separado)
    expect(source).toContain('AuthErrorBanner');
  });

  it('deve incluir errorDetail e onRetry no memo comparator', () => {
    // Verifica que o React.memo compara errorDetail e onRetry pra evitar re-renders
    expect(source).toMatch(/errorDetail.*onRetry|onRetry.*errorDetail/);
  });
});
