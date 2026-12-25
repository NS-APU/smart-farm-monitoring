/**
 * 通知・手動入力・設定・管理系の API の呼び出し（型つき）。ダッシュボード・観点の詳細・設備の階層・ステータスコード・未読件数は endpoints.ts。
 * パス・クエリ・応答のスキーマを1か所にまとめる。
 */

import { omitUndefined } from '@smart-farm/shared/omit-undefined';
import type { Category } from '@smart-farm/shared/constants/items';
import type { ManualEntrySortKey, SortDirection } from '@smart-farm/shared/constants/sorting';
import type { NotificationKind, ReadState } from '@smart-farm/shared/constants/status';
import { AuditLogListResponseSchema, type AuditOperation } from '@smart-farm/shared/schemas/audit';
import {
  FederationSettingsResponseSchema,
  FederationTestResponseSchema,
  type FederationSettingsUpdateRequest,
} from '@smart-farm/shared/schemas/federation-connection';
import {
  PublicUserSchema,
  UserListResponseSchema,
  type UserCreateRequest,
  type UserUpdateRequest,
} from '@smart-farm/shared/schemas/auth';
import {
  FacilityAccessEntrySchema,
  FacilityAccessResponseSchema,
} from '@smart-farm/shared/schemas/facility-access';
import { EvaluationWriteResponseSchema } from '@smart-farm/shared/schemas/common';
import {
  CriteriaPreviewResponseSchema,
  CriteriaSaveResponseSchema,
  CriteriaViewSchema,
  type CriteriaUpdateRequest,
} from '@smart-farm/shared/schemas/criteria';
import {
  EquipmentDeletionListResponseSchema,
  EquipmentSaveResponseSchema,
  type EquipmentCreateRequest,
  type EquipmentIngestionSettingsUpdate,
  type EquipmentUpdateRequest,
} from '@smart-farm/shared/schemas/equipment';
import {
  ConnectionTestResponseSchema,
  EquipmentConnectionResponseSchema,
  FacilityFederationLogListResponseSchema,
  FacilityIngestionLogListResponseSchema,
  FederationLogListResponseSchema,
  IngestionCredentialStatusSchema,
  IngestionLogListResponseSchema,
  IngestionRunResponseSchema,
  IngestionSettingsResponseSchema,
  SourceFileInspectionSchema,
  SourceFilePlacedSchema,
  type FileServerConnection,
  type IngestionCredentialsInput,
} from '@smart-farm/shared/schemas/ingestion';
import {
  InterventionListResponseSchema,
  InterventionSummaryResponseSchema,
  InterventionViewSchema,
} from '@smart-farm/shared/schemas/intervention-api';
import type { InterventionInput } from '@smart-farm/shared/schemas/intervention';
import {
  ManualEntryListResponseSchema,
  ManualEntrySaveResponseSchema,
  type ManualEntryInput,
  type ManualEntrySaveOptions,
} from '@smart-farm/shared/schemas/manual-entry';
import {
  NotificationListResponseSchema,
  NotificationMemoListResponseSchema,
  NotificationMemoViewSchema,
  PushStatusResponseSchema,
  ReadAllResponseSchema,
  UnreadCountResponseSchema,
  type NotificationMemoInput,
  type PushSubscriptionRequest,
  type ReadAllRequest,
} from '@smart-farm/shared/schemas/notification';
import {
  StatusCodeSaveResponseSchema,
  type StatusCodeCreateRequest,
  type StatusCodeUpdateRequest,
} from '@smart-farm/shared/schemas/status-code';
import type { ApiClient } from './client.ts';
import { API_PATHS } from './paths.ts';

// 通知（SC-05）
export interface NotificationListParams {
  readonly kind?: NotificationKind;
  readonly readState?: ReadState;
  /** その設備の通知だけ。 */
  readonly equipmentId?: string;
  readonly limit?: number;
  readonly cursor?: string;
}

export function listNotifications(
  api: ApiClient,
  params: NotificationListParams,
  signal?: AbortSignal,
) {
  return api.request('/notifications', {
    query: { ...params },
    schema: NotificationListResponseSchema,
    ...omitUndefined({ signal }),
  });
}

export function markNotificationRead(api: ApiClient, notificationId: string) {
  return api.command(API_PATHS.notificationRead(notificationId), {
    method: 'POST',
  });
}

/** 通知のメモ（入力の古い順。全件。共有。ADR-0019 の D-42）。 */
export function listNotificationMemos(api: ApiClient, notificationId: string) {
  return api.request(API_PATHS.notificationMemos(notificationId), {
    schema: NotificationMemoListResponseSchema,
  });
}

