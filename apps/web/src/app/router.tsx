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
const AttributeScreen = lazy(() =>
  import('../features/status/AttributeScreen').then((m) => ({ default: m.AttributeScreen })));
const QuestBoard = lazy(() =>
  import('../features/quests/QuestBoard').then((m) => ({ default: m.QuestBoard })));
const DisciplineDashboard = lazy(() =>
  import('../features/discipline/DisciplineDashboard').then((m) => ({ default: m.DisciplineDashboard })));
const SessionReport = lazy(() =>
  import('../features/discipline/SessionReport').then((m) => ({ default: m.SessionReport })));
const NoTradeReport = lazy(() =>
  import('../features/discipline/NoTradeReport').then((m) => ({ default: m.NoTradeReport })));
const IncidentReport = lazy(() =>
  import('../features/discipline/IncidentReport').then((m) => ({ default: m.IncidentReport })));
const TradingProgression = lazy(() =>
  import('../features/scaling/TradingProgression').then((m) => ({ default: m.TradingProgression })));
const ScalingFlow = lazy(() =>
  import('../features/scaling/ScalingFlow').then((m) => ({ default: m.ScalingFlow })));
const WeeklyReview = lazy(() =>
  import('../features/reviews/WeeklyReview').then((m) => ({ default: m.WeeklyReview })));
const ProfileScreen = lazy(() =>
  import('../features/profile/ProfileScreen').then((m) => ({ default: m.ProfileScreen })));
const ReportsScreen = lazy(() =>
  import('../features/reports/ReportsScreen').then((m) => ({ default: m.ReportsScreen })));
const SystemAnalysis = lazy(() =>
  import('../features/reports/SystemAnalysis').then((m) => ({ default: m.SystemAnalysis })));
const MonthlyReport = lazy(() =>
  import('../features/reports/MonthlyReport').then((m) => ({ default: m.MonthlyReport })));

// ---------- Status tab ----------
const statusRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: StatusScreen });
const attributeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/attributes/$code', component: AttributeScreen });

// ---------- Quests tab ----------
// Boards 4, 7a and 7b are one screen: the template comes from the day.
const questsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/quests', component: QuestBoard });
// The log sheets open over the board, so they are not their own route.
const logSheetRoute = r('/quests/log/$category', () => <Pending board="4a · Log sheets" phase="P3" />);

// ---------- Discipline tab ----------
const disciplineRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discipline', component: DisciplineDashboard });
const tradeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discipline/session/$date/trade', component: SessionReport });
const noTradeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discipline/session/$date/no-trade', component: NoTradeReport });
const incidentRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discipline/incident', component: IncidentReport });
const progressionRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discipline/progression', component: TradingProgression });
const scalingRoute = createRoute({ getParentRoute: () => rootRoute, path: '/discipline/scaling/$step', component: ScalingFlow });

// ---------- Reports tab ----------
const reportsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reports', component: ReportsScreen });
const weeklyReviewRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reports/weekly-review/$week', component: WeeklyReview });
const analysisRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reports/analysis', component: SystemAnalysis });
const monthlyRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reports/monthly/$month', component: MonthlyReport });

// ---------- Profile tab ----------
const profileRoute = createRoute({ getParentRoute: () => rootRoute, path: '/profile', component: ProfileScreen });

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
