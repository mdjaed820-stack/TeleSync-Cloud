import type { Metadata } from 'next';
import { ACTIVE_THEME, ThemeLayout } from '@/themes';
import './globals.css';

export const metadata: Metadata = {
  title: 'TeleSync Cloud — Automated Telegram Multi-Group Posting',
  description:
    'Fast, mobile-first Telegram auto-posting and multi-group scheduling platform with 24/7 cloud performance and instant TakaPulse billing.',
  openGraph: {
    title: 'TeleSync Cloud — Automated Telegram Multi-Group Posting',
    description:
      'Schedule Telegram channel and group posts with smart anti-ban delays, Spintax variations, and 24/7 cloud automation.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TeleSync Cloud — Automated Telegram Multi-Group Posting',
    description:
      'Schedule Telegram channel and group posts with smart anti-ban delays, Spintax variations, and 24/7 cloud automation.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={ACTIVE_THEME.htmlClassName}
      data-theme-version={ACTIVE_THEME.version}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {ACTIVE_THEME.fontStylesheets.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
      </head>
      <body suppressHydrationWarning className={ACTIVE_THEME.bodyClassName}>
        <ThemeLayout>{children}</ThemeLayout>
      </body>
    </html>
  );
}
