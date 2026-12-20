import type { Metadata } from 'next';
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
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
        />
      </head>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#09090b] text-zinc-100 selection:bg-indigo-500/35 selection:text-white"
      >
        {children}
      </body>
    </html>
  );
}
