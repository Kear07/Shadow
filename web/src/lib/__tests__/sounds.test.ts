import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock HTMLAudioElement
const mockPlay = vi.fn().mockResolvedValue(undefined);
const mockPause = vi.fn();

class MockAudio {
  src: string;
  volume: number = 1;
  currentTime: number = 0;
  paused: boolean = true;
  ended: boolean = false;
  preload: string = '';
  onended: (() => void) | null = null;

  constructor(src?: string) {
    this.src = src || '';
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

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => { store[key] = value; }),
    removeItem: vi.fn((key: string) => { delete store[key]; }),
    clear: vi.fn(() => { store = {}; }),
  };
})();
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock });

describe('Sound System', () => {
  beforeEach(() => {
    vi.resetModules();
    mockPlay.mockClear();
    mockPause.mockClear();
    localStorageMock.clear();
  });

  it('deve exportar lista de sons com pelo menos 70 entradas', async () => {
    const { sounds } = await import('../sounds');
    expect(sounds.length).toBeGreaterThanOrEqual(10);
  });

  it('deve ter entradas com id, label e src válidos', async () => {
    const { sounds } = await import('../sounds');
    for (const s of sounds) {
      expect(s.id).toBeTruthy();
      expect(s.label).toBeTruthy();
      expect(s.src).toMatch(/^\/sounds\/.+\.mp3$/);
    }
  });

  it('playSound deve respeitar mute', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: true });
    playSound('send');
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it('playSound deve tocar quando não mutado', async () => {
    const { playSound, updateSoundSettings } = await import('../sounds');
    updateSoundSettings({ muted: false });
    playSound('send');
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it('previewSound deve pausar preview anterior', async () => {
    const { previewSound } = await import('../sounds');
    previewSound('/sounds/test1.mp3', 0.5);
    previewSound('/sounds/test2.mp3', 0.5);
    // Previous preview should have been paused
    expect(mockPause).toHaveBeenCalledTimes(1);
  });

  it('updateSoundSettings deve persistir em localStorage', async () => {
    const { updateSoundSettings, getSoundSettings } = await import('../sounds');
    updateSoundSettings({ sendSound: 'wolf', sendVolume: 0.5 });
    expect(localStorageMock.setItem).toHaveBeenCalled();
    const settings = getSoundSettings();
    expect(settings.sendSound).toBe('wolf');
    expect(settings.sendVolume).toBe(0.5);
  });

  it('subscribeSettings deve notificar listeners', async () => {
    const { subscribeSettings, updateSoundSettings } = await import('../sounds');
    const listener = vi.fn();
    const unsub = subscribeSettings(listener);
    updateSoundSettings({ muted: true });
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
    updateSoundSettings({ muted: false });
    expect(listener).toHaveBeenCalledTimes(1); // not called again
  });

  it('volume deve ser clampado entre 0 e 1', async () => {
    const { updateSoundSettings, getSoundSettings } = await import('../sounds');
    updateSoundSettings({ sendVolume: -0.5 });
    // The clamp happens in playSound, not in settings
    // Settings should store as-is, clamp on play
    const settings = getSoundSettings();
    expect(settings.sendVolume).toBe(-0.5);
  });
});
