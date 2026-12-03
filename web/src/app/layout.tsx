import type { Metadata } from 'next';
import {
  Inter,
  JetBrains_Mono,
  Geist,
  IBM_Plex_Mono,
  Fira_Code,
  Manrope,
} from 'next/font/google';
import { ToastContainer } from '@/design-system';
import { ThemeProvider } from '@/components/ThemeProvider';
import { ThemeScript } from '@/components/ThemeScript';
import { AuthProvider } from '@/components/AuthProvider';
import './globals.css';
import 'katex/dist/katex.min.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-geist',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

const firaCode = Fira_Code({
  subsets: ['latin'],
  variable: '--font-fira-code',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Shadow',
  description: 'Assistente AI para orquestração de tarefas',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`dark ${inter.variable} ${geist.variable} ${jetbrainsMono.variable} ${ibmPlexMono.variable} ${firaCode.variable} ${manrope.variable}`}>
      <head><ThemeScript /></head>
      <body className="antialiased">
        {/*
          Initial splash — CSS-only, zero JS. Renders immediately in the server HTML
          before React hydrates. Prevents the blank dark screen flash between Electron's
          native splash and the React app splash. Once page.tsx mounts, its fixed z-50
          splash covers this one. The #initial-splash is hidden by page.tsx via
          display:none after hydration.
        */}
        <div
          id="initial-splash"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--color-background, #141418)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 40,
          }}
        >
          {/* Logo + name + phrase */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
            <img
              src="/icon.png"
              alt="Shadow"
              width={96}
              height={96}
              style={{ width: 96, height: 96, borderRadius: '50%', display: 'block' }}
              draggable={false}
            />
            <span style={{
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: '0.04em',
              background: 'linear-gradient(135deg, #dc2626 0%, #991b1b 50%, #1a1a1a 100%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}>Shadow</span>
            <span className="initial-splash-phrase" style={{
              fontSize: 13,
              fontWeight: 400,
              letterSpacing: '0.01em',
              textAlign: 'center' as const,
            }}>Aquecendo os neurônios artificiais...</span>
          </div>
        </div>
        {/* Keyframes for initial splash phrase shimmer */}
        <style dangerouslySetInnerHTML={{ __html: `
          @keyframes initial-splash-text-shimmer {
            0% { background-position: 100% 0; }
            100% { background-position: -100% 0; }
          }
          .initial-splash-phrase {
            background: linear-gradient(90deg, #52525b 0%, #52525b 40%, #a1a1aa 50%, #52525b 60%, #52525b 100%);
            background-size: 200% 100%;
            -webkit-background-clip: text;
            background-clip: text;
            -webkit-text-fill-color: transparent;
            animation: initial-splash-text-shimmer 3s ease-in-out infinite;
          }
        ` }} />
        <ThemeProvider>
          <AuthProvider>
            {children}
            <ToastContainer />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
