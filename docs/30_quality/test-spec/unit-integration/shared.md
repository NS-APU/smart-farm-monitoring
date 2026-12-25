# 単体・結合テストの仕様: 共通（shared）

目的: 共通（shared）の単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `tests/unit/shared/criteria-range.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-range-001 | 判断基準の閾値の範囲 | 率（%）の指標の閾値は、0〜100 の範囲で、保存できる（境界を含む） |
| U-criteria-range-002 | 判断基準の閾値の範囲 | 〈…〉基準は、保存できない（範囲の理由を返す） |
| U-criteria-range-003 | 判断基準の閾値の範囲 | 率以外の指標（時間・環境の値）は、範囲を検証しない。大小関係の検証は、従来どおり |
| U-criteria-range-004 | 判断基準の保存時の検証: 率以外の指標の下限・未知の指標 | 〈…〉の閾値が負の基準は、保存の入力として拒否する（0 以上の理由を返す） |
| U-criteria-range-005 | 判断基準の保存時の検証: 率以外の指標の下限・未知の指標 | 下限の 0 は保存できる。温度は負の閾値を許す |
| U-criteria-range-006 | 判断基準の保存時の検証: 率以外の指標の下限・未知の指標 | 未知の指標（指標のメタ情報にも項目カタログにもない識別子）は、保存の入力として拒否する |
| U-criteria-range-007 | 判断基準の保存時の検証: 率以外の指標の下限・未知の指標 | 保存済みの判断基準の読み出し用のスキーマ（CriterionSchema）は、負の閾値・未知の指標を拒否しない |

## `tests/unit/shared/criteria-indicators.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。対象のコード: `src/shared/criteria-indicators.ts`（`findIndicatorViolations`）。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-indicators-001 | 判断基準の指標の構成の検証（観点の既定値と同じ構成） | 既定値と同じ構成は、違反なし |
| U-criteria-indicators-002 | 判断基準の指標の構成の検証（観点の既定値と同じ構成） | この観点にない指標は、その位置の指標のエラーを返す |
| U-criteria-indicators-003 | 判断基準の指標の構成の検証（観点の既定値と同じ構成） | 同じ指標の重複は、重複のエラーを返す |
| U-criteria-indicators-004 | 判断基準の指標の構成の検証（観点の既定値と同じ構成） | 指標の不足は、不足の指標を示すエラーを返す |
| U-criteria-indicators-005 | 判断基準の指標の構成の検証（観点の既定値と同じ構成） | 満足度の既定の判断基準は、総合満足度の指標名で定義されている |

## `tests/unit/shared/criteria-bands.test.ts`

### 対象のコード

- `src/shared/criteria-bands.ts`（判断基準の区分（帯）と、値が入る区分のステータス `criterionStatusAt`。境界「以上・未満」の定義）
- `src/backend/domain/evaluation/grading.ts`（`judgeByCriterion`。帯から判定する）

### 概要

- Vitest の `node` プロジェクト。スタブ・時計は使わない。上限型・下限型・範囲型の判断基準（直書き）に対し、閾値の「ちょうど」・直前・直後と ±無限大の値で、期待するステータスの表（直書き）を確かめる。判定（`judgeByCriterion`）と帯（`criterionStatusAt(criterionBands(...))`）の結果が、同じ表と一致することで、2 つの境界の規則が食い違わないことを確かめる。

### 関連する UC

UC-10（正常・注意・異常の判定の閾値の扱い）、UC-03（状態の推移の確認。グラフの点の状態・背景の帯）。根拠: 判定と帯が、同じ境界の定義（以上・未満）から導かれることを検証している。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。表（it.each）の各行が 1 つのケース。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-bands-001 | 判定の境界（以上・未満） | `judgeByCriterion` が、種類（上限型・下限型・範囲型）ごとの値（閾値のちょうど・直前・直後、±無限大）で、表のステータスを返す |
| U-criteria-bands-002 | 判定の境界（以上・未満） | 同じ値の帯のステータス（`criterionStatusAt`）は、判定と一致する（+無限大を含む） |
| U-criteria-bands-003 | NaN の判定 | NaN は、判断基準の種類によらず、判定せず「不明」（UNKNOWN）とする |

## `tests/unit/shared/criteria-text.test.ts`

### 対象のコード

- `src/shared/criteria-text.ts`（判断基準の表示用の変換。`formatThreshold`（閾値の整形）、`describeCriterionRows`（正常・注意・異常の条件の文言。帯から作る）。`criterionBands`（グラフの背景の帯）・`criterionStatusAt` は、`criteria-bands.ts` の再エクスポート）
- `src/shared/criteria-bands.ts`（帯の定義 `criterionBands`・`criterionStatusAt`）
- `src/shared/constants/default-criteria.ts`（`getDefaultCriteria`。テストの入力に使う判断基準の既定値）
- `src/shared/constants/observation-labels.ts`（観測値の取得元・状態の表示名 `OBSERVATION_SOURCE_LABELS`・`OBSERVATION_QUALITY_LABELS`）

### 概要

- Vitest の `node` プロジェクト。スタブ・時計は使わない。
- 共通の準備: `criterionOf(viewpointId, indicator)` が、`getDefaultCriteria(観点)` から指標の判断基準を取り出す（無ければ例外）。判断基準の既定値に対して、表示用の文言・帯が期待どおりに変換されることを確かめる。境界は「以上」「未満」。

### 関連する UC

UC-02（診断結果と根拠のメトリクスの確認。判断基準の表示）、UC-03（状態の推移の確認。グラフの背景の帯）、UC-19（判断基準を編集する。判断基準の条件の表示）、UC-20（計測データの一覧。取得元・状態の表示名）、UC-21（満足度の判断基準の表示）。根拠: テストが、観点の詳細の判断基準の欄・推移のグラフの帯・観測値の一覧の表示に使う関数・定数を検証している（観点の詳細の画面テスト U-viewpoint-pages-011・025・038・044 が同じ文言・定数を表示する）。

### テスト詳細

#### formatThreshold

閾値を、3 桁区切りで整形する（it.each。入力 → 期待する文字列）。

| ID                  | テスト名             | 検証内容（前提・操作・期待結果）                                         |
| ------------------- | -------------------- | ------------------------------------------------------------------------ |
| U-criteria-text-001 | 0 は 0               | `formatThreshold(0)` が `'0'`（ゼロ）                                    |
| U-criteria-text-002 | 90 は 90             | `formatThreshold(90)` が `'90'`                                          |
| U-criteria-text-003 | 999 は 999           | `formatThreshold(999)` が `'999'`（3 桁区切りが入らない最大の整数）      |
| U-criteria-text-004 | 1000 は 1,000        | `formatThreshold(1000)` が `'1,000'`（3 桁区切りが入る最小の整数。境界） |
| U-criteria-text-005 | 10000 は 10,000      | `formatThreshold(10000)` が `'10,000'`                                   |
| U-criteria-text-006 | 1234567 は 1,234,567 | `formatThreshold(1234567)` が `'1,234,567'`（区切りが 2 か所）           |
| U-criteria-text-007 | 0.01 は 0.01         | `formatThreshold(0.01)` が `'0.01'`（小数）                              |
| U-criteria-text-008 | 1.5 は 1.5           | `formatThreshold(1.5)` が `'1.5'`                                        |
| U-criteria-text-009 | -1200 は -1,200      | `formatThreshold(-1200)` が `'-1,200'`（負の値）                         |
| U-criteria-text-010 | -0.5 は -0.5         | `formatThreshold(-0.5)` が `'-0.5'`                                      |
| U-criteria-text-021 | NaN・±Infinity は 欠損と同じ「—」 | `formatThreshold(NaN)`・`(Infinity)`・`(-Infinity)` が `MISSING_VALUE_TEXT`（`—`）。不正な数値を、「NaN」や指数表記で表示しない |

#### describeCriterionRows

| ID                  | テスト名                                                                        | 検証内容（前提・操作・期待結果）                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-criteria-text-011 | 下限型: 90%以上が正常、80%以上90%未満が注意、80%未満が異常                      | 入力: 収穫精度の `marketableFruitRatePercent` の既定の判断基準（下限型）。期待: `[{NORMAL, '90%以上'}, {CAUTION, '80%以上90%未満'}, {ERROR, '80%未満'}]`                                                               |
| U-criteria-text-012 | 上限型: 5%未満が正常、5%以上10%未満が注意、10%以上が異常                        | 入力: 収穫速度の `travelStoppedRatePercent` の既定の判断基準（上限型）。期待: `[{NORMAL, '5%未満'}, {CAUTION, '5%以上10%未満'}, {ERROR, '10%以上'}]`                                                                   |
| U-criteria-text-013 | 範囲型: 範囲内が正常、範囲の外側が注意、さらに外側が異常（3桁区切りの単位つき） | 入力: 環境適応性の `illuminanceLux` の既定の判断基準（範囲型）。期待: `[{NORMAL, '20,000lx以上40,000lx未満'}, {CAUTION, '10,000lx以上20,000lx未満、40,000lx以上50,000lx未満'}, {ERROR, '10,000lx未満、50,000lx以上'}]` |
| U-criteria-text-014 | 小数の桁数を指定すると、閾値をその桁数で表示する（満足度の 4.0）                | 入力: 満足度の `overallSatisfaction` の既定の判断基準。オプション `fractionDigits: 1`。期待: `[{NORMAL, '4.0以上'}, {CAUTION, '3.0以上4.0未満'}, {ERROR, '3.0未満'}]`                                                  |

#### criterionBands

| ID                  | テスト名                                      | 検証内容（前提・操作・期待結果）                                                                                                                                                    |
| ------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-criteria-text-015 | 下限型: 異常・注意・正常の順に、下から並ぶ    | 入力: `marketableFruitRatePercent`。期待: `[{ERROR, -∞〜80}, {CAUTION, 80〜90}, {NORMAL, 90〜+∞}]`（`Number.NEGATIVE_INFINITY`・`Number.POSITIVE_INFINITY` を使う）                 |
| U-criteria-text-016 | 上限型: 正常・注意・異常の順に、下から並ぶ    | 入力: `travelStoppedRatePercent`。期待: `[{NORMAL, -∞〜5}, {CAUTION, 5〜10}, {ERROR, 10〜+∞}]`                                                                                      |
| U-criteria-text-017 | 範囲型: 異常・注意・正常・注意・異常の5つの帯 | 入力: 環境適応性の `temperatureCelsius`（範囲型）。期待: ステータスの並びが ERROR・CAUTION・NORMAL・CAUTION・ERROR。from〜to が `[-∞,0]`・`[0,10]`・`[10,25]`・`[25,35]`・`[35,+∞]` |