/** 通知にメモを追記する（追記のみ。編集・削除はない。手動入力と同じ権限）。 */
export function addNotificationMemo(
  api: ApiClient,
  notificationId: string,
  input: NotificationMemoInput,
) {
  return api.request(API_PATHS.notificationMemos(notificationId), {
    method: 'POST',
    body: input,
    schema: NotificationMemoViewSchema,
  });
}

/** 一括既読の範囲（種別・読み込んだ時点まで）の未読の件数（確認ダイアログの件数。D-39）。 */
export function countUnreadNotifications(
  api: ApiClient,
  range: { readonly kind?: NotificationKind; readonly until: string },
) {
  return api.request('/notifications/unread-count', {
    query: { ...range },
    schema: UnreadCountResponseSchema,
  });
}

/** 読み込んだ時点（`until`）までの未読を、既読にする。新しく既読にした件数を返す。 */
export function markAllNotificationsRead(api: ApiClient, request: ReadAllRequest) {
  return api.request('/notifications/read-all', {
    method: 'POST',
    body: request,
    schema: ReadAllResponseSchema,
  });
}

// Web Push（SC-15）
/**
 * 購読の状態。端末の購読の宛先（endpoint）を指定すれば、その端末が有効かを返す。
 * 宛先は、URL（クエリ）に載せず、本文で送る（アクセスログに残さないため）。宛先がなければ、本文なし。
 */
export function getPushStatus(api: ApiClient, endpoint?: string) {
  return api.request('/push-subscription/status', {
    method: 'POST',
    ...(endpoint === undefined ? {} : { body: { endpoint } }),
    schema: PushStatusResponseSchema,
  });
}

/** 購読を登録する。暗号鍵（keys）は、サーバーが本文つきで配信するために保存する（なければ、本文なし）。 */
export function subscribePush(api: ApiClient, subscription: PushSubscriptionRequest) {
  return api.command('/push-subscription', { method: 'PUT', body: subscription });
}

/** この端末（購読の宛先）へ、テスト通知を送る（通知の記録は作らない。1 分に 1 回まで。SC-15-2）。 */
export function sendTestPush(api: ApiClient, endpoint: string) {
  return api.command('/push-subscription/test', { method: 'POST', body: { endpoint } });
}

export function unsubscribePush(api: ApiClient, endpoint?: string) {
  return api.command('/push-subscription', {
    method: 'DELETE',
    ...(endpoint === undefined ? {} : { body: { endpoint } }),
  });
}

// 手動入力・変更履歴（SC-06〜SC-08）
export interface ManualEntryListParams {
  readonly q?: string;
  readonly category?: Category;
  readonly equipmentId?: string;
  readonly from?: string;
  readonly to?: string;
  readonly sort?: ManualEntrySortKey;
  readonly direction?: SortDirection;
  readonly limit?: number;
  readonly cursor?: string;
}

function manualEntryBody(input: ManualEntryInput, options: ManualEntrySaveOptions) {
  return options.confirmOldObservedAt === true ? { ...input, confirmOldObservedAt: true } : input;
}

export function createManualEntry(
  api: ApiClient,
  input: ManualEntryInput,
  options: ManualEntrySaveOptions = {},
) {
  return api.request('/manual-entries', {
    method: 'POST',
    body: manualEntryBody(input, options),
    schema: ManualEntrySaveResponseSchema,
  });
}

export function updateManualEntry(
  api: ApiClient,
  entryId: string,
  input: ManualEntryInput,
  options: ManualEntrySaveOptions = {},
) {
  return api.request(API_PATHS.manualEntry(entryId), {
    method: 'PUT',
    body: manualEntryBody(input, options),
    schema: ManualEntrySaveResponseSchema,
  });
}

export function deleteManualEntry(api: ApiClient, entryId: string) {
  return api.request(API_PATHS.manualEntry(entryId), {
    method: 'DELETE',
    schema: ManualEntrySaveResponseSchema,
  });
}

export function listManualEntries(api: ApiClient, params: ManualEntryListParams) {
  return api.request('/manual-entries', {
    query: { ...params },
    schema: ManualEntryListResponseSchema,
  });
}

