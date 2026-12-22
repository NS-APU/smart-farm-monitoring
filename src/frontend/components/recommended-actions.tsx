/**
 * 推奨アクションの帯の本文（ADR-0028 の D-2）。項目の選び方は recommended-actions-model.ts。対象は全観点（最大 10 項目。上限なしで全件を縦に並べる）。
 * 項目（縦に並べた行。`<ul>`）: 1 行目 = 状態バッジ・観点のアイコン・観点名（観点の詳細へのリンク）・評価のラベル（「現在」または「期間の評価」。
 * 観点の詳細の指標の表の「主要」と同じ、丸いタグ。文字で区別する）・古いデータで判定した「現在」のとき、タグ「古いデータ」・
 * 「対象: 設備名」（あるときだけ）、2 行目 = 推奨アクションの文。
 * 「対応の結果を記録する」は出さない。
 * 押す操作: 観点名のリンクの当たり範囲を、疑似要素（`::after`）で、項目全体に広げる（リンクの入れ子にしない）。項目のリンクは、観点名の 1 つだけ。
 * 0 件のときは、アイコン付きの 1 行（判定できていない観点があれば、末尾に添える。全観点が対象）。
 * 同じ推奨アクションの文は、カードの中にも残る（重複を許す。帯は、近道）。
 */

import type { ReactNode } from 'react';
import type { PeriodDays } from '@smart-farm/shared/constants/status';
import type { ViewpointCard } from '@smart-farm/shared/schemas/evaluation';
import { MESSAGES } from '../i18n/messages.ts';
import { viewpointDrawerPath } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { Icon, ViewpointIcon } from './icon.tsx';
import {
  buildRecommendedActions,
  type RecommendedActionItem,
} from './recommended-actions-model.ts';
import { StaleDataTag } from './stale-data-tag.tsx';
import { StatusBadge } from './status-badge.tsx';

function ActionItem(props: {
  readonly item: RecommendedActionItem;
  readonly path: string;
}): ReactNode {
  const { item } = props;
  return (
    <li
      className={`action-item status-border-${item.status.toLowerCase()}`}
      data-testid={`action-${item.viewpointId}`}
    >
      <div className="action-item-head">
        <StatusBadge status={item.status} />
        <ViewpointIcon viewpointId={item.viewpointId} />
        <Link className="action-item-link" to={props.path}>
          {item.name}
        </Link>
        <span className="tag action-item-scope">{MESSAGES.dashboard.actionScope[item.scope]}</span>
        {item.isStale ? <StaleDataTag testId={`action-${item.viewpointId}-stale-tag`} /> : null}
        {item.equipmentName === null ? null : (
          <span className="action-item-target">
            {MESSAGES.dashboard.actionTarget(item.equipmentName)}
          </span>
        )}
      </div>
      <p className="action-item-text">{item.recommendedAction}</p>
    </li>
  );
}

/** 0 件の 1 行。判定できていない観点があるときは、末尾に観点名を添え、「問題なし」を思わせるチェックではなく、中立の情報のアイコンにする。 */
function EmptyLine(props: { readonly unknownNames: readonly string[] }): ReactNode {
  const { dashboard } = MESSAGES;
  const hasUnknown = props.unknownNames.length > 0;
  return (
    <p className="actions-empty" data-testid="actions-empty">
      <Icon name={hasUnknown ? 'info' : 'check'} size={18} />
      <span>
        {hasUnknown
          ? dashboard.actionsEmptyWithUnknown(props.unknownNames)
          : dashboard.actionsEmpty}
      </span>
    </p>
  );
}

export function RecommendedActions(props: {
  readonly cards: readonly ViewpointCard[];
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
        />
      ))}
    </ul>
  );
}