#### 観測値の取得元・状態の表示名

| ID                  | テスト名                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                            |
| ------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-criteria-text-018 | 取得元と状態のすべての値に、表示名がある | `OBSERVATION_SOURCE_LABELS` が `{AUTO_IMPORT: '自動取り込み', MANUAL: '手動入力'}` と完全一致。`OBSERVATION_QUALITY_LABELS` が `{VALID: '有効', MISSING: '欠損', LATE: '遅延', INVALID: '不正'}` と完全一致 |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-text-019 | criterionStatusAt | 値が入る区分のステータスを返す。境界は、下限を含み、上限を含まない（以上・未満） |
| U-criteria-text-020 | criterionStatusAt | 区分がなければ（判断基準のない指標）、null |

## `tests/unit/shared/date-range.test.ts`

### 概要

期間（開始・終了）の前後関係の判定（`checkDateRange`）と、API のクエリの検証（`DateRangeSchema`）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-date-range-001 | checkDateRange（期間の前後関係の判定） | 開始が終了以前なら、問題なし（同じ日時も有効） |
| U-date-range-002 | checkDateRange（期間の前後関係の判定） | 開始が終了より後なら、REVERSED（1 ミリ秒でも後なら） |
| U-date-range-003 | checkDateRange（期間の前後関係の判定） | 片方だけ、または、どちらもなければ、検証しない（問題なし） |
| U-date-range-004 | checkDateRange（期間の前後関係の判定） | 不正な日時は、INVALID |
| U-date-range-005 | DateRangeSchema（API のクエリの期間） | 開始 ≦ 終了、片方だけ、どちらもなしは、受け付ける |
| U-date-range-006 | DateRangeSchema（API のクエリの期間） | 開始が終了より後なら、from・to のパスつきで、日本語のメッセージを返す |

## `tests/unit/shared/entry-ranges.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-entry-ranges-001 | データ入力のスライダーの範囲の目安 | 確認の前提: 手動入力できる数値の項目（満足度を除く）が、複数ある |
| U-entry-ranges-002 | データ入力のスライダーの範囲の目安 | 〈…〉: 範囲の目安があり、保存できる範囲に収まる。整数の項目の目盛りは整数 |
| U-entry-ranges-003 | データ入力のスライダーの範囲の目安 | 数値でない項目（ステータスコード・満足度）は、範囲の目安を持たない |
| U-entry-ranges-004 | データ入力のスライダーの範囲の目安 | ステッパーの刻み（ロボット・環境センサーの項目）が、定めた値である |
| U-entry-ranges-005 | データ入力のスライダーの範囲の目安 | 範囲（最小・最大）が、確認の記入で確定した値である（ロボットコスト・人件費は現状の範囲で確定。メンテナンス費・電気代は、単位を円／時間にそろえ、ロボットコストと同じ上限） |

## `tests/unit/shared/equipment-interval.test.ts`

### 概要

設備ごとの取得間隔（ADR-0016 の D-11）のスキーマ・既定値の単体テスト。 選べる値は、1・5・10・15・30・60 分（ロボット・センサー共通）。6 時間・日次は、選べない。未設定は、種別ごとの既定 （ロボット 1 分・センサー 5 分）。ハウスは持てない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-equipment-interval-001 | 取得間隔の候補・既定値 | 候補は、1・5・10・15・30・60 分。既定は、ロボット 1 分・センサー 5 分（すべて、候補に含まれる） |
| U-equipment-interval-002 | 設備の取得間隔の、実際の値（既定を含む） | 指定があれば、その値。なければ、種別ごとの既定。ハウスは、持たない（undefined） |
| U-equipment-interval-003 | 設備の登録・修正・保存の、取得間隔 | 〈…〉 分は、有効（登録・修正・保存） |
| U-equipment-interval-004 | 設備の登録・修正・保存の、取得間隔 | 〈…〉 は、無効（登録・修正） |
| U-equipment-interval-005 | 設備の登録・修正・保存の、取得間隔 | ハウスには、指定できない（登録・保存）。省略は、有効 |

## `tests/unit/shared/equipment-rules.test.ts`

### 概要

設備の検証の共通部（親・ファイルパス・取得間隔・自動取り込みの 4 規則）の単体テスト。 設備のスキーマと、設備の作成の入力のスキーマで、同じ結果（有効・無効、エラー文言、エラーの項目）になることを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-equipment-rules-001 | 設備の検証の共通部（〈…〉） | 〈…〉 は、有効 |
| U-equipment-rules-002 | 設備の検証の共通部（〈…〉） | 〈…〉 は、無効（文言と path が一定） |
| U-equipment-rules-003 | 取得間隔のスキーマ | 候補以外のエラー文言は、候補の一覧から作られる |

## `tests/unit/shared/equipment-source-file-path.test.ts`

### 概要

設備のファイルパス（ADR-0023）のスキーマの単体テスト。 設備ごとに、ファイルサーバー（HTTP）の、取得するファイルのパスを持つ（ロボット・センサーだけ。ハウスは持てない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-equipment-source-file-path-001 | ファイルパスのスキーマ（共有） | 〈…〉 は、有効 |
| U-equipment-source-file-path-002 | ファイルパスのスキーマ（共有） | 〈…〉 は、無効 |
| U-equipment-source-file-path-003 | 設備の登録・修正のファイルパス | ロボット・センサーは、ファイルパスを持てる（任意） |
| U-equipment-source-file-path-004 | 設備の登録・修正のファイルパス | ハウスは、ファイルパスを持てない（登録） |
| U-equipment-source-file-path-005 | 設備の登録・修正のファイルパス | 不正なファイルパスは、拒否する（登録・修正） |
| U-equipment-source-file-path-006 | 設備の登録・修正のファイルパス | 保存済みの設備: ファイルパスは任意。ハウスは持てない |

## `tests/unit/shared/equipment-stale.test.ts`

### 概要

設備ごとの「データが古い」の基準（ADR-0016 の D-12）の単体テスト。 基準は、その設備の取得間隔 × 倍数（既定 3）、ただし最低 3 分。ハウスは、基準を持たない（配下の設備で判定する）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-equipment-stale-001 | 設備ごとの「古い」の基準 | 最低 3 分（ADR-0016 の D-12） |
| U-equipment-stale-002 | 設備ごとの「古い」の基準 | 取得間隔 〈…〉 分 → 〈…〉 分（倍数 3。D-12 の表のとおり） |
| U-equipment-stale-003 | 設備ごとの「古い」の基準 | 倍数が小さく、積が 3 分に満たなければ、最低 3 分（1 分 × 2 → 3 分） |
| U-equipment-stale-004 | 設備ごとの「古い」の基準 | 取得間隔が未設定なら、種別ごとの既定（ロボット 1 分 → 3 分、センサー 5 分 → 15 分） |
| U-equipment-stale-005 | 設備ごとの「古い」の基準 | ハウスは、基準を持たない |

## `tests/unit/shared/evaluation-schedule.test.ts`

### 概要

評価の更新の間隔と、「評価が更新されていない」の基準（SC-02-6。ADR-0014・ADR-0011）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-evaluation-schedule-001 | 評価の更新の間隔の定数 | 評価の間隔は、評価のジョブ（JB-02）の実行間隔と同じ（ジョブの間隔を変えたら、ここも変える） |
| U-evaluation-schedule-002 | 評価の更新の間隔の定数 | 「更新されていない」の基準は、評価の間隔 × 3 回分（15 分） |
| U-evaluation-schedule-003 | isEvaluationStale（評価が更新されていないか） | 基準（15 分）に満たなければ、更新されている（14 分 59 秒） |
| U-evaluation-schedule-004 | isEvaluationStale（評価が更新されていないか） | ちょうど 15 分で、更新されていない（以上） |
| U-evaluation-schedule-005 | isEvaluationStale（評価が更新されていないか） | 15 分を超えれば、更新されていない |
| U-evaluation-schedule-006 | isEvaluationStale（評価が更新されていないか） | 評価の直後・評価の日時より前の時刻（端末の時計のずれ）は、更新されている |
| U-evaluation-schedule-007 | isEvaluationStale（評価が更新されていないか） | 評価がまだない（null）・日時として読めない値は、判定しない（警告を出さない） |

## `tests/unit/shared/federation-connection.test.ts`

### 概要

農業情報基盤の連携先の設定（接続先・テナント名・context の URL。ADR-0024）の検証の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-federation-connection-001 | parseFederationEndpoint（接続先の URL） | https の URL を、プロトコル・ホスト・ポート・基準のパスに分ける（末尾の / は取り除く） |
| U-federation-connection-002 | parseFederationEndpoint（接続先の URL） | http・ポートの指定・パスなしも、受け付ける |
| U-federation-connection-012 | parseFederationEndpoint（接続先の URL） | ホストが 〈…〉 でも、受け付ける |
| U-federation-connection-003 | parseFederationEndpoint（接続先の URL） | 不正な URL（〈…〉）は、undefined |
| U-federation-connection-004 | FederationSettingsSchema（テナント名・context の URL・有効／無効） | 既定のテナント名は smart_farm_monitoring |
| U-federation-connection-005 | FederationSettingsSchema（テナント名・context の URL・有効／無効） | 正しい設定を受け付ける |
| U-federation-connection-006 | FederationSettingsSchema（テナント名・context の URL・有効／無効） | 不正な設定（〈…〉）は、拒否する |
| U-federation-connection-007 | 連携先の設定の更新・応答のスキーマ（SC-11。ADR-0024） | 更新の要求: 設定と、接続先（省略できる。省略は、保存済みの接続先を保つ） |
| U-federation-connection-008 | 連携先の設定の更新・応答のスキーマ（SC-11。ADR-0024） | 不正な接続先・設定の更新は、拒否する |
| U-federation-connection-009 | 連携先の設定の更新・応答のスキーマ（SC-11。ADR-0024） | 応答は、方式・設定・接続先の状態（設定済みなら、URL を含む） |
| U-federation-connection-010 | 連携先の設定の更新・応答のスキーマ（SC-11。ADR-0024） | 応答の接続先は、未設定なら、URL を持たない |
| U-federation-connection-011 | 連携先の設定の更新・応答のスキーマ（SC-11。ADR-0024） | 接続の確認の応答は、成否とメッセージ |

