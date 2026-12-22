/**
 * 通知の規則（FR-7.1, FR-7.3、architecture.md 8章、ADR-0019。純粋関数）。
 * - 観点のステータスが「注意」「異常」に悪化したときに通知する。改善（異常 → 注意）は通知しない（D-42）
 * - 「不明」は通知せず、状態の変化とみなさない（直前の「不明でない」状態と比べる。D-37）
 * - 「正常が一定時間（既定 15 分）続いたあとの悪化」を、新しい出来事として通知する。短い行き来は、同じ出来事（D-38）。
 *   同じ出来事の中では、それまでに通知した重大度より重いときだけ通知する
 * - 取り込みの失敗・停止の通知は、同じ失敗の項目（種類・設備・理由）が続く間は、再通知しない。新しい項目があるとき、回復のあとの再失敗のときに通知する（D-38）。
 *   連携の期限切れの通知だけが、同じキーで 60 分に 1 件
 */

import {
  STATUS_LABELS,
  type EquipmentType,
  type EvaluationStatus,
  type Horizon,
} from '@smart-farm/shared/constants/status';
import { findViewpointMeta } from '@smart-farm/shared/constants/viewpoints';
import { MS_PER_MINUTE } from '@smart-farm/shared/time';

/** 同じ重複抑制のキーの通知を繰り返さない期間（分）。取り込みの失敗・停止、連携の期限切れの通知に使う（D-38）。 */
export const DEFAULT_SUPPRESSION_MINUTES = 60;

/**
 * 「正常が続いたあとの悪化」を、新しい出来事とみなす、正常が続いた時間（分）の既定。評価の周期（5 分）の 3 回分（D-38）。
 */
export const DEFAULT_RECURRENCE_AFTER_NORMAL_MINUTES = 15;

/** 状態の変化の履歴の 1 件（古い順に並べる。changedAt は ISO 8601）。 */
export interface StatusHistoryEntry {
  readonly status: EvaluationStatus;
  readonly changedAt: string;
}

export interface StatusChangeDecisionInput {
  /** 観点の最終ステータスの変化の履歴（古い順。「不明」を含んでよい。今回の変化は含めない）。 */
  readonly history: readonly StatusHistoryEntry[];
  /** 新しいステータス。 */
  readonly next: EvaluationStatus;
  /** 変化した日時（いま）。 */
  readonly now: Date;
  /** 正常が、この時間（分）以上続いたあとの悪化を、新しい出来事とみなす。 */
  readonly recurrenceMinutes?: number;
}

/** 重大度（通知するかの比較に使う）。「注意」より「異常」が重い。 */
const SEVERITY: Readonly<Record<EvaluationStatus, number>> = {
  UNKNOWN: 0,
  NORMAL: 0,
  CAUTION: 1,
  ERROR: 2,
};

/**
 * 状態の変化を、通知するか（D-37・D-38・D-42）。履歴から、「不明」を除いた時系列で判定する。
 * - 通知の対象は、新しいステータスが「注意」「異常」で、直前（「不明」を除く）より悪化したときだけ。履歴がなければ、通知する
 * - 直前が「正常」で、正常が `recurrenceMinutes` 以上続いていれば、新しい出来事として通知する
 * - それ以外は、同じ出来事の中の変化。出来事の区切りは、`recurrenceMinutes` 以上続いた正常。
 *   この出来事で、すでに、同じか、より重い重大度に達していれば、通知しない（行き来を繰り返さない）
 */
export function isNotifiableStatusChange(input: StatusChangeDecisionInput): boolean {
  const { next, now } = input;
  if (next !== 'CAUTION' && next !== 'ERROR') {
    return false;
  }
  const recurrenceMs =
    (input.recurrenceMinutes ?? DEFAULT_RECURRENCE_AFTER_NORMAL_MINUTES) * MS_PER_MINUTE;
  const timeline = input.history
    .filter((entry) => entry.status !== 'UNKNOWN')
    .map((entry) => ({ status: entry.status, at: Date.parse(entry.changedAt) }))
    .sort((left, right) => left.at - right.at);
  const last = timeline.at(-1);
  if (last === undefined) {
    return true;
  }
  if (last.status === 'NORMAL' && now.getTime() - last.at >= recurrenceMs) {
    return true;
  }

  // いまの出来事で、すでに達した最も重い重大度を求める（新しい方から、出来事の区切りまでさかのぼる）
  let reached = 0;
  for (let index = timeline.length - 1; index >= 0; index -= 1) {
    const entry = timeline[index];
    const following = timeline[index + 1];
    if (entry === undefined) {
      break;
    }
    if (entry.status === 'NORMAL') {
      // この正常が、一定時間以上続いたあとに悪化していれば、ここが出来事の区切り
      if (following !== undefined && following.at - entry.at >= recurrenceMs) {
        break;
      }
      continue;
    }
    reached = Math.max(reached, SEVERITY[entry.status]);
  }
  return SEVERITY[next] > reached;
}

