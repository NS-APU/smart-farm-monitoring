/**
 * 「期間の評価」の内訳（ドーナツ＋表。Issue #605。ADR-0028 の D-2）の、純粋な部分（割合・扇形の角度と形・観点名の仕分け）の単体テスト。
 */

import { describe, expect, it } from 'vitest';
import {
  DONUT_CENTER,
  DONUT_INNER_RADIUS,
  DONUT_OUTER_RADIUS,
  donutSegments,
  groupNamesByStatus,
  percentOf,
  totalOf,
} from '../../../src/frontend/components/status-breakdown-model.ts';

const counts = (normal: number, caution: number, error: number, unknown: number) => ({
  NORMAL: normal,
  CAUTION: caution,
  ERROR: error,
  UNKNOWN: unknown,
});

describe('総数と割合', () => {
  it('観点の総数は、4 つの状態の件数の合計', () => {
    expect(totalOf(counts(5, 3, 1, 1))).toBe(10);
    expect(totalOf(counts(0, 0, 0, 0))).toBe(0);
  });

  it('割合は、整数の%（四捨五入）。合計が 100% にならなくてもよい', () => {
    expect(percentOf(5, 10)).toBe(50);
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(1, 8)).toBe(13);
    // 3 つの状態が 1/3 ずつ: 33 + 33 + 33 = 99
    expect(percentOf(1, 3) * 3).toBe(99);
  });

  it('0 件は 0%。全部は 100%。総数が 0 のときは、0 で割らず 0%', () => {
    expect(percentOf(0, 10)).toBe(0);
    expect(percentOf(10, 10)).toBe(100);
    expect(percentOf(0, 0)).toBe(0);
  });
});

describe('扇形の角度', () => {
  it('12 時（0 度）から時計回りに、正常 → 注意 → 異常 → 不明の順に、件数に比例した角度で並ぶ', () => {
    const segments = donutSegments(counts(5, 3, 1, 1));

    expect(
      segments.map(({ status, startDegrees, endDegrees }) => [status, startDegrees, endDegrees]),
    ).toEqual([
      ['NORMAL', 0, 180],
      ['CAUTION', 180, 288],
      ['ERROR', 288, 324],
      ['UNKNOWN', 324, 360],
    ]);
  });

  it('0 件の状態は、扇形を作らない（表の行は、別に残る）。残りの扇形は、隙間なく、12 時から並ぶ', () => {
    const segments = donutSegments(counts(6, 0, 0, 4));

    expect(segments.map((segment) => segment.status)).toEqual(['NORMAL', 'UNKNOWN']);
    expect(segments[0]?.startDegrees).toBe(0);
    expect(segments[0]?.endDegrees).toBeCloseTo(216, 9);
    expect(segments[1]?.startDegrees).toBeCloseTo(216, 9);
    expect(segments[1]?.endDegrees).toBe(360);
  });

  it('総数が 0 のときは、扇形がない', () => {
    expect(donutSegments(counts(0, 0, 0, 0))).toEqual([]);
  });

  it('扇形の角度の合計は 360 度。最後の扇形の終わりは、丸めの誤差が残らず、ちょうど 360 度', () => {
    const segments = donutSegments(counts(1, 1, 1, 0));

    expect(segments).toHaveLength(3);
    expect(segments[2]?.endDegrees).toBe(360);
  });
});

describe('扇形の形（SVG の path）', () => {
  it('通常の扇形は、外側の円弧 → 内側へ → 内側の円弧（逆向き）で閉じる。半円以下は、large-arc が 0', () => {
    const [first, second] = donutSegments(counts(1, 3, 0, 0));
    expect(first?.isFullRing).toBe(false);

    // 1/4（0〜90 度）: 12 時 → 3 時
    const r = DONUT_OUTER_RADIUS;
    const inner = DONUT_INNER_RADIUS;
    const c = DONUT_CENTER;
    expect(first?.path).toBe(
      `M ${c} ${c - r} A ${r} ${r} 0 0 1 ${c + r} ${c} L ${c + inner} ${c} A ${inner} ${inner} 0 0 0 ${c} ${c - inner} Z`,
    );
    // 3/4（90〜360 度）: 半円を超えるため、large-arc が 1
    expect(second?.path).toContain(`A ${r} ${r} 0 1 1`);
    expect(second?.path).toContain(`A ${inner} ${inner} 0 1 0`);
  });

  it('全観点が同じ状態のときは、完全な輪 1 つ（始点と終点が同じ円弧は描けないため、半円 2 つの外周と内周）', () => {
    const segments = donutSegments(counts(0, 0, 10, 0));

    expect(segments).toHaveLength(1);
    const [only] = segments;
    expect(only?.status).toBe('ERROR');
    expect(only?.isFullRing).toBe(true);
    expect(only?.startDegrees).toBe(0);
    expect(only?.endDegrees).toBe(360);
    // 外周の円（2 つの円弧）と内周の円（2 つの円弧）。塗りつぶしの規則は evenodd（呼び出す側で指定）
    expect(only?.path.match(/A /g)).toHaveLength(4);
    expect(only?.path.match(/M /g)).toHaveLength(2);
    expect(only?.path).not.toContain('NaN');
  });

  it('座標は、小数の桁数を丸めて、path の文字列が安定する', () => {
    const segments = donutSegments(counts(1, 2, 0, 0));
    for (const segment of segments) {
      for (const number of segment.path.match(/-?\d+\.\d+/g) ?? []) {
        expect(number.split('.')[1]?.length ?? 0).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe('観点名の仕分け', () => {
  it('状態ごとに、観点の名前を、渡された順（カードの表示順）のまま集める。該当のない状態は、空', () => {
    const grouped = groupNamesByStatus([
      { name: '収穫精度', status: 'NORMAL' },
      { name: '収穫速度', status: 'ERROR' },
      { name: '環境適応性', status: 'NORMAL' },
      { name: '満足度', status: 'UNKNOWN' },
    ]);

    expect(grouped).toEqual({
      NORMAL: ['収穫精度', '環境適応性'],
      CAUTION: [],
      ERROR: ['収穫速度'],
      UNKNOWN: ['満足度'],
    });
  });

  it('観点がなければ、すべて空', () => {
    expect(groupNamesByStatus([])).toEqual({ NORMAL: [], CAUTION: [], ERROR: [], UNKNOWN: [] });
  });
});