## `tests/unit/shared/file-server-connection.test.ts`

### 概要

ファイルサーバーの接続設定（ADR-0022）のスキーマの単体テスト。 接続方式（HTTP のみ。MOCK は、ない。ADR-0025）、プロトコル・ホスト・ポート・認証方式の検証。ファイルパスは、設備が持つ（ADR-0023。設備のテストで検証する）。認証情報の値は持たない（NFR-5.4）。

対象のコード: `src/shared/schemas/ingestion-connection.ts`（`ingestion.ts` から再エクスポート）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-file-server-connection-001 | 接続設定: 接続方式 | MOCK（廃止した接続方式）は、不正 |
| U-file-server-connection-002 | 接続設定 HTTP の既定値 | protocol は HTTPS、apiKeyHeaderName は X-API-Key が既定。port は未指定のまま |
| U-file-server-connection-003 | 接続設定 HTTP の既定値 | authMethod の省略は、NONE（認証なし） |
| U-file-server-connection-004 | 接続設定 HTTP: ホスト | 〈…〉 は、有効 |
| U-file-server-connection-005 | 接続設定 HTTP: ホスト | 〈…〉 は、無効 |
| U-file-server-connection-006 | 接続設定 HTTP: ホスト | 前後の空白は、取り除く。大文字は、小文字にする |
| U-file-server-connection-007 | 接続設定 HTTP: ポート・プロトコル | ポート 〈…〉 は、有効 |
| U-file-server-connection-008 | 接続設定 HTTP: ポート・プロトコル | ポート 〈…〉 は、無効 |
| U-file-server-connection-009 | 接続設定 HTTP: ポート・プロトコル | プロトコルは、HTTP・HTTPS のみ |
| U-file-server-connection-010 | 接続設定 HTTP: ポート・プロトコル | 既定のポートは、HTTPS が 443・HTTP が 80 |
| U-file-server-connection-011 | 接続設定 HTTP: ファイルパス（設備ごとに移した。ADR-0023） | 接続設定は、ファイルパスを持たない。保存済みの設定に残る filePath は、読み出すときに、無視する（移行） |
| U-file-server-connection-012 | 接続設定 HTTP: 認証方式 | 〈…〉 は、有効 |
| U-file-server-connection-013 | 接続設定 HTTP: 認証方式 | 未知の認証方式は、無効 |
| U-file-server-connection-014 | 接続設定 HTTP: 認証方式 | API キーのヘッダー名 〈…〉 は、有効 |
| U-file-server-connection-015 | 接続設定 HTTP: 認証方式 | API キーのヘッダー名 〈…〉 は、無効 |
| U-file-server-connection-016 | 接続設定 HTTP: 認証方式 | 認証情報の値（パスワード・トークン・API キー）は、接続設定に持てない（未知の項目は、除かれる） |
| U-file-server-connection-017 | 取り込み元の設定（共通の接続の廃止。ADR-0026） | 取り込み元の設定は、接続・接続設定の参照名を持たない（有効／無効だけ） |
| U-file-server-connection-018 | 取り込み元の設定（共通の接続の廃止。ADR-0026） | 以前に保存された取り込み元の connection（〈…〉）・connectionRef・intervalMinutes は、読み込むときに無視する |
| U-file-server-connection-021 | 接続先の表示（describeConnectionTarget） | HTTP: プロトコル・ホスト・ポートを組み立てる（パスは、設備ごとのため含めない）。既定のポートは省略する |
| U-file-server-connection-022 | 接続先の表示（describeConnectionTarget） | 未設定（undefined）は、undefined（接続先を持たない） |

## `tests/unit/shared/harvest-schema.test.ts`

### 概要

日ごとの収穫数の保存の形（`src/shared/schemas/harvest.ts`。ADR-0028 の D-4）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-harvest-schema-001 | 日ごとの収穫数（1 日分）のスキーマ | 日付（JST の暦日）・収穫数（0 以上の整数）・取得元（自動・手動）を受け入れる |
| U-harvest-schema-002 | 日ごとの収穫数（1 日分）のスキーマ | 拒否する: 〈…〉 |
| U-harvest-schema-003 | 日ごとの収穫数（ロボット 1 台分）のスキーマ | 日付の昇順の配列と更新日時を受け入れる。記録のない日は、持たない（空の配列も可） |
| U-harvest-schema-004 | 日ごとの収穫数（ロボット 1 台分）のスキーマ | 日付が昇順でない・同じ日が重複する配列は、拒否する |
| U-harvest-schema-005 | 日ごとの収穫数（ロボット 1 台分）のスキーマ | 窓（38 日）を超える日数は、拒否する |
| U-harvest-schema-006 | 日ごとの収穫数（ロボット 1 台分）のスキーマ | 更新日時が ISO 8601（UTC）でなければ、拒否する |
| U-harvest-schema-007 | 窓の定数 | 今日を含む 38 日（今月の分と、月初の見込みのための前月の 7 日分。ADR-0028 の D-4） |
| U-harvest-schema-008 | 収穫の情報（ダッシュボードの応答）のスキーマ | 本日・今月の収穫数・手動の日・見込み・台数を受け入れる。記録がない値は null |
| U-harvest-schema-009 | 収穫の情報（ダッシュボードの応答）のスキーマ | 拒否する: 〈…〉 |
| U-harvest-schema-010 | 収穫の情報（ダッシュボードの応答）のスキーマ | 見込みの定数: 昨日までの直近 7 日の日平均で、使える日が 3 日未満なら出さない（ADR-0028 の D-3） |
| U-harvest-schema-011 | 収穫の情報（ダッシュボードの応答）のスキーマ | 日ごとの系列（daily）は、日付・収穫数（記録のない日は null）・手動の日の印を持つ。持たない応答（以前の応答）は、空の配列として読む（後方互換） |
| U-harvest-schema-012 | 収穫の情報（ダッシュボードの応答）のスキーマ | 本日のタイルの棒グラフの日数は 7 日（今日を含む） |
| U-harvest-schema-013 | 収穫の情報（ダッシュボードの応答）のスキーマ | ダッシュボードの応答に、収穫の情報を持てる。以前の応答（持たない）は、null として読む（後方互換） |

## `tests/unit/shared/help-dictionary.test.ts`

### 概要

用語辞書（指標の説明・入力項目の説明・カテゴリの説明）の単体テスト。 説明は、既存の設計（viewpoint・data-dictionary・glossary・ADR）の定義から書く。定義のない項目には、説明を付けない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-help-dictionary-001 | 指標の説明（getMetricMeta の help） | 〈…〉 は、表示名「〈…〉」と、説明（「〈…〉」を含む）を持つ |
| U-help-dictionary-002 | 指標の説明（getMetricMeta の help） | 説明は、画面で使わない内部用語（メトリクス・論理削除）を含まない |
| U-help-dictionary-003 | 指標の説明（getMetricMeta の help） | 定義が決まっていない・書かれていない指標には、説明を付けない（運用コストは D-20、取得数は説明が長い） |
| U-help-dictionary-004 | 指標の説明（getMetricMeta の help） | 項目カタログから補う指標・未定義の指標は、説明を持たない |
| U-help-dictionary-005 | 入力項目の説明（findItemHelp） | 説明のある項目は、すべて項目カタログにあり、手動入力で入力できる |
| U-help-dictionary-006 | 入力項目の説明（findItemHelp） | 環境の項目・1 果実あたりの収穫時間は、意味と入力例を持つ。入力例は、保存できる範囲に収まる |
| U-help-dictionary-007 | 入力項目の説明（findItemHelp） | ヒヤリハットの説明は、設計の定義（緊急停止を伴う出来事は、数えない）を使う |
| U-help-dictionary-008 | 入力項目の説明（findItemHelp） | 故障回数の説明は、故障の定義（復旧の作業が必要になった出来事）と、軽微なエラーを数えないことを示す |
| U-help-dictionary-009 | 入力項目の説明（findItemHelp） | D-20（コスト 4 項目の単位）・D-21（復旧に要した時間）・D-22（操作性）の項目には、説明を付けない（故障回数は、故障の定義の説明がある） |
| U-help-dictionary-010 | 入力項目の説明（findItemHelp） | D-26 の合計の項目（自動取り込みの 5 項目）は、値の意味（今日これまでの累計）と、自動取り込みの値がある期間の扱いを説明する |
| U-help-dictionary-011 | 入力項目の説明（findItemHelp） | 満足度の項目・未定義の項目には、説明がない |
| U-help-dictionary-012 | カテゴリの説明（CATEGORY_HELP。data-dictionary.md 4 章） | すべてのカテゴリに、説明がある |

## `tests/unit/shared/http-host.test.ts`

### 概要

http・https の接続先（ホスト・URL）の構文の検査の単体テスト。 ファイルサーバー・農業情報基盤の連携先・Web Push の宛先が、同じ判定を使う。内部のアドレスの拒否は、バックエンドの address-guard が担う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-http-host-001 | isValidHost（ホスト） | 〈…〉（〈…〉）は、有効 |
| U-http-host-002 | isValidHost（ホスト） | 〈…〉（〈…〉）は、無効 |
| U-http-host-003 | parseHttpUrl（http・https の URL） | プロトコル・ホスト（小文字）・ポート・パスに分ける |
| U-http-host-004 | parseHttpUrl（http・https の URL） | ポート・パスなしも、受け付ける |
| U-http-host-005 | parseHttpUrl（http・https の URL） | ホストが 〈…〉 でも、受け付ける |
| U-http-host-006 | parseHttpUrl（http・https の URL） | 不正な URL（〈…〉）は、undefined |
| U-http-host-007 | isPublicFqdn（公開の FQDN の形） | 〈…〉（〈…〉）は、公開の FQDN |
| U-http-host-008 | isPublicFqdn（公開の FQDN の形） | 〈…〉（〈…〉）は、公開の FQDN ではない |

