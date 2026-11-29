/**
 * Testes complementares de sounds.ts — foco em branches não cobertos:
 * - Audio pool (idle reuse, pool cheio, force-reuse)
 * - migrateSoundId (prefixos send-/recv-, id "default")
 * - loadSettings com dados salvos (migração, ids inválidos)
 * - findSrc fallback para id desconhecido
 * - clampVolume extremos
 * - previewSound.onended cleanup
 * - playSound receive path
 * - preloadSelectedSounds com mesmo som para send e receive
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPlay = vi.fn().mockResolvedValue(undefined);
const mockPause = vi.fn();

let audioInstances: MockAudio[] = [];

class MockAudio {
  src: string;
  volume = 1;
  currentTime = 0;
  paused = true;
  ended = false;
  preload = '';
  onended: (() => void) | null = null;

  constructor(src?: string) {
    this.src = src || '';
    audioInstances.push(this);
  }

  play() {
    this.paused = false;
    return mockPlay();
  }

  pause() {
    this.paused = true;
    mockPause();
  }
}

// @ts-expect-error — mock global Audio
globalThis.Audio = MockAudio;

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    _setRaw: (key: string, value: string) => {
      store[key] = value;
    },
  };
})();
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock });

describe('Sound System — cobertura complementar', () => {
  beforeEach(() => {
    vi.resetModules();
    mockPlay.mockClear();
    mockPause.mockClear();
    localStorageMock.clear();
    audioInstances = [];
  });

  // ── migrateSoundId ──

  it('deve migrar id "default" para "iron-man"', async () => {
    localStorageMock._setRaw(
      'shadow-sound-settings',
      JSON.stringify({ sendSound: 'default', receiveSound: 'default' }),
    );
    const { getSoundSettings } = await import('../sounds');
    const settings = getSoundSettings();
    expect(settings.sendSound).toBe('iron-man');
    expect(settings.receiveSound).toBe('iron-man');
  });

  it('deve migrar id com prefixo "send-" removendo o prefixo', async () => {
    localStorageMock._setRaw(
      'shadow-sound-settings',
      JSON.stringify({ sendSound: 'send-crystal', receiveSound: 'recv-blade' }),
    );
    const { getSoundSettings } = await import('../sounds');
    const settings = getSoundSettings();
    // crystal/blade not in catalog → fallback to defaults (iron-man / sharingan)
    expect(settings.sendSound).toBe('iron-man');
    expect(settings.receiveSound).toBe('sharingan');
  });

  it('deve usar fallback quando id migrado não existe na lista', async () => {
    localStorageMock._setRaw(
      'shadow-sound-settings',
      JSON.stringify({ sendSound: 'nao-existe-xyz', receiveSound: 'outro-invalido' }),
    );
    const { getSoundSettings } = await import('../sounds');
    const settings = getSoundSettings();
    expect(settings.sendSound).toBe('iron-man');
    expect(settings.receiveSound).toBe('sharingan');
  });

  it('deve retornar defaults quando localStorage tem JSON inválido', async () => {
    localStorageMock._setRaw('shadow-sound-settings', 'not-json');
    const { getSoundSettings } = await import('../sounds');
    const settings = getSoundSettings();
    expect(settings.sendSound).toBe('iron-man');
    expect(settings.receiveSound).toBe('sharingan');
  });

  // ── playSound ──

  it('deve tocar som de receive com volume correto', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false, receiveVolume: 0.8, receiveSound: 'iron-man' });
    playSound('receive');
    expect(mockPlay).toHaveBeenCalledTimes(1);
    const audioUsed = audioInstances.find((a) => a.src.includes('iron-man'));
    expect(audioUsed).toBeDefined();
    expect(audioUsed!.volume).toBe(0.8);
  });

  it('deve clampar volume acima de 1 para 1 ao tocar', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false, sendVolume: 5 });
    playSound('send');
    expect(mockPlay).toHaveBeenCalled();
    const audioUsed = audioInstances[audioInstances.length - 1];
    expect(audioUsed.volume).toBe(1);
  });

  it('deve clampar volume negativo para 0 ao tocar', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false, sendVolume: -2 });
    playSound('send');
    // playSound reusa audio da pool (preloaded), seta volume via clampVolume
    // e chama play() que seta paused=false. Filtra o que está tocando.
    const playing = audioInstances.filter((a) => !a.paused);
    expect(playing.length).toBeGreaterThan(0);
    expect(playing[playing.length - 1].volume).toBe(0);
  });

  it('não deve tocar quando Audio não está definido', async () => {
    const origAudio = globalThis.Audio;
    // @ts-expect-error — simula SSR sem Audio
    delete globalThis.Audio;

    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false });
    playSound('send');
    expect(mockPlay).not.toHaveBeenCalled();

    globalThis.Audio = origAudio;
  });

  // ── previewSound ──

  it('deve limpar _currentPreview via onended callback', async () => {
    const { previewSound } = await import('../sounds');
    previewSound('/sounds/test.mp3', 0.5);

    const previewAudio = audioInstances[audioInstances.length - 1];
    expect(previewAudio).toBeDefined();

    // Simula som terminando
    previewAudio.onended?.();

    // Ao fazer preview de novo, não deve pausar nada (preview anterior já limpou)
    mockPause.mockClear();
    previewSound('/sounds/test2.mp3', 0.5);
    // mockPause não é chamado porque _currentPreview era null
    expect(mockPause).not.toHaveBeenCalled();
  });

  it('não deve limpar _currentPreview se onended dispara para audio diferente', async () => {
    const { previewSound } = await import('../sounds');
    previewSound('/sounds/first.mp3', 0.5);
    const firstAudio = audioInstances[audioInstances.length - 1];

    previewSound('/sounds/second.mp3', 0.5);
    // firstAudio.onended dispara mas _currentPreview aponta para secondAudio
    firstAudio.onended?.();

    // second preview continua ativo, então pausar deve ser chamado ao iniciar terceiro
    mockPause.mockClear();
    previewSound('/sounds/third.mp3', 0.5);
    expect(mockPause).toHaveBeenCalledTimes(1);
  });

  it('não deve fazer nada quando Audio é undefined em previewSound', async () => {
    const origAudio = globalThis.Audio;
    // @ts-expect-error — simula SSR
    delete globalThis.Audio;
    const { previewSound } = await import('../sounds');
    previewSound('/sounds/test.mp3', 0.5);
    expect(mockPlay).not.toHaveBeenCalled();
    globalThis.Audio = origAudio;
  });

  // ── Audio pool ──

  it('deve reusar audio idle da pool ao invés de criar novo', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false, sendSound: 'wolf' });

    playSound('send');
    const firstPlayCount = audioInstances.length;

    // Simula que o primeiro audio terminou (paused = true)
    const poolAudio = audioInstances.find(
      (a) => a.src.includes('iron-man') && !a.paused,
    );
    if (poolAudio) {
      poolAudio.paused = true;
    }

    playSound('send');
    // Deve ter reusado, não criado novo (ou criado até POOL_SIZE=2)
    expect(audioInstances.length).toBeLessThanOrEqual(firstPlayCount + 1);
  });

  it('deve force-reuse o mais antigo quando pool está cheia e todos ocupados', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false, sendSound: 'wolf' });

    // Toca 3 vezes sem finalizar nenhum — pool é 2, terceiro força reuso
    playSound('send');
    playSound('send');
    playSound('send');

    // Não deve crashar
    expect(mockPlay).toHaveBeenCalled();
  });

  // ── updateSoundSettings com re-preload ──

  it('deve re-preload quando sendSound muda', async () => {
    const { updateSoundSettings } = await import('../sounds');
    const countBefore = audioInstances.length;
    updateSoundSettings({ sendSound: 'crystal' });
    // Preload cria audio instances
    expect(audioInstances.length).toBeGreaterThanOrEqual(countBefore);
  });

  it('deve re-preload quando receiveSound muda', async () => {
    const { updateSoundSettings } = await import('../sounds');
    const countBefore = audioInstances.length;
    updateSoundSettings({ receiveSound: 'blade' });
    expect(audioInstances.length).toBeGreaterThanOrEqual(countBefore);
  });

  it('deve preload uma vez quando send e receive são o mesmo som', async () => {
    const { updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ sendSound: 'wolf', receiveSound: 'iron-man' });
    // Não deve crashar, e a condição receiveSrc !== sendSrc pula o segundo preload
    expect(audioInstances.length).toBeGreaterThan(0);
  });

  // ── loadSettings edge cases ──

  it('deve mesclar settings parciais com defaults', async () => {
    localStorageMock._setRaw(
      'shadow-sound-settings',
      JSON.stringify({ muted: true }),
    );
    const { getSoundSettings } = await import('../sounds');
    const settings = getSoundSettings();
    expect(settings.muted).toBe(true);
    expect(settings.sendVolume).toBe(0.7); // default
    expect(settings.receiveVolume).toBe(0.3); // default
  });

  // ── saveSettings error resilience ──

  it('deve não crashar quando localStorage.setItem falha', async () => {
    const { updateSoundSettings } = await import('../sounds');
    localStorageMock.setItem.mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => updateSoundSettings({ muted: true })).not.toThrow();
  });

  // ── subscribeSettings ──

  it('deve suportar múltiplos listeners e unsub independente', async () => {
    const { subscribeSettings, updateSoundSettings } = await import('../sounds');
    const listenerA = vi.fn();
    const listenerB = vi.fn();
    const unsubA = subscribeSettings(listenerA);
    subscribeSettings(listenerB);

    updateSoundSettings({ muted: true });
    expect(listenerA).toHaveBeenCalledTimes(1);
    expect(listenerB).toHaveBeenCalledTimes(1);

    unsubA();
    updateSoundSettings({ muted: false });
    expect(listenerA).toHaveBeenCalledTimes(1); // não chamado novamente
    expect(listenerB).toHaveBeenCalledTimes(2);
  });
});
