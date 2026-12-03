import { NextResponse } from 'next/server';

/**
 * Entrega ao navegador o bootstrap que o launcher gerou.
 *
 * O valor so existe no processo do Next (variavel de ambiente), nunca no
 * bundle. A rota e same-origin e no-store: cada aba pega o seu e troca por um
 * token curto em POST /auth/token do ghost-server.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const bootstrap = process.env.GHOST_AUTH_TOKEN ?? '';
  if (!bootstrap) {
    return NextResponse.json(
      { error: 'GHOST_AUTH_TOKEN is not set' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return NextResponse.json(
    { bootstrap },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
