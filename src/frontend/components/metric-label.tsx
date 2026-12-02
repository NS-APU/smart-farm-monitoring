/**
 * 指標の名前と、ヘルプヒント（用語辞書。`shared/constants/metrics.ts` の表示名・説明。Issue #154）。
 * 説明のない指標は、名前だけを示す。
 * `MetricCardLabel`: ダッシュボードのメトリクスのミニカードの上段（指標名を左、ヘルプヒントを右上に置くため、名前を別の要素にする。#619 の #9）。
 */

import type { ReactNode } from 'react';
import { getMetricMeta } from '@smart-farm/shared/constants/metrics';
import { HelpHint } from './help-hint.tsx';

/** ミニカードの上段の中身: 指標名（`.metric-card-name`）→ ヘルプヒント（あるときだけ。右端）。 */
export function MetricCardLabel(props: { readonly metricId: string }): ReactNode {
  const { label, help } = getMetricMeta(props.metricId);
  return (
    <>
      <span className="metric-card-name">{label}</span>
      {help === undefined ? null : <HelpHint name={label} help={help} />}
    </>
  );
}

export function MetricLabel(props: { readonly metricId: string }): ReactNode {
  const { label, help } = getMetricMeta(props.metricId);
  return (
    <>
      {label}
      {help === undefined ? null : <HelpHint name={label} help={help} />}
    </>
  );
}
