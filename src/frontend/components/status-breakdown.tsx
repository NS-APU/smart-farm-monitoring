/**
 * 「期間の評価」の内訳（ドーナツ＋表。SC-02。Issue #605。ADR-0028 の D-2）。10 観点すべてを、それぞれの「期間の評価」の状態で数えた結果。
 * - ドーナツ（自前の SVG。依存を増やさない）: 12 時から時計回りに、正常 → 注意 → 異常 → 不明。0 件の扇形は描かない。扇形に文字は載せない。
 *   不明は斜線で塗る（色の差だけに頼らない）。中央に総数と「観点」。SVG は aria-hidden（表が同じ内容を伝える）
 * - 表: 状態（アイコン＋状態名）・件数・割合・意味（`STATUS_MEANINGS`。「状態の見かた」の代わり。#619）。色が見えなくても、表で読める。
 *   見える見出しはない（表の名前は、読み上げ用の caption）。表は、ドーナツの残りの幅いっぱいに広げる（意味の列が折り返して広がる）
 * - 吹き出し: 扇形・表の行にホバー、行にフォーカス、タップで、その状態に該当する観点の名前の一覧だけを示す（リンクにしない。0 件は「該当なし」）。
 *   扇形と行は同じ状態を指し、同じ吹き出しを開き、一緒に強調する。WCAG 1.4.13: 吹き出しの上へ動かしても消えない・Esc で閉じられる・
 *   外側のタップで閉じる。読み上げは、行の説明（aria-describedby）。吹き出しが閉じていても、読み上げ用のテキストは残す。
 * - キーボード: Tab の停止点は、表の行だけ（扇形は、停止点にしない）。
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  EVALUATION_STATUSES,
  STATUS_LABELS,
  STATUS_MEANINGS,
  type EvaluationStatus,
} from '@smart-farm/shared/constants/status';
import type { StatusCounts } from '@smart-farm/shared/schemas/evaluation';
import { MESSAGES } from '../i18n/messages.ts';
import { Icon, STATUS_ICON } from './icon.tsx';
import {
  DONUT_CENTER,
  DONUT_SIZE,
  donutSegments,
  percentOf,
  totalOf,
} from './status-breakdown-model.ts';

/** マウスが、扇形・行・吹き出しから離れてから、吹き出しを閉じるまでの待ち（隣の吹き出しへ動けるように。WCAG 1.4.13 のホバーできる）。 */
const CLOSE_DELAY_MS = 200;
/** 斜線の模様の 1 周期（SVG の単位）。 */
const HATCH_PERIOD = 8;

/** ホバーで開閉する入力（マウス・ペン）か。タッチは、タップ（click）で切り替える。 */
function isHoverPointer(pointerType: string | null): boolean {
  return pointerType === 'mouse' || pointerType === 'pen';
}

/** SVG の `url(#id)` に使える ID（useId の記号を除く）。 */
function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, '');
}

