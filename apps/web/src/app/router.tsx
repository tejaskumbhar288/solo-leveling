// The route tree, mapped one-to-one to the approved Stage 4 boards
// (Stage 5 section 3, "Routes mapped to the approved boards").
// Screens are lazy so the first route only downloads its own tab (performance budget).
import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { lazy } from 'react';
import { TabBar } from './TabBar';
import { Pending } from './Pending';

const rootRoute = createRootRoute({
  component: () => (
    <>
      <Outlet />
      <TabBar />
    </>
  ),
});

// Generic over the path, so each route keeps its literal type and `<Link to>` stays checked.
const r = <P extends string>(path: P, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

const StatusScreen = lazy(() =>
  import('../features/status/StatusScreen').then((m) => ({ default: m.StatusScreen })));
const QuestBoard = lazy(() =>
  import('../features/quests/QuestBoard').then((m) => ({ default: m.QuestBoard })));

// ---------- Status tab ----------
const statusRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: StatusScreen });
const attributeRoute = r('/attributes/$code', () => <Pending board="3 · Attributes & ranks" phase="P4" />);

// ---------- Quests tab ----------
// Boards 4, 7a and 7b are one screen: the template comes from the day.
const questsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/quests', component: QuestBoard });
// The log sheets open over the board, so they are not their own route.
const logSheetRoute = r('/quests/log/$category', () => <Pending board="4a · Log sheets" phase="P3" />);

// ---------- Discipline tab ----------
const disciplineRoute = r('/discipline', () => <Pending board="5 · Trading Discipline dashboard" phase="P4" />);
const tradeRoute = r('/discipline/session/$date/trade', () => <Pending board="5a · Session report (traded)" phase="P4" />);
const noTradeRoute = r('/discipline/session/$date/no-trade', () => <Pending board="5b · No-trade report" phase="P4" />);
const incidentRoute = r('/discipline/incident', () => <Pending board="5c · Off-schedule trade incident" phase="P4" />);
const progressionRoute = r('/discipline/progression', () => <Pending board="6 · Trading progression & Dollar SL" phase="P5" />);
const scalingRoute = r('/discipline/scaling/$step', () => <Pending board="6a · Scaling review & approval" phase="P5" />);

// ---------- Reports tab ----------
const reportsRoute = r('/reports', () => <Pending board="9 · Achievements & statistics" phase="P5" />);
const weeklyReviewRoute = r('/reports/weekly-review/$week', () => <Pending board="8 · Weekly Hunter Review" phase="P4" />);
const analysisRoute = r('/reports/analysis', () => <Pending board="9b · System Analysis" phase="P6" />);
const monthlyRoute = r('/reports/monthly/$month', () => <Pending board="Monthly report" phase="P6" />);

// ---------- Profile tab ----------
const profileRoute = r('/profile', () => <Pending board="10 · Profile & settings" phase="P5" />);

export const routeTree = rootRoute.addChildren([
  statusRoute, attributeRoute,
  questsRoute, logSheetRoute,
  disciplineRoute, tradeRoute, noTradeRoute, incidentRoute, progressionRoute, scalingRoute,
  reportsRoute, weeklyReviewRoute, analysisRoute, monthlyRoute,
  profileRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: 'intent' });

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}
