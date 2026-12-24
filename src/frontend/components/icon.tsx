/**
 * アイコン（自前の SVG。外部のアイコンライブラリ・フォントは使わない。ui-design-guidelines.md 7 章）。
 * 線幅・角丸・大きさをそろえる（24×24 の線のアイコン。線幅 1.8）。色は `currentColor`（文字の色）。
 * 装飾のため、読み上げの対象から外す（`aria-hidden`）。意味は、必ず、隣の文字が持つ。
 */

import type { ReactNode } from 'react';
import type { EvaluationStatus } from '@smart-farm/shared/constants/status';
import type { ViewpointId } from '@smart-farm/shared/constants/viewpoints';

const GLYPHS = {
  // 状態: 色だけに頼らず、形でも区別する（丸・三角・八角形・破線の丸）
  'status-normal': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.3 2.8 2.8L16.2 9.5" />
    </>
  ),
  'status-caution': (
    <>
      <path d="M12 3.5 21.5 20h-19z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.3" r="1" fill="currentColor" />
    </>
  ),
  'status-error': (
    <>
      <path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z" />
      <path d="M12 7.5v6" />
      <circle cx="12" cy="16.6" r="1.1" fill="currentColor" />
    </>
  ),
  'status-unknown': (
    <>
      <circle cx="12" cy="12" r="9" strokeDasharray="3.2 2.6" />
      <path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 1.9" />
      <circle cx="12" cy="17" r="1" fill="currentColor" />
    </>
  ),
  // 案内（情報）。状態ではないため、状態の 4 つの形とは別の形（丸 + i）にする
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5" />
      <circle cx="12" cy="7.8" r="1" fill="currentColor" />
    </>
  ),
  // パスワードの表示切替（目 / 斜線つきの目）。ボタンの名前は、ボタン側の aria-label が持つ
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
      <path d="m4 4 16 16" />
    </>
  ),
  // メニュー・設備・操作（文字と一緒に使う）
  'nav-dashboard': (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  'nav-entry': (
    <>
      <path d="M4 20h4.2L19.5 8.7a2 2 0 0 0 0-2.8l-1.4-1.4a2 2 0 0 0-2.8 0L4 15.8z" />
      <path d="m13.5 6.5 4 4" />
    </>
  ),
  // 入力済みデータ一覧（行のある書類）
  'nav-entry-list': (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2" />
      <path d="M8 8.5h8M8 12.5h8M8 16.5h5" />
    </>
  ),
  // 変更履歴（戻る矢印つきの時計）
  'nav-history': (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" />
      <path d="M4 4.5v4h4" />
      <path d="M12 8v4.5l3 1.8" />
    </>
  ),
  // 取り込みのログ（折り目のある書類）
  'nav-ingestion-logs': (
    <>
      <path d="M5 3.5h10l4 4v13H5z" />
      <path d="M15 3.5v4h4M8.5 12.5h7M8.5 16.5h4.5" />
    </>
  ),
  // 農業情報基盤連携（雲から外へ送る）
  'nav-federation': (
    <>
      <path d="M7.5 18a4 4 0 0 1-.7-7.9A5.5 5.5 0 0 1 17.4 9.4 4.3 4.3 0 0 1 17 18z" />
      <path d="M12 15.5v-5m0 0-2.2 2.2M12 10.5l2.2 2.2" />
    </>
  ),
  'nav-notifications': (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2H4.4z" />
      <path d="M10 21a2 2 0 0 0 4 0" />
    </>
  ),
  'nav-observations': (
    <>
      <path d="M8 6.5h12M8 12h12M8 17.5h12" />
      <circle cx="4" cy="6.5" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="17.5" r="1" fill="currentColor" />
    </>
  ),
  // 人の介入（作業する人と、はたらきかけを表す、人の上半身と矢印）
  'nav-interventions': (
    <>
      <circle cx="9" cy="7.5" r="3" />
      <path d="M3.5 20v-2a5.5 5.5 0 0 1 11 0v2" />
      <path d="M16.5 11.5h4m0 0-1.6-1.6m1.6 1.6-1.6 1.6" />
    </>
  ),
  // 歯車（8 つの歯。テーマの「ライト」の太陽と区別できる形）
  'nav-settings': (
    <>
      <path d="M10.2 4.9L10.7 2.5L13.3 2.5L13.8 4.9L15.8 5.7L17.8 4.4L19.6 6.2L18.3 8.2L19.1 10.2L21.5 10.7L21.5 13.3L19.1 13.8L18.3 15.8L19.6 17.8L17.8 19.6L15.8 18.3L13.8 19.1L13.3 21.5L10.7 21.5L10.2 19.1L8.2 18.3L6.2 19.6L4.4 17.8L5.7 15.8L4.9 13.8L2.5 13.3L2.5 10.7L4.9 10.2L5.7 8.2L4.4 6.2L6.2 4.4L8.2 5.7Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  // 設備（箱。家の形は、ホーム画面〔ダッシュボード〕を連想させるため使わない）
  'nav-equipment': (
    <>
      <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" />
      <path d="M4 7.5 12 12l8-4.5M12 12v9" />
    </>
  ),
  'nav-ingestion': (
    <>
      <path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4" />
    </>
  ),
  'nav-users': (
    <>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3 19.5c.7-3.3 3-5 6-5s5.3 1.7 6 5M16 5.6a3.2 3.2 0 0 1 0 5.8M18 14.8c1.7.6 2.8 2.1 3.2 4.4" />
    </>
  ),
  // テーマ（ヘッダーのメニュー。システム・ライト・ダーク）と、選択中の印
  'theme-system': (
    <>
      <rect x="3" y="4.5" width="18" height="12" rx="2" />
      <path d="M8.5 20h7M12 16.5V20" />
    </>
  ),
  'theme-light': (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
    </>
  ),
  'theme-dark': <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  // 更新（回る矢印。ダッシュボードの「更新」）
  refresh: (
    <>
      <path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9" />
      <path d="M18.5 3.5v4h-4M5.5 20.5v-4h4" />
    </>
  ),
  'nav-push': (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2H4.4z" />
      <path d="M10 21a2 2 0 0 0 4 0" />
      <path d="M12 3v1.5" />
    </>
  ),
  // 収穫（果実と葉。「収穫の情報」の本日のタイル）
  harvest: (
    <>
      <circle cx="12" cy="14" r="6.5" />
      <path d="M12 7.5c0-2 .6-3.3 1.8-4.3M12 7.5c-1.6-1.4-3.6-1.6-5-1 1 1.6 3 2.2 5 1" />
    </>
  ),
  // カレンダー（「収穫の情報」の今月のタイル）
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  // 並べ替え（表の列ヘッダー。昇順・降順・並べ替えの対象でない列）
  'sort-asc': <path d="M12 19V5M6 11l6-6 6 6" />,
  'sort-desc': <path d="M12 5v14M6 13l6 6 6-6" />,
  'sort-none': <path d="M8 9l4-4 4 4M8 15l4 4 4-4" />,
  menu: <path d="M4 6.5h16M4 12h16M4 17.5h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  // サイドメニューを閉じる（左向きの矢印と縦線「←|」）
  'sidebar-collapse': <path d="M20 5v14M15 12H4m5-5-5 5 5 5" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  // メモ（通知のメモがあるとき）
  memo: (
    <>
      <path d="M6 3.5h9l3.5 3.5v13.5H6z" />
      <path d="M9 11h6M9 14.5h6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.6" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </>
  ),
  // ブランド（ヘッダーのタイトル）。ログイン画面のイラストと同じ、ハウスとイチゴを、簡略にした形。public/icon.svg（favicon）と同じ形
  brand: (
    <>
      <path d="M2.5 20.5V12.5a9.5 9.5 0 0 1 19 0v8" />
      <path d="M1.5 20.5h21" />
      <path
        d="M12 20c-3.9-2-5.5-4.6-5.5-7 0-1.7 1.5-2.6 5.5-2.6s5.5.9 5.5 2.6c0 2.4-1.6 5-5.5 7z"
        fill="currentColor"
      />
      <path d="M12 9V6.4M12 9 9.2 7M12 9l2.8-2" />
    </>
  ),
} as const satisfies Record<string, ReactNode>;

/** 観点のアイコン。全観点に、1 つずつ持つ（観点を足したときに、型の検査で気づける）。 */
const VIEWPOINT_GLYPHS = {
  // 的
  harvestAccuracy: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
    </>
  ),
  // ストップウォッチ
  harvestSpeed: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 13.5V9.5M9.5 3h5M12 3v3M18.2 6.6l1.3-1.3" />
    </>
  ),
  // 温度計と葉
  environmentalAdaptability: (
    <>
      <path d="M9.5 5a2.5 2.5 0 0 1 5 0v8a4.2 4.2 0 1 1-5 0z" />
      <path d="M12 9.5v6" />
      <circle cx="12" cy="16.6" r="1.2" fill="currentColor" />
      <path d="M17.5 3.5c3 0 4 1.6 4 4.2-3 0-4.2-1.4-4-4.2z" />
    </>
  ),
  // 調整パネル（スライダー）
  operability: (
    <>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h10M18 17h2" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="16" cy="17" r="2" />
    </>
  ),
  // スパナ
  maintainability: (
    <path d="M15.5 4.2a4.6 4.6 0 0 0-4.3 6.2L4.4 17.2a1.9 1.9 0 0 0 2.7 2.7l6.8-6.8a4.6 4.6 0 0 0 6.2-4.3l-3.1 1.3-2.1-2.1z" />
  ),
  // コイン（円）
  costEfficiency: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.8 7.8 12 12l3.2-4.2M12 12v5M9.6 13.4h4.8M9.6 15.4h4.8" />
    </>
  ),
  // 盾とチェック
  safety: (
    <>
      <path d="M12 3l7 3v5.5c0 4.4-3 7.8-7 9.5-4-1.7-7-5.1-7-9.5V6z" />
      <path d="m9 12 2.2 2.2L15.4 10" />
    </>
  ),
  // 棒グラフ
  dataUtilization: (
    <>
      <rect x="4" y="11" width="4" height="9" rx="1" />
      <rect x="10" y="4" width="4" height="16" rx="1" />
      <rect x="16" y="8" width="4" height="12" rx="1" />
    </>
  ),
  // バッテリー
  durability: (
    <>
      <rect x="3" y="8" width="16" height="9" rx="2" />
      <path d="M21 11v3M6.5 11v3M10 11v3M13.5 11v3" />
    </>
  ),
  // 笑顔
  satisfaction: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="9" cy="10" r="1" fill="currentColor" />
      <circle cx="15" cy="10" r="1" fill="currentColor" />
      <path d="M8 14.2c1 1.8 2.4 2.8 4 2.8s3-1 4-2.8" />
    </>
  ),
} as const satisfies Record<ViewpointId, ReactNode>;