// 介入記録（SC-05・SC-16・SC-17）
export interface InterventionListParams {
  /** 設備。ハウスを指定すると、配下の設備を含む。 */
  readonly equipmentId?: string;
  readonly kind?: string;
  readonly workType?: string;
  /** `'true'`: 通知つきだけ／`'false'`: 通知なしだけ。 */
  readonly hasNotification?: 'true' | 'false';
  /** 開始日時の範囲（UTC の日時）。 */
  readonly from?: string;
  readonly to?: string;
  /** 指定すると、その通知に紐づく記録を、すべて返す（ページ送りなし）。 */
  readonly notificationId?: string;
  readonly limit?: number;
  readonly cursor?: string;
}

export function listInterventions(
  api: ApiClient,
  params: InterventionListParams,
  signal?: AbortSignal,
) {
  return api.request('/interventions', {
    query: { ...params },
    schema: InterventionListResponseSchema,
    ...omitUndefined({ signal }),
  });
}

/** 介入の集計の条件（期間は、日。1 は直近 24 時間）。 */
export interface InterventionSummaryParams {
  readonly period?: number;
  readonly equipmentId?: string;
  readonly kind?: string;
  readonly workType?: string;
  readonly hasNotification?: 'true' | 'false';
}

export function getInterventionSummary(
  api: ApiClient,
  params: InterventionSummaryParams,
  signal?: AbortSignal,
) {
  return api.request('/interventions/summary', {
    query: { ...params },
    schema: InterventionSummaryResponseSchema,
    ...omitUndefined({ signal }),
  });
}

export function createIntervention(api: ApiClient, input: InterventionInput) {
  return api.request('/interventions', {
    method: 'POST',
    body: input,
    schema: InterventionViewSchema,
  });
}

export function updateIntervention(
  api: ApiClient,
  interventionId: string,
  input: InterventionInput,
) {
  return api.request(API_PATHS.intervention(interventionId), {
    method: 'PUT',
    body: input,
    schema: InterventionViewSchema,
  });
}

/** 削除（論理削除）。応答は、削除済みの記録。 */
export function deleteIntervention(api: ApiClient, interventionId: string) {
  return api.request(API_PATHS.intervention(interventionId), {
    method: 'DELETE',
    schema: InterventionViewSchema,
  });
}

export interface AuditLogListParams {
  readonly operation?: AuditOperation;
  readonly actor?: string;
  readonly targetType?: string;
  /** 対象の ID（その対象の履歴だけを返す）。 */
  readonly targetId?: string;
  readonly from?: string;
  readonly to?: string;
  readonly direction?: SortDirection;
  readonly limit?: number;
  readonly cursor?: string;
}

export function listAuditLogs(api: ApiClient, params: AuditLogListParams) {
  return api.request('/audit-logs', { query: { ...params }, schema: AuditLogListResponseSchema });
}

// 設備（SC-10）
export function createEquipment(api: ApiClient, input: EquipmentCreateRequest) {
  return api.request('/equipment', {
    method: 'POST',
    body: input,
    schema: EquipmentSaveResponseSchema,
  });
}

export function updateEquipment(
  api: ApiClient,
  equipmentId: string,
  input: EquipmentUpdateRequest,
) {
  return api.request(API_PATHS.equipment(equipmentId), {
    method: 'PUT',
    body: input,
    schema: EquipmentSaveResponseSchema,
  });
}

/** 削除中の設備（データの削除が終わっていない設備。D-28）。 */
export function getEquipmentDeletions(api: ApiClient) {
  return api.request('/equipment/deletions', { schema: EquipmentDeletionListResponseSchema });
}

/** 設備を削除する。応答は、評価の状態（ADR-0014）。設備のデータの削除は、ジョブが行う（D-28）。 */
export function deleteEquipment(api: ApiClient, equipmentId: string) {
  return api.request(API_PATHS.equipment(equipmentId), {
    method: 'DELETE',
    schema: EvaluationWriteResponseSchema,
  });
}

// ステータスコード（SC-12）
export function createStatusCode(api: ApiClient, input: StatusCodeCreateRequest) {
  return api.request('/status-codes', {
    method: 'POST',
    body: input,
    schema: StatusCodeSaveResponseSchema,
  });
}

export function updateStatusCode(api: ApiClient, code: string, input: StatusCodeUpdateRequest) {
  return api.request(API_PATHS.statusCode(code), {
    method: 'PUT',
    body: input,
    schema: StatusCodeSaveResponseSchema,
  });
}

/** ステータスコードを削除する。応答は、評価の状態（ADR-0014）。 */
export function deleteStatusCode(api: ApiClient, code: string) {
  return api.request(API_PATHS.statusCode(code), {
    method: 'DELETE',
    schema: EvaluationWriteResponseSchema,
  });
}

