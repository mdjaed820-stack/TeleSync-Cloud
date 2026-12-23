import type { ThemeLayoutProps } from '../types';
import './theme.css';

export const V1_HTML_CLASS = 'dark';
export const V1_BODY_CLASS =
  'font-sans antialiased bg-[#09090b] text-zinc-100 selection:bg-indigo-500/35 selection:text-white';
export const V1_FONT_STYLESHEETS = [
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
];

export default function ThemeV1Layout({ children }: ThemeLayoutProps) {
  return (
    <div data-theme="obsidian-v1" className="min-h-screen bg-[#09090b] text-zinc-100">
      {children}
    </div>
  );
}
