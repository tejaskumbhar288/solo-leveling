// The five bottom tabs. Labels, order, icon paths and the active treatment are copied from
// the Stage 4 component board (docs/ui/project/TabBar.dc.html).
import { Link, useRouterState } from '@tanstack/react-router';
import './TabBar.css';

export const TABS = [
  { id: 'status', label: 'STATUS', to: '/', icon: 'M12 3l7 4v6c0 4-3 7-7 8-4-1-7-4-7-8V7z' },
  { id: 'quests', label: 'QUESTS', to: '/quests', icon: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h4' },
  { id: 'discipline', label: 'DISCIPLINE', to: '/discipline', icon: 'M4 18l5-6 4 3 7-9M15 6h5v5' },
  { id: 'reports', label: 'REPORTS', to: '/reports', icon: 'M5 20V10M12 20V4M19 20v-7' },
  { id: 'profile', label: 'PROFILE', to: '/profile', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6' },
] as const;

export type TabId = (typeof TABS)[number]['id'];

/** Which tab owns a path. Every route lives under exactly one tab. */
export function activeTab(pathname: string): TabId {
  if (pathname.startsWith('/quests')) return 'quests';
  if (pathname.startsWith('/discipline')) return 'discipline';
  if (pathname.startsWith('/reports')) return 'reports';
  if (pathname.startsWith('/profile')) return 'profile';
  return 'status';
}

export function TabBar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = activeTab(pathname);
  return (
    <nav className="slr-tabbar" aria-label="Main">
      {TABS.map((t) => {
        const isActive = t.id === active;
        return (
          <Link
            key={t.id}
            to={t.to}
            className={`slr-tab${isActive ? ' slr-tab--active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
          >
            <svg
              width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            >
              <path d={t.icon} />
            </svg>
            <span className="slr-tab__label">{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
