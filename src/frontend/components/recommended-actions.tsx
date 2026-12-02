/**
 * 推奨アクションの帯の本文（Issue #606。ADR-0028 の D-2。#602 の論点 5）。項目の選び方は recommended-actions-model.ts。
 * 項目（縦に並べた行。`<ul>`）: 1 行目 = 観点のアイコン・観点名（観点の詳細へのリンク）・状態バッジ・評価のラベル（「現在」または「期間の評価」。文字）・
 * 「対象: 設備名」（あるときだけ）、2 行目 = 推奨アクションの文、末尾 = 「対応の結果を記録する」。
 * 押す操作: 観点名のリンクの当たり範囲を、疑似要素（`::after`）で、項目全体に広げる（リンクの入れ子にしない）。記録のリンクは、別の押せる部分として、その上に重ねる。
 * Tab の順は、DOM の順（観点名 → 記録のリンク）。0 件のときは、アイコン付きの 1 行（判定できていない観点があれば、末尾に添える）。
 * 同じ推奨アクションの文は、カードの中にも残る（重複を許す。帯は、近道）。
 */

import type { ReactNode } from 'react';
import type { PeriodDays } from '@smart-farm/shared/constants/status';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';
import { MESSAGES } from '../i18n/messages.ts';
import { viewpointDrawerPath } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { Icon, ViewpointIcon } from './icon.tsx';
import { RecordResponseLink } from './record-response-link.tsx';
import {
  buildRecommendedActions,
  type RecommendedActionItem,
} from './recommended-actions-model.ts';
import { StatusBadge } from './status-badge.tsx';

function ActionItem(props: {
  readonly item: RecommendedActionItem;
  readonly path: string;
  /** 「対応の結果を記録する」の対象の設備（対象のハウス）。 */
  readonly equipmentId: string;
}): ReactNode {
  const { item } = props;
  return (
    <li
      className={`action-item status-border-${item.status.toLowerCase()}`}
      data-testid={`action-${item.viewpointId}`}
    >
      <div className="action-item-head">
        <ViewpointIcon viewpointId={item.viewpointId} />
        <Link className="action-item-link" to={props.path}>
          {item.name}
        </Link>
        <StatusBadge status={item.status} />
        <span className="action-item-scope">{MESSAGES.dashboard.actionScope[item.scope]}</span>
        {item.equipmentName === null ? null : (
          <span className="action-item-target">
            {MESSAGES.dashboard.actionTarget(item.equipmentName)}
          </span>
        )}
      </div>
      <p className="action-item-text">{item.recommendedAction}</p>
      <div className="action-item-record">
        <RecordResponseLink status={item.status} equipmentId={props.equipmentId} />
      </div>
    </li>
  );
}

/** 0 件の 1 行。判定できていない重点観点があるときは、末尾に観点名を添え、「問題なし」を思わせるチェックではなく、中立の情報のアイコンにする。 */
function EmptyLine(props: { readonly unknownNames: readonly string[] }): ReactNode {
  const { dashboard } = MESSAGES;
  const hasUnknown = props.unknownNames.length > 0;
  return (
    <p className="actions-empty" data-testid="actions-empty">
      <Icon name={hasUnknown ? 'info' : 'check'} size={18} />
      <span>
        {dashboard.actionsEmpty}
        {hasUnknown ? dashboard.actionsUnknownViewpoints(props.unknownNames) : null}
      </span>
    </p>
  );
}

export function RecommendedActions(props: {
  readonly cards: readonly ViewpointCard[];
  /** 対象のハウス（「対応の結果を記録する」の対象の設備）。 */
  readonly equipmentId: string;
  readonly selectedPeriodDays: PeriodDays | undefined;
}): ReactNode {
  const { items, unknownNames } = buildRecommendedActions(props.cards);
  if (items.length === 0) {
    return <EmptyLine unknownNames={unknownNames} />;
  }
  return (
    <ul className="action-items">
      {items.map((item) => (
        <ActionItem
          key={item.viewpointId}
          item={item}
          path={viewpointDrawerPath(item.viewpointId, props.selectedPeriodDays)}
          equipmentId={props.equipmentId}
        />
      ))}
    </ul>
  );
}