export type IconName = keyof typeof GLYPHS;

/** ステータスごとのアイコン。 */
export const STATUS_ICON: Readonly<Record<EvaluationStatus, IconName>> = {
  NORMAL: 'status-normal',
  CAUTION: 'status-caution',
  ERROR: 'status-error',
  UNKNOWN: 'status-unknown',
};

function Svg(props: {
  readonly name: string;
  readonly size: number;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <svg
      className="icon"
      data-icon={props.name}
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {props.children}
    </svg>
  );
}

export function Icon(props: { readonly name: IconName; readonly size?: number }): ReactNode {
  return (
    <Svg name={props.name} size={props.size ?? 18}>
      {GLYPHS[props.name]}
    </Svg>
  );
}

/**
 * 観点のアイコン（枠つき）。観点の名前の隣に置く。色は、状態の色と混ぜず、中立の 1 色にする。
 * 識別は `data-icon="viewpoint-<観点の ID>"`。
 */
export function ViewpointIcon(props: {
  readonly viewpointId: ViewpointId;
  readonly size?: number;
}): ReactNode {
  return (
    <span className="viewpoint-icon">
      <Svg name={`viewpoint-${props.viewpointId}`} size={props.size ?? 24}>
        {VIEWPOINT_GLYPHS[props.viewpointId]}
      </Svg>
    </span>
  );
}