## `tests/unit/shared/ingestion-credentials-input.test.ts`

### 概要

ファイルサーバーの認証情報の登録の入力（D-47）のスキーマの単体テスト。 認証方式ごとの値の検証（ユーザー名の : ・制御文字、トークンの空白・改行・日本語・長さ）と、状態のスキーマ。

対象のコード: `src/shared/schemas/ingestion-credentials.ts`（`ingestion.ts` から再エクスポート）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-credentials-input-001 | Basic | ユーザー名・パスワードを受け付ける（パスワードに、空白・記号・日本語を含められる） |
| U-ingestion-credentials-input-002 | Basic | 〈…〉 は、無効 |
| U-ingestion-credentials-input-003 | Basic | ユーザー名 200 文字・パスワード 1000 文字は、有効（境界） |
| U-ingestion-credentials-input-004 | Bearer・API キー | 〈…〉: 前後の空白を取り除き、表示できる ASCII を受け付ける |
| U-ingestion-credentials-input-005 | Bearer・API キー | 〈…〉 は、無効 |
| U-ingestion-credentials-input-006 | Bearer・API キー | 2000 文字は、有効（境界） |
| U-ingestion-credentials-input-007 | Bearer・API キー | 認証方式 NONE・未知の認証方式は、無効。認証方式と値の組み合わせが違う（BEARER に apiKey）も、無効 |
| U-ingestion-credentials-input-008 | 認証情報の状態 | 〈…〉 を受け付ける。値は、持たない |
| U-ingestion-credentials-input-009 | 認証情報の状態 | 更新日時を持てる。未知の状態は、無効 |

## `tests/unit/shared/input-steps.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-input-steps-001 | 数値の入力の刻みの共有の定義 | 同じ項目（データ入力の項目と、同じ値を表す判断基準の指標）は、同じ刻みである |
| U-input-steps-002 | 数値の入力の刻みの共有の定義 | データ入力・判断基準の編集の範囲の刻みは、すべて、共有の定義と同じ |
| U-input-steps-003 | 数値の入力の刻みの共有の定義 | 既定の判断基準の指標は、すべて、刻みが定義され、既定の閾値は刻みの桁で表せる |
| U-input-steps-004 | 数値の入力の刻みの共有の定義 | 判断基準だけの指標の刻み（根拠: 表示の小数桁数・既定の閾値の桁）が、定めた値である |
| U-input-steps-005 | 数値の入力の刻みの共有の定義 | 定義のないキーは undefined。範囲の定義用の requireInputStep は、例外にする（定義の漏れに気づく） |
| U-input-steps-006 | 数値の入力の刻みの共有の定義 | 判断基準の温度の刻みは、データ入力の温度と同じ 0.1 |

## `tests/unit/shared/intervention.test.ts`

### 対象のコード

- `src/shared/schemas/intervention.ts`（介入記録のスキーマ `InterventionInputSchema`・`InterventionSchema`、種別・作業内容の定義、項目間の検証 `validateIntervention`、経過時間 `interventionElapsedMinutes`）

### 概要

人の介入の 1 件ずつの記録（FR-10。ADR-0036 D-1）の、項目の型・範囲と、項目間の検証（開始 < 終了、未来の日時は不可、作業内容は種別に合うもの、待ち時間は経過時間以下）を検証する。時計は、固定の現在時刻を引数で渡す。データは合成データ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-intervention-001 | 介入記録のスキーマ | 必須の項目だけで受け付け、待ち時間・関連する通知・メモは任意 |
| U-intervention-002 | 介入記録のスキーマ | 作業人数は 1 以上の整数。0・負の値・小数は拒否する |
| U-intervention-003 | 介入記録のスキーマ | 待ち時間は 0 以上。0 は、未入力（不明）と区別して受け付け、負の値は拒否する |
| U-intervention-004 | 介入記録のスキーマ | メモは、備考と同じ上限（超えると拒否する） |
| U-intervention-005 | 介入記録のスキーマ | 種別・作業内容は、定義にある値だけ |
| U-intervention-006 | 介入記録のスキーマ | 保存用のスキーマは、記録者・作成と更新の日時・論理削除を持つ |
| U-intervention-007 | 作業内容と種別 | 作業内容の全体は、種別ごとの選択肢の和集合で、どちらの種別にも「その他」がある |
| U-intervention-008 | 作業内容と種別 | 作業内容は、種別に合うものだけ |
| U-intervention-009 | 介入記録の項目間の検証 | 正しい入力は、誤りなし。経過時間（分）は、終了 − 開始 |
| U-intervention-010 | 介入記録の項目間の検証 | 開始が終了より後、または同じ日時は、終了日時の誤り |
| U-intervention-011 | 介入記録の項目間の検証 | 未来の日時は不可。時計のずれの許容（5 分）までは受け付ける |
| U-intervention-012 | 介入記録の項目間の検証 | 待ち時間は、経過時間（分）以下。経過時間と同じは受け付け、超えると待ち時間の誤り |
| U-intervention-013 | 介入記録の項目間の検証 | 作業内容が種別に合わないときは、作業内容の誤り |
| U-intervention-014 | 介入記録のスキーマ | 作業人数は、上限（100）まで。上限を超える値は拒否する |

## `tests/unit/shared/jst-date.test.ts`

### 概要

日本時間（JST。UTC+9 固定）の暦日のキー・日数の補助関数（`src/shared/time.ts`）の単体テスト。 日ごとの収穫数（ADR-0028 の D-3・D-4）が、暦日・暦月の区切りに使う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-jst-date-001 | jstDateKey: 日本時間の暦日のキー（YYYY-MM-DD） | UTC では前日でも、日本時間で日付が変わっていれば、翌日のキーになる（UTC 15:00 = JST 0:00） |
| U-jst-date-002 | jstDateKey: 日本時間の暦日のキー（YYYY-MM-DD） | 日本時間の昼は、UTC と同じ日 |
| U-jst-date-003 | jstDateKey: 日本時間の暦日のキー（YYYY-MM-DD） | 月・年をまたぐ（UTC 12/31 15:00 = JST 1/1 0:00） |
| U-jst-date-004 | jstMonthKey: 日本時間の暦月のキー（YYYY-MM） | UTC では月末でも、日本時間で翌月なら、翌月のキー |
| U-jst-date-005 | addJstDays: 暦日のキーに、日数を足す・引く | 〈…〉 に 〈…〉 日 → 〈…〉 |
| U-jst-date-006 | startOfJstDateKey: 暦日のキーの 0 時（日本時間。UTC の瞬間） | 日本時間の 0 時は、UTC の前日 15:00 |
| U-jst-date-007 | startOfJstDateKey: 暦日のキーの 0 時（日本時間。UTC の瞬間） | jstDateKey の逆（0 時のキーは、同じ日） |
| U-jst-date-008 | daysInJstMonth: 日本時間の暦月の日数 | 〈…〉 → 〈…〉 日 |
| U-jst-date-009 | daysInJstMonth: 日本時間の暦月の日数 | UTC では 10 月末でも、日本時間で 11 月なら、11 月の日数（30 日） |

## `tests/unit/shared/manual-entry.test.ts`

### 対象のコード

- `src/shared/schemas/manual-entry.ts`（手動入力の検証。`manualItemsOfCategory`、`describeRange`、`findItemValueViolation`、`validateManualEntry`、定数 `MAX_NOTE_LENGTH` = 2000、`FUTURE_TOLERANCE_MINUTES` = 5。画面と API で共有）
- `src/shared/constants/items.ts`（データ項目のカタログ。`findItemDefinition`、`ItemDefinition`）

### 概要

- Vitest の `node` プロジェクト。スタブは使わない。
- 共通の準備: 現在時刻を引数で渡す（`NOW` = 2026-10-09T03:00:00.000Z。時計の固定ではなく、`validateManualEntry(draft, NOW)` に明示）。`draft(overrides)` が、正しい入力（設備 `ROBOT-01`、カテゴリ `FAILURE`、計測日時 2026-10-09T02:00:00.000Z、項目 `{failureCount: 2}`、備考 空）を作り、テストごとに一部を上書きする。`item(key)` がカタログから項目を取り出す。`names(errors)` がエラーの項目名の配列を返す。

### 関連する UC

UC-07（取得できないデータを手動で入力・補完する）、UC-18（入力済みデータを管理する。修正時も同じ検証）。根拠: 手動入力の検証（設備・カテゴリ・計測日時・項目の値・備考）を検証している。

### テスト詳細

#### manualItemsOfCategory

| ID                 | テスト名                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                            |
| ------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-manual-entry-001 | カテゴリの項目のうち、手動入力できる項目だけを返す | `manualItemsOfCategory('FAILURE')` の項目の識別子に `failureCount` が含まれる。`manualItemsOfCategory('ENVIRONMENT')` が返す各項目の `origins` に `MANUAL` が含まれる（手動入力できない項目が混ざらないことの確認。戻り値が空の場合も通る） |

#### describeRange（入力できる値の説明）

| ID                 | テスト名                                             | 検証内容（前提・操作・期待結果）                                                                                                                            |
| ------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-manual-entry-002 | 下限だけの整数・数値、下限と上限のある整数を説明する | `operationStepCount` が「0以上の整数」、`operationMinutes` が「0以上の数値」。`operationStepCount` に min = 1・max = 5 を指定した定義が「1以上5以下の整数」 |
| U-manual-entry-003 | 範囲がなければ、型だけを説明する                     | 入力: `operationStepCount` から min・max を除いた定義。期待: 「整数」。同じ定義の valueType を number にすると「数値」                                      |

#### findItemValueViolation

| ID                 | テスト名                                                      | 検証内容（前提・操作・期待結果）                                                                                                            |
| ------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| U-manual-entry-004 | 正しい値は null。不正な値は、項目名と値の説明を含む理由を返す | `operationStepCount` に 3 → null。-1 → 「操作ステップ数は0以上の整数で指定してください。」。1.5 → null でない（理由の文字列は確認していない） |

