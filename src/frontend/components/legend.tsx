/**
 * 凡例（折りたたみ式）。ボタンで開閉し（aria-expanded・aria-controls）、はじめは閉じている。
 * - データの状態の凡例（`QualityLegend`）: 計測データ（SC-09）に置く。有効・欠損・遅延・不正の意味と、評価での扱い（ADR-0016 の D-10）
 * ダッシュボードの「状態の見かた」（旧 `StatusLegend`）は、内訳の表の「意味」の列に移して廃止した。ステータスコードのカテゴリの凡例（旧 `StatusCodeLegend`）は、意味が自明のため、廃止した
 */

import { useId, useState, type ReactNode } from 'react';
import {
  OBSERVATION_QUALITY_LABELS,
  OBSERVATION_QUALITY_MEANINGS,
} from '@smart-farm/shared/constants/observation-labels';
import { OBSERVATION_QUALITIES } from '@smart-farm/shared/constants/status';
import { MESSAGES } from '../i18n/messages.ts';

export function Legend(props: {
  readonly title: string;
  /** 試験・E2E 用の識別子。中身は `{testId}-body`。 */
  readonly testId: string;
  readonly children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div className="legend" data-testid={props.testId}>
      <button
        type="button"
        className="button-secondary legend-toggle"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        {props.title}
      </button>
      {open ? (
        <div id={bodyId} className="legend-body" data-testid={`${props.testId}-body`}>
          {props.children}
        </div>
      ) : null}
    </div>
  );
}

/** データの状態（有効・欠損・遅延・不正）の凡例。評価での扱いを添える。 */
export function QualityLegend(): ReactNode {
  return (
    <Legend title={MESSAGES.help.qualityLegendTitle} testId="quality-legend">
      <dl className="legend-list">
        {OBSERVATION_QUALITIES.map((quality) => {
          const item = OBSERVATION_QUALITY_MEANINGS[quality];
          return (
            <div key={quality} data-testid={`quality-legend-${quality}`}>
              <dt>
                <span className={`quality quality-${quality.toLowerCase()}`}>
                  {OBSERVATION_QUALITY_LABELS[quality]}
                </span>
              </dt>
              <dd>
                {item.meaning}。
                <strong>
                  {item.usedInEvaluation
                    ? MESSAGES.help.usedInEvaluation
                    : MESSAGES.help.notUsedInEvaluation}
                </strong>
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="muted">{MESSAGES.help.qualityLegendNote}</p>
    </Legend>
  );
}
