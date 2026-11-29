"use client";

import { useEffect } from "react";
import { useSettingsStore, applyTheme, applyFontSize, applyFontFamily, applyColorScheme, isElectron, isMacOS } from "@/store/settingsStore";

/**
 * Componente client que aplica o tema (light/dark/system), color scheme,
 * tamanho de fonte e família de fonte no <html> na montagem e ao mudar.
 */
export function ThemeProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const theme = useSettingsStore((s) => s.theme);
  const colorScheme = useSettingsStore((s) => s.colorScheme);
  const fontSize = useSettingsStore((s) => s.fontSize);
  const fontFamily = useSettingsStore((s) => s.fontFamily);

  // Aplicar tema e color scheme na montagem e quando mudar
  useEffect(() => {
    applyTheme(theme);
    applyColorScheme(colorScheme, theme);
  }, [theme, colorScheme]);

  // Aplicar tamanho de fonte na montagem e quando mudar
  useEffect(() => {
    applyFontSize(fontSize);
  }, [fontSize]);

  // Aplicar família de fonte na montagem e quando mudar
  useEffect(() => {
    applyFontFamily(fontFamily);
  }, [fontFamily]);

  // Escutar mudanças de preferência do sistema
  useEffect(() => {
    if (theme !== "system") return;

    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => {
      applyTheme("system");
      applyColorScheme(colorScheme, "system");
    };

    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [theme, colorScheme]);

  // Electron macOS: adicionar classe para corner radius que acompanha a janela nativa.
  // hiddenInset titlebar = janela com cantos arredondados (~10px) — o conteúdo precisa acompanhar.
  useEffect(() => {
    if (isElectron() && isMacOS()) {
      document.documentElement.classList.add('electron-mac');
      return () => document.documentElement.classList.remove('electron-mac');
    }
  }, []);

  // Bloquear navegação por Tab para evitar foco indesejado em elementos da UI.
  // O textarea do ChatInput trata Tab internamente (toggle Build/Plan) antes que este handler dispare.
  useEffect(() => {
    const blockTab = (e: KeyboardEvent) => {
      if (e.key === "Tab") e.preventDefault();
    };
    document.addEventListener("keydown", blockTab);
    return () => document.removeEventListener("keydown", blockTab);
  }, []);

  return <>{children}</>;
}