#### validateManualEntry（手動入力の検証）

| ID                 | テスト名                                                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-manual-entry-005 | 正しい入力は、エラーなし                                                                               | 正しい入力（既定の draft）。期待: 空配列                                                                                                                                                                                                                                                                                                               |
| U-manual-entry-006 | 必須の項目（設備・カテゴリ・計測日時・項目の値）が空なら、それぞれのエラーを返す                       | 入力: equipmentId = 空白 1 文字（' '）、category = ''、observedAt = ''、items = {}。期待: エラーの項目名をソートすると `['category', 'equipmentId', 'items', 'observedAt']`（空・欠損の同値クラス）                                                                                                                                                    |
| U-manual-entry-008 | 計測日時: 形式が不正ならエラー。未来は許容（5分）を超えるとエラーで、許容の範囲内なら有効              | observedAt = 'invalid' → `{observedAt, '計測日時の形式が正しくありません。'}`。observedAt = NOW + 5 分ちょうど（`FUTURE_TOLERANCE_MINUTES` 分）→ エラーなし（空配列。境界の有効）。NOW + 5 分 + 1 ミリ秒 → `{observedAt, '計測日時に未来の日時は指定できません。'}`（境界の無効）                                                                          |
| U-manual-entry-009 | 項目: カテゴリに含まれない項目・存在しない項目は、エラー。カテゴリが不明な場合は、項目を指定できない旨 | カテゴリ FAILURE に items = {operationStepCount: 1}（他カテゴリの項目）→ `{items.operationStepCount, 'この項目は「故障情報」に含まれません。'}` を含む。items = {noSuchItem: 1}（カタログにない項目）→ エラーの項目名がちょうど `['items.noSuchItem']`。category = ''、items = {failureCount: 1} → `{items.failureCount, '項目を指定できません。'}` を含む |
| U-manual-entry-010 | 項目の値が、型・範囲に合わなければ、項目ごとにエラー                                                   | failureCount = -1 → エラーの項目名がちょうど `['items.failureCount']`。failureCount = 'abc'（文字列）→ エラーが 1 件                                                                                                                                                                                                                                   |
| U-manual-entry-011 | 備考: 上限の文字数まで有効。超えるとエラー                                                             | 備考が「あ」×2000 文字（`MAX_NOTE_LENGTH`）→ エラーなし（境界の有効）。「あ」×2001 文字 → `{note, '備考は2000文字以内で入力してください。'}` を含む（境界の無効）                                                                                                                                                                                        |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-manual-entry-012 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） | 稼働情報の 4 項目と、収穫情報の収穫数・1 果実あたりの収穫時間を、手動入力の項目にする |
| U-manual-entry-013 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） | 稼働情報の手動入力は、エラーなしで検証を通る（0 以上の数値） |
| U-manual-entry-014 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） | 収穫数は 0 以上の整数（手動入力） |
| U-manual-entry-015 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） > 1 果実あたりの収穫時間: 手動入力は 0〜1800 秒（データとしては 0〜3,600 秒） | 説明に、手動入力の範囲を示す |
| U-manual-entry-016 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） > 1 果実あたりの収穫時間: 手動入力は 0〜1800 秒（データとしては 0〜3,600 秒） | 〈…〉 秒は有効（境界を含む） |
| U-manual-entry-017 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） > 1 果実あたりの収穫時間: 手動入力は 0〜1800 秒（データとしては 0〜3,600 秒） | 〈…〉 秒は、手動入力の範囲外（範囲を示すエラー） |
| U-manual-entry-018 | 自動取り込みの項目を、手動でも入力できる（予備の入口。ADR-0016 の D-10） > 1 果実あたりの収穫時間: 手動入力は 0〜1800 秒（データとしては 0〜3,600 秒） | データとしての上限（3,600 秒）は、別に保つ（項目の定義） |
| U-manual-entry-019 | describeRange（入力できる値の説明） | 環境情報の項目は、データとして許容する範囲（上限・下限）を説明する（D-10） |
| U-manual-entry-020 | validateManualEntry（手動入力の検証） | 手動入力できないカテゴリ（不明な値）は、エラー |
| U-manual-entry-021 | validateManualEntry（手動入力の検証） > ステータスコード（文字列の項目。ステータスのカテゴリ） | ステータスのカテゴリで、ステータスコードを、文字列で入力できる |
| U-manual-entry-022 | validateManualEntry（手動入力の検証） > ステータスコード（文字列の項目。ステータスのカテゴリ） | 文字列でない・空のコード（〈…〉）は、選択を求めるエラー |
| U-manual-entry-023 | validateManualEntry（手動入力の検証） > ステータスコード（文字列の項目。ステータスのカテゴリ） | 数値の項目に、文字列は指定できない（範囲を示すエラー） |
| U-manual-entry-024 | validateManualEntry（手動入力の検証） > ステータスコード（文字列の項目。ステータスのカテゴリ） | 入力のスキーマは、数値と文字列を受け付ける（それ以外は受け付けない） |
| U-manual-entry-025 | validateManualEntry（手動入力の検証） > 環境情報の値の範囲（D-10。範囲外は保存できない。境界値は有効） | 〈…〉: 下限（〈…〉）・上限（〈…〉）は有効 |
| U-manual-entry-026 | validateManualEntry（手動入力の検証） > 環境情報の値の範囲（D-10。範囲外は保存できない。境界値は有効） | 〈…〉: 範囲外の値（〈…〉）は、範囲を示すエラー |
| U-manual-entry-027 | validateManualEntry（手動入力の検証） > 満足度（D-18: 9観点すべてが必須） | 9観点がすべて揃っていれば、エラーなし |
| U-manual-entry-028 | validateManualEntry（手動入力の検証） > 満足度（D-18: 9観点すべてが必須） | 一部の観点だけの入力は、入力のない観点ごとに、選択を求めるエラー |
| U-manual-entry-029 | validateManualEntry（手動入力の検証） > 満足度（D-18: 9観点すべてが必須） | 観点が1つも入力されていなければ、9観点すべてのエラーと、項目のエラー |
| U-manual-entry-030 | validateManualEntry（手動入力の検証） > 満足度（D-18: 9観点すべてが必須） | 揃っていても、範囲外の値（0・6）は、その観点のエラー |
| U-manual-entry-031 | validateManualEntry（手動入力の検証） > 満足度（D-18: 9観点すべてが必須） | 満足度以外のカテゴリには、全項目の必須を課さない |
| U-manual-entry-032 | 対象の設備の種別ごとの、手動入力のカテゴリ | ハウスは満足度情報だけ、環境センサーは環境情報だけ、ロボットは、環境情報・満足度情報以外（手動入力のカテゴリの順） |
| U-manual-entry-033 | 対象の設備の種別ごとの、手動入力のカテゴリ | 手動入力のカテゴリは、どれも、いずれかの種別で選べる。1 つのカテゴリは、1 つの種別だけ |
| U-manual-entry-034 | validateManualEntry（手動入力の検証） > 項目間の制約: 収穫成功回数は、収穫試行回数以下 | 成功回数が試行回数以下なら、エラーなし（同じ値も可） |
| U-manual-entry-035 | validateManualEntry（手動入力の検証） > 項目間の制約: 収穫成功回数は、収穫試行回数以下 | 成功回数が試行回数より大きければ、収穫成功回数の欄にエラーを返す |
| U-manual-entry-036 | validateManualEntry（手動入力の検証） > 項目間の制約: 収穫成功回数は、収穫試行回数以下 | 片方だけの入力は、比べない |
| U-manual-entry-037 | validateManualEntry（手動入力の検証） > 項目間の制約: 収穫成功回数は、収穫試行回数以下 | 収穫数など、他の項目とは比べない |
| U-manual-entry-038 | validateManualEntry（手動入力の検証） > 項目間の制約: 収穫成功回数は、収穫試行回数以下 | 値が不正（整数でない・負の値・数値でない）なら、項目ごとの誤りだけを返し、項目間の誤りは重ねない |
| U-manual-entry-039 | validateManualEntry: 項目間の制約（果実損傷数 + 誤収穫数は、収穫数以下） | 合計が収穫数以下なら、エラーなし（同じ値も可） |
| U-manual-entry-040 | validateManualEntry: 項目間の制約（果実損傷数 + 誤収穫数は、収穫数以下） | 合計が収穫数より大きければ、果実損傷数の欄にエラーを返す |
| U-manual-entry-041 | validateManualEntry: 項目間の制約（果実損傷数 + 誤収穫数は、収穫数以下） | 3 つの値がそろわない入力は、比べない |
| U-manual-entry-042 | validateManualEntry: 項目間の制約（果実損傷数 + 誤収穫数は、収穫数以下） | 値が不正（整数でない・負の値・数値でない）なら、項目ごとの誤りだけを返し、項目間の誤りは重ねない |
| U-manual-entry-043 | validateManualEntry: 項目間の制約（果実損傷数 + 誤収穫数は、収穫数以下） | 成功回数と試行回数の制約にも同時に違反すれば、両方を返す |
| U-manual-entry-044 | 古い計測日時（90 日より前）の判定 | 基準の日数は、評価の期間の選択肢の最大値と同じ（90 日） |
| U-manual-entry-045 | 古い計測日時（90 日より前）の判定 | 90 日より前（1 ミリ秒でも）は古い。ちょうど 90 日・それより新しい日時は、古くない |
| U-manual-entry-046 | 古い計測日時（90 日より前）の判定 | 日時として読めない値は、古いとは判定しない（形式の検証が別に扱う） |
| U-manual-entry-047 | 古い計測日時（90 日より前）の判定 | 入力の検証（validateManualEntry）は、古い日時を、エラーにしない（確認のうえで保存できる） |

## `tests/unit/shared/manual-input-items-definition.test.ts`

### 概要

