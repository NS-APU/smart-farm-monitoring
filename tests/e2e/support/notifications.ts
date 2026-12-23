/**
 * 通知（UC-05、UC-10、UC-22、UC-24）の E2E の補助: 通知の発生（異常な環境の値・取り込みの失敗）と、API での確認・既読化。
 */

import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { advanceMinutes, api, apiOk } from './app.ts';
import { setFileServerMode } from './http-files.ts';
import { environmentData, merge, seed } from './viewpoint-scenarios.ts';

export interface ApiNotification {
  readonly notificationId: string;
  readonly kind: 'STATUS_CHANGE' | 'INGESTION_FAILURE';
  readonly viewpointId?: string;
  readonly equipmentId?: string;
  readonly sourceId?: string;
  /** 取り込みの失敗・停止の通知の、失敗した設備（先頭の最大 50 件）と総数。 */
  readonly failedEquipmentIds?: readonly string[];
  readonly failedEquipmentCount?: number;
  readonly status?: string;
  /** 状態変化の通知の、どちらの評価で出たか（現在・期間の評価。ADR-0033）。以前の通知は、持たない。 */
  readonly horizon?: 'SHORT' | 'LONG';
  readonly message: string;
  readonly createdAt: string;
  readonly readState: 'UNREAD' | 'READ';
  /** 通知に付いたメモの件数。 */
  readonly memoCount: number;
  /** 状態変化の通知だけ。経過と回復日時（D-42）。経過を示せないときは null。 */
  readonly progress?: {
    readonly changes: readonly { status: string; changedAt: string }[];
    readonly recovery: { recoveredAt: string; elapsedSeconds: number } | null;
  } | null;
}

/**
 * 温度 40℃（異常）の環境の値を入れて、評価する。環境適応性（環境センサーの「現在」）の通知が、設備単位で 1 件作られる（ハウスの通知ではない）。
 * 「期間の評価」（7 日の平均）は、過去の 20℃ の観測（「現在」の窓の外）で正常に保つ（通知は、評価の種類ごと。ADR-0033）。
 */
export async function seedAbnormalEnvironment(request: APIRequestContext): Promise<void> {
  await seedNormalEnvironmentPast(request);
  await seed(request, environmentData({ temperature: 40 }));
}

/**
 * 「期間の評価」（7 日の平均）を正常に保つ、過去の環境の値（温度・湿度・照度・CO2 の正常な値が 30 回分。48〜77 時間前で、
 * 「現在」の窓の外）を入れて、評価する。直近の値で「現在」だけを変えて、「現在」の通知を確かめるために使う
 * （通知は、評価の種類ごと。ADR-0033）。設備の登録日時は、早めない（データ活用度合いを変えない）。
 * 直近の 1 件が、異常の下限（例: CO2 3,000ppm）でも、7 日の平均は正常の範囲に収まる。
 * `equipmentId` を指定すると、その環境センサーの値にする（省略は、基本構成の環境センサー）。
 */
export async function seedNormalEnvironmentPast(
  request: APIRequestContext,
  equipmentId?: string,
): Promise<void> {
  const body = merge(...Array.from({ length: 30 }, (_, index) => environmentData({}, 48 + index)));
  await seed(
    request,
    equipmentId === undefined
      ? body
      : { observations: (body.observations ?? []).map((item) => ({ ...item, equipmentId })) },
    { alignEquipmentRegistration: false },
  );
}

/** ファイルサーバーを停止して、指定の取り込み元を取り込み、取り込み失敗の通知を作る（その後、ファイルサーバーを復旧する）。 */
export async function failIngestion(
  request: APIRequestContext,
  sourceIds: readonly string[],
): Promise<void> {
  await setFileServerMode(request, 'DOWN');
  for (const sourceId of sourceIds) {
    await apiOk(request, 'POST', `/ingestion/${sourceId}/run`);
  }
  await setFileServerMode(request, 'UP');
}

/**
 * 取り込みを回復させる（ファイルサーバーを復旧して、指定の取り込み元を取り込む）。
 * 同じ失敗が続く間は再通知しないため（ADR-0019 の D-38）、次の失敗を新しい出来事として通知させるには、回復の取り込みが要る。
 */
export async function recoverIngestion(
  request: APIRequestContext,
  sourceIds: readonly string[],
): Promise<void> {
  await setFileServerMode(request, 'UP');
  for (const sourceId of sourceIds) {
    await apiOk(request, 'POST', `/ingestion/${sourceId}/run`);
  }
}

/** 取り込み失敗と回復を繰り返し（回復のあとの失敗は、新しい出来事として通知される）、通知を count 件作る。 */
export async function failIngestionRepeatedly(
  request: APIRequestContext,
  count: number,
): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await setFileServerMode(request, 'DOWN');
    await apiOk(request, 'POST', '/ingestion/robot/run');
    await advanceMinutes(request, 61);
    await recoverIngestion(request, ['robot']);
  }
  await setFileServerMode(request, 'UP');
}

/** ログイン中の利用者の通知の一覧（API。新しい順）。 */
export async function listNotifications(
  request: APIRequestContext,
  query = '',
): Promise<ApiNotification[]> {
  const body = await apiOk<{ items: ApiNotification[] }>(
    request,
    'GET',
    `/notifications?limit=100${query}`,
  );
  return body.items;
}

/** 通知を API で既読にする（前提の用意）。 */
export async function markReadViaApi(
  request: APIRequestContext,
  notificationId: string,
): Promise<void> {
  const response = await api(request, 'POST', `/notifications/${notificationId}/read`);
  expect(response.status()).toBe(204);
}

/** 通知の一覧の画面の、行の数。 */
export async function rowCount(page: Page): Promise<number> {
  return page.getByTestId('notification-row').count();
}
