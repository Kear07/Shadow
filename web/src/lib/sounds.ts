// ── Sound System ─────────────────────────────────────────────────────────────
// Unified sound library — any sound can be assigned as send, receive, or both.
// Sounds are served from /sounds/ (Next.js public directory).
//
// Optimizations:
// - Audio pool: reuses up to POOL_SIZE HTMLAudioElement per src (avoids GC churn)
// - Preloading: warms pool for active send/receive sounds on settings load
// - Preview singleton: stops previous preview before starting a new one
// - Cleanup: .onended releases non-pooled elements

// ── Types ────────────────────────────────────────────────────────────────────

export interface SoundEntry {
  id: string;
  label: string;
  /** Path relative to public/, e.g. "/sounds/iron-man.mp3" */
  src: string;
}

export interface SoundSettings {
  sendSound: string;     // id of sound used for send
  receiveSound: string;  // id of sound used for receive
  sendVolume: number;    // 0-1
  receiveVolume: number; // 0-1
  muted: boolean;
}

// ── Sound Library ────────────────────────────────────────────────────────────
// Single unified list — any sound can be assigned as send, receive, or both.

function s(id: string, label: string): SoundEntry {
  return { id, label, src: `/sounds/${id}.mp3` };
}

export const sounds: SoundEntry[] = [
  s("iron-man", "Iron Man"),
  s("sharingan", "Sharingan"),
  s("minecraft-level-up", "Minecraft Level Up"),
  s("enderman-teleport", "Enderman Teleport"),
  s("gta-message", "GTA V Message"),
  s("minecraft-fireworks", "Minecraft Fireworks"),
  s("minecraft", "Minecraft"),
  s("piccolo-aura", "Piccolo Aura"),
  s("return-by-death", "Return by Death"),
  s("san-andreas", "San Andreas"),
  s("aiiiii", "Aiiiii"),
];

// ── Audio Pool ──────────────────────────────────────────────────────────────
// Reuses HTMLAudioElement instances instead of creating (and leaking) new ones
// on every play call. Each unique src gets up to POOL_SIZE elements.

const audioPool = new Map<string, HTMLAudioElement[]>();
const POOL_SIZE = 2;

function getPooledAudio(src: string): HTMLAudioElement {
  let pool = audioPool.get(src);
  if (!pool) {
    pool = [];
    audioPool.set(src, pool);
  }

  // Find an idle element (finished or never started)
  const idle = pool.find((a) => a.paused || a.ended);
  if (idle) {
    idle.currentTime = 0;
    return idle;
  }

  // Pool not full — create a new element
  if (pool.length < POOL_SIZE) {
    const audio = new Audio(src);
    audio.preload = "auto";
    pool.push(audio);
    return audio;
  }

  // All busy — force-reuse the oldest element
  const reuse = pool[0];
  reuse.currentTime = 0;
  return reuse;
}

/** Preload the currently-selected send & receive sounds into the pool */
function preloadSelectedSounds(): void {
  if (typeof Audio === "undefined") return;
  const sendSrc = findSrc(_settings.sendSound);
  const receiveSrc = findSrc(_settings.receiveSound);
  // Warm both pools so first play is instant
  getPooledAudio(sendSrc);
  if (receiveSrc !== sendSrc) {
    getPooledAudio(receiveSrc);
  }
}

// ── Defaults ─────────────────────────────────────────────────────────────────

const STORAGE_KEY = "shadow-sound-settings";

const DEFAULT_SETTINGS: SoundSettings = {
  sendSound: "iron-man",
  receiveSound: "sharingan",
  sendVolume: 0.7,
  receiveVolume: 0.3,
  muted: false,
};

// ── State ────────────────────────────────────────────────────────────────────

let _settings: SoundSettings;

function migrateSoundId(id: string): string {
  if (id === "default") return "iron-man";
  if (id === "wolf" || id === "tech-commit" || id === "supernova") return "iron-man";
  if (id.startsWith("send-") || id.startsWith("recv-")) return id.replace(/^(send|recv)-/, "");
  return id;
}

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SoundSettings>;
      const merged = { ...DEFAULT_SETTINGS, ...parsed };
      // Migrate old ids
      merged.sendSound = migrateSoundId(merged.sendSound);
      merged.receiveSound = migrateSoundId(merged.receiveSound);
      // Validate ids exist
      if (!sounds.some((e) => e.id === merged.sendSound)) merged.sendSound = DEFAULT_SETTINGS.sendSound;
      if (!sounds.some((e) => e.id === merged.receiveSound)) merged.receiveSound = DEFAULT_SETTINGS.receiveSound;
      return merged;
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(s: SoundSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch { /* ignore */ }
}

// Initialize on load (guarded for SSR)
_settings = typeof window !== "undefined" ? loadSettings() : { ...DEFAULT_SETTINGS };

// Preload active sounds after settings are loaded
if (typeof window !== "undefined") {
  preloadSelectedSounds();
}

// ── Listeners (simple pub/sub for React state sync) ─────────────────────────

type Callback = () => void;
const _listeners = new Set<Callback>();

function notify(): void {
  for (const fn of _listeners) fn();
}

/** Subscribe to settings changes — callback is called whenever settings update */
export function subscribeSettings(fn: Callback): () => void {
  _listeners.add(fn);
  return () => { _listeners.delete(fn); };
}

// ── Public API ───────────────────────────────────────────────────────────────

let _snapshotCache: SoundSettings = { ..._settings };

/** Returns current sound settings */
export function getSoundSettings(): SoundSettings {
  return _snapshotCache;
}

/** Update sound settings (partial patch) */
export function updateSoundSettings(patch: Partial<SoundSettings>): void {
  _settings = { ..._settings, ...patch };
  _snapshotCache = { ..._settings };
  saveSettings(_settings);
  notify();
  // Re-preload if sound selection changed
  if (patch.sendSound !== undefined || patch.receiveSound !== undefined) {
    preloadSelectedSounds();
  }
}

/** Find the audio src for a given sound id */
function findSrc(id: string): string {
  const found = sounds.find((e) => e.id === id);
  return found ? found.src : "/sounds/iron-man.mp3";
}

/** Clamp a number to [0, 1] range */
function clampVolume(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** Play the send or receive sound with current settings */
export function playSound(name: "send" | "receive"): void {
  if (_settings.muted) return;
  if (typeof Audio === "undefined") return;

  const src = name === "send"
    ? findSrc(_settings.sendSound)
    : findSrc(_settings.receiveSound);

  const volume = name === "send" ? _settings.sendVolume : _settings.receiveVolume;

  const audio = getPooledAudio(src);
  audio.volume = clampVolume(volume);
  audio.play().catch(() => {});
}

// ── Preview (singleton — only one preview at a time) ────────────────────────

let _currentPreview: HTMLAudioElement | null = null;

/** Preview a specific sound (ignores mute, uses given volume).
 *  Stops any currently-playing preview before starting a new one. */
export function previewSound(src: string, volume: number): void {
  if (typeof Audio === "undefined") return;

  // Stop previous preview
  if (_currentPreview) {
    _currentPreview.pause();
    _currentPreview.currentTime = 0;
    _currentPreview = null;
  }

  // Previews use a dedicated Audio — not pooled — so we never starve
  // the pool during rapid preview clicks in the settings panel.
  const audio = new Audio(src);
  audio.volume = clampVolume(volume);
  audio.play().catch(() => {});

  _currentPreview = audio;

  // Self-cleanup when playback finishes naturally
  audio.onended = () => {
    if (_currentPreview === audio) {
      _currentPreview = null;
    }
  };
}
