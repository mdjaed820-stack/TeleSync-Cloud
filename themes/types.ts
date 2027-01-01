import type { ComponentType, ReactNode } from 'react';

export type ThemeVersion = '1' | (string & {});

export interface ThemeLayoutProps {
  children: ReactNode;
}

export interface TeleSyncShellProps {
  initialAuthModalOpen?: boolean;
  initialAuthMode?: 'login' | 'register' | string;
}

export interface ThemeComponentsMap {
  TeleSyncShell: ComponentType<TeleSyncShellProps>;
  AuthView: ComponentType<any>;
  OverviewSection: ComponentType<any>;
  AccountsSection: ComponentType<any>;
  LiveInboxSection: ComponentType<any>;
  TasksSection: ComponentType<any>;
  TemplatesSection: ComponentType<any>;
  LogsSection: ComponentType<any>;
  BillingSection: ComponentType<any>;
  AdminSection: ComponentType<any>;
}

export interface ThemeDefinition {
  version: string;
  name: string;
  description: string;
  htmlClassName: string;
  bodyClassName: string;
  fontStylesheets: string[];
  ThemeLayout: ComponentType<ThemeLayoutProps>;
  TeleSyncShell: ComponentType<TeleSyncShellProps>;
  components: ThemeComponentsMap;
}