手動入力の項目の定義（確定。docs/10_design/data/data-dictionary.md 5.2）の確認。 データ辞書 5.2 の表（カテゴリ・日本語名・識別子・型・範囲・単位・使う観点・状態）が、項目のカタログ（`items.ts`）と 食い違わないこと、ADR-0017 で「参考として残す」と決めた項目が、観点で使わない参考の項目として書かれていることを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-manual-input-items-definition-001 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 手動入力だけの項目は、すべて 5.2 の表にある（過不足なし）。環境情報と満足度情報の行を含めて 19 行 |
| U-manual-input-items-definition-002 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 〈…〉: カテゴリ・日本語名・型・範囲・単位が、実装と同じ値で書かれている |
| U-manual-input-items-definition-003 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 手動入力の項目のカテゴリは、すべて手動入力で選べるカテゴリ（FR-4.1） |
| U-manual-input-items-definition-004 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 環境情報の行は 5.1 の環境 4 項目（温度・湿度・照度・CO2濃度）、満足度情報の行は 9 観点の 1〜5 のスター（整数）と一致する |
| U-manual-input-items-definition-005 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | すべての行の状態が「確定」（本システムが定める）。仮の行は残っていない |
| U-manual-input-items-definition-006 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 〈…〉 は、ADR-0017 のとおり「参考として残す」項目。観点の判定に使わないと書かれている（確定の対象） |
| U-manual-input-items-definition-007 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 参考の項目以外は、使う観点が書かれている（観点の名前） |
| U-manual-input-items-definition-008 | 手動入力の項目: データ辞書 5.2 の表と、項目のカタログ（実装）の一致 | 5.2 に、手動入力の項目が確定であること・見直しの条件が書かれ、Q-001 の TODO は残っていない |

## `tests/unit/shared/ngsi-ld-context.test.ts`

### 概要

農業情報基盤の連携の context（JSON-LD。独自の型・属性の定義。ADR-0024）の確認。 context は、このリポジトリに置き、GitHub の raw の URL を、設定の context URL にする（機密情報を含まない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ngsi-ld-context-001 | 農業情報基盤の連携の context | JSON-LD として読め、スマートデータモデル（Environment）の context を取り込み、独自の用語は、@vocab で定義する |
| U-ngsi-ld-context-002 | 農業情報基盤の連携の context | 設定の context URL の既定は、この context を指す（リポジトリの docs の、同じパス） |
| U-ngsi-ld-context-003 | 農業情報基盤の連携の context | 接続先・認証情報・ホスト名（基盤のホスト）を、含まない |

## `tests/unit/shared/observation-list-period.test.ts`

### 概要

観測値の一覧の、並べ替え・キーワード検索で必須の期間（31 日以内）の判定（ADR-0007 の判断）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-observation-list-period-001 | requiresListPeriod（期間が必須の操作か） | 計測日時の順で、キーワードがなければ、不要（全期間をページで送れる） |
| U-observation-list-period-002 | requiresListPeriod（期間が必須の操作か） | 値・カテゴリの順、または、キーワード（空白だけは除く）があれば、必要 |
| U-observation-list-period-003 | requiresListPeriod: 「問題あり」の絞り込み（SC-09-3） | 計測日時の順で、キーワードがなくても、「問題あり」を指定したら、必要 |
| U-observation-list-period-004 | requiresListPeriod: 「問題あり」の絞り込み（SC-09-3） | 「問題あり」を指定しない（false・未指定）なら、これまでどおり |
| U-observation-list-period-005 | listPeriodGuidance（期間が必要なときの案内） | 「問題あり」を指定したときは、期間（31 日以内）と、多いときは期間を狭める案内。それ以外は、並べ替え・検索の案内 |
| U-observation-list-period-006 | checkListPeriod（期間の判定） | 上限は 31 日 |
| U-observation-list-period-007 | checkListPeriod（期間の判定） | 開始・終了の両方がなければ、MISSING（片方だけでも） |
| U-observation-list-period-008 | checkListPeriod（期間の判定） | 境界: ちょうど 31 日は、有効（null）。1 ミリ秒でも超えたら、TOO_LONG |
| U-observation-list-period-009 | checkListPeriod（期間の判定） | 短い期間・同じ日時は、有効 |
| U-observation-list-period-010 | checkListPeriod（期間の判定） | 案内の文言に、31 日を含む |
| U-observation-list-period-011 | checkListPeriod（期間の判定） | 開始が終了より後なら、REVERSED（上限の判定より先）。不正な日時は、INVALID |

## `tests/unit/shared/push-endpoint.test.ts`

### 概要

Web Push の購読の宛先（PushEndpointSchema）の単体テスト。 宛先は https のみで、ホストは公開の FQDN の形に限る（接続の直前の検査は、送信側が行う。ここは構文の検査）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-push-endpoint-001 | PushEndpointSchema（Web Push の購読の宛先） | 〈…〉（〈…〉）は、受け付ける |
| U-push-endpoint-002 | PushEndpointSchema（Web Push の購読の宛先） | 〈…〉（〈…〉）は、拒否する |

## `tests/unit/shared/request-limits.test.ts`

### 概要

リクエスト用スキーマの上限の単体テスト。巨大な入力を API の入口で拒否する（手動入力の項目数・識別子・文字列の値、カーソル、ロール ID）。保存済みのデータの読み込み（`ManualEntrySchema`）は、上限を超える形も読めること。閲覧の割り当ての `userIds` は、スキーマで重複を除く。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-request-limits-001 | リクエスト用スキーマの上限 | 手動入力のリクエスト: 項目数は 50 件まで |
| U-request-limits-002 | リクエスト用スキーマの上限 | 手動入力のリクエスト: 項目の識別子は 100 文字まで |
| U-request-limits-003 | リクエスト用スキーマの上限 | 手動入力のリクエスト: 文字列の値は 100 文字まで |
| U-request-limits-004 | リクエスト用スキーマの上限 | 保存済みの手動入力の読み込みは、上限を超える形も読める（保存側は緩い） |
| U-request-limits-005 | リクエスト用スキーマの上限 | カーソルは 1000 文字まで |
| U-request-limits-006 | リクエスト用スキーマの上限 | 正常なカーソルの最大の長さは、上限に収まる（観測値の 4 要素。各要素は最長） |
| U-request-limits-007 | リクエスト用スキーマの上限 | ロール ID は 100 文字まで（作成・更新） |
| U-request-limits-008 | リクエスト用スキーマの上限 | 閲覧の割り当て: userIds の重複を除く（初出の順）。件数の上限は除く前の件数 |

## `tests/unit/shared/shared.test.ts`

### 対象のコード

- `src/shared/constants/viewpoints.ts`（観点の定義 `VIEWPOINTS`、`findViewpointMeta`、`viewpointsForEquipmentType`）
- `src/shared/constants/items.ts`（データ項目のカタログ `ITEM_CATALOG`、`CATEGORIES`、`itemsOfCategory`、`findItemDefinition`、`isValidItemValue`、`satisfactionItemKey`）
- `src/shared/constants/metrics.ts`（メトリクスの表示。`formatMetricValue`、`getMetricMeta`、`MISSING_VALUE_TEXT`）
- `src/shared/schemas/criteria.ts`（判断基準のスキーマと検証。`CriterionSchema`、`findThresholdOrderViolation`、`validateCriteriaInput`）
- `src/shared/schemas/auth.ts`（パスワードの条件。`PASSWORD_MIN_LENGTH` = 8、`PasswordSchema`、`findPasswordPolicyViolation`）
- `src/shared/schemas/equipment.ts`（設備のスキーマ `EquipmentSchema`）、`src/shared/schemas/common.ts`（識別子の変換 `toEquipmentId`・`toUserId`）、`src/shared/schemas/observation.ts`（`observationKey`）
- `src/shared/errors.ts`（`AppError`）、`src/shared/schemas/api.ts`（`PageQuerySchema`）

### 概要

- Vitest の `node` プロジェクト。フロントエンドとバックエンドで共有する定義・スキーマ・検証の単体テスト。スタブ・時計は使わない。インポートは `@smart-farm/shared/...`。
- 共通の準備: 判断基準の検証の describe は、正しい入力 `valid`（指標 `mttrHours`、種別 UPPER、閾値 cautionFrom 5・errorFrom 10、条件名「条件」）を共有。設備のスキーマの describe は、基本の入力 `base`（equipmentId `ROBOT-1`、名称「ロボット」、isDeleted false、createdAt 2026-10-01T00:00:00Z）を共有。

### 関連する UC

UC-01（観点別の状態の確認。観点の定義）、UC-07（手動入力。項目の値の検証）、UC-12（設備の構成の管理。設備のスキーマ）、UC-13・UC-14（ログイン・ユーザー管理。パスワードの条件）、UC-19（判断基準を編集する。判断基準の検証）、UC-21（満足度。満足度の項目）。根拠: テストが、これらの UC が使う定義・検証（観点・項目・判断基準の保存条件・パスワード・設備の親子関係）を検証している。観測値の一意キー・エラー型・ページ分割は（UC に直接対応しない基盤: 共通の型・スキーマ）。

### テスト詳細

#### 観点の定義

| ID           | テスト名                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                               |
| ------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-shared-001 | 10観点を、表示順（収穫精度 → … → 満足度）で持つ      | `VIEWPOINTS` の名称が、収穫精度・収穫速度・環境適応性・操作性・メンテナンス性・コスト効率・安全性・データ活用度合い・耐久性・満足度の順に一致                                                                                  |
| U-shared-002 | 設備の種別ごとに、評価する観点を決める               | `viewpointsForEquipmentType('FACILITY')` が 10 件。`'ROBOT'` の観点の id が harvestAccuracy・harvestSpeed・operability・maintainability・costEfficiency・safety・durability の順。`'SENSOR'` が environmentalAdaptability のみ |
| U-shared-003 | 観点の識別子から観点を引く。存在しなければ undefined | `findViewpointMeta('safety')` の名称が「安全性」。`findViewpointMeta('nothing')` が undefined                                                                                                                                  |

#### データ項目のカタログ