/**
 * 観点の状態の変化の通知の単位か（D-19 の論点 3。ADR-0019）。通知の単位は、データを持つ設備（ロボット・センサー）。
 * ハウスの結果のうち、ロボットの観点・環境適応性は、配下の設備の最も悪い結果（集約）のため、通知しない
 * （設備の通知と、同じ事象で二重になるため）。運用面の観点（データ活用度合い・満足度）は、ハウス単位の評価で、
 * ハウスの結果そのものを通知する（手動入力の漏れは、データ活用度合いの観点が知らせる。D-37）。
 * 通知しない変化も、状態の変化の履歴・連携キューには残す。
 */
export function isStatusChangeNotificationUnit(
  equipmentType: EquipmentType,
  viewpointId: string,
): boolean {
  return equipmentType !== 'FACILITY' || findViewpointMeta(viewpointId)?.target === 'OPERATION';
}

export function buildStatusChangeDedupKey(
  viewpointId: string,
  equipmentId: string,
  status: EvaluationStatus,
): string {
  return `STATUS_CHANGE#${viewpointId}#${equipmentId}#${status}`;
}

/** 取り込みの通知の状況: FAILURE（取り込みの失敗）／STOPPED（新しいデータが届かない。無音の停止）。 */
export type IngestionNotificationSituation = 'FAILURE' | 'STOPPED';

export function buildIngestionFailureDedupKey(
  sourceId: string,
  situation: IngestionNotificationSituation = 'FAILURE',
): string {
  // 失敗の通知のキーは、従来のまま（保存済みの通知との重複抑制を保つ）
  return situation === 'FAILURE'
    ? `INGESTION_FAILURE#${sourceId}`
    : `INGESTION_STOPPED#${sourceId}`;
}

/**
 * 取り込みの失敗・停止の通知の「失敗の項目」のキー（重複の抑制の単位。D-38）。
 * 表示の文言（設備の名前・件数）ではなく、種類・設備・理由の区分から作る。同じ項目が続く間は、再通知しない。
 */
export const ingestionFailureKey = {
  /** ファイルの一覧を取得できなかった（取り込み元全体）。`reason` は、利用者に見せる固定の理由。 */
  listing: (reason: string): string => `LISTING:${reason}`,
  /** 想定外のエラー。 */
  unexpected: (): string => 'UNEXPECTED',
  /** ファイル単位の失敗（読み取り・形式・大きさ）。 */
  file: (kind: string): string => `FILE:${kind}`,
  /** 設備ごとの接続・認証などの失敗。 */
  equipment: (equipmentId: string, reason: string): string => `EQUIPMENT:${equipmentId}:${reason}`,
  /** データ取得の停止（新しいデータが届かない設備）。 */
  stoppedEquipment: (equipmentId: string): string => `EQUIPMENT:${equipmentId}`,
};

/** 設備ごとの失敗の項目（`equipment`・`stoppedEquipment`）のキーから、設備の ID を取り出す。設備の項目でなければ undefined。 */
export function equipmentIdOfIngestionFailureKey(key: string): string | undefined {
  const prefix = 'EQUIPMENT:';
  return key.startsWith(prefix) ? key.slice(prefix.length).split(':')[0] : undefined;
}

/** いま失敗している項目のうち、記録（すでに通知した項目）にない、新しい項目（重複なし）。あれば、通知する。 */
export function newIngestionFailureKeys(
  known: readonly string[],
  current: readonly string[],
): string[] {
  const knownKeys = new Set(known);
  return [...new Set(current)].filter((key) => !knownKeys.has(key));
}

/**
 * 回復を反映した、記録に残す項目。いま失敗している項目（`active`）と、調べていない範囲の項目（`covers` が false）は残し、
 * 調べた範囲で失敗していない項目は消す（回復）。
 */
export function remainingIngestionFailureKeys(
  known: readonly string[],
  active: ReadonlySet<string>,
  covers: (key: string) => boolean,
): string[] {
  return known.filter((key) => active.has(key) || !covers(key));
}

/** 抑制の期間の開始時刻。この時刻より新しい通知があれば、期間内（`isWithinSuppression` と同じ境界。ちょうど同じ時刻は、期間の外）。 */
export function suppressionWindowStart(now: Date, suppressionMinutes: number): Date {
  return new Date(now.getTime() - suppressionMinutes * MS_PER_MINUTE);
}

