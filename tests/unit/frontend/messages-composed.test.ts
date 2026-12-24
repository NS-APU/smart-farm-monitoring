/**
 * 件数・単位・aria-label を組み立てる MESSAGES の関数と、経過時間・ファイルの大きさの整形の、文言の検査。
 * 画面の文言を変えずに、組み立てを MESSAGES へ移したことを守る。
 */

import { describe, expect, it } from 'vitest';
import { formatElapsed, formatFileSize } from '../../../src/frontend/components/format.ts';
import { MESSAGES } from '../../../src/frontend/i18n/messages.ts';

describe('MESSAGES の組み立て関数', () => {
  it('レーダーチャートの名前は、見出しの文言（radar）で始まる（同じ文言を二重に持たない）', () => {
    expect(MESSAGES.satisfaction.radarLabel(4).startsWith(MESSAGES.satisfaction.radar)).toBe(true);
  });

  it.each([
    ['未読の件数', MESSAGES.layout.unreadCount(3), '3件'],
    [
      'レーダーチャートの名前',
      MESSAGES.satisfaction.radarLabel(4),
      '観点別の満足度（レーダーチャート）（4観点が入力済み）',
    ],
    [
      '折れ線グラフの名前',
      MESSAGES.viewpoint.lineChartLabel('収穫量', 5),
      '収穫量の推移（5区間にデータあり）',
    ],
    [
      '判断基準の帯の名前',
      MESSAGES.viewpoint.zoneBarLabel('収穫量', '正常: 10 以上'),
      '収穫量の判断基準（正常: 10 以上）',
    ],
    ['設備の修正フォームの名前', MESSAGES.equipment.editFormLabel('ロボットA'), 'ロボットAを修正'],
    [
      '設備ごとの接続の表の名前',
      MESSAGES.ingestion.equipmentRunsLabel('ロボットデータ'),
      'ロボットデータの設備ごとの接続と状況',
    ],
    [
      '取り込み元の操作の名前',
      MESSAGES.ingestion.sourceOperationsLabel('ロボットデータ'),
      'ロボットデータの操作',
    ],
  ])('%s', (_name, actual, expected) => {
    expect(actual).toBe(expected);
  });
});

describe('format の整形', () => {
  it.each([
    [0, '1 分未満'],
    [59, '1 分未満'],
    [60, '1 分'],
    [1200, '20 分'],
    [3600, '1 時間'],
    [5400, '1 時間 30 分'],
    [86400, '1 日'],
    [90000, '1 日 1 時間'],
  ])('formatElapsed(%i 秒) は %s', (seconds, expected) => {
    expect(formatElapsed(seconds)).toBe(expected);
  });

  it.each([
    [70, '70 バイト'],
    [1536, '1.5 KiB'],
    [1024 * 1024, '1.0 MiB'],
  ])('formatFileSize(%i) は %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});
