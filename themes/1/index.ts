import type { ThemeDefinition } from '../types';
import ThemeV1Layout, {
  V1_BODY_CLASS,
  V1_FONT_STYLESHEETS,
  V1_HTML_CLASS,
} from './ThemeLayout';
import AccountsSection from './components/AccountsSection';
import AdminSection from './components/AdminSection';
import AuthView from './components/AuthView';
import BillingSection from './components/BillingSection';
import LiveInboxSection from './components/LiveInboxSection';
import LogsSection from './components/LogsSection';
import OverviewSection from './components/OverviewSection';
import TasksSection from './components/TasksSection';
import TeleSyncShell from './components/TeleSyncShell';
import TemplatesSection from './components/TemplatesSection';

export const themeV1: ThemeDefinition = {
  version: '1',
  name: 'Obsidian Indigo (v1.0.0)',
  description: 'Immutable v1.0.0 Dark Obsidian & Indigo TeleSync Cloud dashboard baseline.',
  htmlClassName: V1_HTML_CLASS,
  bodyClassName: V1_BODY_CLASS,
  fontStylesheets: V1_FONT_STYLESHEETS,
  ThemeLayout: ThemeV1Layout,
  TeleSyncShell,
  components: {
    TeleSyncShell,
    AuthView,
    OverviewSection,
    AccountsSection,
    LiveInboxSection,
    TasksSection,
    TemplatesSection,
    LogsSection,
    BillingSection,
    AdminSection,
  },
};

export {
  ThemeV1Layout,
  TeleSyncShell,
  AuthView,
  OverviewSection,
  AccountsSection,
  LiveInboxSection,
  TasksSection,
  TemplatesSection,
  LogsSection,
  BillingSection,
  AdminSection,
};

export default themeV1;
