"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSettingsStore } from "@/store/settingsStore";
import type { FontFamily } from "@/store/settingsStore";
import { COLOR_SCHEMES } from "@/lib/colorSchemes";
import { cn } from "@/lib/utils";
import {
  Badge,
  Button,
  Collapsible,
  IconButton,
  Pressable,
  SectionHeader,
  SegmentedControl,
  Select,
  SettingsPageLayout,
  SettingsRow,
  Slider,
} from "@/design-system";
import {
  sounds,
  getSoundSettings,
  updateSoundSettings,
  subscribeSettings,
  previewSound,
  type SoundEntry,
  type SoundSettings,
} from "@/lib/sounds";
import {
  Clock,
  Sun,
  Moon,
  Monitor,
  Bell,
  BellOff,
  PanelTop,
  Layers,
  Type,
  PanelLeft,
  Sparkles,
  Volume2,
  VolumeX,
  Play,
  Send,
  List,
  Info,
} from "lucide-react";

const THEME_OPTIONS = [
  { value: "light" as const, label: "Claro", icon: <Sun className="h-3.5 w-3.5" /> },
  { value: "dark" as const, label: "Escuro", icon: <Moon className="h-3.5 w-3.5" /> },
  { value: "system" as const, label: "Sistema", icon: <Monitor className="h-3.5 w-3.5" /> },
];

const FONT_FAMILY_OPTIONS: {
  group: string;
  fonts: { value: FontFamily; label: string; cssVar: string }[];
}[] = [
  {
    group: "Proporcional",
    fonts: [
      { value: "inter",        label: "Inter",             cssVar: "var(--font-inter)" },
      { value: "geist",        label: "Geist",             cssVar: "var(--font-geist)" },
      { value: "manrope",      label: "Manrope",           cssVar: "var(--font-manrope)" },
    ],
  },
  {
    group: "Monoespaçada",
    fonts: [
      { value: "jetbrains",     label: "JetBrains Mono",  cssVar: "var(--font-mono)" },
      { value: "ibm-plex-mono", label: "IBM Plex Mono",   cssVar: "var(--font-ibm-plex-mono)" },
      { value: "fira-code",     label: "Fira Code",       cssVar: "var(--font-fira-code)" },
    ],
  },
];

/**
 * Tab Geral — tema, tipografia, exibição, notificações.
 */
