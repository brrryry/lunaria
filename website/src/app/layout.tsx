import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ThemeProvider } from '@/context/ThemeContext';
import { PreferencesProvider } from '@/context/PreferencesContext';
import { PwaManager } from '@/components/PwaManager';

export const metadata: Metadata = {
  title: 'Lunaria',
  description:
    'Personal finance platform with bank synchronization, investment tracking, and modular financial dashboards.',
  applicationName: 'Lunaria',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Lunaria',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#090a0f' },
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
  ],
};

const themeInitScript = `
  (function() {
    try {
      var saved = localStorage.getItem('lunaria_theme');
      var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      var theme = saved === 'light' || saved === 'dark' ? saved : (saved === 'system' ? (prefersDark ? 'dark' : 'light') : (prefersDark ? 'dark' : 'light'));
      document.documentElement.classList.remove('light', 'dark');
      document.documentElement.classList.add(theme);
      document.documentElement.style.colorScheme = theme;

      var savedGradient = localStorage.getItem('lunaria_gradient_theme');
      var validGradients = ['lunaria', 'aurora', 'sapphire', 'monochrome'];
      var gradient = validGradients.indexOf(savedGradient) !== -1 ? savedGradient : 'lunaria';
      document.documentElement.dataset.gradient = gradient;

      var savedPrefs = localStorage.getItem('lunaria_user_preferences');
      if (savedPrefs) {
        var parsedPrefs = JSON.parse(savedPrefs);
        document.documentElement.dataset.privacy = parsedPrefs.privacyMode ? 'true' : 'false';
        document.documentElement.dataset.density = parsedPrefs.density || 'comfortable';
      }
    } catch (e) {}
  })();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning className="dark w-full max-w-full overflow-x-hidden">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-slate-50 dark:bg-[#08090d] text-slate-900 dark:text-slate-100 antialiased selection:bg-purple-500/20 selection:text-purple-700 dark:selection:bg-purple-500/30 dark:selection:text-purple-200 transition-colors duration-150">
        <ThemeProvider>
          <PreferencesProvider>
            <div className="flex min-h-[100dvh] w-full max-w-full min-w-0 overflow-x-hidden">
              {/* Main Content Area */}
              <div className="flex-1 flex flex-col w-full max-w-full min-w-0 overflow-x-hidden">
                {children}
              </div>
            </div>
            <PwaManager />
          </PreferencesProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}


