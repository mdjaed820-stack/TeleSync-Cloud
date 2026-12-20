import type { Metadata } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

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
    <html lang="en" className={`dark ${plusJakartaSans.variable} ${jetBrainsMono.variable}`}>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#050507] text-slate-100 selection:bg-indigo-500/35 selection:text-white"
      >
        {children}
      </body>
    </html>
  );
}