| ID           | テスト名                                      | 検証内容（前提・操作・期待結果）                                                                                                 |
| ------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| U-shared-004 | 項目の識別子は重複しない                      | `ITEM_CATALOG` の itemKey の集合の大きさが、配列の長さと等しい                                                                   |
| U-shared-005 | すべてのカテゴリに、項目がある                | `CATEGORIES` の各カテゴリで、`itemsOfCategory` の件数が 0 より大きい                                                             |
| U-shared-006 | 満足度の項目は、満足度以外の9観点に対して持つ | `itemsOfCategory('SATISFACTION')` が 9 件。`satisfactionItemKey('safety')` の項目が min = 1、max = 5、valueType = integer を持つ |
| U-shared-007 | 項目が見つからなければ undefined              | `findItemDefinition('nothing')` が undefined                                                                                     |

項目の値の検証（it.each。`isValidItemValue(項目, 値)` が期待値と一致するか。値の違いによる有効・無効の同値分割・境界値）:

| ID           | テスト名                                                     | 項目                               | 入力値           | 期待結果（有効か） | 観点                        |
| ------------ | ------------------------------------------------------------ | ---------------------------------- | ---------------- | ------------------ | --------------------------- |
| U-shared-008 | harvestCount に 0 を入力すると、有効かどうかは true          | harvestCount（整数）               | 0                | true               | 境界（最小。有効）          |
| U-shared-009 | harvestCount に 3 を入力すると、有効かどうかは true          | harvestCount                       | 3                | true               | 有効（整数）                |
| U-shared-010 | harvestCount に -1 を入力すると、有効かどうかは false        | harvestCount                       | -1               | false              | 無効（下限未満）            |
| U-shared-011 | harvestCount に 2.5 を入力すると、有効かどうかは false       | harvestCount                       | 2.5              | false              | 無効（整数でない）          |
| U-shared-012 | humidityPercent に 100 を入力すると、有効かどうかは true     | humidityPercent                    | 100              | true               | 境界（上限。有効）          |
| U-shared-013 | humidityPercent に 100.5 を入力すると、有効かどうかは false  | humidityPercent                    | 100.5            | false              | 無効（上限超過）            |
| U-shared-014 | temperatureCelsius に -5.5 を入力すると、有効かどうかは true | temperatureCelsius                 | -5.5             | true               | 有効（負の小数）            |
| U-shared-015 | temperatureCelsius に NaN を入力すると、有効かどうかは false | temperatureCelsius                 | `Number.NaN`     | false              | 無効（非数）                |
| U-shared-016 | temperatureCelsius に 20 を入力すると、有効かどうかは false  | temperatureCelsius                 | `'20'`（文字列） | false              | 無効（型が違う）            |
| U-shared-017 | statusCode に RUNNING を入力すると、有効かどうかは true      | statusCode                         | `'RUNNING'`      | true               | 有効（文字列）              |
| U-shared-018 | statusCode に  を入力すると、有効かどうかは false | statusCode | `''`（空文字列） | false | 無効（空） |
| U-shared-019 | statusCode に 1 を入力すると、有効かどうかは false           | statusCode                         | 1（数値）        | false              | 無効（型が違う）            |
| U-shared-020 | satisfaction.safety に 5 を入力すると、有効かどうかは true   | satisfaction.safety（1〜5 の整数） | 5                | true               | 境界（上限。有効）          |
| U-shared-021 | satisfaction.safety に 0 を入力すると、有効かどうかは false  | satisfaction.safety                | 0                | false              | 境界（下限の 1 つ下。無効） |
| U-shared-022 | satisfaction.safety に 6 を入力すると、有効かどうかは false  | satisfaction.safety                | 6                | false              | 境界（上限の 1 つ上。無効） |

#### メトリクスの表示

| ID           | テスト名                                         | 検証内容（前提・操作・期待結果）                                                                                                                   |
| ------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-shared-023 | 単位つきで、定義された桁数に整形する             | `formatMetricValue('marketableFruitRatePercent', 90)` が「90.0%」。`('economicProductivity', 1.234)` が「1.23」。`('harvestCount', 12)` が「12個」 |
| U-shared-024 | 欠損は「—」で表示する                            | `formatMetricValue('mttrHours', null)` と `('mttrHours', undefined)` が、どちらも `MISSING_VALUE_TEXT` と一致                                      |
| U-shared-060 | 非有限値（NaN・±Infinity）は欠損と同じ「—」で表示する | `formatMetricValue` と `formatMetricValueParts` が、NaN・±Infinity で `MISSING_VALUE_TEXT`（単位なし） |
| U-shared-025 | 定義にない識別子は、識別子をそのままラベルにする | `getMetricMeta('totallyUnknown')` が `{label: 'totallyUnknown', unit: '', fractionDigits: 1}` と一致                                               |
| U-shared-026 | 小数の項目は、カタログの単位から補う             | `getMetricMeta('temperatureCelsius')` が label「温度」、unit「℃」、fractionDigits 1 を含む                                                         |

#### 判断基準の検証

`validateCriteriaInput({criteria: [...]})` が返すエラー配列を確認する。

| ID           | テスト名                                                | 検証内容（前提・操作・期待結果）                                                                                                                       |
| ------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-shared-027 | 正しい判断基準は、エラーなし                            | `valid`（UPPER、cautionFrom 5・errorFrom 10）→ 空配列                                                                                                  |
| U-shared-028 | 上限型: 注意開始値と異常開始値が同じ は保存できない     | UPPER、cautionFrom 10・errorFrom 10（等しい。境界の無効）→ エラーが 1 件で、項目名が `criteria.0.thresholds`                                           |
| U-shared-029 | 上限型: 注意開始値が異常開始値より大きい は保存できない | UPPER、cautionFrom 11・errorFrom 10 → エラー 1 件、項目名 `criteria.0.thresholds`                                                                      |
| U-shared-030 | 下限型: 異常下限が注意下限以上 は保存できない           | LOWER、errorBelow 90・cautionBelow 80 → エラー 1 件、項目名 `criteria.0.thresholds`                                                                    |
| U-shared-031 | 範囲型: 正常下限が正常上限以上 は保存できない           | RANGE、errorLower 0・normalLower 30・normalUpper 20・errorUpper 40 → エラー 1 件、項目名 `criteria.0.thresholds`                                       |
| U-shared-032 | 範囲型: 異常下限が正常下限以上 は保存できない           | RANGE、errorLower 10・normalLower 10・normalUpper 20・errorUpper 40（等しい）→ エラー 1 件、項目名 `criteria.0.thresholds`                             |
| U-shared-033 | 範囲型: 正常上限が異常上限以上 は保存できない           | RANGE、errorLower 0・normalLower 10・normalUpper 40・errorUpper 40（等しい）→ エラー 1 件、項目名 `criteria.0.thresholds`                              |
| U-shared-034 | 範囲型の正しい組み合わせは保存できる                    | RANGE、errorLower 0・normalLower 10・normalUpper 25・errorUpper 35。`CriterionSchema.safeParse` が成功。`findThresholdOrderViolation` が null          |
| U-shared-035 | 数値でない閾値は保存できない                            | UPPER、cautionFrom が文字列 'x'・errorFrom 10 → 最初のエラーが、項目名 `criteria.0.thresholds.cautionFrom`、メッセージ「閾値は数値で指定してください。」 |
| U-shared-036 | 条件名が空欄または200文字超なら保存できない             | 条件名が空白のみ（' '）→ 最初のエラーの項目名が `criteria.0.label`。「あ」×201 文字 → 同じ（境界の無効）。「あ」×200 文字 → 空配列（境界の有効）       |
| U-shared-037 | 条件が0件、または20件を超えるときは保存できない         | 条件 0 件 → 最初のエラーの項目名が `criteria`。同じ条件 20 件 → 空配列（境界の有効）。21 件 → 最初のエラーの項目名が `criteria`（境界の無効）          |

#### パスワードの条件

条件: 8 文字以上で、英大文字・英小文字・数字を含む。it.each は、各パスワードで `findPasswordPolicyViolation(password) === null` と `PasswordSchema.safeParse(password).success` の両方が、期待値と一致するかを確認。

| ID           | テスト名                                     | パスワード                                     | 期待結果（条件を満たすか） | 観点                          |
| ------------ | -------------------------------------------- | ---------------------------------------------- | -------------------------- | ----------------------------- |
| U-shared-038 | Abcdef1 は、条件を満たすかどうか: false      | `Abcdef1`（7 文字）                            | false                      | 境界（8 文字の 1 つ下。無効） |
| U-shared-039 | Abcdefg1 は、条件を満たすかどうか: true      | `Abcdefg1`（8 文字、大文字・小文字・数字あり） | true                       | 境界（8 文字。有効）          |
| U-shared-040 | abcdefg1 は、条件を満たすかどうか: false     | `abcdefg1`（8 文字、大文字なし）               | false                      | 無効（大文字なし）            |
| U-shared-041 | ABCDEFG1 は、条件を満たすかどうか: false     | `ABCDEFG1`（8 文字、小文字なし）               | false                      | 無効（小文字なし）            |
| U-shared-042 | Abcdefgh は、条件を満たすかどうか: false     | `Abcdefgh`（8 文字、数字なし）                 | false                      | 無効（数字なし）              |
| U-shared-043 | （空文字列） は、条件を満たすかどうか: false | `''`（空）                                     | false                      | 無効（空）                    |

| ID           | テスト名          | 検証内容（前提・操作・期待結果）                                                                          |
| ------------ | ----------------- | --------------------------------------------------------------------------------------------------------- |

#### 設備・識別子・観測値のスキーマ

| ID           | テスト名                                                       | 検証内容（前提・操作・期待結果）                                                                                                                                                                                    |
| ------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-shared-045 | ロボット・センサーは親のハウスが必須で、ハウスは親を持てない   | `EquipmentSchema.safeParse`: ROBOT で facilityId なし → 失敗。ROBOT で facilityId `HOUSE-1` → 成功。FACILITY で facilityId なし → 成功。FACILITY で facilityId `HOUSE-1` → 失敗（センサーのケースは確認していない） |
| U-shared-046 | 名称は必須で、前後の空白は除く                                 | FACILITY の名称が空白のみ（' '）→ `safeParse` が失敗。名称「 ハウス 」を `parse` すると、名称が「ハウス」                                                                                                           |
| U-shared-047 | 識別子は、英数字・ハイフン・アンダースコアのみで、先頭は英数字 | `toEquipmentId('HOUSE_01-a')` がそのまま返る。`toEquipmentId('-bad')`（先頭がハイフン）が例外。`toEquipmentId('日本語')` が例外。`toUserId('')` が例外                                                              |
| U-shared-048 | 観測値の一意キーは、設備・項目・計測日時・取得元から作る       | `observationKey({equipmentId: ROBOT-1, itemKey: harvestCount, observedAt: 2026-10-09T01:00:00.000Z, source: MANUAL})` が `ROBOT-1#harvestCount#2026-10-09T01:00:00.000Z#MANUAL`                                     |

