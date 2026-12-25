/**
 * 内蔵の確認用シナリオ（`recurrence-check`）: 「現在」の悪化 → 正常 → 再悪化を、収穫速度と環境適応性で起こし、
 * 再発の通知（ADR-0033。「現在」と「期間の評価」ごとの通知）を確かめる。
 * - ロボット: 06:00〜18:00 は収穫を続ける（走行停止率 2%・1 果実 40 秒。収穫速度の「現在」は正常）。**1 台目だけ**、
 *   09:00〜10:40 に収穫異常（異常）、15:00〜16:40 にバッテリー不足（注意）になる。異常・注意の間は「待機」で、走行停止を積まない
 *   （「現在」の走行停止率は、当日の累積の比のため、停止を積むと、その日のうちは正常に戻らない）。ステータスコードだけが、評価を変える
 * - 環境センサー: 照度・湿度・CO2 は、一日中、環境適応性の「正常」の範囲で一定（夜も照度を保つ。確認のための合成データ）。温度だけが、
 *   09:00〜10:40 に 36℃（異常。35℃ 以上）、15:00〜16:40 に 30℃（注意）になる。ほかの時間は 20℃（正常）
 * - 正常の間（10:40〜15:00）は、シナリオで 260 分。倍速 10 で、実時刻の約 26 分（再発の判定〔正常が実時刻で 15 分以上〕と、
 *   取得の間隔〔センサー 5 分〕・定期の評価〔5 分〕の遅れを、超える）。異常・注意の間（100 分）は、倍速 10 で約 10 分
 * 値は、合成データ（実際の機体・作物の値ではない。仮定）。使い方は、simulation.md。
 */

export const RECURRENCE_CHECK_SCENARIO = {
  name: 'recurrence-check',
  description:
    '再発の確認: 09:00 に異常、10:40 に正常、15:00 に注意（ロボットはステータスコード、センサーは温度。合成データ）',
  robot: [
    { from: '00:00', to: '06:00', status: 'STANDBY', activity: 'off', harvestPerHour: 0 },
    {
      from: '06:00',
      to: '18:00',
      status: 'HARVESTING',
      activity: 'harvesting',
      harvestPerHour: 600,
      secondsPerFruit: 40,
    },
    { from: '18:00', to: '24:00', status: 'STANDBY', activity: 'off', harvestPerHour: 0 },
    // 1 台目だけ（異常 → 正常 → 注意）
    {
      from: '09:00',
      to: '10:40',
      status: 'HARVEST_ERROR',
      activity: 'standby',
      harvestPerHour: 0,
      equipment: [1],
    },
    {
      from: '15:00',
      to: '16:40',
      status: 'LOW_BATTERY',
      activity: 'standby',
      harvestPerHour: 0,
      equipment: [1],
    },
  ],
  sensor: {
    // 値は、点のあいだを直線でつなぐため、変わり目は 1 分の幅で、急に変える
    temperature: [
      { at: '00:00', value: 20 },
      { at: '08:59', value: 20 },
      { at: '09:00', value: 36 },
      { at: '10:39', value: 36 },
      { at: '10:40', value: 20 },
      { at: '14:59', value: 20 },
      { at: '15:00', value: 30 },
      { at: '16:39', value: 30 },
      { at: '16:40', value: 20 },
      { at: '24:00', value: 20 },
    ],
    humidity: [
      { at: '00:00', value: 60 },
      { at: '24:00', value: 60 },
    ],
    illuminance: [
      { at: '00:00', value: 30_000 },
      { at: '24:00', value: 30_000 },
    ],
    co2: [
      { at: '00:00', value: 900 },
      { at: '24:00', value: 900 },
    ],
  },
} as const;