// 判断基準（SC-13）
/** 判断基準と、その版（ETag）。版は、更新・既定値へ戻す操作の If-Match に付ける（同時編集の検出。SC-13-1）。 */
export function getCriteria(api: ApiClient, viewpointId: string) {
  return api.requestWithEtag(API_PATHS.viewpointCriteria(viewpointId), {
    schema: CriteriaViewSchema,
  });
}

export function updateCriteria(
  api: ApiClient,
  viewpointId: string,
  input: CriteriaUpdateRequest,
  etag: string | undefined,
) {
  return api.request(API_PATHS.viewpointCriteria(viewpointId), {
    method: 'PUT',
    body: input,
    ...(etag === undefined ? {} : { ifMatch: etag }),
    schema: CriteriaSaveResponseSchema,
  });
}

/** 入力途中の閾値の影響（保存済みの評価結果に当てた再判定。保存しない。SC-13-2）。 */
export function previewCriteria(api: ApiClient, viewpointId: string, input: CriteriaUpdateRequest) {
  return api.request(API_PATHS.viewpointCriteriaPreview(viewpointId), {
    method: 'POST',
    body: input,
    schema: CriteriaPreviewResponseSchema,
  });
}

export function resetCriteria(api: ApiClient, viewpointId: string, etag: string | undefined) {
  return api.request(API_PATHS.viewpointCriteriaReset(viewpointId), {
    method: 'POST',
    ...(etag === undefined ? {} : { ifMatch: etag }),
    schema: CriteriaSaveResponseSchema,
  });
}

// 閲覧の割り当て（ハウスごと。SC-14）
export function getFacilityAccess(api: ApiClient) {
  return api.request('/facility-access', { schema: FacilityAccessResponseSchema });
}

export function setFacilityAccess(api: ApiClient, facilityId: string, userIds: readonly string[]) {
  return api.request(API_PATHS.facilityAccess(facilityId), {
    method: 'PUT',
    body: { userIds },
    schema: FacilityAccessEntrySchema,
  });
}

// ユーザー（SC-14）
export function listUsers(api: ApiClient) {
  return api.request('/users', { schema: UserListResponseSchema });
}

export function createUser(api: ApiClient, input: UserCreateRequest) {
  return api.request('/users', { method: 'POST', body: input, schema: PublicUserSchema });
}

export function updateUser(api: ApiClient, userId: string, input: UserUpdateRequest) {
  return api.request(API_PATHS.user(userId), {
    method: 'PUT',
    body: input,
    schema: PublicUserSchema,
  });
}

export function deleteUser(api: ApiClient, userId: string) {
  return api.command(API_PATHS.user(userId), { method: 'DELETE' });
}

/** 取り込みの即時実行の待ち時間の上限（ミリ秒）。ほかの要求（既定 20 秒）より長く待つ。 */
const INGESTION_RUN_TIMEOUT_MS = 30_000;
/** 連携の接続テストの待ち時間の上限（ミリ秒）。 */
const FEDERATION_TEST_TIMEOUT_MS = 15_000;

// 連携先の設定（SC-11。ADR-0024）
export function getFederationSettings(api: ApiClient) {
  return api.request('/federation/settings', { schema: FederationSettingsResponseSchema });
}

export function updateFederationSettings(api: ApiClient, input: FederationSettingsUpdateRequest) {
  return api.request('/federation/settings', {
    method: 'PUT',
    body: input,
    schema: FederationSettingsResponseSchema,
  });
}

export function testFederation(api: ApiClient) {
  return api.request('/federation/test', {
    method: 'POST',
    schema: FederationTestResponseSchema,
    timeoutMs: FEDERATION_TEST_TIMEOUT_MS,
  });
}

// 取り込み（SC-11）
export function getIngestionSettings(api: ApiClient) {
  return api.request('/ingestion/settings', { schema: IngestionSettingsResponseSchema });
}

/** 設備ごとの取り込みの設定（ファイルパス・取得間隔・自動取り込みの有効／無効）を保存する（ADR-0031）。 */
export function updateEquipmentIngestionSettings(
  api: ApiClient,
  equipmentId: string,
  input: EquipmentIngestionSettingsUpdate,
) {
  return api.request(API_PATHS.ingestionEquipmentSettings(equipmentId), {
    method: 'PUT',
    body: input,
    schema: EquipmentSaveResponseSchema,
  });
}