/** 抑制の期間内か（直近の同じキーの通知の日時から、抑制の期間が過ぎていなければ true）。 */
export function isWithinSuppression(
  lastCreatedAt: Date | null,
  now: Date,
  suppressionMinutes: number,
): boolean {
  if (lastCreatedAt === null) {
    return false;
  }
  return now.getTime() - lastCreatedAt.getTime() < suppressionMinutes * MS_PER_MINUTE;
}

/** 通知の本文に示す、どちらの評価で出た通知かの呼び方（画面の「現在」「期間の評価」と同じ）。 */
const STATUS_CHANGE_HORIZON_LABELS: Readonly<Record<Horizon, string>> = {
  SHORT: '現在',
  LONG: '期間の評価',
};

/** 古いデータで判定した「現在」の通知に、評価の種類の欄へ添える語（画面のタグ「古いデータ」と同じ）。 */
const STALE_DATA_LABEL = '古いデータ';

/**
 * 通知のもとにする評価を選ぶ（ADR-0028 の D-1）。通知するステータス（`status`。「現在」「期間の評価」のうち「不明」を除いた悪い方）が
 * 「現在」のものなら「現在」、そうでなければ「期間の評価」。**同じ悪さのときは「現在」**（画面の推奨アクションの帯と同じ）。
 * 「現在」を持たない観点は、短期の結果がない（`shortStatus` が null）ため、常に「期間の評価」。
 */
export function selectStatusChangeHorizon(
  status: EvaluationStatus,
  shortStatus: EvaluationStatus | null,
): Horizon {
  return shortStatus === status ? 'SHORT' : 'LONG';
}

export interface StatusChangeMessageInput {
  readonly viewpointName: string;
  readonly equipmentName: string;
  readonly status: EvaluationStatus;
  /** どちらの評価で出た通知か（診断メッセージは、その評価のもの）。 */
  readonly horizon: Horizon;
  /** 古いデータで判定した「現在」か（`horizon` が「現在」のときだけ使う。評価の種類の欄に「古いデータ」を添える）。省略は、古くない。 */
  readonly basisStale?: boolean | undefined;
  readonly diagnosticMessage: string;
  /** 判断基準の変更の再評価で出た変化か。本文に「判断基準の変更による」を示す。省略は、通常の変化。 */
  readonly criteriaChange?: boolean | undefined;
}

/** 判断基準の変更による状態変化の通知に、評価の種類のあとへ添える語。 */
const CRITERIA_CHANGE_LABEL = '判断基準の変更による';

/**
 * 通知には、ステータス・観点名・対象の設備・評価の種類・診断メッセージを含める（FR-7.1）。
 * 評価の種類は、Web Push の本文の切り詰め（先頭から）で消えないよう、設備名のあとに置く。
 * 判断基準の変更による変化には、評価の種類のあとに「（判断基準の変更による）」を添える（D-24）。
 */
export function buildStatusChangeMessage(input: StatusChangeMessageInput): string {
  const horizonLabel =
    input.horizon === 'SHORT' && input.basisStale === true
      ? `${STATUS_CHANGE_HORIZON_LABELS.SHORT}・${STALE_DATA_LABEL}`
      : STATUS_CHANGE_HORIZON_LABELS[input.horizon];
  const cause = input.criteriaChange === true ? `（${CRITERIA_CHANGE_LABEL}）` : '';
  return `【${STATUS_LABELS[input.status]}】${input.viewpointName}（${input.equipmentName}）［${horizonLabel}］${cause}: ${input.diagnosticMessage}`;
}

/** 連携の期限切れの通知の重複抑制のキー（種類ごとに 1 つ。60 分に 1 件）。 */
export function buildFederationExpiredDedupKey(): string {
  return 'FEDERATION_EXPIRED';
}

/** 連携の期限切れの通知の本文。件数は含めない（抑制の間の分は、連携のログに残るため）。 */
export function buildFederationExpiredMessage(expiryDays: number): string {
  return `【連携の期限切れ】農業情報基盤に ${String(expiryDays)} 日以上送れなかった項目を、破棄しました。連携のログを確認してください`;
}

export function buildIngestionFailureMessage(
  sourceName: string,
  reason: string,
  situation: IngestionNotificationSituation = 'FAILURE',
): string {
  const label = situation === 'FAILURE' ? 'データ取得失敗' : 'データ取得停止';
  return `【${label}】${sourceName}: ${reason}`;
}
