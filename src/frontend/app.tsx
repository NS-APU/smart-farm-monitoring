/**
 * アプリのルート。ログイン状態に応じて、ログイン画面・共通レイアウトつきの画面を切り替える。
 * 画面（SC-xx）は、functional-specification.md 2.1 に対応する。
 */

import { Suspense, lazy, type ReactNode } from 'react';
import type { SessionAccess } from './api/client.ts';
import { AuthProvider, useAuth } from './auth/auth-context.tsx';
import { AppLayout } from './components/app-layout.tsx';
import { ErrorBoundary } from './components/error-boundary.tsx';
import { ChangePasswordPage } from './pages/change-password-page.tsx';
import { LoadingView } from './components/state-views.tsx';
import { DashboardPage } from './pages/dashboard-page.tsx';
import { InterventionsPage } from './pages/interventions-page.tsx';
import { LoginPage, loginRedirectPath } from './pages/login-page.tsx';
import { NotFoundPage } from './pages/not-found-page.tsx';
import { NotificationsPage } from './pages/notifications-page.tsx';
import { ObservationsPage } from './pages/observations-page.tsx';
import { SatisfactionPage } from './pages/satisfaction-page.tsx';
import { ViewpointDetailPage } from './pages/viewpoint-detail-page.tsx';
import { PushBrowserProvider } from './push/push-context.tsx';
import { PushResubscriber } from './push/push-resubscriber.tsx';
import type { PushBrowser } from './push/browser-push.ts';
import { PATHS, ROUTE_PATTERNS } from './router/paths.ts';
import { Redirect } from './router/redirect.tsx';
import { Routes, useLocation, type RouteDefinition } from './router/router.tsx';

/** 管理系の画面は、必要になったときに読み込む（ダッシュボードの初期表示で、使わない画面のコードを読み込まない。V-080）。 */
const CriteriaEditPage = lazy(() =>
  import('./pages/criteria-edit-page.tsx').then((module) => ({ default: module.CriteriaEditPage })),
);
const DataEntryPage = lazy(() =>
  import('./pages/data-entry-page.tsx').then((module) => ({ default: module.DataEntryPage })),
);
const EntryHistoryPage = lazy(() =>
  import('./pages/entry-history-page.tsx').then((module) => ({ default: module.EntryHistoryPage })),
);
const EntryListPage = lazy(() =>
  import('./pages/entry-list-page.tsx').then((module) => ({ default: module.EntryListPage })),
);
const EquipmentPage = lazy(() =>
  import('./pages/equipment-page.tsx').then((module) => ({ default: module.EquipmentPage })),
);
const IngestionPage = lazy(() =>
  import('./pages/ingestion-page.tsx').then((module) => ({ default: module.IngestionPage })),
);
const IngestionLogsPage = lazy(() =>
  import('./pages/ingestion-logs-page.tsx').then((module) => ({
    default: module.IngestionLogsPage,
  })),
);
const FederationPage = lazy(() =>
  import('./pages/federation-page.tsx').then((module) => ({ default: module.FederationPage })),
);
const UsersPage = lazy(() =>
  import('./pages/users-page.tsx').then((module) => ({ default: module.UsersPage })),
);

/** 画面の一覧（機能仕様書 2.1）。 */
export const SCREEN_ROUTES: readonly RouteDefinition[] = [
  { path: PATHS.dashboard, render: () => <DashboardPage /> },
  {
    path: ROUTE_PATTERNS.viewpoint,
    render: (params) => <ViewpointDetailPage viewpointId={params.viewpointId ?? ''} />,
  },
  {
    path: ROUTE_PATTERNS.criteria,
    render: (params) => <CriteriaEditPage viewpointId={params.viewpointId ?? ''} />,
  },
  { path: PATHS.satisfaction, render: () => <SatisfactionPage /> },
  { path: PATHS.notifications, render: () => <NotificationsPage /> },
  { path: PATHS.dataEntry, render: () => <DataEntryPage /> },
  { path: PATHS.dataEntryList, render: () => <EntryListPage /> },
  { path: PATHS.dataEntryHistory, render: () => <EntryHistoryPage /> },
  { path: PATHS.observations, render: () => <ObservationsPage /> },
  { path: PATHS.interventions, render: () => <InterventionsPage /> },
  { path: PATHS.settingsEquipment, render: () => <EquipmentPage /> },
  { path: PATHS.settingsIngestion, render: () => <IngestionPage /> },
  { path: PATHS.settingsIngestionLogs, render: () => <IngestionLogsPage /> },
  { path: PATHS.settingsFederation, render: () => <FederationPage /> },
  // ステータスコードは、収穫速度の判断基準の編集の画面の中へ移した。以前の URL（ブックマークなど）は、そこへ移す
  {
    path: PATHS.settingsStatusCodes,
    render: () => <Redirect to={PATHS.criteria('harvestSpeed')} />,
  },
  { path: PATHS.settingsUsers, render: () => <UsersPage /> },
];

function AppRoutes(): ReactNode {
  const { user, sessionExpired } = useAuth();
  const { pathname, search } = useLocation();

  if (user === null) {
    if (pathname === PATHS.login) {
      return <LoginPage />;
    }
    // 未認証のアクセスは、ログイン画面へ誘導する（戻り先を保持）。ログイン中に、セッションが切れたときは、その理由も伝える
    return (
      <Redirect to={loginRedirectPath(pathname, search, sessionExpired ? 'expired' : undefined)} />
    );
  }
  // 管理者が決めたパスワードの変更が済むまでは、変更の画面だけを表示する（ほかの画面・メニューへ移れない。D-45）
  if (user.mustChangePassword) {
    return <ChangePasswordPage />;
  }
  if (pathname === PATHS.login) {
    // ログイン済みでログイン画面を開いた（ログインの直後・ブックマークなど）。戻り先への遷移は、LoginPage の 1 か所だけで行う
    return <LoginPage />;
  }
  return (
    <AppLayout>
      <PushResubscriber />
      <ErrorBoundary>
        <Suspense fallback={<LoadingView />}>
          <Routes routes={SCREEN_ROUTES} fallback={<NotFoundPage />} />
        </Suspense>
      </ErrorBoundary>
    </AppLayout>
  );
}

export interface AppProps {
  readonly session: SessionAccess;
  readonly fetchFn: typeof fetch;
  /** Web Push の窓口。指定しなければ、実際のブラウザの機能を使う（テストで差し替える）。 */
  readonly pushBrowser?: PushBrowser;
}

export function App(props: AppProps): ReactNode {
  return (
    <AuthProvider session={props.session} fetchFn={props.fetchFn}>
      <PushBrowserProvider pushBrowser={props.pushBrowser}>
        <AppRoutes />
      </PushBrowserProvider>
    </AuthProvider>
  );
}
