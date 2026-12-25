/**
 * `/api/v1` のルート一覧（functional-specification.md 4.1）。
 * 認証・認可の要件を、ルートごとに1か所へ宣言する（公開ルートは PUBLIC を明示）。
 * ルートごとの実装は handlers.ts（と、領域ごとのハンドラ）にある。ただし、開発用 API（dev-routes.ts）は、このルート表の対象外。すべてのルートにハンドラが必要。権限は、ロールへの割り当ての設定で決まる（Q-017）。
 */

import type { Permission } from '@smart-farm/shared/constants/permissions';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** PUBLIC: 認証不要／LOGIN: 要ログイン／権限: その権限を持つロールのみ。 */
export type RouteAccess = 'PUBLIC' | 'LOGIN' | Permission;

export interface RouteSpec {
  readonly method: HttpMethod;
  /** `/api/v1` からの相対パス。 */
  readonly path: string;
  readonly access: RouteAccess;
  /** 対応するユースケース（use-cases.md）。 */
  readonly useCases: readonly string[];
}

export function routeKey(spec: Pick<RouteSpec, 'method' | 'path'>): string {
  return `${spec.method} ${spec.path}`;
}

export const ROUTE_TABLE: readonly RouteSpec[] = [
  // 認証（SC-01）
  { method: 'POST', path: '/auth/login', access: 'PUBLIC', useCases: ['UC-13'] },
  { method: 'POST', path: '/auth/refresh', access: 'PUBLIC', useCases: ['UC-13'] },
  { method: 'POST', path: '/auth/logout', access: 'LOGIN', useCases: ['UC-13'] },
  { method: 'POST', path: '/auth/password', access: 'LOGIN', useCases: ['UC-13', 'UC-14'] },
  // 自身のユーザー情報（ユーザー名）の編集。ロール・ユーザー ID は、変えられない（FR-9.7）
  { method: 'PUT', path: '/auth/profile', access: 'LOGIN', useCases: ['UC-14'] },
  // 設備（SC-10）
  { method: 'GET', path: '/equipment', access: 'LOGIN', useCases: ['UC-01', 'UC-12'] },
  { method: 'GET', path: '/equipment/deletions', access: 'equipment:manage', useCases: ['UC-12'] },
  { method: 'POST', path: '/equipment', access: 'equipment:manage', useCases: ['UC-12'] },
  {
    method: 'PUT',
    path: '/equipment/:equipmentId',
    access: 'equipment:manage',
    useCases: ['UC-12'],
  },
  {
    method: 'DELETE',
    path: '/equipment/:equipmentId',
    access: 'equipment:manage',
    useCases: ['UC-12'],
  },
  // ダッシュボード・評価（SC-02, SC-03, SC-04, SC-13）
  { method: 'GET', path: '/dashboard', access: 'LOGIN', useCases: ['UC-01'] },
  {
    method: 'GET',
    path: '/viewpoints/:viewpointId',
    access: 'LOGIN',
    useCases: ['UC-02', 'UC-04', 'UC-21'],
  },
  { method: 'GET', path: '/viewpoints/:viewpointId/series', access: 'LOGIN', useCases: ['UC-03'] },
  {
    method: 'GET',
    path: '/viewpoints/:viewpointId/criteria',
    access: 'LOGIN',
    useCases: ['UC-19'],
  },
  {
    method: 'PUT',
    path: '/viewpoints/:viewpointId/criteria',
    access: 'criteria:edit',
    useCases: ['UC-19'],
  },
  {
    method: 'POST',
    path: '/viewpoints/:viewpointId/criteria/preview',
    access: 'criteria:edit',
    useCases: ['UC-19'],
  },
  {
    method: 'POST',
    path: '/viewpoints/:viewpointId/criteria/reset',
    access: 'criteria:edit',
    useCases: ['UC-19'],
  },
  // 観測値（SC-09）
  { method: 'GET', path: '/observations', access: 'LOGIN', useCases: ['UC-02', 'UC-20'] },
  { method: 'GET', path: '/observations/measurements', access: 'LOGIN', useCases: ['UC-20'] },
  // 手動入力（SC-06, SC-07, SC-08）
  {
    method: 'POST',
    path: '/manual-entries',
    access: 'manual-entry:write',
    useCases: ['UC-06', 'UC-07'],
  },
  { method: 'GET', path: '/manual-entries', access: 'LOGIN', useCases: ['UC-18'] },
  {
    method: 'PUT',
    path: '/manual-entries/:entryId',
    access: 'manual-entry:write',
    useCases: ['UC-18'],
  },
  {
    method: 'DELETE',
    path: '/manual-entries/:entryId',
    access: 'manual-entry:write',
    useCases: ['UC-18'],
  },
  { method: 'GET', path: '/audit-logs', access: 'audit:read', useCases: ['UC-18', 'UC-26'] },
  // 人の介入（SC-05, SC-16, SC-17。ADR-0036）。記録・修正・削除は、手動入力と同じ権限。履歴は、/audit-logs（targetType=intervention）
  { method: 'POST', path: '/interventions', access: 'manual-entry:write', useCases: ['UC-25'] },
  { method: 'GET', path: '/interventions', access: 'LOGIN', useCases: ['UC-22', 'UC-26'] },
  { method: 'GET', path: '/interventions/summary', access: 'LOGIN', useCases: ['UC-26'] },
  {
    method: 'PUT',
    path: '/interventions/:interventionId',
    access: 'manual-entry:write',
    useCases: ['UC-25'],
  },
  {
    method: 'DELETE',
    path: '/interventions/:interventionId',
    access: 'manual-entry:write',
    useCases: ['UC-25'],
  },
  // ステータスコード（SC-12）
  { method: 'GET', path: '/status-codes', access: 'LOGIN', useCases: ['UC-17'] },
  // 未登録のコード値（取り込みで、定義にないコード値として記録した値。SC-12-5）
  {
    method: 'GET',
    path: '/status-codes/unregistered',
    access: 'status-code:manage',
    useCases: ['UC-17'],
  },
  { method: 'POST', path: '/status-codes', access: 'status-code:manage', useCases: ['UC-17'] },
  { method: 'PUT', path: '/status-codes/:code', access: 'status-code:manage', useCases: ['UC-17'] },
  {
    method: 'DELETE',
    path: '/status-codes/:code',
    access: 'status-code:manage',
    useCases: ['UC-17'],
  },
  // 通知（SC-05, SC-15）
  { method: 'GET', path: '/notifications', access: 'LOGIN', useCases: ['UC-05', 'UC-22'] },
  {
    method: 'GET',
    path: '/notifications/unread-count',
    access: 'LOGIN',
    useCases: ['UC-05', 'UC-22'],
  },
  { method: 'POST', path: '/notifications/read-all', access: 'LOGIN', useCases: ['UC-22'] },
  {
    method: 'POST',
    path: '/notifications/:notificationId/read',
    access: 'LOGIN',
    useCases: ['UC-05', 'UC-22'],
  },
  // 通知のメモ（追記は、手動入力と同じ権限。読むのは、ログインしていれば、できる。ADR-0019 の D-42）
  {
    method: 'POST',
    path: '/notifications/:notificationId/memos',
    access: 'manual-entry:write',
    useCases: ['UC-22'],
  },
  {
    method: 'GET',
    path: '/notifications/:notificationId/memos',
    access: 'LOGIN',
    useCases: ['UC-22'],
  },
  {
    method: 'POST',
    path: '/push-subscription/status',
    access: 'LOGIN',
    useCases: ['UC-23'],
  },
  { method: 'PUT', path: '/push-subscription', access: 'LOGIN', useCases: ['UC-23'] },
  { method: 'DELETE', path: '/push-subscription', access: 'LOGIN', useCases: ['UC-23'] },
  { method: 'POST', path: '/push-subscription/test', access: 'LOGIN', useCases: ['UC-23'] },
  // 購読に使う公開鍵（公開してよい値）。サービスワーカーが、購読の更新・失効のあとに、認証なしで再購読するために使う
  { method: 'GET', path: '/push-public-key', access: 'PUBLIC', useCases: ['UC-23'] },
  // 取り込み・連携（SC-11）
  { method: 'GET', path: '/ingestion/settings', access: 'ingestion:read', useCases: ['UC-15'] },
  // 設備ごとの取り込みの設定（ADR-0031）
  {
    method: 'PUT',
    path: '/ingestion/equipment/:equipmentId/settings',
    access: 'ingestion:configure',
    useCases: ['UC-12', 'UC-15'],
  },
  {
    method: 'POST',
    path: '/ingestion/:sourceId/run',
    access: 'ingestion:run',
    useCases: ['UC-08', 'UC-09', 'UC-15', 'UC-24'],
  },
  // 設備ごとの接続（ADR-0026）。パスの段数が、取り込み元のルート（/ingestion/:sourceId/...）と違うため、衝突しない
  {
    method: 'PUT',
    path: '/ingestion/equipment/:equipmentId/connection',
    access: 'ingestion:configure',
    useCases: ['UC-12', 'UC-15'],
  },
  {
    method: 'DELETE',
    path: '/ingestion/equipment/:equipmentId/connection',
    access: 'ingestion:configure',
    useCases: ['UC-12', 'UC-15'],
  },
  {
    method: 'PUT',
    path: '/ingestion/equipment/:equipmentId/credentials',
    access: 'ingestion:configure',
    useCases: ['UC-12', 'UC-15'],
  },
  {
    method: 'POST',
    path: '/ingestion/equipment/:equipmentId/test',
    access: 'ingestion:run',
    useCases: ['UC-12', 'UC-15'],
  },
  // 画面から、設備ごとの取り込み用のファイルを置く（検査と、置く。ADR-0027）。本文は、ファイルそのもの
  {
    method: 'POST',
    path: '/ingestion/equipment/:equipmentId/source-file/check',
    access: 'ingestion:configure',
    useCases: ['UC-15'],
  },
  {
    method: 'PUT',
    path: '/ingestion/equipment/:equipmentId/source-file',
    access: 'ingestion:configure',
    useCases: ['UC-15'],
  },
  { method: 'GET', path: '/ingestion/logs', access: 'ingestion:read', useCases: ['UC-16'] },
  {
    method: 'GET',
    path: '/federation/settings',
    access: 'ingestion:read',
    useCases: ['UC-11', 'UC-15'],
  },
  {
    method: 'PUT',
    path: '/federation/settings',
    access: 'ingestion:configure',
    useCases: ['UC-11', 'UC-15'],
  },
  {
    method: 'POST',
    path: '/federation/test',
    access: 'ingestion:run',
    useCases: ['UC-11', 'UC-15'],
  },
  {
    method: 'GET',
    path: '/federation/logs',
    access: 'ingestion:read',
    useCases: ['UC-11', 'UC-16'],
  },
  // ハウス別の記録（閲覧できるハウスの分だけ。一般ユーザーも使える。ADR-0013）
  { method: 'GET', path: '/ingestion/facility-logs', access: 'LOGIN', useCases: ['UC-16'] },
  {
    method: 'GET',
    path: '/federation/facility-logs',
    access: 'LOGIN',
    useCases: ['UC-11', 'UC-16'],
  },
  // ユーザー（SC-14）
  { method: 'GET', path: '/users', access: 'user:manage', useCases: ['UC-14'] },
  { method: 'POST', path: '/users', access: 'user:manage', useCases: ['UC-14'] },
  { method: 'PUT', path: '/users/:userId', access: 'user:manage', useCases: ['UC-14'] },
  { method: 'DELETE', path: '/users/:userId', access: 'user:manage', useCases: ['UC-14'] },
  // 閲覧の割り当て（ハウスごと。SC-14）
  { method: 'GET', path: '/facility-access', access: 'user:manage', useCases: ['UC-14'] },
  {
    method: 'PUT',
    path: '/facility-access/:facilityId',
    access: 'user:manage',
    useCases: ['UC-14'],
  },
];