export function StatusBreakdown(props: {
  readonly counts: StatusCounts;
  /** 状態ごとの観点の名前（「期間の評価」のカードの表示順）。 */
  readonly viewpointNames: Readonly<Record<EvaluationStatus, readonly string[]>>;
}): ReactNode {
  const { counts, viewpointNames } = props;
  const { dashboard } = MESSAGES;
  const total = totalOf(counts);
  const segments = donutSegments(counts);
  const baseId = safeId(useId());
  const hatchId = `${baseId}-hatch`;

  /** 吹き出しを開いている状態（同時に 1 つ。扇形・行の強調も、これに従う）。 */
  const [openStatus, setOpenStatus] = useState<EvaluationStatus | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 直近の押下の入力の種類。タッチのタップと、マウスのクリックで、click の扱いを分ける。 */
  const pointerType = useRef<string | null>(null);
  /** ポインターで押している間（タップ・クリックで、行にフォーカスが移る間）は、フォーカスでは開かない。続く click が切り替えるため。 */
  const pressing = useRef(false);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  const open = useCallback(
    (status: EvaluationStatus) => {
      cancelClose();
      setOpenStatus(status);
    },
    [cancelClose],
  );
  const toggle = useCallback(
    (status: EvaluationStatus) => {
      cancelClose();
      setOpenStatus((current) => (current === status ? null : status));
    },
    [cancelClose],
  );
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setOpenStatus(null);
    }, CLOSE_DELAY_MS);
  }, [cancelClose]);

  useEffect(() => cancelClose, [cancelClose]);

  // 開いている間だけ、Esc（マウスを動かさなくても閉じられる）と、外側のタップで閉じる
  const isOpen = openStatus !== null;
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpenStatus(null);
      }
    };
    const onPointerDown = (event: globalThis.PointerEvent): void => {
      if (!(event.target instanceof Node) || rootRef.current?.contains(event.target) !== true) {
        setOpenStatus(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOpen]);

  /** 扇形と行に共通の操作: ホバー（マウス・ペン）・タップ・クリック。 */
  const pointerHandlers = (status: EvaluationStatus) => ({
    onPointerEnter: (event: PointerEvent): void => {
      if (isHoverPointer(event.pointerType)) {
        open(status);
      }
    },
    onPointerLeave: (event: PointerEvent): void => {
      if (isHoverPointer(event.pointerType)) {
        scheduleClose();
      }
    },
    onPointerDown: (event: PointerEvent): void => {
      pointerType.current = event.pointerType;
      pressing.current = true;
    },
    onClick: (): void => {
      const type = pointerType.current;
      pointerType.current = null;
      pressing.current = false;
      // マウスは、ホバーで開いているため、クリックでは閉じない。タッチ（と、ポインターを経ない操作）は、開閉を切り替える
      if (isHoverPointer(type)) {
        open(status);
      } else {
        toggle(status);
      }
    },
  });

  const isActive = (status: EvaluationStatus): boolean => openStatus === status;

  return (
    <div
      className="breakdown"
      data-testid="breakdown"
      data-active={openStatus ?? undefined}
      ref={rootRef}
    >
      <svg
        className="breakdown-donut"
        data-testid="breakdown-donut"
        viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
        width={DONUT_SIZE}
        height={DONUT_SIZE}
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <pattern
            id={hatchId}
            width={HATCH_PERIOD}
            height={HATCH_PERIOD}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect className="breakdown-hatch-ground" width={HATCH_PERIOD} height={HATCH_PERIOD} />
            <line className="breakdown-hatch-line" x1={0} y1={0} x2={0} y2={HATCH_PERIOD} />
          </pattern>
        </defs>
        {segments.map((segment) => (
          <path
            key={segment.status}
            className={`breakdown-segment breakdown-segment-${segment.status.toLowerCase()}${isActive(segment.status) ? ' is-active' : ''}`}
            data-testid={`breakdown-segment-${segment.status}`}
            d={segment.path}
            fillRule={segment.isFullRing ? 'evenodd' : undefined}
            fill={segment.status === 'UNKNOWN' ? `url(#${hatchId})` : undefined}
            {...pointerHandlers(segment.status)}
          />
        ))}
        <text
          className="breakdown-total"
          data-testid="breakdown-total"
          x={DONUT_CENTER}
          y={DONUT_CENTER + 4}
          textAnchor="middle"
        >
          {total}
        </text>
        <text
          className="breakdown-total-unit"
          data-testid="breakdown-total-unit"
          x={DONUT_CENTER}
          y={DONUT_CENTER + 24}
          textAnchor="middle"
        >
          {dashboard.breakdownCenterUnit}
        </text>
      </svg>

      <table className="breakdown-table">
        <caption className="visually-hidden">{dashboard.breakdownCaption(total)}</caption>
        <thead>
          <tr>
            <th scope="col">{dashboard.breakdownColumnStatus}</th>
            <th scope="col" className="breakdown-number">
              {dashboard.breakdownColumnCount}
            </th>
            <th scope="col" className="breakdown-number">
              {dashboard.breakdownColumnShare}
            </th>
            <th scope="col" className="breakdown-meaning">
              {dashboard.breakdownColumnMeaning}
            </th>
          </tr>
        </thead>
        <tbody>
          {EVALUATION_STATUSES.map((status) => {
            const names = viewpointNames[status];
            const lower = status.toLowerCase();
            return (
              // 行は、Tab の停止点（吹き出しを、フォーカスで開く。キーボード・スクリーンリーダーの操作の入口）。扇形は、停止点にしない
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- 表の行が、吹き出し（ホバー・フォーカス・タップ）の操作の入口。Tab で届き、Enter・Space・Esc でも開閉できる
              <tr
                key={status}
                className={`breakdown-row breakdown-row-${lower}${isActive(status) ? ' is-active' : ''}`}
                data-testid={`breakdown-${status}`}
                tabIndex={0}
                aria-describedby={`${baseId}-description-${lower}`}
                {...pointerHandlers(status)}
                onFocus={() => {
                  if (!pressing.current) {
                    open(status);
                  }
                }}
                onBlur={(event: FocusEvent<HTMLTableRowElement>) => {
                  pressing.current = false;
                  const next = event.relatedTarget;
                  if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
                    setOpenStatus((current) => (current === status ? null : current));
                  }
                }}
                onKeyDown={(event: KeyboardEvent<HTMLTableRowElement>) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toggle(status);
                  }
                }}
              >
                <th scope="row" className="breakdown-status-cell">
                  <span className={`breakdown-status breakdown-status-${lower}`}>
                    <span
                      className={`breakdown-swatch breakdown-swatch-${lower}`}
                      aria-hidden="true"
                    />
                    <Icon name={STATUS_ICON[status]} size={18} />
                    <span>{STATUS_LABELS[status]}</span>
                  </span>
                  {isActive(status) ? (
                    <div
                      className={`breakdown-popover breakdown-popover-${lower}`}
                      data-testid={`breakdown-popover-${status}`}
                      aria-hidden="true"
                    >
                      {names.length === 0 ? (
                        <p>{dashboard.breakdownNone}</p>
                      ) : (
                        <ul>
                          {names.map((name) => (
                            <li key={name}>{name}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
                </th>
                <td className="breakdown-number">{counts[status]}</td>
                <td className="breakdown-number">
                  {dashboard.breakdownShare(percentOf(counts[status], total))}
                </td>
                <td className="breakdown-meaning" data-testid={`breakdown-meaning-${status}`}>
                  {STATUS_MEANINGS[status]}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* 行の説明（aria-describedby の参照先）。吹き出しが閉じていても、読み上げ用のテキストを残す */}
      <div className="visually-hidden">
        {EVALUATION_STATUSES.map((status) => {
          const names = viewpointNames[status];
          return (
            <span key={status} id={`${baseId}-description-${status.toLowerCase()}`}>
              {names.length === 0
                ? MESSAGES.dashboard.breakdownNone
                : MESSAGES.dashboard.breakdownDescription(names)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
