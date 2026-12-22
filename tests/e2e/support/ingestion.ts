/**
 * 取り込み（SC-11。UC-15、UC-16）の画面操作の補助。接続は、設備ごと（ADR-0026）。SC-11 は、取り込み元（ロボット・環境センサー）を
 * タブで切り替え、選んだ取り込み元のカードに、設備ごとの表（自動取り込み・最終の実行・最後にデータが取れた日時・即時取得など）を持つ。
 * 接続・認証情報の入力と接続テストは、設備のダイアログ（SC-10。UC-15 の E2E）で行う。
 */

import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { apiOk, setEquipmentAutoIngest } from './app.ts';
import { openConnectionSettings } from './pages.ts';

export type SourceId = 'robot' | 'environment-sensor';

export const SOURCE_NAMES: Readonly<Record<SourceId, string>> = {
  robot: 'ロボットデータ',
  'environment-sensor': '環境センサーデータ',
};

/** 取り込み元のカード。 */
export const sourceCard = (page: Page, sourceId: SourceId): Locator =>
  page.getByTestId(`source-${sourceId}`);

/** 取り込みのログの行（新しい順）。 */
export const logRows = (page: Page): Locator => page.getByTestId('ingestion-log-row');

/** 連携の結果の行（新しい順）。 */
export const federationRows = (page: Page): Locator => page.getByTestId('federation-log-row');

/**
 * 取り込み元のタブを選ぶ（取り込み状況は、取り込み元をタブで切り替える。選んだタブは、URL のクエリ `source` に残る）。
 * すでに選んでいれば、何もしない。そのタブのカードが現れるまで待つ。
 */
export async function openSource(page: Page, sourceId: SourceId): Promise<void> {
  const tab = page.getByRole('tab', { name: SOURCE_NAMES[sourceId] });
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(sourceCard(page, sourceId)).toBeVisible();
}

/** 「すべての設備を即時取得」（取り込み元全体）を実行し、結果の表示を待つ。 */
export async function runNow(page: Page, sourceId: SourceId): Promise<Locator> {
  await openSource(page, sourceId);
  const card = sourceCard(page, sourceId);
  await card.getByRole('button', { name: 'すべての設備を即時取得' }).click();
  const result = page.getByTestId(`result-${sourceId}`);
  await expect(result).toBeVisible();
  return result;
}

/** 設備の行の「即時取得」（その設備だけを取り込む）を実行し、そのタブの結果の表示を待つ。 */
export async function runEquipmentNow(
  page: Page,
  sourceId: SourceId,
  equipmentId: string,
): Promise<Locator> {
  await openSource(page, sourceId);
  await page.getByTestId(`equipment-run-button-${equipmentId}`).click();
  const result = page.getByTestId(`result-${sourceId}`);
  await expect(result).toBeVisible();
  return result;
}

/** 設備ごとの表の行（`equipment-run-<設備 ID>`）。 */
export const equipmentRow = (page: Page, equipmentId: string): Locator =>
  page.getByTestId(`equipment-run-${equipmentId}`);

/**
 * 設備の接続テストを実行し、結果の表示を待つ。接続テストは、設備の「接続設定」のダイアログで行う（取り込み状況の表にはない）。
 * 設備の「接続設定」のダイアログを開き（取り込み状況の「接続設定」のリンクと同じ URL）、ダイアログの「接続テスト」を押す。
 * 結果は、ダイアログの結果の欄（`equipment-connection-result`）。ダイアログは、開いたまま。取り込み状況へ戻るときは、`openIngestion` で開き直す。
 */
export async function testEquipmentConnection(page: Page, equipmentId: string): Promise<Locator> {
  await openConnectionSettings(page, equipmentId);
  await page.getByTestId('equipment-connection-test').click();
  const result = page.getByTestId('equipment-connection-result');
  await expect(result).toBeVisible();
  return result;
}

/** 取り込みの実行の概要（ジョブの応答のうち、試験で見る項目）。 */
export interface IngestionRunResult {
  readonly result: string;
  readonly filesProcessed: number;
  readonly recordCount: number;
  readonly attempts: number;
}

/** 取り込み元の種別に対応する設備の種別。 */
const EQUIPMENT_TYPE_OF_SOURCE: Readonly<Record<SourceId, string>> = {
  robot: 'ROBOT',
  'environment-sensor': 'SENSOR',
};

/**
 * 取り込みを、ジョブの経路（JB-01。通信の上限 30 秒・試行 3 回・待ち 1 秒の基準）で実行する。手動の実行（API の経路。通信の上限 10 秒・再試行なし）と違い、
 * 再試行する。他方の取り込み元の設備は、自動取り込みを無効にして、実行の対象から外す（失敗の記録・通知を、この取り込み元だけにするため）。
 * 返すのは、この取り込み元の実行の概要（取得間隔が来ていなければ、undefined）。
 */
export async function runIngestionJob(
  request: APIRequestContext,
  sourceId: SourceId,
): Promise<IngestionRunResult | undefined> {
  const tree = await apiOk<{
    facilities: {
      facility: { equipmentId: string; equipmentType: string };
      children: { equipmentId: string; equipmentType: string }[];
    }[];
  }>(request, 'GET', '/equipment');
  const others = tree.facilities
    .flatMap((entry) => entry.children)
    .filter((item) => ['ROBOT', 'SENSOR'].includes(item.equipmentType))
    .filter((item) => item.equipmentType !== EQUIPMENT_TYPE_OF_SOURCE[sourceId]);
  for (const item of others) {
    await setEquipmentAutoIngest(request, item.equipmentId, false);
  }
  const response = await apiOk<{ jobId: string; summaries: IngestionRunResult[] }>(
    request,
    'POST',
    '/dev/jobs/JB-01/run',
    {},
  );
  return response.summaries[0];
}