/** 設備ごとの接続を保存する（ADR-0026）。認証情報の値は含めない。 */
export function saveEquipmentConnection(
  api: ApiClient,
  equipmentId: string,
  connection: FileServerConnection,
) {
  return api.request(API_PATHS.ingestionEquipmentConnection(equipmentId), {
    method: 'PUT',
    body: { connection },
    schema: EquipmentConnectionResponseSchema,
  });
}

/** 設備ごとの接続を削除する（削除のあとは、未設定。応答の接続は省略）。 */
export function deleteEquipmentConnection(api: ApiClient, equipmentId: string) {
  return api.request(API_PATHS.ingestionEquipmentConnection(equipmentId), {
    method: 'DELETE',
    schema: EquipmentConnectionResponseSchema,
  });
}

/** 設備ごとの認証情報を登録・上書きする（書き込み専用。応答は、状態だけ）。 */
export function saveEquipmentCredentials(
  api: ApiClient,
  equipmentId: string,
  input: IngestionCredentialsInput,
) {
  return api.request(API_PATHS.ingestionEquipmentCredentials(equipmentId), {
    method: 'PUT',
    body: input,
    schema: IngestionCredentialStatusSchema,
  });
}

/** その設備だけの接続テスト。 */
export function testEquipmentConnection(api: ApiClient, equipmentId: string) {
  return api.request(API_PATHS.ingestionEquipmentTest(equipmentId), {
    method: 'POST',
    schema: ConnectionTestResponseSchema,
  });
}

/**
 * 取り込み用のファイルを、置く前に検査する（保存しない）。本文は、ファイルの内容そのもの（JSON の包みは付けない）。
 * 置けない内容は、エラーでなく、`ok: false` と理由（problems）で返る。
 */
export function checkSourceFile(api: ApiClient, equipmentId: string, content: string) {
  return api.request(API_PATHS.ingestionSourceFileCheck(equipmentId), {
    method: 'POST',
    textBody: content,
    schema: SourceFileInspectionSchema,
  });
}

/** 取り込み用のファイルを、設備のファイルのパスに置く（検査して置く。置けない内容は 400）。 */
export function placeSourceFile(api: ApiClient, equipmentId: string, content: string) {
  return api.request(API_PATHS.ingestionSourceFile(equipmentId), {
    method: 'PUT',
    textBody: content,
    schema: SourceFilePlacedSchema,
  });
}

/** 取り込みを即時に実行する。`equipmentId` を指定すると、その設備だけを取り込む（なければ、取り込み元全体）。 */
export function runIngestion(api: ApiClient, sourceId: string, equipmentId?: string) {
  return api.request(API_PATHS.ingestionRun(sourceId), {
    method: 'POST',
    schema: IngestionRunResponseSchema,
    timeoutMs: INGESTION_RUN_TIMEOUT_MS,
    ...(equipmentId === undefined ? {} : { body: { equipmentId } }),
  });
}

export function listIngestionLogs(
  api: ApiClient,
  params: {
    readonly sourceId?: string;
    readonly equipmentId?: string;
    /** 成功（SUCCESS）／失敗（FAILURE。一部成功を含む）。 */
    readonly result?: 'SUCCESS' | 'FAILURE';
    /** 開始日時の範囲（両端を含む。日時）。 */
    readonly from?: string;
    readonly to?: string;
    readonly limit?: number;
    readonly cursor?: string;
  },
) {
  return api.request('/ingestion/logs', {
    query: { ...params },
    schema: IngestionLogListResponseSchema,
  });
}

export function listFederationLogs(
  api: ApiClient,
  params: { readonly limit?: number; readonly cursor?: string },
) {
  return api.request('/federation/logs', {
    query: { ...params },
    schema: FederationLogListResponseSchema,
  });
}

/** ハウス別の取り込みの記録（閲覧できるハウスの分だけ。一般ユーザー向け）。 */
export function listFacilityIngestionLogs(
  api: ApiClient,
  params: { readonly limit?: number; readonly cursor?: string },
) {
  return api.request('/ingestion/facility-logs', {
    query: { ...params },
    schema: FacilityIngestionLogListResponseSchema,
  });
}

/** ハウス別の連携の記録（閲覧できるハウスの分だけ。一般ユーザー向け）。 */
export function listFacilityFederationLogs(
  api: ApiClient,
  params: { readonly limit?: number; readonly cursor?: string },
) {
  return api.request('/federation/facility-logs', {
    query: { ...params },
    schema: FacilityFederationLogListResponseSchema,
  });
}
