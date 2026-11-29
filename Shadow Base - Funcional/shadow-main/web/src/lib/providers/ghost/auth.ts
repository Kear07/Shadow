/**
 * Wolf AuthBridge — autenticação via GitHub Copilot.
 *
 * Status vem diretamente da REST API do ghost-server (GET /provider/auth).
 * Não depende mais do Electron IPC.
 */

import type { AuthBridge, AuthStatus, AuthSetupStep } from '@shadow/shared';

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';
const PROVIDER_ID = 'github-copilot';

const SETUP_STEPS: AuthSetupStep[] = [
  {
    id: 'welcome',
    title: 'Bem-vindo ao Shadow',
    description:
      'Seu assistente de desenvolvimento pessoal. Vamos configurar tudo para você começar.',
  },
  {
    id: 'github-login',
    title: 'Conectar ao GitHub Copilot',
    description:
      'O Shadow usa o GitHub Copilot como motor de IA. Faça login com sua conta GitHub para continuar.',
  },
  {
    id: 'ready',
    title: 'Tudo pronto!',
    description:
      'O Shadow está configurado e pronto para uso. Comece com uma mensagem abaixo.',
  },
];

export class WolfAuthBridge implements AuthBridge {
  async checkStatus(): Promise<AuthStatus> {
    try {
      const res = await fetch(`${GHOST_URL}/provider/auth`);
      if (!res.ok) {
        return { authenticated: false, message: `Ghost server retornou HTTP ${res.status}` };
      }
      const data = await res.json();
      const copilot = data[PROVIDER_ID];
      const anthropic = data['anthropic'];
      const copilotAuth = copilot?.authenticated === true;
      const anthropicAuth = anthropic?.authenticated === true;
      const authenticated = copilotAuth || anthropicAuth;
      let provider: string | undefined;
      let message: string;
      if (copilotAuth) {
        provider = 'github';
        message = 'Autenticado via GitHub Copilot';
      } else if (anthropicAuth) {
        provider = 'anthropic';
        message = 'Autenticado via Anthropic API';
      } else {
        provider = undefined;
        message = 'Não autenticado';
      }
      return {
        authenticated,
        message,
        authProvider: provider,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { authenticated: false, message: msg };
    }
  }

  async login(): Promise<void> {
    // Login agora é feito pelo SetupWizard via OAuth Device Flow.
    // Este método existe apenas para satisfazer a interface AuthBridge.
    // Em uso real, o SetupWizard chama os endpoints diretamente.
    try {
      await fetch(`${GHOST_URL}/provider/${PROVIDER_ID}/oauth/authorize`, {
        method: 'POST',
      });
    } catch {
      // silencioso — o fluxo real é controlado pelo SetupWizard
    }
  }

  getSetupSteps(): AuthSetupStep[] {
    return SETUP_STEPS;
  }
}
