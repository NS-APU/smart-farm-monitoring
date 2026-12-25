/**
 * 評価の観点（10観点）。表示順は evaluation.md 1章、識別子は data-dictionary.md 8.1 に従う。
 * 観点ごとのメトリクス・判断基準の本体は backend のドメイン層（docs/10_design/viewpoint/）。
 */

import {
  DEFAULT_PERIOD_DAYS,
  STATUS_BASIS_PERIOD_DAYS,
  type EquipmentType,
  type PeriodDays,
} from './status.ts';

export const VIEWPOINT_IDS = [
  'harvestAccuracy',
  'harvestSpeed',
  'environmentalAdaptability',
  'operability',
  'maintainability',
  'costEfficiency',
  'safety',
  'dataUtilization',
  'durability',
  'satisfaction',
] as const;
export type ViewpointId = (typeof VIEWPOINT_IDS)[number];

/** 観点の対象。評価の運用面（OPERATION）はハウス単位で評価する（暫定。FR-5.3）。 */
export type ViewpointTarget = 'ROBOT' | 'HOUSE' | 'OPERATION';

export interface ViewpointMeta {
  readonly id: ViewpointId;
  readonly name: string;
  readonly target: ViewpointTarget;
}

/** 表示順に並べている。 */
export const VIEWPOINTS: readonly ViewpointMeta[] = [
  { id: 'harvestAccuracy', name: '収穫精度', target: 'ROBOT' },
  { id: 'harvestSpeed', name: '収穫速度', target: 'ROBOT' },
  { id: 'environmentalAdaptability', name: '環境適応性', target: 'HOUSE' },
  { id: 'operability', name: '操作性', target: 'ROBOT' },
  { id: 'maintainability', name: 'メンテナンス性', target: 'ROBOT' },
  { id: 'costEfficiency', name: 'コスト効率', target: 'ROBOT' },
  { id: 'safety', name: '安全性', target: 'ROBOT' },
  { id: 'dataUtilization', name: 'データ活用度合い', target: 'OPERATION' },
  { id: 'durability', name: '耐久性', target: 'ROBOT' },
  { id: 'satisfaction', name: '満足度', target: 'OPERATION' },
];

const VIEWPOINT_BY_ID: ReadonlyMap<string, ViewpointMeta> = new Map(
  VIEWPOINTS.map((viewpoint) => [viewpoint.id, viewpoint]),
);

export function findViewpointMeta(viewpointId: string): ViewpointMeta | undefined {
  return VIEWPOINT_BY_ID.get(viewpointId);
}

/**
 * 「現在」（短期の評価）の窓の種類（ADR-0028 の D-1）。画面が、「現在」の見出しの基準（最新の値）を示すために使う。
 * 「現在」を持たない観点は、キーがない。観点の定義（backend の `shortWindow`）と一致することを、テストで確かめる。
 * - LATEST: 最新の値
 * 収穫精度の「本日」の窓（CALENDAR_DAY）は、収穫精度の「現在」をやめたため、なくした。
 */
export type ShortWindowKind = 'LATEST';

export const SHORT_WINDOW_KIND_BY_VIEWPOINT: Readonly<
  Partial<Record<ViewpointId, ShortWindowKind>>
> = {
  harvestSpeed: 'LATEST',
  environmentalAdaptability: 'LATEST',
};

/**
 * 重点 2 観点（収穫速度・環境適応性。表示順）。「現在」（短期の評価）を持つ観点で、ダッシュボードの「現在」セクションに、
 * 大きなカードで示す（ADR-0028 の D-1）。「現在」の窓を持つ観点の定義から導く。
 */
export const KEY_VIEWPOINT_IDS: readonly ViewpointId[] = VIEWPOINT_IDS.filter(
  (id) => SHORT_WINDOW_KIND_BY_VIEWPOINT[id] !== undefined,
);

/** 「現在」（短期の評価）を持つ観点（重点 2 観点）か。通知は、「現在」と「期間の評価」ごとに判定する（ADR-0033）。 */
export function isKeyViewpoint(viewpointId: string): boolean {
  return KEY_VIEWPOINT_IDS.some((id) => id === viewpointId);
}

/** 満足度の入力対象となる観点（満足度以外の9観点）。 */
export const SATISFACTION_TARGET_VIEWPOINT_IDS: readonly ViewpointId[] = VIEWPOINT_IDS.filter(
  (id) => id !== 'satisfaction',
);

/** 満足度の既定の長期の期間（日）。月に 1 回の入力が、期間におおむね 1 回入る長さ（D-18）。 */
export const SATISFACTION_DEFAULT_PERIOD_DAYS: PeriodDays = 30;

/**
 * 観点の表示の既定の長期の期間（日）。期間を選ばないときの表示（ダッシュボード・観点の詳細・推移）に使う。
 * 満足度も、ほかの観点も、30 日（共通の既定）。期間を選んだときは、観点によらず、選んだ期間で評価する。
 * 最終ステータス（通知・連携・変化の記録の基準）の期間は、別（`statusPeriodDays`）。
 */
export function defaultPeriodDays(viewpointId: string): PeriodDays {
  return viewpointId === 'satisfaction' ? SATISFACTION_DEFAULT_PERIOD_DAYS : DEFAULT_PERIOD_DAYS;
}

/**
 * 観点の最終ステータス（通知・連携・変化の記録の基準）に使う長期の期間（日）。表示の既定（`defaultPeriodDays`）とは別。
 * 満足度は 30 日（月に 1 回の入力が、期間におおむね 1 回入る長さ。D-18）、ほかの観点は 7 日（直近の悪化を、早く通知するため）。
 */
export function statusPeriodDays(viewpointId: string): PeriodDays {
  return viewpointId === 'satisfaction'
    ? SATISFACTION_DEFAULT_PERIOD_DAYS
    : STATUS_BASIS_PERIOD_DAYS;
}

/**
 * 設備の種別ごとに表示・評価する観点（暫定。FR-5.3、ADR-0017 の D-19）。
 * ハウス: 全観点、ロボット: ロボットの観点、センサー: 環境適応性のみ。
 */
export function viewpointsForEquipmentType(equipmentType: EquipmentType): readonly ViewpointMeta[] {
  switch (equipmentType) {
    case 'FACILITY':
      return VIEWPOINTS;
    case 'ROBOT':
      return VIEWPOINTS.filter((viewpoint) => viewpoint.target === 'ROBOT');
    case 'SENSOR':
      return VIEWPOINTS.filter((viewpoint) => viewpoint.id === 'environmentalAdaptability');
  }
}
