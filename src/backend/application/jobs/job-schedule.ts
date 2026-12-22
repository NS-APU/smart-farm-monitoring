/**
 * ジョブの実行間隔と、Lambda での実行の時間の定数。ローカルのスケジューラ（scheduler.ts）と、IaC（EventBridge のスケジュール。
 * infra/lib/evaluation-stack.ts）が、同じ値を使う。IaC から読み込まれるため、依存を持たない。
 */

import type { JobId } from './job-runner.ts';

export interface SchedulePlan {
  readonly jobId: JobId;
  readonly intervalMinutes: number;
}

/**
 * 既定の実行間隔（暫定）。JB-01 は、取り込み元ごとの取得間隔を、ジョブの中で判定する。
 * JB-02 は、データの途絶を「不明」へ反映するための定期の評価。
 */
export const DEFAULT_SCHEDULE: readonly SchedulePlan[] = [
  { jobId: 'JB-01', intervalMinutes: 1 },
  { jobId: 'JB-02', intervalMinutes: 5 },
  { jobId: 'JB-03', intervalMinutes: 5 },
  { jobId: 'JB-04', intervalMinutes: 1 },
  { jobId: 'JB-05', intervalMinutes: 1 },
];

/** ジョブの Lambda のタイムアウト（秒）の初期値。実行時間の実測による調整は。 */
export const JOB_LAMBDA_TIMEOUT_SECONDS = 300;

/**
 * ジョブのロックの期限（ミリ秒）。Lambda のタイムアウトより長くする（実行中に、期限が切れて、次の実行が始まらないように）。
 * 実行が異常終了して、ロックが解放されなくても、この時間が過ぎれば、次の実行が取れる。
 */
export const JOB_LEASE_MS = (JOB_LAMBDA_TIMEOUT_SECONDS + 60) * 1000;

/**
 * ジョブの期限の余裕（ミリ秒）。Lambda の残り時間から、この時間を引いた時刻を、ジョブの期限にする（deadline.ts）。
 * 期限のあとに、取り込みログ（持ち越しの記録を含む）・実行の記録・停止の通知の判定・ロックの解放を行う時間として、10 秒を確保する
 * （仮定。これらは、DynamoDB への少数の書き込みで、通常は 1 秒に収まる。実測は未確認）。
 */
export const JOB_DEADLINE_MARGIN_MS = 10_000;
