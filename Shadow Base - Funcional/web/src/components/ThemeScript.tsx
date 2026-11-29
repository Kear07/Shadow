import { COLOR_SCHEMES, DEFAULT_COLOR_SCHEME } from '@/lib/colorSchemes';

/**
 * Inline blocking script — runs before React hydrates.
 * Reads colorScheme + theme from localStorage and applies CSS vars synchronously,
 * preventing the FOUC where the page flashes with default colors before
 * Zustand rehydrates and reapplies the user's saved scheme.
 */
export function ThemeScript() {
  // Build a compact map { schemeId: { dark: {...}, light: {...} } }
  const schemes: Record<string, { dark: Record<string, string>; light: Record<string, string> }> = {};
  for (const s of COLOR_SCHEMES) {
    schemes[s.id] = { dark: s.dark, light: s.light };
  }

  const script = `
(function(){
  try {
    var schemes = ${JSON.stringify(schemes)};
    var defaultId = ${JSON.stringify(DEFAULT_COLOR_SCHEME)};
    var raw = localStorage.getItem('shadow-settings');
    var schemeId = defaultId;
    var theme = 'dark';
    var fontSize = 100;
    if (raw) {
      var parsed = JSON.parse(raw);
      var s = parsed && parsed.state ? parsed.state : null;
      if (s) {
        if (s.colorScheme && schemes[s.colorScheme]) schemeId = s.colorScheme;
        if (s.theme) theme = s.theme;
        if (typeof s.fontSize === 'number' && s.fontSize >= 70) fontSize = s.fontSize;
      }
    }
    var isDark;
    if (theme === 'dark') isDark = true;
    else if (theme === 'light') isDark = false;
    else isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    var root = document.documentElement;
    if (isDark) root.classList.add('dark'); else root.classList.remove('dark');
    var vars = isDark ? schemes[schemeId].dark : schemes[schemeId].light;
    for (var k in vars) root.style.setProperty(k, vars[k]);
    root.style.fontSize = fontSize + '%';
  } catch (e) { /* fail silently — fallback to CSS defaults */ }
})();
  `.trim();

  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