export function GeneralTab() {
  const showReasoning = useSettingsStore((s) => s.showReasoning);
  const showTimestamps = useSettingsStore((s) => s.showTimestamps);
  const showMetadata = useSettingsStore((s) => s.showMetadata);
  const theme = useSettingsStore((s) => s.theme);
  const colorScheme = useSettingsStore((s) => s.colorScheme);
  const fontSize = useSettingsStore((s) => s.fontSize);
  const fontFamily = useSettingsStore((s) => s.fontFamily);
  const desktopNotifications = useSettingsStore((s) => s.desktopNotifications);
  const trayMode = useSettingsStore((s) => s.trayMode);
  const sidebarDefaultOpen = useSettingsStore((s) => s.sidebarDefaultOpen);
  const agentSessionsExpanded = useSettingsStore((s) => s.agentSessionsExpanded);
  const showStreamingAurora = useSettingsStore((s) => s.showStreamingAurora);
  const toggleShowReasoning = useSettingsStore((s) => s.toggleShowReasoning);
  const toggleTimestamps = useSettingsStore((s) => s.toggleTimestamps);
  const toggleMetadata = useSettingsStore((s) => s.toggleMetadata);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const setColorScheme = useSettingsStore((s) => s.setColorScheme);
  const setFontSize = useSettingsStore((s) => s.setFontSize);
  const setFontFamily = useSettingsStore((s) => s.setFontFamily);
  const toggleDesktopNotifications = useSettingsStore((s) => s.toggleDesktopNotifications);
  const toggleTrayMode = useSettingsStore((s) => s.toggleTrayMode);
  const toggleSidebarDefaultOpen = useSettingsStore((s) => s.toggleSidebarDefaultOpen);
  const toggleAgentSessionsExpanded = useSettingsStore((s) => s.toggleAgentSessionsExpanded);
  const toggleStreamingAurora = useSettingsStore((s) => s.toggleStreamingAurora);

  // Detectar se estamos no Electron
  const isElectron = typeof window !== "undefined" && !!(window as { electronAPI?: unknown }).electronAPI;

  return (
    <SettingsPageLayout title="Geral">
      {/* ── Tema ──────────────────────────────── */}
      <section className="space-y-3 pb-6 border-b border-border/40">
        <SectionHeader size="lg">Tema</SectionHeader>
        <SegmentedControl
          value={theme}
          onChange={(v) => setTheme(v as typeof theme)}
          options={THEME_OPTIONS}
          size="sm"
          fullWidth
        />

        {/* Color Scheme picker */}
        <div>
          <span className="text-xs text-muted-foreground mb-1.5 block">Esquema de cores</span>
          <div className="grid grid-cols-5 gap-1.5">
            {COLOR_SCHEMES.map((scheme) => {
              const isDark = theme === 'dark' || (theme === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
              const swatches = isDark ? scheme.preview.dark : scheme.preview.light;
              const isActive = colorScheme === scheme.id;
              return (
                <Button
                  key={scheme.id}
                  variant="ghost"
                  onClick={() => setColorScheme(scheme.id)}
                  title={`${scheme.name} — ${scheme.description}`}
                  className={cn(
                    "flex flex-col items-center gap-1 p-1.5 rounded-lg h-auto",
                    isActive
                      ? "bg-primary/15 ring-1 ring-primary"
                      : "hover:bg-muted/40",
                  )}
                >
                  <div className="flex gap-0.5">
                    {swatches.map((color, i) => (
                      <div
                        key={color}
                        className="w-3.5 h-3.5 rounded-full border border-foreground/10"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                  <span className={cn(
                    "text-xs leading-tight truncate w-full text-center",
                    isActive ? "text-primary font-medium" : "text-muted-foreground",
                  )}>
                    {scheme.name}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Tipografia ────────────────────────── */}
      <section className="space-y-3 pt-3 pb-6 border-b border-border/40">
        <SectionHeader size="lg" icon={Type}>Tipografia</SectionHeader>

        {/* Tamanho */}
        <div>
          <SectionHeader size="sm" className="mb-1.5">Tamanho do texto</SectionHeader>
          <Slider
            value={fontSize}
            onChange={setFontSize}
            min={70}
            max={150}
            step={1}
            showValue
            valueSuffix="%"
            sliderSize="sm"
          />
        </div>

        {/* Família de fonte */}
        <div>
          <SectionHeader size="sm" className="mb-1.5">Fonte</SectionHeader>
          <Select
            value={fontFamily}
            onChange={(e) => setFontFamily(e.target.value as FontFamily)}
            className="w-full"
            selectSize="sm"
          >
            {FONT_FAMILY_OPTIONS.map(({ group, fonts }) => (
              <optgroup key={group} label={group}>
                {fonts.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
          {/* Preview */}
          <div className="mt-2 px-2.5 py-2 rounded-md bg-muted/30 border border-border/40">
            <p
              className="text-base text-foreground/80 leading-relaxed"
              style={{
                fontFamily: FONT_FAMILY_OPTIONS.flatMap((g) => g.fonts).find((o) => o.value === fontFamily)?.cssVar,
              }}
            >
              Olá! Como posso ajudar hoje? The quick brown fox.
            </p>
          </div>
        </div>
      </section>

      {/* ── Exibição ──────────────────────────── */}
      <section className="space-y-0.5 pt-3 pb-6 border-b border-border/40">
        <SectionHeader size="lg" className="mb-2">Exibição</SectionHeader>
        <SettingsRow
          icon={Layers}
          label="Exibir raciocínio"
          description="Mostra os blocos de pensamento (thinking) e expande as etapas de ferramentas. Quando desativado, ferramentas ficam colapsadas e o pensamento interno é indicado por um chip compacto."
          checked={showReasoning}
          onChange={toggleShowReasoning}
        />
        <SettingsRow
          icon={Clock}
          label="Exibir timestamps"
          description="Mostra o horário de envio abaixo de cada mensagem."
          checked={showTimestamps}
          onChange={toggleTimestamps}
        />
        <SettingsRow
          icon={Info}
          label="Exibir metadados"
          description="Mostra modelo, tokens, duração e custo abaixo de cada resposta, sem precisar clicar no ícone de info."
          checked={showMetadata}
          onChange={toggleMetadata}
        />
        <SettingsRow
          icon={PanelLeft}
          label="Sidebar aberta por padrão"
          description="Abre a sidebar de sessões automaticamente ao iniciar o app."
          checked={sidebarDefaultOpen}
          onChange={toggleSidebarDefaultOpen}
        />
        <SettingsRow
          icon={List}
          label="Sessões de agentes expandidas"
          description="Mostra as sessões de cada agente expandidas por padrão na sidebar."
          checked={agentSessionsExpanded}
          onChange={toggleAgentSessionsExpanded}
        />
        <SettingsRow
          icon={Sparkles}
          label="Animação de fundo"
          description="Exibe a aurora animada no fundo durante o processamento."
          checked={showStreamingAurora}
          onChange={toggleStreamingAurora}
        />
      </section>

      {/* ── Notificações ──────────────────────── */}
      <section className="space-y-0.5 pt-3 pb-6 border-b border-border/40">
        <SectionHeader size="lg" className="mb-2">Notificações</SectionHeader>
        <SettingsRow
          icon={desktopNotifications ? Bell : BellOff}
          label="Notificações desktop"
          description="Notificações do sistema quando em segundo plano"
          checked={desktopNotifications}
          onChange={toggleDesktopNotifications}
        />
      </section>

      {/* ── Desktop — só exibe no Electron ────── */}
      {isElectron && (
        <section className="space-y-0.5 pt-3 pb-6 border-b border-border/40">
          <SectionHeader size="lg" className="mb-2">Desktop</SectionHeader>
          <SettingsRow
            icon={PanelTop}
            label="Modo status bar"
            description="Ícone na barra de menu do macOS (atalho global Ctrl+Opt+Cmd+Space sempre ativo)"
            checked={trayMode}
            onChange={toggleTrayMode}
          />
        </section>
      )}

      {/* ── Áudio ─────────────────────────────── */}
      <div className="pt-3">
        <SoundsSection />
      </div>
    </SettingsPageLayout>
  );
}

// ── Playing bars animation icon ──────────────────────────────────────────────

function PlayingBars({ className }: Readonly<{ className?: string }>) {
  return (
    <svg className={className} viewBox="0 0 12 12" fill="currentColor">
      <rect x="0" y="4" width="2" height="8" rx="0.5">
        <animate attributeName="height" values="4;8;4" dur="0.6s" repeatCount="indefinite" />
        <animate attributeName="y" values="4;0;4" dur="0.6s" repeatCount="indefinite" />
      </rect>
      <rect x="5" y="2" width="2" height="10" rx="0.5">
        <animate attributeName="height" values="8;4;8" dur="0.6s" repeatCount="indefinite" />
        <animate attributeName="y" values="2;4;2" dur="0.6s" repeatCount="indefinite" />
      </rect>
      <rect x="10" y="4" width="2" height="8" rx="0.5">
        <animate attributeName="height" values="4;8;4" dur="0.6s" begin="0.2s" repeatCount="indefinite" />
        <animate attributeName="y" values="4;0;4" dur="0.6s" begin="0.2s" repeatCount="indefinite" />
      </rect>
    </svg>
  );
}

// ── Sounds Section (collapsible) ─────────────────────────────────────────────

function SoundsSection() {
  const [settings, setSettings] = useState<SoundSettings>(getSoundSettings);
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    return subscribeSettings(() => setSettings(getSoundSettings()));
  }, []);

  const handlePreview = useCallback(
    (sound: SoundEntry) => {
      const vol = Math.max(settings.sendVolume, settings.receiveVolume) || 0.5;
      previewSound(sound.src, vol);
      setPlayingId(sound.id);
      setTimeout(() => setPlayingId(null), 1200);
    },
    [settings.sendVolume, settings.receiveVolume],
  );

  const toggleSend = useCallback(
    (id: string) => {
      updateSoundSettings({ sendSound: id });
      const s = sounds.find((s) => s.id === id);
      if (s) {
        previewSound(s.src, settings.sendVolume);
        setPlayingId(id);
        setTimeout(() => setPlayingId(null), 1200);
      }
    },
    [settings.sendVolume],
  );

  const toggleReceive = useCallback(
    (id: string) => {
      updateSoundSettings({ receiveSound: id });
      const s = sounds.find((s) => s.id === id);
      if (s) {
        previewSound(s.src, settings.receiveVolume);
        setPlayingId(id);
        setTimeout(() => setPlayingId(null), 1200);
      }
    },
    [settings.receiveVolume],
  );

  return (
    <Collapsible title="Áudio" defaultOpen={false} className="px-0">
      {/* Mute toggle */}
      <SettingsRow
        icon={settings.muted ? VolumeX : Volume2}
        label="Sons habilitados"
        description="Reproduzir sons ao enviar e receber mensagens"
        checked={!settings.muted}
        onChange={() => updateSoundSettings({ muted: !settings.muted })}
      />

      {/* Volume controls + sound library */}
      <div className={cn("space-y-3 mt-2", settings.muted && "opacity-40 pointer-events-none")}>
        {/* Volume sliders */}
        <div className="flex gap-6 px-3">
          <Slider
            className="flex-1"
            label={<span className="flex items-center gap-1.5"><Send className="h-3 w-3" /> Envio</span>}
            value={Math.round(settings.sendVolume * 100)}
            onChange={(v) => updateSoundSettings({ sendVolume: v / 100 })}
            min={0}
            max={100}
            step={5}
            showValue
            valueSuffix="%"
            sliderSize="sm"
          />
          <Slider
            className="flex-1"
            label={<span className="flex items-center gap-1.5"><Bell className="h-3 w-3" /> Recebimento</span>}
            value={Math.round(settings.receiveVolume * 100)}
            onChange={(v) => updateSoundSettings({ receiveVolume: v / 100 })}
            min={0}
            max={100}
            step={5}
            showValue
            valueSuffix="%"
            sliderSize="sm"
          />
        </div>

        {/* Sound list */}
        <div>
          <SectionHeader size="sm" className="px-3 mb-2">Biblioteca de sons</SectionHeader>
          <div className="max-h-[300px] overflow-y-auto space-y-0.5">
            {sounds.map((sound) => {
              const isSend = sound.id === settings.sendSound;
              const isRecv = sound.id === settings.receiveSound;
              const isPlaying = sound.id === playingId;
              return (
                <Pressable
                  key={sound.id}
                  onClick={() => handlePreview(sound)}
                  className={cn(
                    "flex items-center gap-2 px-3 py-2 rounded-lg transition-colors group cursor-pointer",
                    isSend || isRecv
                      ? "bg-primary/5"
                      : "hover:bg-muted/30",
                  )}
                >
                  <span
                    className={cn(
                      "w-5 h-5 flex items-center justify-center rounded shrink-0 transition-colors",
                      isPlaying ? "text-primary" : "text-muted-foreground group-hover:text-primary",
                    )}
                  >
                    {isPlaying ? (
                      <PlayingBars className="w-3 h-3" />
                    ) : (
                      <Play className="w-3 h-3" />
                    )}
                  </span>
                  <span
                    className={cn(
                      "flex-1 text-base truncate select-none",
                      isSend || isRecv ? "text-primary font-medium" : "text-muted-foreground",
                    )}
                  >
                    {sound.label}
                  </span>
                  {isSend && (
                    <Badge variant="accent" className="text-xs px-1.5 py-0">envio</Badge>
                  )}
                  {isRecv && (
                    <Badge variant="accent" className="text-xs px-1.5 py-0">recebido</Badge>
                  )}
                  <IconButton
                    size="md"
                    variant={isSend ? "ghost" : "muted"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSend(sound.id);
                    }}
                    className={cn(isSend && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground")}
                    title={isSend ? "Som de envio ativo" : "Usar como som de envio"}
                  >
                    <Send className="w-3 h-3" />
                  </IconButton>
                  <IconButton
                    size="md"
                    variant={isRecv ? "ghost" : "muted"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleReceive(sound.id);
                    }}
                    className={cn(isRecv && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground")}
                    title={isRecv ? "Som de recebimento ativo" : "Usar como som de recebimento"}
                  >
                    <Bell className="w-3 h-3" />
                  </IconButton>
                </Pressable>
              );
            })}
          </div>
        </div>
      </div>
    </Collapsible>
  );
}