#### エラー型とページ分割

| ID           | テスト名                                                      | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-shared-049 | AppError は、コード・メッセージ・項目ごとのエラー・原因を持つ | `new AppError('VALIDATION_ERROR', '入力が不正です', {fields: [{name:'a', message:'b'}], cause})`。期待: Error のインスタンス。`code` が `VALIDATION_ERROR`。`fields` が指定の配列。`cause` が渡した原因と同一。`new AppError('NOT_FOUND', 'なし').fields` が空配列（メッセージの値は確認していない） |
| U-shared-050 | ページ分割の既定は20件で、1〜100件に制限する                  | `PageQuerySchema.parse({}).limit` が 20。`{limit: '50'}` が 50（文字列を数値に変換）。`{limit: '0'}` は失敗、`{limit: '101'}` は失敗（境界の無効）。（境界の有効値 1・100 は確認していない）                                                                                                                                                              |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-shared-051 | 重点 2 観点（ダッシュボードの「現在」のカード） | 収穫速度・環境適応性の 2 つで、表示順に並ぶ（収穫精度は、「現在」を持たない） |
| U-shared-052 | 表示の既定の長期の期間（期間を選ばないときの表示。全観点で 30 日） | 満足度も、ほかの観点も、30 日 |
| U-shared-053 | 表示の既定の長期の期間（期間を選ばないときの表示。全観点で 30 日） | 既定の期間は、選べる長期の期間のいずれか。知らない観点は、共通の既定 |
| U-shared-054 | 最終ステータス（通知・連携・変化の記録の基準）の長期の期間（表示の既定とは別。ADR-0028） | 満足度は 30 日。ほかの観点は 7 日（表示の既定の 30 日とは、別） |
| U-shared-055 | 最終ステータス（通知・連携・変化の記録の基準）の長期の期間（表示の既定とは別。ADR-0028） | 基準の期間は、選べる長期の期間のいずれか（評価のジョブが、毎回その期間の結果を作る）。知らない観点は、共通の 7 日 |
| U-shared-056 | メトリクスの表示 | 数値と単位に分けて整形できる（画面が、数値を大きく、単位を小さく示すため）。つなぐと、整形した文字列と同じ。欠損は、単位なしの「—」 |
| U-shared-057 | パスワードの条件 | 最低〈…〉文字を求める |
| U-shared-058 | パスワードの変更の入力・認証済みの利用者（D-45） | パスワードの変更: 現在のパスワードは必須（128 文字まで）。新しいパスワードは、パスワードの条件を満たすこと |
| U-shared-059 | パスワードの変更の入力・認証済みの利用者（D-45） | 認証済みの利用者: 変更が必要な旨（mustChangePassword）の指定がなければ false（この項目ができる前の、保存済みのセッション） |

## `tests/unit/shared/smoke-env.test.ts`

### 概要

サーバーレス環境のスモークテストの、接続先・認証情報の読み取り（tests/smoke/support/smoke-env.ts）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-smoke-env-001 | スモークテストの環境変数 | URL・ユーザーID・パスワードを読む。URL は、末尾のスラッシュを除いた origin にする |
| U-smoke-env-002 | スモークテストの環境変数 | ローカルの確認用に限り、http の localhost を許す |
| U-smoke-env-003 | スモークテストの環境変数 | 〈…〉 が未指定・空なら、その名前を示すエラーにする |
| U-smoke-env-004 | スモークテストの環境変数 | SMOKE_BASE_URL が不正（〈…〉）ならエラーにする |
| U-smoke-env-005 | スモークテストの環境変数 | エラーメッセージに、パスワードを含めない |

## `tests/unit/shared/smoke-report.test.ts`

### 概要

サーバーレス環境のスモークテストの結果ログの組み立て（tests/smoke/support/smoke-report.ts）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-smoke-report-001 | 取り込みの実行時間の行 | 件数・最大・p50・p95 と、タイムアウトに対する最大の割合を示す |
| U-smoke-report-002 | 取り込みの実行時間の行 | 実行の記録がなければ、その旨を示す |
| U-smoke-report-003 | 結果ログ | 実行日時・端末の環境・許容時間・操作ごとの結果・集計・判定を含む |
| U-smoke-report-004 | 結果ログ | すべて許容時間内なら、NG 0 件と判定する。取り込みの実行時間がなければ、その節を出さない |
| U-smoke-report-005 | 結果ログ | 環境の URL・認証情報に関わる項目を、載せない |

## `tests/unit/shared/stress-limits.test.ts`

### 概要

負荷テストの許容時間の係数（tests/stress/support/limits.ts）の単体テスト。 背景: GitHub のランナーは、CPU の速さが実行のたびに違い、同時 10 人の保存（UC-06）が、許容 3 秒を超えたり超えなかったりする。 NFR の値（3 秒など）は変えず、実行環境（CI）だけ、環境変数 STRESS_LIMIT_FACTOR で、倍率をかけられるようにする。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-stress-limits-001 | parseLimitFactor | 指定がない・空のときは、1（NFR の値のまま）にする |
| U-stress-limits-002 | parseLimitFactor | 1 以上 3 以下の数値は、そのまま使う（境界を含む） |
| U-stress-limits-003 | parseLimitFactor | 範囲外・数値でない値（〈…〉）は、黙って無視せず、エラーにする（許容時間が、意図せず、厳しくなったり、実質なくなったりしない） |
| U-stress-limits-004 | LIMITS（NFR-3.4 初期表示） | 通常は 3 秒、コールドスタートは、その 2 倍の 6 秒である（NFR-3.4。ADR-0021 の更新メモ） |
| U-stress-limits-005 | LIMITS（NFR-3.4 初期表示） | コールドスタートの根拠の文言に、NFR-3.4 とコールドスタートを示す |
| U-stress-limits-006 | LIMITS（NFR-3.4 初期表示） | 係数をかけても、コールドスタートは、通常の 2 倍のままである |
| U-stress-limits-007 | effectiveLimit | 係数 1 のときは、NFR の値（LIMITS）のままである |
| U-stress-limits-008 | effectiveLimit | 係数をかけた許容時間を返す（操作は 3 秒 → 4.5 秒、ジョブは 10 秒 → 15 秒）。根拠の文言は変えない |
| U-stress-limits-009 | effectiveLimit | 小数の係数でも、浮動小数点の誤差が出ない（小数第 3 位に丸める） |

## `tests/unit/shared/stress-observed-at.test.ts`

### 概要

負荷テストの、手動入力の計測日時の補助（tests/stress/support/observed-at.ts）の単体テスト。 目的: 呼ぶたびに現在の時刻を読むと、呼び出しの間隔が約1分のとき、前の呼び出しと同じ分になり、手動入力が 409（重複）になる。これを避ける。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-stress-observed-at-001 | jstInput | 日時を、日本時間の「yyyy-MM-ddTHH:mm」（datetime-local の形式）にする |
| U-stress-observed-at-002 | createObservedAtSource | 基準の時刻の、開始の分数 + 1 分前から、呼ぶたびに、1分ずつ遡る |
| U-stress-observed-at-003 | createObservedAtSource | 呼び出しの間に、ちょうど1分経っても、前の呼び出しと同じ日時にならない（現在の時刻を読み直さない） |
| U-stress-observed-at-004 | createObservedAtSource | 利用者ごとに開始を 30 分離せば、2ラウンドで、利用者の間でも重複しない |

## `tests/unit/shared/tolerant-response-enum.test.ts`

### 概要

応答の列挙値の、未知の値への耐性（版ずれ）の単体テスト（`src/shared/schemas/common.ts` の `tolerantEnum`・各応答のスキーマ）。応答専用のスキーマだけが、画面の知らない値を UNKNOWN として読む。保存する記録・要求のスキーマは、閉じた列挙のまま。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-tolerant-response-enum-001 | tolerantEnum | 既知の値は、そのまま読む。UNKNOWN も受け入れる |
| U-tolerant-response-enum-002 | tolerantEnum | 〈…〉 は、UNKNOWN として読む |
| U-tolerant-response-enum-003 | tolerantEnum | nullable と組み合わせると、null は null のまま、未知の値は UNKNOWN |
| U-tolerant-response-enum-004 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | 取り込みのログ: 結果と、ハウスごとの内訳の結果が未知でも、解析でき、UNKNOWN になる。既知の値は保つ |
| U-tolerant-response-enum-005 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | ハウス別の取り込みの記録: 結果が未知でも、解析でき、UNKNOWN になる |
| U-tolerant-response-enum-006 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | 設備ごとの最終の結果: 未知でも解析でき、UNKNOWN になる。null は null |
| U-tolerant-response-enum-007 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | 即時取得の結果: 未知でも解析でき、UNKNOWN になる |
| U-tolerant-response-enum-008 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | 連携のログ: 結果が未知でも、解析でき、UNKNOWN になる。連携キューの未知の状態の件数は、集計に含めない |
| U-tolerant-response-enum-009 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | ハウス別の連携の記録: 結果が未知でも、解析でき、UNKNOWN になる |
| U-tolerant-response-enum-010 | 取り込み・連携の応答の結果（未知の値は UNKNOWN） | 保存する記録のスキーマは、閉じた列挙のまま（未知の結果・状態を拒否する） |
| U-tolerant-response-enum-011 | 収穫の情報の、見込みを出せない理由（未知の値は UNKNOWN） | 未知の理由でも、解析でき、UNKNOWN になる。既知の理由・null は保つ |
| U-tolerant-response-enum-012 | 手動入力の保存後の観点のステータス（未知の値は UNKNOWN） | ステータス・現在・期間の評価が未知でも、解析でき、UNKNOWN になる。null・既知の値は保つ |
