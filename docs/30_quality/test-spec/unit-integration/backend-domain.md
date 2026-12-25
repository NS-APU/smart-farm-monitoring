# 単体・結合テストの仕様: バックエンド: ドメイン層

目的: バックエンド: ドメイン層の単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `tests/unit/backend/domain/criteria-ranges.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-ranges-001 | スライダーの範囲の目安は、すべての既定の判断基準を覆う | 既定の判断基準の指標は、観点をまたいで、重複を除いて 1 つ以上ある（確認の前提） |
| U-criteria-ranges-002 | スライダーの範囲の目安は、すべての既定の判断基準を覆う | 〈…〉 の 〈…〉: 範囲があり、既定の閾値が、範囲に収まる |
| U-criteria-ranges-003 | スライダーの範囲の目安は、すべての既定の判断基準を覆う | 範囲の目安がない指標は、undefined を返す |
| U-criteria-ranges-004 | スライダーの範囲の目安は、すべての既定の判断基準を覆う | 範囲（最小・最大・目盛り）が、確認の記入で確定した値である（緊急停止頻度・ヒヤリハット頻度は、単位〔回/100稼働時間〕に合わせた仮の値） |

## `tests/unit/backend/domain/daily-harvest.test.ts`

### 概要

日ごとの収穫数の計算（`computeDailyHarvest`）と、保存済みの日との合成（`mergeDailyHarvestDays`）の単体テスト （ADR-0028 の D-3・D-4）。 日ごと（JST の暦日）に、その日に使える手動の収穫数があれば手動だけ、なければ自動だけで、累積の値の増分を求める（取得元を混ぜない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-daily-harvest-001 | computeDailyHarvest: 1 日の値（累積の増分） | その日の増分の合計。日の最初は、日の直前の値（基準）との差 |
| U-daily-harvest-002 | computeDailyHarvest: 1 日の値（累積の増分） | 基準がなければ、0 から数える（最初の日。評価の累積の規則と同じ） |
| U-daily-harvest-003 | computeDailyHarvest: 1 日の値（累積の増分） | 期間より前の値（baselineObservations）を、基準に使う |
| U-daily-harvest-004 | computeDailyHarvest: 1 日の値（累積の増分） | 値が減ったら、リセットとみなし、減った時点の値そのものを増分にする（日の中） |
| U-daily-harvest-005 | computeDailyHarvest: 1 日の値（累積の増分） | 日付をまたぐリセット: 前日の最後の値より、今日の最初の値が小さければ、今日の最初の値が増分 |
| U-daily-harvest-006 | computeDailyHarvest: 1 日の値（累積の増分） | 値が変わらない日は、増分 0 の日として記録する（記録がない日とは区別する） |
| U-daily-harvest-007 | computeDailyHarvest: 1 日の値（累積の増分） | 記録のない日は、結果に含めない（日付の昇順） |
| U-daily-harvest-008 | computeDailyHarvest: 1 日の値（累積の増分） | 観測値が 1 件もなければ、空の配列 |
| U-daily-harvest-009 | computeDailyHarvest: 1 日の値（累積の増分） | 日の区切りは日本時間: UTC 14:59:59.999 は前日、UTC 15:00:00 は翌日 |
| U-daily-harvest-010 | computeDailyHarvest: 取得元（日ごとに、手動があれば手動。混ぜない） | 同じ日に自動と手動の両方があれば、手動だけを使う（自動の値は、足さない） |
| U-daily-harvest-011 | computeDailyHarvest: 取得元（日ごとに、手動があれば手動。混ぜない） | 日ごとに選ぶ: 手動のある日は手動、ない日は自動 |
| U-daily-harvest-012 | computeDailyHarvest: 取得元（日ごとに、手動があれば手動。混ぜない） | 基準は、同じ取得元の、日の直前の値（取得元の違う値を、基準にしない） |
| U-daily-harvest-013 | computeDailyHarvest: 取得元（日ごとに、手動があれば手動。混ぜない） | 手動の値が、日の途中までの累計でも、その日は手動だけで求める（手動の最後の入力より後の自動の分は含まない） |
| U-daily-harvest-014 | computeDailyHarvest: 取得元（日ごとに、手動があれば手動。混ぜない） | 論理削除・品質が使えない手動入力しかない日は、自動を使う（使える観測値だけで、取得元を決める） |
| U-daily-harvest-015 | computeDailyHarvest: 使う観測値 | 品質が LATE の観測値は使う。INVALID・MISSING・論理削除・欠損・文字列は使わない |
| U-daily-harvest-016 | computeDailyHarvest: 使う観測値 | 使える観測値が 1 件もない日は、記録なし（使えない値だけの日は、0 の日にしない） |
| U-daily-harvest-017 | computeDailyHarvest: 使う観測値 | 現在より後の計測日時・現在までに受信していない観測値は、使わない |
| U-daily-harvest-018 | computeDailyHarvest: 使う観測値 | 現在ちょうどの計測日時・受信日時は使う |
| U-daily-harvest-019 | computeDailyHarvest: 使う観測値 | 収穫数以外の項目、別の設備の観測値は、使わない |
| U-daily-harvest-020 | computeDailyHarvest: 使う観測値 | 基準にも、使えない観測値（論理削除・品質）を使わない |
| U-daily-harvest-021 | computeDailyHarvest: 窓（今日を含む days 日） | days = 38 は、今日の 37 日前から今日まで。それより前の日は、結果に含めない（基準には使う） |
| U-daily-harvest-022 | computeDailyHarvest: 窓（今日を含む days 日） | days = 7 は、今日の 6 日前から今日まで |
| U-daily-harvest-023 | computeDailyHarvest: 窓（今日を含む days 日） | harvestRangeStart: 今日（JST）から days - 1 日前の暦日 |
| U-daily-harvest-024 | computeDailyHarvest: 評価の累積の規則との一致 | 自動だけの 1 日の値は、評価（aggregateMeasures）の、同じ期間の増分の合計と一致する |
| U-daily-harvest-025 | mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成 | 再計算の開始日以降は、再計算した値に置き換える。それより前の保存済みの日は残す |
| U-daily-harvest-026 | mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成 | 再計算の範囲で、記録がなくなった日（論理削除など）は、消える |
| U-daily-harvest-027 | mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成 | 取得元も、再計算した値に置き換わる（自動 → 手動） |
| U-daily-harvest-028 | mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成 | 窓（今日を含む 38 日）の外の日は、落とす（古い日・今日より後の日） |
| U-daily-harvest-029 | mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成 | 保存済みがなければ、再計算した日だけ |
| U-daily-harvest-030 | mergeDailyHarvestDays: 保存済みの日と、再計算した日の合成 | 引数の配列を書き換えない |

## `tests/unit/backend/domain/diagnostic-message.test.ts`

### 対象のコード

- `src/backend/domain/evaluation/messages.ts`（`buildDiagnosticMessage`。診断メッセージの組み立て）
- `src/backend/domain/evaluation/engine.ts`（`evaluateHorizon`。指標ごとの値・判定を、メッセージの組み立てに渡す）

### 概要

「注意」「異常」の診断メッセージは、最も悪い指標（メッセージの状態と同じ判定の指標。同じ悪さが複数なら、すべて）を、「原因: …」として先頭に示し、残りの指標を続ける（D-17）。正常は、全指標を並べる。不明は、理由を示す。指標ごとの判定が渡されないときは、指標を並べるだけにする。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-diagnostic-message-001 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 異常: 最も悪い指標を「原因」として先頭に示し、残りの指標を続ける |
| U-diagnostic-message-002 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 注意: 最も悪い指標が、並びの後ろにあっても、原因として先頭に示す |
| U-diagnostic-message-003 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 同じ悪さの指標が複数あるときは、すべてを原因として「、」でつなぐ |
| U-diagnostic-message-004 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 残りの指標がなければ、原因の文だけにする |
| U-diagnostic-message-005 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | すべての指標が同じ悪さなら、原因にすべてを示し、残りはない |
| U-diagnostic-message-006 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | カスタムの判断基準の注記は、末尾に付ける（残りがあるとき・ないとき） |
| U-diagnostic-message-007 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 判定が渡されないときは、これまでどおり、指標を並べるだけにする |
| U-diagnostic-message-008 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 正常は、判定が渡されても、全指標を並べる（原因は示さない） |
| U-diagnostic-message-009 | 診断メッセージの組み立て（注意・異常は、最も悪い指標を、原因として先頭に示す） | 不明は、判定が渡されても、理由を示す（原因は示さない） |
| U-diagnostic-message-010 | 評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す） | 収穫精度が異常のとき、可販果率（異常）を原因として先頭に示し、認識精度を残りに示す |
| U-diagnostic-message-011 | 評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す） | 環境適応性が注意のとき、注意の指標を原因として先頭に示す（残りは、その後ろ） |
| U-diagnostic-message-012 | 評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す） | 環境適応性が異常のとき、異常の指標だけを原因に示す（注意の指標は、残りに回す） |
| U-diagnostic-message-013 | 評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す） | ステータスコードの指標が最も悪いとき、「ステータス {名称}（{カテゴリ}）」を原因として先頭に示す（異常・注意） |
| U-diagnostic-message-014 | 評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す） | 変更した判断基準による判定には、原因のあとに、注記を付ける |
| U-diagnostic-message-015 | 評価の診断メッセージ（評価エンジンが、指標ごとの判定を渡す） | 正常のメッセージは、全指標を並べる。不明のメッセージは、理由を示す（原因は示さない） |

## `tests/unit/backend/domain/domain-rules.test.ts`

### 対象のコード

- `src/shared/constants/default-criteria.ts`（`getDefaultCriteria`・`DEFAULT_CRITERIA_VERSION`。観点ごとの判断基準の既定値。呼ぶたびに、判断基準と閾値を複製（`copyOf`）した新しいオブジェクトを返す）
- `src/backend/domain/evaluation/scope-evaluator.ts`（`evaluateScope`・`SHORT_HORIZON_HOURS`。評価の単位の全観点・全期間の評価の下書きを作る）、`src/backend/domain/evaluation/viewpoints/registry.ts`（`getViewpointDefinition`）
- `src/backend/domain/notification-rules.ts`（通知すべき状態の変化の判定、重複抑制のキー・期間、通知メッセージの組み立て）
- `src/backend/domain/observation-quality.ts`（`classifyValue`・`DEFAULT_LATE_AFTER_MINUTES`。取り込んだ値の品質 VALID・MISSING・INVALID・LATE の判定）
- 補助: `src/shared/schemas/criteria.ts`（`CriterionSchema`。閾値の大小関係の検証）、`src/shared/constants/limits.ts`（`FUTURE_TOLERANCE_MINUTES`）、`tests/support/builders.ts`（`observation`・`observations`・`statusCodeMap`）

### 概要

- ドメイン層の純粋関数（DB・時計・API を使わない）のうち、評価の下書きの生成・判断基準の既定値・通知の規則・取り込み値の品質判定を検証する単体テスト（Vitest `node`）。スタブ・テストコンテキストは使わない。
- 共通の準備: `statusCodeMap` は、テスト用のステータスコード定義 `STATUS_CODE_FIXTURES`（アプリケーション層の `INITIAL_STATUS_CODES` と同じ内容。ドメインのテストが application に依存しないよう、`tests/support/builders.ts` に持つ。STANDBY・RUNNING・HARVESTING が NORMAL、STOPPED・LOW_BATTERY が CAUTION、RUNNING_ERROR・HARVEST_ERROR・FALLEN が ERROR。すべて `isDeleted: false`）から作った Map。時計は使わず、`Date` を固定値（`2026-10-09T...Z`）で渡す。
- 判断基準の既定値の2つの `it.each` は、`VIEWPOINT_IDS`（収穫精度・収穫速度・環境適応性・操作性・メンテナンス性・コスト効率・安全性・データ活用度合い・耐久性・満足度の10観点）ごとに展開される。
- 取り込み値の品質判定は、観測日時 `2026-10-09T02:00:00Z`・受信日時 `2026-10-09T02:05:00Z`（遅れ5分）・遅延の基準 `DEFAULT_LATE_AFTER_MINUTES`（60分）の共通の文脈で `classifyValue` を呼ぶ。

### 関連する UC

UC-08, UC-09, UC-10, UC-19, UC-24（根拠: UC-08・09 は取り込んだ値の品質判定を検証する。UC-10 は異常・注意の検知と通知で、通知すべき変化・重複抑制・通知文・評価の下書きの生成を検証する。UC-19 は判断基準の既定値（閾値の大小関係・指標との対応）。UC-24 はデータ取り込み失敗の通知の重複抑制キーと通知文）。

### テスト詳細

#### 判断基準の既定値

| ID                 | テスト名                                                              | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-domain-rules-001 | harvestAccuracy: すべての条件が、閾値の大小関係の検証を通る           | 観点 `harvestAccuracy` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（可販果率・認識精度（ともに LOWER: 異常 80 未満・注意 90 未満））を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）    |
| U-domain-rules-002 | harvestSpeed: すべての条件が、閾値の大小関係の検証を通る              | 観点 `harvestSpeed` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（走行停止率（UPPER 5/10）・平均処理時間（UPPER 60/120））を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）               |
| U-domain-rules-003 | environmentalAdaptability: すべての条件が、閾値の大小関係の検証を通る | 観点 `environmentalAdaptability` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（温度・湿度・照度・CO2（ともに RANGE））を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）                   |
| U-domain-rules-004 | operability: すべての条件が、閾値の大小関係の検証を通る               | 観点 `operability` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（操作ステップ数・操作時間・操作エラー率（UPPER 5/10・10/30・10/30））を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）    |
| U-domain-rules-005 | maintainability: すべての条件が、閾値の大小関係の検証を通る           | 観点 `maintainability` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（MTTR（UPPER 4/8））を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）                                                 |
| U-domain-rules-006 | costEfficiency: すべての条件が、閾値の大小関係の検証を通る            | 観点 `costEfficiency` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（可販果率・平均処理時間・稼働率の3条件。経済生産性の条件は含まない）を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）                  |
| U-domain-rules-007 | safety: すべての条件が、閾値の大小関係の検証を通る                    | 観点 `safety` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（緊急停止頻度（UPPER 1/5）・ヒヤリハット頻度（UPPER 5/20）の2条件）を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限） |
| U-domain-rules-008 | dataUtilization: すべての条件が、閾値の大小関係の検証を通る           | 観点 `dataUtilization` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（データ連携率（LOWER 70/90）の1条件）を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）                                |
| U-domain-rules-009 | durability: すべての条件が、閾値の大小関係の検証を通る                | 観点 `durability` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（MTBF（LOWER 100/500）・稼働率（LOWER 90/95）の2条件）を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）                    |
| U-domain-rules-010 | satisfaction: すべての条件が、閾値の大小関係の検証を通る              | 観点 `satisfaction` の `getDefaultCriteria` を呼ぶ。`isDefault` が true、`version` が `DEFAULT_CRITERIA_VERSION`（`DEFAULT`）。`criteria` の各条件（総合満足度（LOWER 3/4）の1条件）を `CriterionSchema.safeParse` に通すと、すべて success が true（UPPER は 注意開始値 < 異常開始値、LOWER は 異常下限 < 注意下限、RANGE は 異常下限 < 正常下限 < 正常上限 < 異常上限）                                       |
| U-domain-rules-011 | harvestAccuracy: 判定する指標すべてに、条件がある                     | 観点 `harvestAccuracy` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。marketableFruitRatePercent, recognitionAccuracyPercent）                                                                                                                                                          |
| U-domain-rules-012 | harvestSpeed: 判定する指標すべてに、条件がある                        | 観点 `harvestSpeed` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。travelStoppedRatePercent, averageSecondsPerFruit）                                                                                                                                                                   |
| U-domain-rules-013 | environmentalAdaptability: 判定する指標すべてに、条件がある           | 観点 `environmentalAdaptability` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。環境の項目 ENVIRONMENT_ITEMS）                                                                                                                                                                          |
| U-domain-rules-014 | operability: 判定する指標すべてに、条件がある                         | 観点 `operability` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。operationStepCount, operationMinutes, operationErrorRatePercent）                                                                                                                                                     |
| U-domain-rules-015 | maintainability: 判定する指標すべてに、条件がある                     | 観点 `maintainability` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。mttrHours）                                                                                                                                                                                                       |
| U-domain-rules-016 | costEfficiency: 判定する指標すべてに、条件がある                      | 観点 `costEfficiency` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。定義の judgedIndicators）                                                                                                                                                                                          |
| U-domain-rules-017 | safety: 判定する指標すべてに、条件がある                              | 観点 `safety` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。emergencyStopPerHour, nearMissPerHour）                                                                                                                                                                                    |
| U-domain-rules-018 | dataUtilization: 判定する指標すべてに、条件がある                     | 観点 `dataUtilization` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。dataCoveragePercent）                                                                                                                                                                                             |
| U-domain-rules-019 | durability: 判定する指標すべてに、条件がある                          | 観点 `durability` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。mtbfHours, availabilityPercent）                                                                                                                                                                                       |
| U-domain-rules-020 | satisfaction: 判定する指標すべてに、条件がある                        | 観点 `satisfaction` について、`getDefaultCriteria` の条件の `indicator` を並べ替えたものが、`getViewpointDefinition` の `judgedIndicators` を並べ替えたものと完全に一致する（過不足がない。overallSatisfaction）                                                                                                                                                                                                |
| U-domain-rules-021 | 既定値を書き換えても、次に取得する既定値には影響しない                | `getDefaultCriteria('safety')` の結果の `criteria` から `pop` で1件削除したあと、再度 `getDefaultCriteria('safety')` を呼ぶと、`criteria` は 2 件のまま（複製を返すため）                                                                                                                                                                                                                                     |

#### 評価の単位の全観点の評価

共通: 現在時刻 `NOW` は `2026-10-09T03:00:00Z`。観測値は 温度 20（`temperatureCelsius`）1件のみ（観測日時 `2026-10-09T02:00:00Z`）。`evaluateScope` に 判断基準 `getDefaultCriteria`・`statusCodes`・`expectedStreams` が `{ robot: true, sensor: true }`・`coverageSlotMinutes` 15 を渡す。

| ID                 | テスト名                                                              | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-domain-rules-022 | 短期評価を持つ観点は、短期1件と長期5件（当日・7・30・60・90日）を作る | 観点 `environmentalAdaptability` だけを評価する。下書きの `[horizon, periodDays]` の並びが `[SHORT, null]`・`[LONG, 1]`・`[LONG, 7]`・`[LONG, 30]`・`[LONG, 60]`・`[LONG, 90]` の6件に一致する                                                                                                                                                                                  |
| U-domain-rules-023 | 短期評価を持たない観点は、長期のみ作る                                | 観点 `satisfaction` だけを評価する。下書きの `horizon` の並びが `LONG` 5件（`['LONG','LONG','LONG','LONG','LONG']`）に一致する（短期は作らない）                                                                                                                                                                                                                                |
| U-domain-rules-024 | 評価の対象期間と、判断基準の版を結果に残す                            | 観点 `environmentalAdaptability` の評価で、先頭2件（短期、長期の当日）を確認する。短期の `evaluatedTo` が `NOW` と等しい。短期の `evaluatedFrom` は `NOW` の `SHORT_HORIZON_HOURS`（24）時間前。長期の当日（1日）の `evaluatedFrom` は `NOW` の 24 時間前。短期の `criteriaVersion` が `DEFAULT_CRITERIA_VERSION`、`isCustomCriteria` が false、`evaluation.status` が `NORMAL` |

#### 通知の規則

共通: `src/backend/domain/notification-rules.ts` の、通知の単位（`isStatusChangeNotificationUnit`）・重複抑制のキー（`buildStatusChangeDedupKey`・`buildIngestionFailureDedupKey`）・抑制の期間（`isWithinSuppression`）・通知の文面（`buildStatusChangeMessage`・`buildIngestionFailureMessage`）を検証する。状態の変化を通知するかの判定（`isNotifiableStatusChange`）は、`status-change-notification.test.ts` の節で扱う。

| ID                 | テスト名                                                         | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-domain-rules-044 | 重複抑制のキーは、観点・対象・ステータスから作る                 | `buildStatusChangeDedupKey('safety', 'ROBOT-1', 'ERROR')` が `STATUS_CHANGE#safety#ROBOT-1#ERROR`。`buildIngestionFailureDedupKey('robot')` が `INGESTION_FAILURE#robot`                                                                                                                                     |
| U-domain-rules-045 | 抑制の期間内は重複とみなし、期間が過ぎたら通知する               | 現在時刻 `2026-10-09T03:00:00Z`。直近の通知がない（null）とき、抑制期間 `DEFAULT_SUPPRESSION_MINUTES`（60分）で `isWithinSuppression` が false。直近の通知が `02:01:00Z`（59分前）、抑制60分で true（期間内）。直近の通知が `02:00:00Z`（ちょうど60分前）、抑制60分で false（ちょうどは期間外）              |

#### 取り込んだ値の品質の判定

共通の文脈: 観測日時 `2026-10-09T02:00:00Z`、受信日時 `2026-10-09T02:05:00Z`（5分後）、遅延の基準 60 分、`statusCodeMap`。

| ID                 | テスト名                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-domain-rules-047 | 範囲内の値は有効にする                                                   | `classifyValue` が、湿度 `humidityPercent` の 55・0（下限ちょうど）・100（上限ちょうど）、`statusCode` の `RUNNING`（定義あり・未削除）に対して、いずれも `{ quality: 'VALID' }` を返す                                                                |
| U-domain-rules-048 | 値がなければ欠損にする（0 で代用しない）                                 | `humidityPercent` に null、undefined を渡すと、どちらも `{ quality: 'MISSING' }`                                                                                                                                                                       |
| U-domain-rules-049 | 湿度が範囲外（100超） は不正にする                                       | `classifyValue('humidityPercent', 100.1, 共通の文脈)` の `quality` が `INVALID`（上限 100 を超える値。無効ケース）                                                                                                                                     |
| U-domain-rules-050 | 湿度が範囲外（0未満） は不正にする                                       | `classifyValue('humidityPercent', -0.1, 共通の文脈)` の `quality` が `INVALID`（下限 0 を下回る値。無効ケース）                                                                                                                                        |
| U-domain-rules-051 | 整数の項目に小数 は不正にする                                            | `classifyValue('harvestCount', 1.5, 共通の文脈)` の `quality` が `INVALID`（整数項目（収穫数）に小数。無効ケース）                                                                                                                                     |
| U-domain-rules-052 | 数値の項目に文字列 は不正にする                                          | `classifyValue('temperatureCelsius', 'abc', 共通の文脈)` の `quality` が `INVALID`（数値項目（温度）に文字列。無効ケース）                                                                                                                             |
| U-domain-rules-053 | 数値の項目に無限大 は不正にする                                          | `classifyValue('temperatureCelsius', Number.POSITIVE_INFINITY, 共通の文脈)` の `quality` が `INVALID`（数値項目（温度）に無限大。無効ケース）                                                                                                          |
| U-domain-rules-054 | ステータスコードに数値 は不正にする                                      | `classifyValue('statusCode', 5, 共通の文脈)` の `quality` が `INVALID`（文字列項目（ステータスコード）に数値。無効ケース）                                                                                                                             |
| U-domain-rules-055 | 定義にないステータスコード は不正にする                                  | `classifyValue('statusCode', 'NOT_DEFINED', 共通の文脈)` の `quality` が `INVALID`（定義にないコード値。無効ケース）                                                                                                                                   |
| U-domain-rules-056 | カタログにない項目は不正にして、理由を返す                               | `classifyValue('unknownItem', 1, 共通の文脈)` が `quality: 'INVALID'` を含み、`reason` が文字列 `unknownItem` を含む（実装の理由は `未定義の項目です: unknownItem`）                                                                                   |
| U-domain-rules-057 | 計測日時が受信日時より未来（時計のずれの許容を超える）なら不正にする     | 受信日時 `02:05:00Z` に対し、観測日時 `02:30:00Z`（25分未来。許容5分を超える）で `humidityPercent` 50 は `quality: 'INVALID'`。観測日時 `02:08:00Z`（3分未来。許容5分以内）では `VALID`（許容の内側と外側） |
| U-domain-rules-058 | 受信が計測から基準の時間より遅れたら遅延にする（ちょうどは遅延ではない） | `humidityPercent` 50 で、受信が観測のちょうど 60 分後（遅延の基準ちょうど）は `VALID`。受信が観測の 60 分 + 1 秒後は `LATE`                                                                                                                            |
| U-domain-rules-059 | 観測値のテスト用の生成関数は、カタログにない項目を拒否する               | テスト用ビルダー `observation({ itemKey: 'notInCatalog', value: 1 })` を呼ぶと、メッセージに `カタログにない項目` を含む例外を投げる（ドメインのコードではなく、`tests/support/builders.ts` の検証）                                                   |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-domain-rules-060 | 評価の単位の評価: 累積の項目の期間の値（D-26） | 各期間の値は、その期間の直前の値を基準にした、増分の合計にする（期間より前の値は、基準に使う） |
| U-domain-rules-061 | 評価の単位の評価: 累積の項目の期間の値（D-26） | 期間ごとに、取得元を決める（当日は自動なし→手動、7 日以上は自動あり→自動）。手動の基準は、手動の値から選ぶ |
| U-domain-rules-062 | 評価の単位の評価: 累積の項目の期間の値（D-26） | 読んだ範囲より前の値（baselineObservations）も、期間の基準に使う |
| U-domain-rules-063 | 通知の規則 | 通知の単位は、設備（ロボット・センサー）。ハウスは、運用面の観点（データ活用度合い・満足度）だけ通知する（D-19 の論点 3） |
| U-domain-rules-064 | 通知の規則 | 通知には、ステータス・観点名・対象の設備・評価の種類・診断メッセージを含める。評価の種類は、設備名のあと（本文の先頭近く）に置く |
| U-domain-rules-065 | 通知の規則 | 「現在」の評価で出た通知は、評価の種類を「現在」と示す |
| U-domain-rules-066 | 通知の規則 | 古いデータで判定した「現在」で出た通知は、評価の種類の欄に「古いデータ」を添える（評価の種類と同じ位置。本文の先頭近く）。「期間の評価」・古くない「現在」は、今のまま |
| U-domain-rules-071 | 取り込んだ値の品質の判定 | 1 果実あたりの収穫時間は、データとしては 3,600 秒まで有効（手動入力の上限 1800 秒より広い） |
| U-domain-rules-072 | 取り込んだ値の品質の判定 | 範囲の境界値（〈…〉）は有効にする（D-10） |
| U-domain-rules-073 | 取り込んだ値の品質の判定 | 未来の許容は、設定値で変えられる（既定 5 分。ちょうどは許容。D-13） |
| U-domain-rules-074 | 通知の規則 | 判断基準の変更による変化の通知は、評価の種類のあとに「判断基準の変更による」を示す。通常の変化には示さない |
| U-domain-rules-075 | 通知の規則 | 抑制の期間の開始時刻は、いまから期間を引いた時刻で、ちょうど同じ時刻の通知は期間の外になる |
| U-domain-rules-076 | 取り込んだ値の品質の判定 | 計測日時が不正（日時として読めない）なら、有効な値でも不正にする |
| U-domain-rules-077 | 取り込んだ値の品質の判定 | 計測日時が不正なら、値がなくても、欠損ではなく不正にする |
| U-domain-rules-078 | 取り込んだ値の品質の判定 | カタログにない項目は、計測日時が不正でも、項目の理由を返す（判定の優先順位） |
| U-domain-rules-079 | 取り込んだ値の品質の判定 | 未来の許容の既定は、取り込みと手動入力で同じ値（定義は 1 か所） |
| U-domain-rules-080 | 取り込んだ値の品質の判定 | 温度が範囲外（−50 未満） は不正にする |
| U-domain-rules-081 | 取り込んだ値の品質の判定 | 温度が範囲外（100 超） は不正にする |
| U-domain-rules-082 | 取り込んだ値の品質の判定 | 照度が範囲外（0 未満） は不正にする |
| U-domain-rules-083 | 取り込んだ値の品質の判定 | 照度が範囲外（200,000 超） は不正にする |
| U-domain-rules-084 | 取り込んだ値の品質の判定 | CO2 濃度が範囲外（0 未満） は不正にする |
| U-domain-rules-085 | 取り込んだ値の品質の判定 | CO2 濃度が範囲外（10,000 超） は不正にする |
| U-domain-rules-086 | 取り込んだ値の品質の判定 | 1 果実あたりの収穫時間が範囲外（0 未満） は不正にする |
| U-domain-rules-087 | 取り込んだ値の品質の判定 | 1 果実あたりの収穫時間が範囲外（3,600 秒超） は不正にする |

## `tests/unit/backend/domain/federation-payload.test.ts`

### 概要

連携の項目の分割（1 項目の大きさの上限への対応）と、介入記録の連携の内容（記録者・メモを含めない）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-federation-payload-001 | splitObservationPayload（観測値の連携の項目の分割） | 上限以下の件数は、分割せず、そのまま 1 項目にする（内容・参照を変えない） |
| U-federation-payload-002 | splitObservationPayload（観測値の連携の項目の分割） | 上限を超えたら、上限の件数ごとに分け、順序を保つ。参照に連番を付け、元の項目の情報と、何番目か（part）を持たせる |
| U-federation-payload-003 | splitObservationPayload（観測値の連携の項目の分割） | 観測値の配列を持たない内容（評価結果など）は、そのまま 1 項目にする |
| U-federation-payload-004 | splitObservationPayload（観測値の連携の項目の分割） | 境界: 上限ちょうど +1 件は、2 項目（1000 件と 1 件）になる |
| U-federation-payload-005 | interventionFederationPayload（介入記録の連携の内容） | 完全な最新の状態を持つ。記録者・メモは含めない |
| U-federation-payload-006 | interventionFederationPayload（介入記録の連携の内容） | 待ち時間の未入力（不明）・通知なしは、持たない。0 は、持つ。削除は isDeleted: true |

## `tests/unit/backend/domain/grading.test.ts`

### 対象のコード

- `src/backend/domain/evaluation/grading.ts`（`judgeByCriterion`: 指標1つの値を判断基準（上限型 UPPER・下限型 LOWER・範囲型 RANGE）で正常・注意・異常に判定する（境界は shared の `criteria-bands.ts` の帯から導く。境界の表のテストは shared.md の `criteria-bands.test.ts`）。`worstJudgedStatus`: 判定のうち最も悪いものを返す。`combineHorizonStatuses`: 短期と長期のステータスから観点の最終ステータスを決める）
- `src/backend/domain/evaluation/numbers.ts`（`divideOrNull`・`percentOrNull`・`roundTo`・`normalizeMetric`。分母 0 のとき null、小数第6位への丸め）
- 補助: `src/shared/schemas/criteria.ts`（`Criterion` 型）

### 概要

- 閾値判定の境界値（以上・未満の扱い）、判定の組み合わせ、数値の補助関数を検証する単体テスト（Vitest `node`）。純粋関数のみで、スタブ・時計・テストコンテキストは使わない。
- 共通の判断基準（テスト内の定数）:
  - 上限型 `upper`（指標 `travelStoppedRatePercent`、走行停止率）: 注意開始値 `cautionFrom` 5、異常開始値 `errorFrom` 10。値 >= 10 は ERROR、値 >= 5 は CAUTION、それ未満は NORMAL（閾値ちょうどは悪い方）。
  - 下限型 `lower`（指標 `marketableFruitRatePercent`、可販果率）: 異常下限 `errorBelow` 80、注意下限 `cautionBelow` 90。値 < 80 は ERROR、値 < 90 は CAUTION、それ以上は NORMAL（閾値ちょうどは良い方）。
  - 範囲型 `range`（指標 `temperatureCelsius`、温度）: 異常下限 `errorLower` 0、正常下限 `normalLower` 10、正常上限 `normalUpper` 25、異常上限 `errorUpper` 35。値 < 0 または 値 >= 35 は ERROR、10 以上 25 未満は NORMAL、それ以外は CAUTION。
- 境界値の確認は、閾値ちょうど、閾値の直前（0.001 または 0.1 手前）、最小・最大側の値で行う。

### 関連する UC

UC-10（正常・注意・異常の判定の閾値の扱いと、短期・長期の組み合わせが、異常・注意の検知の判定の基礎になる）。本ファイルは、評価エンジンの閾値判定（`grading.ts`）の純粋関数のテストで、画面・API は介さない。

### テスト詳細

#### 上限型の判定

共通: `judgeByCriterion(upper, 値)`（注意開始値 5・異常開始値 10。値が大きいほど悪い）。閾値ちょうどは悪い方。

| ID            | テスト名                                                     | 検証内容（前提・操作・期待結果）                                           |
| ------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| U-grading-001 | 値が 4.999 のとき NORMAL と判定する（閾値ちょうどは悪い方）  | 値 4.999（注意開始値 5 の直前）で `NORMAL`。同値分割: 正常の範囲の上端付近 |
| U-grading-002 | 値が 5 のとき CAUTION と判定する（閾値ちょうどは悪い方）     | 値 5（注意開始値ちょうど）で `CAUTION`。境界値                             |
| U-grading-003 | 値が 9.999 のとき CAUTION と判定する（閾値ちょうどは悪い方） | 値 9.999（異常開始値 10 の直前）で `CAUTION`。境界値の直前                 |
| U-grading-004 | 値が 10 のとき ERROR と判定する（閾値ちょうどは悪い方）      | 値 10（異常開始値ちょうど）で `ERROR`。境界値                              |
| U-grading-005 | 値が 100 のとき ERROR と判定する（閾値ちょうどは悪い方）     | 値 100（異常の範囲の大きい値）で `ERROR`                                   |
| U-grading-006 | 値が 0 のとき NORMAL と判定する（閾値ちょうどは悪い方）      | 値 0（最小）で `NORMAL`                                                    |

#### 下限型の判定

共通: `judgeByCriterion(lower, 値)`（異常下限 80・注意下限 90。値が小さいほど悪い）。閾値ちょうどは良い方（未満で悪化）。

| ID            | テスト名                                                      | 検証内容（前提・操作・期待結果）                                |
| ------------- | ------------------------------------------------------------- | --------------------------------------------------------------- |
| U-grading-007 | 値が 90 のとき NORMAL と判定する（閾値ちょうどは良い方）      | 値 90（注意下限ちょうど）で `NORMAL`。境界値                    |
| U-grading-008 | 値が 89.999 のとき CAUTION と判定する（閾値ちょうどは良い方） | 値 89.999（注意下限 90 の直前）で `CAUTION`。境界値の直前       |
| U-grading-009 | 値が 80 のとき CAUTION と判定する（閾値ちょうどは良い方）     | 値 80（異常下限ちょうど）で `CAUTION`（異常にならない）。境界値 |
| U-grading-010 | 値が 79.999 のとき ERROR と判定する（閾値ちょうどは良い方）   | 値 79.999（異常下限 80 の直前）で `ERROR`。境界値の直前         |
| U-grading-011 | 値が 100 のとき NORMAL と判定する（閾値ちょうどは良い方）     | 値 100（最大）で `NORMAL`                                       |
| U-grading-012 | 値が 0 のとき ERROR と判定する（閾値ちょうどは良い方）        | 値 0（最小）で `ERROR`                                          |

#### 範囲型の判定

共通: `judgeByCriterion(range, 温度)`（異常下限 0・正常下限 10・正常上限 25・異常上限 35。正常は [10, 25) の範囲、注意は [0, 10) と [25, 35)、異常は 0 未満と 35 以上）。

| ID            | テスト名                              | 検証内容（前提・操作・期待結果）                                          |
| ------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| U-grading-013 | 温度が -0.1 のとき ERROR と判定する   | 温度 -0.1（異常下限 0 の直前）で `ERROR`。境界値の直前                    |
| U-grading-014 | 温度が 0 のとき CAUTION と判定する    | 温度 0（異常下限ちょうど）で `CAUTION`（異常にならない）。境界値          |
| U-grading-015 | 温度が 9.9 のとき CAUTION と判定する  | 温度 9.9（正常下限 10 の直前）で `CAUTION`。境界値の直前                  |
| U-grading-016 | 温度が 10 のとき NORMAL と判定する    | 温度 10（正常下限ちょうど）で `NORMAL`。境界値                            |
| U-grading-017 | 温度が 24.9 のとき NORMAL と判定する  | 温度 24.9（正常上限 25 の直前）で `NORMAL`。境界値の直前                  |
| U-grading-018 | 温度が 25 のとき CAUTION と判定する   | 温度 25（正常上限ちょうど）で `CAUTION`（正常の範囲に含まれない）。境界値 |
| U-grading-019 | 温度が 34.9 のとき CAUTION と判定する | 温度 34.9（異常上限 35 の直前）で `CAUTION`。境界値の直前                 |
| U-grading-020 | 温度が 35 のとき ERROR と判定する     | 温度 35（異常上限ちょうど）で `ERROR`。境界値                             |
| U-grading-021 | 温度が 80 のとき ERROR と判定する     | 温度 80（異常上限を大きく超える値）で `ERROR`                             |

#### 最も悪い判定

| ID            | テスト名                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                           |
| ------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-grading-022 | 異常があれば異常、注意があれば注意、すべて正常なら正常を返す | `worstJudgedStatus(['NORMAL','ERROR','CAUTION'])` が `ERROR`。`worstJudgedStatus(['NORMAL','CAUTION'])` が `CAUTION`。`worstJudgedStatus(['NORMAL','NORMAL'])` が `NORMAL` |
| U-grading-023 | 判定が空のときは null を返す                                 | `worstJudgedStatus([])`（空配列）が `null`                                                                                                                                 |

#### 短期と長期の組み合わせ

| ID            | テスト名                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                            |
| ------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-grading-024 | 不明を除いた悪い方を採用する                       | `combineHorizonStatuses(短期, 長期)` で、(NORMAL, CAUTION) が `CAUTION`、(ERROR, NORMAL) が `ERROR`、(UNKNOWN, NORMAL) が `NORMAL`（短期の不明を除く）、(CAUTION, UNKNOWN) が `CAUTION`（長期の不明を除く） |
| U-grading-025 | 短期評価がない観点は、長期の判定をそのまま採用する | 短期が null（短期評価なし）で、(null, ERROR) が `ERROR`、(null, UNKNOWN) が `UNKNOWN`                                                                                                                       |
| U-grading-026 | 両方が不明のときは不明にする                       | (UNKNOWN, UNKNOWN) が `UNKNOWN`                                                                                                                                                                             |

#### 数値の補助関数

| ID            | テスト名                                      | 検証内容（前提・操作・期待結果）                                                                                           |
| ------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| U-grading-027 | 分母が 0 のときは null を返し、0 で代用しない | `divideOrNull(1, 0)` が `null`。`percentOrNull(1, 0)` が `null`（分母 0 の境界値）                                         |
| U-grading-028 | 割り算とパーセントを小数第6位に丸める         | `divideOrNull(1, 3)` が `0.333333`。`percentOrNull(1, 3)` が `33.333333`                                                   |
| U-grading-029 | 浮動小数点の誤差で境界値が外れないようにする  | `normalizeMetric(100 - (3 / 30) * 100)`（誤差が出うる計算）が `90`。`roundTo(3.96, 1)` が `4`。`roundTo(3.94, 1)` が `3.9` |
| U-grading-030 | NaN は、判断基準の種類によらず UNKNOWN と判定する。±Infinity は帯の端として判定する | `judgeByCriterion` に NaN を渡すと、上限型・下限型・範囲型のすべてで `UNKNOWN`。上限型の +Infinity が `ERROR`、下限型の -Infinity が `ERROR` |
| U-grading-031 | 数値の補助関数 > 満足度の丸め: `roundTo($value, 1)` は `$expected`（境界の値） | `roundTo(3.95, 1)` が `4`（満足度は、小数第 1 位に丸めてから判定する。x.x5 ちょうどは切り上げ、そのすぐ下は切り捨て） |
| U-grading-032 | 数値の補助関数 > 満足度の丸め: `roundTo($value, 1)` は `$expected`（境界の値） | `roundTo(2.95, 1)` が `3`（満足度は、小数第 1 位に丸めてから判定する。x.x5 ちょうどは切り上げ、そのすぐ下は切り捨て） |
| U-grading-033 | 数値の補助関数 > 満足度の丸め: `roundTo($value, 1)` は `$expected`（境界の値） | `roundTo(3.949999, 1)` が `3.9`（満足度は、小数第 1 位に丸めてから判定する。x.x5 ちょうどは切り上げ、そのすぐ下は切り捨て） |
| U-grading-034 | 数値の補助関数 > 満足度の丸め: `roundTo($value, 1)` は `$expected`（境界の値） | `roundTo((4 * 8 + 3.55) / 9（浮動小数点で 3.9499999999999997）, 1)` が `4`（満足度は、小数第 1 位に丸めてから判定する。x.x5 ちょうどは切り上げ、そのすぐ下は切り捨て） |

## `tests/unit/backend/domain/harvest-summary.test.ts`

### 概要

収穫の情報の集計（`summarizeHarvest`。ADR-0028 の D-3）の単体テスト。 ロボットごとの日ごとの収穫数から、本日・今月の収穫数、手動入力の日、今月の見込み（昨日までの今月の累計 + 今日から月末までの日数 × 直近 7 日〔昨日まで〕の日平均）、記録がない・古いロボットの台数を求める。記録がないときは、0 でなく null。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-harvest-summary-001 | summarizeHarvest: 本日・今月の収穫数 | 今日の記録があるロボットの合計を本日、今月の記録がある日の合計を今月とする（今日を含む） |
| U-harvest-summary-002 | summarizeHarvest: 本日・今月の収穫数 | 今日の収穫数が 0 の記録は、0（記録なしの null とは区別する） |
| U-harvest-summary-003 | summarizeHarvest: 本日・今月の収穫数 | 今日の記録が 1 台もなければ本日は null。今月は、記録がある日の合計 |
| U-harvest-summary-004 | summarizeHarvest: 本日・今月の収穫数 | 今月の記録が 1 件もなければ、本日も今月も null（前月の記録だけでは、今月にしない） |
| U-harvest-summary-005 | summarizeHarvest: 本日・今月の収穫数 | 保存の対象のロボット以外（ハウスから外れたロボット）の記録は、数えない |
| U-harvest-summary-006 | summarizeHarvest: 本日・今月の収穫数 | 記録が 1 件もない（保存の項目がない・日の配列が空）とき、すべて null で、見込みも出さない |
| U-harvest-summary-007 | summarizeHarvest: 手動入力の日 | 今月で、1 台でも取得元が手動の日を、昇順に返す（前月の手動は含めない）。重ねない |
| U-harvest-summary-008 | summarizeHarvest: 手動入力の日 | 今日の値に手動の日が含まれるとき、todayIsManual は true（今日の記録がある 1 台でも手動なら） |
| U-harvest-summary-009 | summarizeHarvest: 手動入力の日 | 今日の記録がなければ、前の日が手動でも todayIsManual は false |
| U-harvest-summary-010 | summarizeHarvest: 今月の見込み | 昨日までの今月の累計 + 今日から月末までの日数（今日を含む）× 直近 7 日の日平均。今日の実績は使わない |
| U-harvest-summary-011 | summarizeHarvest: 今月の見込み | 日平均の窓は、昨日までの 7 日（今日の 7 日前〜昨日）。今日と、8 日前以前の日は、平均に入れない |
| U-harvest-summary-012 | summarizeHarvest: 今月の見込み | 月初は、窓が前月にまたがり、昨日までの今月の累計は 0（前月の分は、累計に入れない） |
| U-harvest-summary-013 | summarizeHarvest: 今月の見込み | 月の境目（前月の 30 日の月の翌月）でも、月末までの日数は、今月の日数で数える |
| U-harvest-summary-014 | summarizeHarvest: 今月の見込み | 使える日（記録のある日）が 3 日未満なら、見込みは出さない（理由つき） |
| U-harvest-summary-015 | summarizeHarvest: 今月の見込み | ちょうど 3 日あれば、見込みを出す（使った日数は 3） |
| U-harvest-summary-016 | summarizeHarvest: 今月の見込み | 記録のない日は平均から除き、記録があって 0 の日は 0 として平均に入れる |
| U-harvest-summary-017 | summarizeHarvest: 今月の見込み | 複数のロボットは、ハウスの日ごとの合計の平均。1 台でも記録がある日は使える日（台ごとに使える日が違ってもよい） |
| U-harvest-summary-018 | summarizeHarvest: 今月の見込み | 見込みが今月の実績（今日を含む）より小さいときは、実績を見込みとして示す |
| U-harvest-summary-019 | summarizeHarvest: 今月の見込み | 見込みは、四捨五入した整数にする（日平均は、そのまま） |
| U-harvest-summary-020 | summarizeHarvest: 今月の見込み | 今月の記録が 1 件もなくても、前月の窓に有効な日が 3 日以上あれば、見込みを出す（昨日までの今月の累計は 0。月初から出せる） |
| U-harvest-summary-021 | summarizeHarvest: 今月の見込み | 今月の記録がなく、前月の窓の有効な日が 2 日なら、見込みは出さない（有効な日が 3 日未満のときだけ出せない） |
| U-harvest-summary-022 | summarizeHarvest: 今月の見込み | 月初に今日の記録がまだなく、今月の記録もない（10/1）とき、前月 7 日分から見込みを出す。実績との比較はしない（実績がない） |
| U-harvest-summary-023 | summarizeHarvest: 少なく出ている可能性のあるロボットの台数 | 古い台・記録がない台（保存の項目がない・日が空）を、重ねずに数える |
| U-harvest-summary-024 | summarizeHarvest: 少なく出ている可能性のあるロボットの台数 | 古くて記録もない台は、1 台として数える。新しく記録のある台は、数えない |
| U-harvest-summary-025 | summarizeHarvest: 少なく出ている可能性のあるロボットの台数 | 古い台の収穫数も、合計には含める（古いことは、注記で示す） |
| U-harvest-summary-026 | summarizeHarvest: 少なく出ている可能性のあるロボットの台数 | 対象のロボットが 0 台なら、台数はどちらも 0（記録も null） |
| U-harvest-summary-027 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 今月の初日と、今日から 6 日前の早いほうから今日まで、日付の昇順に、1 日ずつ並べる（月の途中: 今月の初日から） |
| U-harvest-summary-028 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 月の後半は、今日から 6 日前（直近 7 日。今日を含む）からではなく、今月の初日から今日まで（最大 31 件） |
| U-harvest-summary-029 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 月初は、前月にまたがって、直近 7 日（今日を含む）まで返す（今日が 10/2 なら 9/26〜10/2） |
| U-harvest-summary-030 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 月の初日（今日が 10/1）は、前月の 6 日前から今日まで（7 件） |
| U-harvest-summary-031 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 日の値は、ハウスの合計（その日に記録のあるロボットの合計）。本日・今月と同じ集計 |
| U-harvest-summary-032 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 記録のない日は、0 でなく null（欠け）。記録があって 0 の日は 0 |
| U-harvest-summary-033 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | その日に 1 台でも取得元が手動なら、isManual は true（手動の日。ほかの日は false） |
| U-harvest-summary-034 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 今月の手動の日（manualDates）と、系列の isManual が、今月の範囲で一致する |
| U-harvest-summary-035 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 保存の対象のロボット以外の記録は、系列にも含めない |
| U-harvest-summary-036 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 範囲の中に記録が 1 日もなければ、空の配列（棒グラフを出さない）。範囲の外（古い日）の記録は、系列に出さない |
| U-harvest-summary-037 | summarizeHarvest: 日ごとの系列（daily。収穫の情報のミニ棒グラフ） | 記録のある日が、窓（38 日）の中の前月にだけあっても、範囲（今月の初日と 6 日前の早いほう）の外は含めない |

## `tests/unit/backend/domain/ingestion-failure-keys.test.ts`

### 概要

取り込みの失敗・停止の通知の、重複の抑制の単位「失敗の項目」（ADR-0019 の D-38）の単体テスト。 同じ項目が続く間は、再通知しない。新しい項目（設備・理由が増える・変わる）があるときだけ、通知する。回復した項目は、記録から消す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-failure-keys-001 | 失敗の項目のキー | 表示の文言ではなく、種類・設備・理由の区分から作る |
| U-ingestion-failure-keys-002 | 新しい失敗の項目（通知するか） | 記録がなければ、すべて新しい（通知する） |
| U-ingestion-failure-keys-003 | 新しい失敗の項目（通知するか） | 記録済みの項目だけなら、新しい項目はない（通知しない） |
| U-ingestion-failure-keys-004 | 新しい失敗の項目（通知するか） | 記録にない項目（設備が増えた・理由が変わった）があれば、それだけを返す |
| U-ingestion-failure-keys-005 | 新しい失敗の項目（通知するか） | 同じ項目が重なっていても、1 回だけ返す |
| U-ingestion-failure-keys-006 | 回復した失敗の項目（記録から消す） | いま失敗している項目は残す。回復した（調べた範囲で、失敗していない）項目は消す |
| U-ingestion-failure-keys-007 | 回復した失敗の項目（記録から消す） | 調べていない範囲の項目（今回の実行の対象外の設備）は、失敗していなくても残す |
| U-ingestion-failure-keys-008 | 回復した失敗の項目（記録から消す） | すべて回復すると、空になる（記録を削除できる） |
| U-ingestion-failure-keys-009 | 設備の項目のキーから、設備の ID を取り出す | 設備ごとの失敗・停止の項目から、設備の ID を取り出す。それ以外の項目は、undefined |

## `tests/unit/backend/domain/ingestion-outcome-tally.test.ts`

### 概要

取り込みの、ファイルごとの結果の集計・判定（`domain/ingestion/outcome-tally.ts`。副作用なし）の単体テスト。 ファイルごとの結果を、設備ごと・取り込み元単位の結果に帰属させ（`attributeOutcomes`）、全体の件数に集計し（`tallyOutcomes`）、実行の結果（成功・一部成功・失敗）を決める（`decideResult`）。ハウスごとの結果の統合、取り込みログの「エラー内容」の文言も扱う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-outcome-tally-001 | attributeOutcomes: ファイルの結果の帰属 | ファイルの持ち主の設備の記録だけのファイルは、結果のすべてを、その設備の結果にする |
| U-ingestion-outcome-tally-002 | attributeOutcomes: ファイルの結果の帰属 | 持ち主のファイルに、ほかの設備の記録が入るときは、設備ごとの記録の数だけを、それぞれの設備の結果にする |
| U-ingestion-outcome-tally-003 | attributeOutcomes: ファイルの結果の帰属 | 保存した設備が 1 つだけのファイルは、結びつかない記録も、その設備に数える（取り込み元単位の結果にしない） |
| U-ingestion-outcome-tally-004 | attributeOutcomes: ファイルの結果の帰属 | 新しい記録を保存していない設備の結びつかない記録は、その設備に数えず、取り込み元単位の結果にする |
| U-ingestion-outcome-tally-005 | attributeOutcomes: ファイルの結果の帰属 | 持ち主のいるファイルの失敗は、その設備の失敗にする |
| U-ingestion-outcome-tally-006 | attributeOutcomes: ファイルの結果の帰属 | 設備が分からないファイルの失敗は、取り込み元単位の結果にする（ハウスごとの失敗も、そちらに載せる） |
| U-ingestion-outcome-tally-007 | attributeOutcomes: ファイルの結果の帰属 | 結果が null（取り込み済みで対象外）のファイルは、読み飛ばす |
| U-ingestion-outcome-tally-008 | attributeOutcomes: ファイルの結果の帰属 | 同じ設備の複数のファイルの結果は、合計する |
| U-ingestion-outcome-tally-009 | tallyOutcomes: ファイルごとの結果の集計 | null を除き、件数を合計する |
| U-ingestion-outcome-tally-010 | tallyOutcomes: ファイルごとの結果の集計 | 結果がなければ、すべて 0 |
| U-ingestion-outcome-tally-011 | tallyOutcomes: ファイルごとの結果の集計 | 失敗したファイルを数え、最初の失敗の理由を残す |
| U-ingestion-outcome-tally-012 | tallyOutcomes: ファイルごとの結果の集計 | 影響した設備は、重複を除き、現れた順に返す |
| U-ingestion-outcome-tally-013 | tallyOutcomes: ファイルごとの結果の集計 | ハウスごとの結果は、同じハウスを統合する |
| U-ingestion-outcome-tally-014 | decideResult: 実行の結果 | 処理したファイルが 0 件 → SUCCESS |
| U-ingestion-outcome-tally-015 | decideResult: 実行の結果 | 失敗も不正もない → SUCCESS |
| U-ingestion-outcome-tally-016 | decideResult: 実行の結果 | 記録を保存して、不正がある → PARTIAL |
| U-ingestion-outcome-tally-017 | decideResult: 実行の結果 | 記録を保存して、失敗したファイルがある → PARTIAL |
| U-ingestion-outcome-tally-018 | decideResult: 実行の結果 | 記録を保存できず、不正がある → FAILURE |
| U-ingestion-outcome-tally-019 | decideResult: 実行の結果 | 記録を保存できず、失敗したファイルがある → FAILURE |
| U-ingestion-outcome-tally-020 | mergeFacilities: ハウスごとの結果の統合 | 空なら空 |
| U-ingestion-outcome-tally-021 | mergeFacilities: ハウスごとの結果の統合 | 同じハウスを 1 つにする（件数は合計。失敗が 1 つでもあれば失敗） |
| U-ingestion-outcome-tally-022 | mergeFacilities: ハウスごとの結果の統合 | すべて成功なら成功。ハウス ID の順に並べる |
| U-ingestion-outcome-tally-023 | tallyErrorMessage: 取り込みログの「エラー内容」 | どれもなければ、なし |
| U-ingestion-outcome-tally-024 | tallyErrorMessage: 取り込みログの「エラー内容」 | 失敗したファイルだけ |
| U-ingestion-outcome-tally-025 | tallyErrorMessage: 取り込みログの「エラー内容」 | 理由の種類の件数だけ（表示順。件数 0 は載せない） |
| U-ingestion-outcome-tally-026 | tallyErrorMessage: 取り込みログの「エラー内容」 | 見つからない項目だけ（項目名のみ） |
| U-ingestion-outcome-tally-027 | tallyErrorMessage: 取り込みログの「エラー内容」 | すべてあれば、「。」でつなぐ |
| U-ingestion-outcome-tally-028 | facilityResultsOf: 保存した観測値からの、ハウスごとの結果 | 観測値がなければ、なし |
| U-ingestion-outcome-tally-029 | facilityResultsOf: 保存した観測値からの、ハウスごとの結果 | 評価に使える品質（正常・遅延）だけを、件数に数える。成功として、ハウスごとにまとめる |
| U-ingestion-outcome-tally-030 | facilityResultsOf: 保存した観測値からの、ハウスごとの結果 | ハウスが分からない設備の観測値は、含めない |

## `tests/unit/backend/domain/intervention-summary.test.ts`

### 対象のコード

- `src/backend/domain/intervention-summary.ts`（介入記録の集計。経過時間・人時・作業時間・検知から着手までの時間・内訳・推移。副作用なし）

### 概要

介入記録の集計（FR-10.4。evaluation.md 9 章。ADR-0036 D-2・D-3）の単体テスト。待ち時間が未入力の記録を作業時間に混ぜないこと、検知から着手までの負の値の除外と件数、人時、内訳の並び、推移の区間への割り当てを検証する。データは合成データ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-intervention-summary-001 | 介入記録の指標（computeInterventionMetrics） | 記録がないときは、件数 0・合計 0・平均 null（0 にしない） |
| U-intervention-summary-002 | 介入記録の指標（computeInterventionMetrics） | 人時は、作業人数 × 経過時間（時間） |
| U-intervention-summary-003 | 介入記録の指標（computeInterventionMetrics） | 作業時間の平均は、待ち時間のある記録だけで割る（待ち時間 0 は対象、未入力は対象外） |
| U-intervention-summary-004 | 介入記録の指標（computeInterventionMetrics） | 検知から着手までの時間: 開始と通知の作成が同時刻（0 分）は対象。負の値は除いて件数を示す。通知なしは対象外 |
| U-intervention-summary-005 | 介入記録の指標（computeInterventionMetrics） | 通知の作成日時を読めない記録（通知が削除済みなど）は、除いた件数に数える |
| U-intervention-summary-006 | 介入記録の集計（summarizeInterventions） | 内訳は、定義の順（種別・作業内容）で、記録のあるものだけ。設備別は、回数の多い順（同数は ID の昇順） |
| U-intervention-summary-007 | 介入記録の集計（summarizeInterventions） | 推移: 開始日時が属する区間に数える（区間の開始時刻は、その区間）。期間の最後の区間は、期間の終わりまで |
| U-intervention-summary-008 | 介入記録の集計（summarizeInterventions） | 集計の応答に、記録者・判定を含めない |

## `tests/unit/backend/domain/manual-usage.test.ts`

### 概要

手動入力が、評価に使われるかの判定（D-26。純粋関数）の単体テスト。 合計（累積）の項目は、評価の期間に自動取り込みの値が 1 件でもあれば、自動だけを使い、手動入力は使わない。 保存の応答（項目ごとの「評価に使われるか」）と、計測データの「評価に使われていません」の印が使う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-manual-usage-001 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 合計（累積）の項目で、期間に自動があれば、手動入力は使われない（理由: 自動を優先） |
| U-manual-usage-002 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 合計（累積）の項目でも、期間に自動がなければ、手動入力は使われる |
| U-manual-usage-003 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 自動が期間の外にしかなければ、手動入力は使われる（自動の有無は、評価の期間ごとに判定する） |
| U-manual-usage-004 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 使えない自動（論理削除・欠損・不正・評価時刻より後に受信）は、自動として数えない |
| U-manual-usage-005 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 自動の有無は、設備・項目ごとに判定する |
| U-manual-usage-006 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 状態値（温度など）・ステータスコード・手動専用の件数の項目は、自動があっても、手動入力が使われる |
| U-manual-usage-007 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 期間の外の手動入力は、使われない（理由: 期間の外）。自動の有無によらない |
| U-manual-usage-008 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 論理削除・欠損・不正・評価時刻より後に受信した手動入力は、使われない（理由: 使えない値） |
| U-manual-usage-009 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 評価時刻までの受信の指定（knownAt）で、その時点の判定にできる |
| U-manual-usage-010 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 設備・項目で絞り込める（結果は、その設備・項目の手動入力だけ） |
| U-manual-usage-011 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 自動取り込みの観測値は、結果に含めない（手動入力だけを返す） |
| U-manual-usage-012 | 手動入力が評価に使われるかの判定（1 つの評価の期間） | 集計（aggregateMeasures）の取得元の選択と一致する（使われる手動入力だけが、集計の値に入る） |
| U-manual-usage-013 | 手動入力が評価に使われるかの判定（評価のすべての期間: 短期 24 時間・長期 当日〜90 日） | 評価の期間は、短期（24 時間）と、長期の各期間（当日・7・30・60・90 日） |
| U-manual-usage-014 | 手動入力が評価に使われるかの判定（評価のすべての期間: 短期 24 時間・長期 当日〜90 日） | 期間によって、手動入力が使われるかが違う（24 時間は自動なし→手動、7 日は自動あり→自動） |
| U-manual-usage-015 | 手動入力が評価に使われるかの判定（評価のすべての期間: 短期 24 時間・長期 当日〜90 日） | どの期間でも使われないとき（自動が、すべての期間にある）は、usedInAnyPeriod が false |
| U-manual-usage-016 | 手動入力が評価に使われるかの判定（評価のすべての期間: 短期 24 時間・長期 当日〜90 日） | 期間の外の期間では、期間の外（OUT_OF_PERIOD）。手動入力が 3 日前なら、短期・当日では使われない |
| U-manual-usage-017 | 「現在」（短期）の判定の対象は、「現在」を持つ重点 2 観点の項目だけ（ADR-0028 の D-1。24 時間の窓の近似） | 重点 2 観点の項目（収穫数・環境センサーの項目・ステータスコードなど）は、短期の期間でも判定する |
| U-manual-usage-018 | 「現在」（短期）の判定の対象は、「現在」を持つ重点 2 観点の項目だけ（ADR-0028 の D-1。24 時間の窓の近似） | 収穫精度だけの項目（傷つけた果実数・誤収穫数・取り残し数）は、「現在」を持たないため、短期の期間の判定を持たない（長期の期間だけ） |
| U-manual-usage-019 | 「現在」（短期）の判定の対象は、「現在」を持つ重点 2 観点の項目だけ（ADR-0028 の D-1。24 時間の窓の近似） | 「現在」を持たない観点だけの項目（操作時間・故障回数・緊急停止回数など）は、短期の期間の判定を持たない（長期の期間だけ） |

## `tests/unit/backend/domain/marketable-fruit-rate-range.test.ts`

### 概要

可販果率が 0〜100% の範囲の外（損傷数 + 誤収穫数が収穫数を上回る入力の矛盾）のとき、算出できない（null。不正）として扱う単体テスト。診断メッセージに、範囲外の理由と入力の確認を示す。評価（`evaluateHorizon`）と、保存済みの結果の再判定（`rejudgeStatus`）で、同じ結果になる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-marketable-fruit-rate-range-001 | 可販果率の算出（範囲外は算出できない） | 損傷数 + 誤収穫数が収穫数を上回り、率が 0% を下回るときは、算出できない（null） |
| U-marketable-fruit-rate-range-002 | 可販果率の算出（範囲外は算出できない） | 境界（0% ちょうど・100%）は、有効 |
| U-marketable-fruit-rate-range-003 | 可販果率の算出（範囲外は算出できない） | 入力が欠けている・収穫数が 0 のときは、範囲外ではなく、算出できない（範囲外ではない） |
| U-marketable-fruit-rate-range-004 | 可販果率が範囲外のときの評価と再判定 | 収穫精度: 可販果率を算出できず（null）、異常・注意に倒さない。診断メッセージに、範囲外の理由と入力の確認を示す |
| U-marketable-fruit-rate-range-005 | 可販果率が範囲外のときの評価と再判定 | コスト効率: 同じく、可販果率は算出できず、範囲外の理由を示す |
| U-marketable-fruit-rate-range-006 | 可販果率が範囲外のときの評価と再判定 | 範囲内なら、従来どおり判定する（異常の率は、異常のまま） |
| U-marketable-fruit-rate-range-007 | 可販果率が範囲外のときの評価と再判定 | 収穫数が 0 の算出不能には、範囲外の理由を付けない（従来の理由のまま） |
| U-marketable-fruit-rate-range-008 | 可販果率が範囲外のときの評価と再判定 | 保存済みの結果の再判定（判断基準の影響のプレビュー）も、同じ結果（不明のまま） |
| U-marketable-fruit-rate-range-009 | 可販果率が範囲外のときの評価と再判定 | 保存済みのメトリクスが、範囲外の率（null になっていない古い結果）でも、再判定は、評価と同じ判定を当てる |

## `tests/unit/backend/domain/measures.test.ts`

### 対象のコード

- `src/backend/domain/evaluation/measures.ts`（`aggregateMeasures`: 観測値を、視点（短期・長期）に応じて集計し、評価の入力（項目ごとの値 `values` とステータス `status`）にする。使う観測値の選別、手動入力の優先、合計・平均・最新値・最も悪いカテゴリの集計、データ活用度合いの入力（取得数・全データ数）の算出を行う純粋関数）
- 補助: `src/backend/domain/evaluation/numbers.ts`（`normalizeMetric`。小数第6位への丸め）、`src/shared/constants/items.ts`（項目カタログ。集計の種類: TOTAL（合計）・CUMULATIVE（累積）・LEVEL（状態値）・AVERAGE（平均）・STATUS・RATING（評価））、`tests/support/builders.ts`（`observation`・`statusCodeMap`・`SENSOR_ID`）

### 概要

- 観測値の集計の規則（`measures.ts` の冒頭コメントにある集計の規則）を、純粋関数として検証する単体テスト（Vitest `node`）。スタブ・テストコンテキストは使わない。
- 共通の準備:
  - 評価時刻 `NOW` は `2026-10-09T03:00:00Z`。1日 `DAY_MS` は 86,400,000 ミリ秒。
  - ヘルパー `input(overrides)` が、既定の入力（視点 `LONG`、期間の開始 `from` は `NOW` の 7 日前、終了 `to` は `NOW`、`statusCodes` は `statusCodeMap`（初期のステータスコード定義）、`expectedStreams` は `{ robot: true, sensor: true }`、`coverageSlotMinutes` は 15）に、テストごとの値を上書きする。
  - 観測値は `observation({...})` で作る。既定は、設備 ROBOT_ID（`SENSOR_ID` を指定したものはセンサー）、取り込み元 `AUTO_IMPORT`、品質 `VALID`、受信日時は計測日時と同じ。
  - 項目の集計の種類: `harvestCount`・`operatingHours` は CUMULATIVE（累積。期間内の増分の合計）、`failureCount` は TOTAL（手動専用の件数。入力ごとの値の合計）、`temperatureCelsius` は LEVEL（短期は最新値、長期は平均）、`statusCode` は STATUS。操作ステップ数・操作時間は AVERAGE（入力の件数での平均）、満足度は RATING。
  - ステータスのカテゴリの悪さの順は、NORMAL（1）< CAUTION（2）< ERROR（3）（`STATUS_SEVERITY`）。

### 関連する UC

UC-10（`aggregateMeasures` は評価（異常・注意の判定）の入力を作る関数）。データ活用度合いの入力の算出（U-measures-011〜016）は、データ活用度合い（`dataUtilization`）の観点の入力を検証している。

### テスト詳細

#### 観測値の集計: 使う観測値

| ID             | テスト名                                                     | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-measures-001 | 論理削除・欠損・不正の観測値は使わず、遅延の観測値は使う     | 前提: 収穫数 `harvestCount` の観測値5件（01:00 値10 品質 VALID、01:15 値100 `isDeleted: true`、01:30 値 null 品質 `MISSING`、01:45 値1000 品質 `INVALID`、02:00 値5 品質 `LATE`）。操作: `aggregateMeasures`（長期）。期待: `values.harvestCount` が 15（10 と 5 の合計。論理削除・欠損・不正は除外、遅延は使う）                                      |
| U-measures-002 | 期間の外の観測値と、評価時刻より後に受信した観測値は使わない | 前提: 期間は `2026-10-02T03:00Z` から `2026-10-09T03:00Z`。収穫数4件（値1 計測 10-01T00:00Z（期間の開始より前）、値2 計測 10-09T04:00Z（終了より後）、値4 計測 02:00Z で受信 05:00Z（評価時刻より後に受信）、値8 計測 02:30Z で受信も同時刻（有効））。期待: `values.harvestCount` が 8（有効な1件のみ）                                               |
| U-measures-003 | カタログにない項目は使わない                                 | 前提: 収穫数の観測値の `itemKey` を `unknownItem`（カタログにない項目）に書き換えた1件（計測 02:00Z、AUTO_IMPORT）。期待: `values` が `{ robotDataCount: 1, sensorDataCount: 0, manualDataCount: 0, totalDataCount: 任意の数値 }` と完全に一致する（`unknownItem` のキーは値に含まれない。データ活用度合いの入力の件数にはこの観測値が数えられている） |
| U-measures-004 | 観測値がなければ、項目は未取得（キーなし）で、0 にしない     | 前提: 観測値が空配列。期待: `values` が `{}`（空のオブジェクト）、`status` が `null`。空のケース（境界値）                                                                                                                                                                                                                                             |

#### 観測値の集計: 集計の種類

| ID             | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-measures-005 | 累積の項目（稼働時間）は、期間内の増分の合計にする（短期・長期とも。D-26。累積の値を足さない） | 前提: 稼働時間 `operatingHours` の観測値2件（01:00Z 値0.25、02:00Z 値0.5）。操作: 短期（`from` は `2026-10-08T03:00Z`）と長期（7日）で集計。期待: どちらも `values.operatingHours` が 0.5（0 からの増分 0.25 と、0.25 → 0.5 の増分 0.25 の合計。累積の値を足した 0.75 にはならない） |
| U-measures-006 | 状態値の項目は、短期は最新値、長期は平均にする                       | 前提: センサーの温度 `temperatureCelsius` の観測値3件（01:00Z 値20、02:00Z 値30、00:30Z 値22。並びは時刻順ではない）。期待: 短期は最新の計測日時（02:00Z）の値 30、長期は平均 (20+30+22)/3 = 24                                                                                              |
| U-measures-007 | ステータスコードは、短期は最新、長期は期間内で最も悪いカテゴリにする | 前提: `statusCode` の観測値3件（01:00Z `FALLEN`、02:00Z `RUNNING`、02:30Z `STOPPED`）。期待: 短期の `status` が `{ code: 'STOPPED', name: '停止中', category: 'CAUTION' }`（最新）、長期の `status` が `{ code: 'FALLEN', name: '転倒（姿勢異常）', category: 'ERROR' }`（最も悪いカテゴリ） |
| U-measures-008 | 定義にない・削除済みのステータスコードは、ステータスとして使わない   | 前提: `RUNNING` の定義を `isDeleted: true` にしたステータスコードの Map。観測値は `RUNNING`（01:00Z。削除済み）と `NOT_DEFINED`（02:00Z。定義なし）。期待: `status` が `null`                                                                                                                |

#### 観測値の集計: 手動入力と自動取り込みの重なり

| ID             | テスト名                                                                       | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-measures-009 | 同じ設備・項目・計測日時では、手動入力を使い、自動取り込みの値は二重に数えない（状態値） | 前提: センサーの温度 `temperatureCelsius` 3件（AUTO_IMPORT 値20 計測 02:00Z、MANUAL 値40 計測 02:00Z（同じ設備・項目・計測日時）、AUTO_IMPORT 値30 計測 02:15Z）。操作: 長期で集計。期待: `values.temperatureCelsius` が 35（手動の 40 と、重ならない自動の 30 の平均。同じ日時の自動の 20 は除外） |
| U-measures-010 | 計測日時が異なれば、手動入力と自動取り込みの両方を使う（状態値。D-26 の自動優先は、合計の項目だけ） | 前提: センサーの温度2件（AUTO_IMPORT 値20 計測 02:00:00Z、MANUAL 値30 計測 02:01:00Z。1分違い）。操作: 長期で集計。期待: `values.temperatureCelsius` が 25（両方の平均。計測日時が1分でも違えば重なりとしない） |

#### 観測値の集計: データ活用度合いの入力

共通: 期間の開始 `FROM` は `NOW` の 1 日前（`2026-10-08T03:00Z`）、長期。期間の開始は `from`（設備の一覧がない経路には、登録日時がない）。自動の間隔は 15 分（設備ごとの数え方を指定しない場合の、全設備共通の間隔。設備ごとの数え方は、U-measures-066〜071）、手動入力の間隔は 1 日。

| ID             | テスト名                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-measures-011 | データの入口ごとに、値があった間隔の数と、期待される数を数える           | 前提: ロボット側3件（収穫数 00:00Z・00:05Z（同じ15分の間隔）、稼働時間 01:00Z）、センサー温度1件（00:00Z）、手動入力の故障回数 `failureCount` 1件（02:00Z、MANUAL）。期間の開始（この例では `NOW` の 3 時間前の 00:00Z）から `NOW`（03:00Z）までの 3 時間 = 15分間隔で 12 個、手動は1日で 1 個。期待: `values` が `robotDataCount: 2`（00:00Z と 00:05Z は同じ間隔、01:00Z は別）、`sensorDataCount: 1`、`manualDataCount: 1`、`totalDataCount: 12 + 12 + 1`（= 25）を含む |
| U-measures-012 | データの入口が登録されていない種別は、期待される数に含めない             | 前提: `expectedStreams` が `{ robot: true, sensor: false }`。観測値は、ロボットの収穫数（00:00Z）とセンサーの温度（00:00Z）。期待: `robotDataCount` が 1、`sensorDataCount` が 0（センサーの観測値があっても数えない）、`totalDataCount` が 12 + 1（= 13。センサー分の 12 を含まない）                                                                                                                                                    |
| U-measures-013 | 設備の一覧がない経路でも、期間の開始は評価の期間の開始（最初の観測値より前の欠測も数える） | 前提: 期間の開始は `NOW` の 1 日前。`expectedStreams` は `{ robot: true, sensor: false }`。観測値は収穫数1件（02:00Z）。期待: `totalDataCount` が 96 + 1（= 97。1 日 = 15分間隔で 96 個、手動 1 個。最初の観測値の前も数える）                                                                                                                                                                                          |
| U-measures-014 | 評価時刻ちょうどの観測値も、最後の間隔として数える                       | 前提: `expectedStreams` は `{ robot: true, sensor: false }`。収穫数2件（00:00Z と `NOW` ちょうどの 03:00Z）。期待: `robotDataCount` が 2（03:00Z の観測値は、間隔の番号が最大（12）を超えるため、最後の間隔（11 番）に入る。境界値: 評価時刻ちょうど）                                                                                                                                                                                    |
| U-measures-015 | 短期視点では、データ活用度合いの入力を作らない                           | 前提: 視点が `SHORT`、期間の開始は `FROM`。収穫数1件（02:00Z）。期待: `values` が `totalDataCount` のプロパティを持たない                                                                                                                                                                                                                                                                                                                 |
| U-measures-016 | 観測値が1件もなければ、データ活用度合いの入力を作らない（不明）          | 前提: 観測値が空配列（長期）。期待: `values` が `totalDataCount` のプロパティを持たない                                                                                                                                                                                                                                                                                                                                                   |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-measures-017 | 観測値の集計: 数値でない値（ステータスコードの文字列）が、数値の項目に入っているとき | 数値の項目（収穫数）に、文字列の値だけがあれば、集計しない。数値の値があれば、数値だけを使う |
| U-measures-018 | 観測値の集計: 数値でない値（ステータスコードの文字列）が、数値の項目に入っているとき | 満足度の項目に、文字列の値だけがあれば、集計しない。数値の値があれば、数値だけを使う |
| U-measures-020 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 同じ入力者が、期間内に複数回入力したときは、最新の入力だけを使う |
| U-measures-021 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 入力者が複数のときは、各入力者の最新の値の平均にする（入力の回数が多い人の意見が重くならない） |
| U-measures-022 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 期間内に入力のない人は含めない（期間の外の入力は、その人の票にしない） |
| U-measures-023 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 論理削除した入力は使わず、その人の、削除されていない最新の入力に戻る |
| U-measures-024 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 観点ごとに、入力者の最新の入力を選ぶ（観点によって、最新の入力の日時が違ってもよい） |
| U-measures-025 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 入力者が分からない入力（入力者の記録がない）は、1 人の入力として扱い、その最新を使う |
| U-measures-026 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 同じ入力者の同じ日時の入力が複数あるときは、後のものを使う。平均は、小数第 6 位に丸める |
| U-measures-027 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 短期視点でも、同じ規則（入力者ごとの最新の平均）にする |
| U-measures-028 | 観測値の集計: 満足度（入力者ごとの最新の平均。1 人 1 票。D-18） | 満足度以外の状態値は、従来どおり、入力者に関わらず、長期は全入力の平均にする |
| U-measures-031 | 観測値の集計: 手動入力と自動取り込みの重なり（状態値・ステータスコード。従来どおり） | ステータスコードも、自動取り込みがあっても、手動入力を使う（短期は、最新の入力） |
| U-measures-032 | 観測値の集計: 手動入力と自動取り込みの重なり（状態値・ステータスコード。従来どおり） | 合計（累積）の項目で、同じ計測日時に自動取り込みと手動入力が重なるときも、自動があれば、自動だけを使う（D-26） |
| U-measures-033 | 観測値の集計: 手動入力と自動取り込みの重なり（状態値・ステータスコード。従来どおり） | 合計（累積）の項目で、計測日時が異なるときも、自動があれば、手動入力を使わない（D-26） |
| U-measures-034 | 観測値の集計: 大量のステータスコード | ステータスコードの点が 12 万件を超えても、長期評価が失敗せず、最も悪いカテゴリになる |
| U-measures-035 | 観測値の集計: 大量のステータスコード | 最も悪いカテゴリの点が複数あるときは、その中で最新の点を選ぶ（少ない件数のときと同じ） |
| U-measures-036 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 累積の値は、足し算にせず、増分の合計にする（8:00 に 0、12:00 に 1,200、16:00 に 2,400 なら、2,400） |
| U-measures-037 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 合計の 5 項目は、すべて、累積として集計する |
| U-measures-038 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 値が減ったときは、リセットとみなし、減った時点の値そのものを、その区間の増分にする |
| U-measures-039 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 値が変わらなければ、増分は 0（同じ累積の値を、繰り返し足さない） |
| U-measures-040 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 期間の直前の値を基準にする（期間の最初の値の全体を、増分にしない） |
| U-measures-041 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 期間の直前の値は、期間の開始より前の、最新の値を使う（順序に依らない） |
| U-measures-042 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 期間の直前の値が、期間の値より大きければ（リセット）、期間の最初の値が増分になる |
| U-measures-043 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 期間の直前の値がなければ、0 から始まるとみなす（1 件だけなら、その値） |
| U-measures-044 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 期間の直前の値は、使える観測値だけ（論理削除・欠損・不正・評価時刻より後に受信したものは使わない） |
| U-measures-045 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 期間内に観測値がなければ、期間の直前の値があっても、未取得（キーなし）にする |
| U-measures-046 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 設備ごとに、増分を求めて合計する（別の設備の累積の値を、つなげない） |
| U-measures-047 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 計測日時の順に並んでいない入力でも、計測日時の順に増分を求める |
| U-measures-048 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 小数の累積の値（稼働時間）の増分は、小数第 6 位に丸める（浮動小数点の誤差を残さない） |
| U-measures-049 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 短期（直近 24 時間）も、同じく、期間の直前の値を基準にした増分の合計にする |
| U-measures-050 | 観測値の集計: 累積の項目（収穫数・稼働時間など。期間の値 = 期間内の増分の合計。D-26） | 手動専用の件数の項目は、現状のまま、入力ごとの件数を足す |
| U-measures-051 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動の 1,800 → 手動の 1,700 → 自動の 2,400 は、手動を混ぜず、自動だけの 2,400（混ぜると 4,200 になる誤り） |
| U-measures-052 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 期間の直前の自動の値を基準にした増分は 600（間の手動入力で壊れない） |
| U-measures-053 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動の基準は、自動の値だけから選ぶ（直前の値が手動でも、基準にしない） |
| U-measures-054 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動がなければ、手動だけを使う（手動のみの運用）。手動の基準は、手動の値だけから選ぶ |
| U-measures-055 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 期間の外にしか自動がなければ、期間内は手動だけを使う（自動の有無は、評価の期間ごとに判定する） |
| U-measures-056 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 同じ観測値で、短期（24 時間）と長期（7 日）の取得元が違うことがある（短期は自動なし→手動、長期は自動あり→自動） |
| U-measures-057 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動の有無は、設備ごとに判定する（自動のある設備は自動、手動だけの設備は手動を使い、増分を合計する） |
| U-measures-058 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動の有無は、項目ごとに判定する（収穫数に自動があっても、稼働時間の手動入力は、自動がなければ使う） |
| U-measures-059 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 合計（累積）の 5 項目は、すべて、自動があれば手動を使わない |
| U-measures-060 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 使えない自動（論理削除・欠損・不正・評価時刻より後に受信）は、「自動がある」に数えない（手動を使う） |
| U-measures-061 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 遅延（LATE）の自動は、使える自動として数える（手動を使わない） |
| U-measures-062 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動の値が文字列だけのときは、数値の自動がないとみなし、手動を使う |
| U-measures-063 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 自動がある期間でも、手動専用の件数の項目・状態値は、従来どおり、手動入力を使う |
| U-measures-064 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | データ活用度合い（手動入力の数え方）は、評価に使われない手動入力も、手動入力の取得数に数える（変わらない） |
| U-measures-065 | 観測値の集計: 合計（累積）の項目は、自動取り込みを優先する（D-26。評価の期間に自動が 1 件でもあれば、自動だけ） | 取得元を決める設備・項目を、呼び出し側が渡すこともできる（推移で、全体の期間の判定を、区間に使う） |
| U-measures-100 | cumulativeIncrement: 累積の値の増分（計測日時の順の値と、直前の値〔基準〕から。D-26。日ごとの収穫数と共有） | 基準との差の合計（増え続ける） |
| U-measures-101 | cumulativeIncrement: 累積の値の増分（計測日時の順の値と、直前の値〔基準〕から。D-26。日ごとの収穫数と共有） | 最初の値も、基準との差（基準が 0 なら、その値そのもの） |
| U-measures-102 | cumulativeIncrement: 累積の値の増分（計測日時の順の値と、直前の値〔基準〕から。D-26。日ごとの収穫数と共有） | 値が減ったら、リセットとみなし、減った時点の値そのものを増分にする |
| U-measures-103 | cumulativeIncrement: 累積の値の増分（計測日時の順の値と、直前の値〔基準〕から。D-26。日ごとの収穫数と共有） | 最初の値が基準より小さければ、リセット（最初の値そのものが増分） |
| U-measures-104 | cumulativeIncrement: 累積の値の増分（計測日時の順の値と、直前の値〔基準〕から。D-26。日ごとの収穫数と共有） | 値が変わらなければ、0 |
| U-measures-105 | cumulativeIncrement: 累積の値の増分（計測日時の順の値と、直前の値〔基準〕から。D-26。日ごとの収穫数と共有） | 値がなければ、0 |

#### 観測値の集計: データ活用度合いの入力（設備ごとのスロット）

共通: ロボット・環境センサーを設備ごとに（`coverageEquipment`）、その設備の「古い」の基準の長さのスロットで数え、取得数・全データ数を、入口ごとに合算する。手動入力は 1 日のスロット。

| ID             | テスト名                                                                                                      | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-measures-066 | 設備ごとの基準の長さで区切る（7 日: ロボット 3 分は 3,360 個、センサー 15 分は 672 個、手動入力は 7 個）       | 前提: 期間 7 日（最初の観測値は期間の開始）、ロボット（スロット 3 分）・センサー（15 分）。期待: `robotDataCount` 1、`sensorDataCount` 1、`totalDataCount` が 3360 + 672 + 7                                                   |
| U-measures-067 | 取得間隔の違う複数台は、設備ごとに数えて、入口ごとに合算する                                                  | 前提: 期間 3 時間、ロボット A（3 分 → 60 個）・ロボット B（15 分 → 12 個）。A は 3 つ、B は 1 つのスロットに値。期待: `robotDataCount` が 3 + 1、`totalDataCount` が 60 + 12 + 1                                                  |
| U-measures-068 | 設備が 1 台のときは、その設備の基準だけで数える                                                               | 前提: センサー 1 台（15 分）、値は 2 つのスロット。期待: `sensorDataCount` 2、`robotDataCount` 0、`totalDataCount` が 12 + 1                                                                                                    |
| U-measures-069 | 数える設備に並んでいない設備の自動取り込みの値は、数えない                                                    | 前提: ロボット 1 台のみを並べ、別のロボットの値も入れる。期待: 並べた設備の値だけを数える（`robotDataCount` 1、`totalDataCount` が 12 + 1）                                                                                     |
| U-measures-070 | 手動入力は、設備の基準によらず 1 日のスロットのまま                                                           | 前提: 期間 7 日、ロボット（3 分）、手動入力 2 件（同じ日）。期待: `manualDataCount` 1、`totalDataCount` が 3360 + 7                                                                                                              |
| U-measures-071 | 期間の開始は、期間の開始と設備の登録日時の遅い方（最初の観測値の日時ではない）                                | 前提: 期間の開始は 90 日前、ロボット（3 分。登録 02:00Z）、手動入力の下限も 02:00Z、観測値は 02:30Z の 1 件。期待: `robotDataCount` 1、`totalDataCount` が 20 + 1（登録の 1 時間を数え、登録前は数えない）                                                                                              |
| U-measures-072 | カテゴリと設備の種別が食い違う観測値は、設備の種別（宣言した入口）を正として数える | 前提: ロボットの設備に、カテゴリが環境の観測値 1 件。期待: `robotDataCount` 1、`sensorDataCount` 0 |
| U-measures-073 | 観測値がスロット幅ちょうど離れていれば、別のスロットに数える | 前提: 15 分のスロット、観測値 00:00Z・00:15Z。期待: `robotDataCount` 2 |
| U-measures-074 | 期間の終端（評価時刻）ちょうどの観測値は、最後のスロットに数える | 前提: 15 分のスロット、観測値 00:00Z・03:00Z（終端）。期待: `robotDataCount` 2、`totalDataCount` が 12 + 1 |
| U-measures-075 | 期間がスロット幅より短くても、スロットは 1 個として数える | 前提: 45 分のスロット、期間 30 分（期間の開始は `NOW` の 30 分前）。期待: `robotDataCount` 1、`totalDataCount` が 1 + 1 |
| U-measures-076 | 数える設備がない（空の一覧）ときは、全データ数が手動入力だけになる | 前提: `coverageEquipment` が空。期待: ロボット・センサーの取得数 0、`manualDataCount` 1、`totalDataCount` 1 |
| U-measures-077 | 一覧にない設備の観測値の日時は、期間の開始に影響しない | 前提: 一覧にない設備の観測値と、一覧の設備の観測値が、ともに 02:00Z。期待: 一覧の設備の全データ数が 12 + 1（期間の開始 = 3 時間前のまま） |
| U-measures-078 | 操作ステップ数・操作時間は、期間内の入力の件数で割った平均にする（4・6・8 回 → 6 回） | 前提: 手動入力の操作ステップ数 4・6・8、操作時間 6・9。期待: `operationStepCount` 6、`operationMinutes` 7.5 |
| U-measures-079 | 操作ステップ数の合計も持つ（操作エラー率を、合計どうしの比にするため）。操作エラー数は、合計のまま | 前提: 操作ステップ数 4・6・8、操作エラー数 1・2・3。期待: `operationStepCountSum` 18、`operationErrorCount` 6 |
| U-measures-080 | 入力が 1 件だけなら、平均も合計も、その値（従来と同じ） | 前提: 操作ステップ数 5 の 1 件。期待: `operationStepCount` 5、`operationStepCountSum` 5 |
| U-measures-081 | 入力が 0 件なら、平均も合計も、含めない（不明。0 で代用しない） | 前提: 観測値なし。期待: `operationStepCount`・`operationStepCountSum`・`operationMinutes` を持たない |
| U-measures-082 | 同じ設備・項目・計測日時に、自動取り込みと手動入力があれば、手動入力の 1 件として数える | 前提: 同じ計測日時に自動 100・手動 4、別の日時に手動 8。期待: `operationStepCount` 6、`operationStepCountSum` 12 |
| U-measures-083 | 集計から求めた操作エラー率は、合計どうしの比（エラー 1・2・3 回、ステップ 4・6・8 回 → 6 ÷ 18 = 33.3%）。平均どうしにしない | 前提: エラー数 1・2・3、ステップ数 4・6・8。期待: `operability.computeMetrics` の `operationStepCount` 6、`operationErrorRatePercent` 約 33.3、`operationErrorCount` 6 |
| U-measures-084 | 操作ステップ数が 0 回の入力だけなら、操作エラー率は 0%（例外） | 前提: ステップ数 0・0、エラー数 0。期待: `operability.computeMetrics` の `operationErrorRatePercent` 0 |
| U-measures-085 | 短期も、同じ平均（最新の 1 件ではない） | 前提: 短期、ステップ数 2・4。期待: `operationStepCount` 3 |
| U-measures-086 | 平均が割り切れないときは、小数のまま持ち（4・5・8 → 5.666667）、合計は整数のまま | 前提: 操作ステップ数 4・5・8。期待: `operationStepCount` 約 5.666667、`operationStepCountSum` 17 |
| U-measures-087 | 平均がちょうど 5.0 回（4・6）になる境界では、平均が 5 で、判断基準の注意の開始値（5 回以上）に達する | 前提: 操作ステップ数 4・6。期待: `operability.computeMetrics` の `operationStepCount` 5 |
| U-measures-088 | 数値でない値の入力は、平均にも合計にも含めない（数値の入力だけで、件数・合計を求める） | 前提: 操作ステップ数 4・'abc'・8。期待: `operationStepCount` 6、`operationStepCountSum` 12 |
| U-measures-089 | 数値の入力が 1 件もない（文字列だけ）なら、平均も合計も含めない | 前提: 操作ステップ数 'abc' の 1 件。期待: `operationStepCount`・`operationStepCountSum` を持たない |

#### 観測値の集計: データ活用度合いの期間の開始・観測値 0 件

共通: `NOW` は `2026-10-09T03:00Z`、長期。ロボット・センサーは設備ごとに（`coverageEquipment`）数える。設備ごとの数え始めは、期間の開始と登録日時（`registeredAt`）の遅い方。登録から、スロット 1 つ分が経っていない設備は、数えない。手動入力は 1 日のスロットで、数え始めは、期間の開始と `coverageManualSince` の遅い方。

| ID | テスト名 | 検証内容（前提・操作・期待結果） |
| --- | --- | --- |
| U-measures-090 | 7 日の期間で、直近 1 時間に 15 分間隔で 4 件だけ届くと、取得数 4・全データ数は 7 日分（期間の先頭の欠測を数える） | 前提: 期間 7 日、ロボット 1 台（15 分）、観測値は 02:00Z・02:15Z・02:30Z・02:45Z。期待: `robotDataCount` 4、`totalDataCount` が 672 + 7 |
| U-measures-091 | 登録が期間より後の設備は、登録前を数えず、登録から数える（登録後にデータが届かなかった期間は欠測） | 前提: 期間 3 時間、ロボット（15 分。登録は 2 時間前）、観測値 1 件。期待: `robotDataCount` 1、`totalDataCount` が 8 + 1（登録後の 2 時間 = 8 個） |
| U-measures-092 | 登録が期間より前の設備は、期間の開始から数える | 前提: 期間 3 時間、ロボット（15 分。登録は 30 日前）。期待: `totalDataCount` が 12 + 1 |
| U-measures-093 | 観測値が 1 件もなくても、登録からスロット 1 つ分が経っていれば、取得数 0 で算出する（0%） | 前提: ロボット（15 分。登録は 15 分前）、観測値なし。期待: 取得数がすべて 0、`totalDataCount` が 1 + 1 |
| U-measures-094 | 観測値が 1 件もなく、登録からスロット 1 つ分が経っていなければ、入力を作らない（不明。登録直後の誤通知を避ける） | 前提: ロボット（15 分。登録は 14 分前）、観測値なし（境界値: 基準の長さの直前）。期待: `values` が `totalDataCount` を持たない |
| U-measures-095 | 登録からスロット 1 つ分が経っていない設備は、数えない（経った設備だけを数える） | 前提: ロボット A（登録が期間より前）・ロボット B（登録は 10 分前）、A の観測値 1 件。期待: `robotDataCount` 1、`totalDataCount` が 12 + 1（B は含めない） |
| U-measures-096 | 数える設備がない（空の一覧）ときは、観測値が 1 件もなければ、入力を作らない（自動取り込みを無効にした設備だけ） | 前提: `coverageEquipment` が空、観測値なし。期待: `values` が `totalDataCount` を持たない |
| U-measures-097 | 複数のロボットのうち 1 台だけが止まっていると、止まっている分の欠測を数える | 前提: 期間 3 時間、ロボット A（15 分。12 個すべてに値）・B（15 分。1 個にだけ値）。期待: `robotDataCount` が 12 + 1、`totalDataCount` が 12 + 12 + 1 |
| U-measures-098 | 手動入力のスロットは、期間の開始と、手動入力を数え始める下限の遅い方から数える | 前提: 期間 7 日、手動入力を数え始める下限は 2 日前、手動入力 1 件。期待: `manualDataCount` 1、`totalDataCount` が 2（手動入力の 2 日分） |
| U-measures-099 | 手動優先で集計から外れた自動取り込みの値も、取得数に数える（データが届いた事実） | 前提: 同じ設備・項目・計測日時に、自動 100・手動 120。期待: `robotDataCount` 1、`manualDataCount` 1 |

## `tests/unit/backend/domain/ngsi-ld-mapping.test.ts`

### 概要

農業情報基盤への連携の変換（NGSI-LD のエンティティ。ADR-0024）の単体テスト。 観測値 → エンティティ（環境は IndoorEnvironmentObserved、ほかは EquipmentObserved）、評価 → ViewpointEvaluation、 要求の分け方（同じエンティティの複数の時刻は、古い順の別の要求）、介入記録 → HumanIntervention（待ち時間の未入力は属性を送らない・記録者とメモは送らない・upsert の方式）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ngsi-ld-mapping-001 | 名前・識別子・単位 | エンティティの識別子は、urn:ngsi-ld:{型}:{設備の ID} で、URN で使えない文字は、パーセントエンコードする |
| U-ngsi-ld-mapping-002 | 名前・識別子・単位 | 環境の 4 項目は標準の属性名、満足度の識別子の「.」は、ローワーキャメルにする。そのほかは、項目の識別子のまま |
| U-ngsi-ld-mapping-003 | 名前・識別子・単位 | 単位 〈…〉 の unitCode は 〈…〉 |
| U-ngsi-ld-mapping-004 | 名前・識別子・単位 | 単位 "〈…〉" には、unitCode を付けない |
| U-ngsi-ld-mapping-005 | 観測値 → エンティティ | センサーの環境の 4 項目は、同じ時刻なら、1 つの IndoorEnvironmentObserved にまとめる（標準の属性名・unitCode・計測日時・取得元・refDevice） |
| U-ngsi-ld-mapping-006 | 観測値 → エンティティ | センサー以外の設備の環境の項目（手動入力）も、IndoorEnvironmentObserved にする（refDevice は付けない。取得元は MANUAL） |
| U-ngsi-ld-mapping-007 | 観測値 → エンティティ | 環境以外の項目は、設備ごとの EquipmentObserved にまとめる（項目の識別子の属性名・unitCode・refEquipment。ステータスコードは、文字列） |
| U-ngsi-ld-mapping-008 | 観測値 → エンティティ | 満足度の項目は、属性名の「.」を取り除いて送る（unitCode なし） |
| U-ngsi-ld-mapping-009 | 観測値 → エンティティ | 計測日時が違えば、別の断片にし、古い順に並べる |
| U-ngsi-ld-mapping-010 | 観測値 → エンティティ | 送らないもの: 削除済み・値のない（欠損）・不正・カタログにない項目の観測値、手動入力の備考・入力者 |
| U-ngsi-ld-mapping-011 | 観測値 → エンティティ | 遅延（LATE）の観測値は、送る |
| U-ngsi-ld-mapping-012 | 観測値 → エンティティ | 設備の種別が分からないときは、refEquipment・refDevice を付けない |
| U-ngsi-ld-mapping-013 | 評価 → ViewpointEvaluation | 設備×観点のエンティティにし、ステータス・診断・推奨アクション・指標（数値の属性。欠損の指標は送らない）・refEquipment を持たせる |
| U-ngsi-ld-mapping-014 | 評価 → ViewpointEvaluation | 操作性の 1 作業あたりの指標（操作ステップ数・操作時間）に、単位（回/作業 = C62・分/作業 = MIN）の unitCode を付ける。操作エラー率は %（P1） |
| U-ngsi-ld-mapping-015 | 評価 → ViewpointEvaluation | 内容が正しくない評価は、送らない（空の配列） |
| U-ngsi-ld-mapping-016 | 設備 → 設備のエンティティ（D-35: 名前・ID） | ハウスは Greenhouse、ロボットは HarvestRobot、センサーは EnvironmentSensor にし、名前を持たせる。ロボット・センサーは、親のハウスへの関連（refGreenhouse）も持つ |
| U-ngsi-ld-mapping-017 | 設備 → 設備のエンティティ（D-35: 名前・ID） | データ上の識別子・取得間隔・ファイルパスなど、名前・ID・親以外は、送らない |
| U-ngsi-ld-mapping-018 | 設備 → 設備のエンティティ（D-35: 名前・ID） | 内容が正しくない設備（〈…〉）は、送らない |
| U-ngsi-ld-mapping-019 | 要求の分け方（requestsOf） | 同じエンティティの複数の時刻は、古い順に、別の要求にする（同じ要求に、同じエンティティは 1 つだけ） |
| U-ngsi-ld-mapping-020 | 要求の分け方（requestsOf） | 1 回の要求のエンティティは、上限（100）まで。超えたら、複数の要求に分ける |
| U-ngsi-ld-mapping-021 | 要求の分け方（requestsOf） | 断片がなければ、要求もない |
| U-ngsi-ld-mapping-022 | 介入記録 → HumanIntervention（ADR-0024 7 章） | 型は HumanIntervention、識別子は urn:ngsi-ld:HumanIntervention:{介入 ID}（URN で使えない文字は、パーセントエンコード）。設備は Relationship |
| U-ngsi-ld-mapping-023 | 介入記録 → HumanIntervention（ADR-0024 7 章） | 日時・種別・作業内容・作業人数（C62）・待ち時間（MIN）・通知の ID（文字列の Property）・削除の印を、属性にする |
| U-ngsi-ld-mapping-024 | 介入記録 → HumanIntervention（ADR-0024 7 章） | 待ち時間の未入力（不明）は、属性を送らない。0 は、送る。通知なしも、送らない |
| U-ngsi-ld-mapping-025 | 介入記録 → HumanIntervention（ADR-0024 7 章） | 論理削除は deleted: true で送る（エンティティは、消さない） |
| U-ngsi-ld-mapping-026 | 介入記録 → HumanIntervention（ADR-0024 7 章） | 記録者・メモ・集計値・経過時間は、送らない（属性は、定めた項目だけ） |
| U-ngsi-ld-mapping-027 | 介入記録 → HumanIntervention（ADR-0024 7 章） | 設備の種別が分からないときは、refEquipment を付けない。内容が正しくないものは、送らない |
| U-ngsi-ld-mapping-028 | 介入記録 → HumanIntervention（ADR-0024 7 章） | upsert の方式: 介入記録だけ replace（エンティティ全体の置き換え）。ほかの型は update のまま |

## `tests/unit/backend/domain/notification-delivery.test.ts`

### 概要

Web Push の配信の規則（ADR-0019 の D-38）の単体テスト。 配信の状態は、購読ごとに持つ。失敗した購読にだけ、1 分から倍々（最大 60 分）の間隔で再送し、通知を作ってから 1 時間で断念する。 Web Push の有効期限（TTL）は、その期限（通知を作ってから 1 時間）までの残りの時間にそろえる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-notification-delivery-001 | 既定値 | 再送は 1 分から倍々、最大 60 分。通知を作ってから 60 分で断念する |
| U-notification-delivery-002 | 再送の間隔（倍々。最大 60 分） | 〈…〉 回失敗したあとの、次の試行までの間隔は、〈…〉 分 |
| U-notification-delivery-003 | 再送の間隔（倍々。最大 60 分） | 最初の間隔・最大の間隔を指定できる |
| U-notification-delivery-004 | 断念の期限（通知を作ってから 60 分） | 作成から 60 分未満は、期限内。60 分ちょうどから、期限切れ（境界） |
| U-notification-delivery-005 | Web Push の有効期限（TTL）は、期限までの残りの秒数 | 作成の直後は 3600 秒。再送が遅れるほど、短くなる |
| U-notification-delivery-006 | Web Push の有効期限（TTL）は、期限までの残りの秒数 | 端数は切り捨てる。期限を過ぎていても、1 秒以上にする（0 以下にしない） |
| U-notification-delivery-007 | 通知の Web Push の、まとめの状態 | 配信する相手がなければ、成功（完了）。試行は 0 |
| U-notification-delivery-008 | 通知の Web Push の、まとめの状態 | すべて成功なら、成功。試行は、購読ごとの合計 |
| U-notification-delivery-009 | 通知の Web Push の、まとめの状態 | 未試行（PENDING）か、再送待ち（FAILURE）が 1 つでもあれば、未完了（PENDING）。直近の失敗の内容を残す |
| U-notification-delivery-010 | 通知の Web Push の、まとめの状態 | 未完了がなく、断念（ABANDONED）があれば、失敗（終了） |
| U-notification-delivery-011 | 配信が必要な通知（配信が未完了の通知を引く索引・一覧の条件） | Web Push が未完了（PENDING）の通知は、必要 |
| U-notification-delivery-012 | 配信が必要な通知（配信が未完了の通知を引く索引・一覧の条件） | 成功、または、断念して終了した失敗（購読ごとの状態がある）は、不要 |
| U-notification-delivery-013 | 配信が必要な通知（配信が未完了の通知を引く索引・一覧の条件） | 購読ごとの状態がない、以前の形式の失敗（FAILURE）は、不要（互換を廃止したため、無視する） |
| U-notification-delivery-014 | 配信が必要な通知（配信が未完了の通知を引く索引・一覧の条件） | Web Push の配信の記録がない通知（取り込みの通知などで、配信を持たない）は、不要 |

## `tests/unit/backend/domain/notification-progress.test.ts`

### 概要

通知の経過・回復日時の導出（ADR-0019 の D-42）の単体テスト。 通知ごとに、通知の時点から、同じ観点・設備の次の通知（なければ現在）までの、状態の変化（経過）と、 最初に「正常」に戻った日時（回復日時）を、状態の変化の履歴から導出する。「不明」は、経過に出さない（D-37）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-notification-progress-001 | 経過（状態の変化） | 通知の時点から、次の通知の時点までの変化を、古い順に返す（10:00 異常 → 10:20 正常 → 10:40 異常） |
| U-notification-progress-002 | 経過（状態の変化） | 次の通知がなければ、現在までの変化を返す。変化がなければ、通知の時点の状態だけ |
| U-notification-progress-003 | 経過（状態の変化） | 次の通知より後の変化は、含めない。通知より前の変化も、含めない |
| U-notification-progress-004 | 経過（状態の変化） | 次の通知の時点ちょうどの変化は含め、1 分後の変化は含めない |
| U-notification-progress-005 | 経過（状態の変化） | 「不明」は、経過に出さない。不明を挟んで、同じ状態が続くものは、1 件にまとめる（異常 → 不明 → 異常） |
| U-notification-progress-006 | 経過（状態の変化） | 通知の作成日時が、変化の日時より、ミリ秒だけ後でも、その変化を通知の時点の状態とする |
| U-notification-progress-007 | 経過（状態の変化） | 履歴が順不同でも、古い順に返す |
| U-notification-progress-008 | 回復日時 | 経過の中で、最初に「正常」に戻った日時と、通知の時点からの経過時間（秒）を返す |
| U-notification-progress-009 | 回復日時 | 注意 → 異常 → 正常 は、最初に「正常」に戻った日時（通知の時点から 30 分） |
| U-notification-progress-010 | 回復日時 | 経過に「正常」がなければ、未回復（null） |
| U-notification-progress-011 | 回復日時 | 経過時間は、秒（端数は切り捨て） |
| U-notification-progress-012 | 回復日時 | 次の通知より後に正常に戻っても、その通知の回復には数えない（未回復） |
| U-notification-progress-013 | 経過を示せない（null） | 履歴がない（設備を削除した、など） |
| U-notification-progress-014 | 経過を示せない（null） | 履歴が「不明」だけ |
| U-notification-progress-015 | 経過を示せない（null） | 通知の時点以前の、「不明」でない履歴がない（すべて、通知より後） |

## `tests/unit/backend/domain/rejudge.test.ts`

### 概要

保存済みの評価結果の再判定（`rejudgeStatus`。SC-13-2。判断基準の影響のプレビュー）。 検証: 「閾値 A で評価した結果のメトリクスを、閾値 B で再判定した結果」と「閾値 B で評価した結果」が、一致すること。 （プレビューと実際の評価で、判定のロジックが 1 か所であることの確認）。ステータスコードのカテゴリを使う観点は、「現在」（短期）で評価・再判定する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-rejudge-001 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 〈…〉: 欠損・0・境界値・ステータスコードのカテゴリを含む入力と、閾値の組み合わせで、一致する |
| U-rejudge-002 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 境界値: 閾値ちょうどの値は、上限型は以上、下限型は未満、範囲型は [正常下限, 正常上限) で、評価と一致する |
| U-rejudge-003 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 「不明」の結果は、閾値を変えても「不明」のまま（未取得・算出できない・観測値がない） |
| U-rejudge-004 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 環境適応性の部分判定: 一部の指標だけ取得できているとき、取得できた指標だけで再判定する |
| U-rejudge-005 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | ステータスコードのカテゴリで判定する観点（収穫速度の「現在」）: 閾値に関わらず、カテゴリの悪さが下限になる（異常のカテゴリは、閾値を緩めても異常） |
| U-rejudge-006 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 「期間の評価」の結果は、ステータスコードのカテゴリを持っていても、そのカテゴリでは判定し直さない（以前の規則で保存した結果） |
| U-rejudge-007 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 安全性の例外: 稼働時間が 0 で回数が 1 以上の「異常」は、閾値を変えても「異常」のまま（評価と一致する） |
| U-rejudge-008 | 保存済みの結果の再判定（rejudgeStatus）: 閾値 A の結果を閾値 B で再判定した結果は、閾値 B で評価した結果と一致する | 「不明」の結果でも、算出できない指標があるだけなら、閾値しだいで、判定できた指標の異常を採る（評価と一致する）。未取得の項目による「不明」は、「不明」のまま |

## `tests/unit/backend/domain/scope-evaluator-equivalence.test.ts`

### 概要

評価の単位の評価（`evaluateScope`）の、計算の高速化（観測値の解釈・累積の項目の基準の引き直しを、窓ごとには行わない）が、結果を変えないことの確認 （負荷テストの同時の保存の応答時間）。 基準: 窓ごとに、観測値を絞り込み、`aggregateMeasures` の `observations`・`priorObservations`（窓ごとに、全件を解釈し直す経路。推移〔series〕と同じ）で 集計する手順（高速化を使わない経路）。複数のデータセット（合成データ。同じ計測日時の重なり・手動入力と自動取り込みの重なり・論理削除・ 品質・遅れて受信した値・値の減少〔リセット〕・期間より前の基準・ステータスコード・満足度）で、診断の全項目が一致すること。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-scope-evaluator-equivalence-001 | 評価の単位の評価（evaluateScope）の高速化は、結果を変えない | 全観点・全窓: 窓ごとに全件を解釈し直す手順と、診断の全項目が一致する（データセット 〈…〉） |
| U-scope-evaluator-equivalence-002 | 評価の単位の評価（evaluateScope）の高速化は、結果を変えない | 「現在」の最新の値に古さの上限（自動取り込みの対象の設備）があっても、一致する（累積の値は、自動だけ） |
| U-scope-evaluator-equivalence-003 | 評価の単位の評価（evaluateScope）の高速化は、結果を変えない | 観測値がない・期間外だけ・基準がない場合でも、一致する |
| U-scope-evaluator-equivalence-004 | 評価の単位の評価（evaluateScope）の高速化は、結果を変えない | 同じ計測日時の累積の値（基準の候補が同時刻）・手動入力と自動取り込みの重なりが多いデータでも、一致する |

## `tests/unit/backend/domain/scope-evaluator-horizons.test.ts`

### 概要

評価の単位の評価（`evaluateScope`）で、評価する視点（`horizons`）を、短期だけに絞ったときの確認（手動入力の保存の直後に、 「現在」＝短期の評価だけを、同期で行うため）。 - 短期だけに絞った結果は、全視点の結果のうち、短期のものと、すべての項目が一致する - 短期の評価は、直近 7 日（`CURRENT_EVALUATION_READ_DAYS`）の観測値と、7 日より前の累積の基準（設備・項目ごとの最新の値）だけで決まり、 全期間を読んだ評価と、同じ結果になる（観測値が 7 日の中にあるとき。読み取りを、90 日から 7 日に減らせる）。 24 時間分だけを読むと、累積の項目の基準が（取得元ごと・使える品質の最新の値でなく、設備・項目ごとの最新の値になり）、違うことがある

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-scope-evaluator-horizons-001 | 評価する視点を、短期だけに絞る（horizons） | 短期だけに絞った結果は、全視点の結果のうち、短期のものと一致する（データセット 〈…〉） |
| U-scope-evaluator-horizons-002 | 評価する視点を、短期だけに絞る（horizons） | 指定がなければ、すべての視点（短期・長期）を評価する。長期だけの指定は、長期だけ |
| U-scope-evaluator-horizons-003 | 評価する視点を、短期だけに絞る（horizons） | 短期の評価は、直近 7 日の観測値と、7 日より前の累積の基準だけで、全期間を読んだときと同じ結果になる（観測値が 7 日の中。データセット 〈…〉） |
| U-scope-evaluator-horizons-004 | 評価する視点を、短期だけに絞る（horizons） | 観測値が 7 日より前にもあるとき、7 日の範囲の中の観測値だけが、短期の窓に入る（短期の窓は、直近 24 時間（上限のない設備）。収穫精度は、「現在」を持たない。データセット 〈…〉） |

## `tests/unit/backend/domain/series.test.ts`

### 対象のコード

- `src/backend/domain/evaluation/series.ts`（`planBuckets`: 視点・期間に応じた区間（1時間ごとの24区間、または日本時間の日ごとの区間）を決める。`computeMetricSeries`: 区間ごとに、評価と同じ集計・算出式でメトリクスを求め、期間全体に同じ算出式を当てた「期間の値」（`average`）を付ける。`JST_OFFSET_MINUTES`（540）。いずれも純粋関数）
- `src/backend/domain/evaluation/viewpoints/source-items.ts`（`viewpointSourceItemKeys`: 観点の元データにあたる観測値の項目。必須の入力と判断基準で判定する項目のうち、項目カタログにあるものを返す。無ければ null）
- 補助: `src/backend/domain/evaluation/measures.ts`（`aggregateMeasures`）、`src/backend/domain/evaluation/viewpoints/registry.ts`（`getViewpointDefinition`・`VIEWPOINT_DEFINITIONS`）、`src/shared/constants/items.ts`（`findItemDefinition`）、`tests/support/builders.ts`（`observation`・`SENSOR_ID`）

### 概要

- メトリクスの推移（時系列）の算出の単体テスト（Vitest `node`）。区間の決め方、区間ごとの集計、平均、欠損の扱い、観点の元データの項目を検証する。スタブ・テストコンテキストは使わない。
- 共通の準備: 評価時刻 `NOW` は `2026-10-09T03:00:00.000Z`（日本時間 2026-10-09 12:00）。1時間 `HOUR_MS`、1日 `DAY_MS`（24時間）。日本時間との差は `JST_OFFSET_MINUTES`（540分）。
- 「区間ごとのメトリクス」の共通の入力 `base`: 観点 `environmentalAdaptability`（環境適応性。詳細のメトリクスは温度・湿度・照度・CO2 の4つ）、`now` は `NOW`、`statusCodes` は空の Map、`expectedStreams` は `{ robot: false, sensor: true }`、`coverageSlotMinutes` 15、`timeZoneOffsetMinutes` は 540。ヘルパー `temperature(値, 何時間前, 追加項目)` が、`NOW` から指定の時間だけ前を計測日時とするセンサー（`SENSOR_ID`）の温度の観測値を作る。

### 関連する UC

UC-03（ファイル冒頭のコメントに「メトリクスの推移（UC-03）の算出」とある）。観点の元データの項目（U-series-014〜016）は、ファイル冒頭のコメントで「観点の元データの項目（FR-6.4）」と説明されている。

### テスト詳細

#### 区間の決め方（planBuckets）

| ID           | テスト名                                                        | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                    |
| ------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-series-001 | 短期は、評価時刻を含む1時間を最後にした、24区間（1時間ごと）    | `planBuckets(2026-10-09T03:30:00Z, 'SHORT', null, 540)`。期待: `bucket` が `HOUR`、区間の開始が 24 個、最後の開始が `2026-10-09T03:00:00.000Z`（評価時刻 03:30 を含む 03:00 から 04:00 の区間）、最初の開始が `2026-10-08T04:00:00.000Z`（23 時間前）               |
| U-series-002 | 長期の当日（1日）も、1時間ごとの24区間                          | `planBuckets(NOW, 'LONG', 1, 540)`。期待: `bucket` が `HOUR`、区間の開始が 24 個                                                                                                                                                                                    |
| U-series-003 | 長期の直近7日は、日本時間の日ごとの区間（最後は今日）           | `planBuckets(NOW, 'LONG', 7, 540)`。期待: `bucket` が `DAY`、区間の開始が 7 個、最後の開始が `2026-10-08T15:00:00.000Z`（今日 2026-10-09 日本時間 0:00）、最初の開始が `2026-10-08T15:00Z` の 6 日前（(7 - 1) × 1日）                                               |
| U-series-004 | 長期の直近30日は、日本時間の日ごとの区間（最後は今日）          | 同上で期間 30 日。`bucket` が `DAY`、区間の開始が 30 個、最後の開始が `2026-10-08T15:00:00.000Z`、最初の開始が最後の 29 日前                                                                                                                                        |
| U-series-005 | 長期の直近60日は、日本時間の日ごとの区間（最後は今日）          | 同上で期間 60 日。`bucket` が `DAY`、区間の開始が 60 個、最後の開始が `2026-10-08T15:00:00.000Z`、最初の開始が最後の 59 日前                                                                                                                                        |
| U-series-006 | 長期の直近90日は、日本時間の日ごとの区間（最後は今日）          | 同上で期間 90 日。`bucket` が `DAY`、区間の開始が 90 個、最後の開始が `2026-10-08T15:00:00.000Z`、最初の開始が最後の 89 日前                                                                                                                                        |
| U-series-007 | 日本時間 0:00 ちょうどは、新しい日の開始。その1ミリ秒前は前の日 | 長期 7 日。評価時刻が `2026-10-08T15:00:00.000Z`（日本時間 10-09 0:00ちょうど）のとき、最後の区間の開始は `2026-10-08T15:00:00.000Z`。評価時刻が `2026-10-08T14:59:59.999Z`（その1ミリ秒前）のとき、最後の区間の開始は `2026-10-07T15:00:00.000Z`（前の日）。境界値 |
| U-series-008 | 期間の指定がない長期は、1日として扱う                           | `planBuckets(NOW, 'LONG', null, 540)`（期間 null）。期待: `bucket` が `DAY`、区間の開始が 1 個（実装では、期間が null の長期は日ごとの区間で 1 日として扱う）。無効・欠損のケース                                                                                   |

#### 区間ごとのメトリクス（computeMetricSeries）

| ID           | テスト名                                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-series-009 | 観測値を区間に振り分け、区間にデータがなければ欠損（null）。短期の期間の値は、診断と同じ集計（状態値は最新） | 前提: 短期、温度の観測値3件（1時間前=02:00Z 値10、0.75時間前=02:15Z 値15、5時間前=22:00Z 値40）。期待: `bucket` が `HOUR`。温度の推移の点のうち値がある点が `{ at: '2026-10-08T22:00:00.000Z', value: 40 }` と `{ at: '2026-10-09T02:00:00.000Z', value: 15 }` の2つ（同じ区間の 10 と 15 は、短期の集計（状態値は最新）で 15）。`average`（期間の値）が 15（区間の値の平均 27.5 ではなく、期間の全体の、短期の集計〔状態値は最新〕）、`isPrimary` が true、`result.from` が `2026-10-08T04:00:00.000Z`                                            |
| U-series-010 | 長期（日ごと）の状態値は、区間内の平均                                               | 前提: 長期 7 日、温度の観測値3件（1時間前 値10、2時間前 値20、30時間前 値30）。期待: 最後の点が `{ at: '2026-10-08T15:00:00.000Z', value: 15 }`（今日の 10 と 20 の平均）、最後から2番目の点が `{ at: '2026-10-07T15:00:00.000Z', value: 30 }`（昨日の区間に入る 30 時間前の値）                                                                                                                                                                                                                           |
| U-series-011 | 期間の外（前・後）の観測値は使わない                                                 | 前提: 短期、温度の観測値2件（30時間前 値99（期間の開始より前）、-1時間前 = 評価時刻より1時間後 値98（期間の終了より後））。期待: すべてのメトリクスのすべての点の値が null、すべてのメトリクスの `average` が null                                                                                                                                                                                                                                                                                         |
| U-series-012 | 観測値が1件もなくても、区間の数だけ欠損の点を返す（0 で代用しない）                  | 前提: 長期 30 日、観測値が空配列。期待: メトリクスの数が環境適応性の詳細メトリクスの数（4）と同じ、先頭のメトリクスの点が 30 個で、すべて値が null                                                                                                                                                                                                                                                                                                                                                         |
| U-series-013 | 割合の指標は、区間に、分子・分母の両方がなければ欠損                                 | 前提: 観点 `harvestAccuracy`（収穫精度）、`expectedStreams` は `{ robot: true, sensor: false }`、短期。観測値は、収穫数 100（02:10Z。区間 02:00Z）、収穫数 50（01:10Z）、果実損傷数 `damagedFruitCount` 1（01:20Z）、誤収穫数 `wrongHarvestCount` 1（01:30Z）（01:00Z の区間に3項目がそろう）。期待: 可販果率 `marketableFruitRatePercent` の点のうち値がある点が `{ at: '2026-10-09T01:00:00.000Z', value: 96 }` のみ（100 - (1+1)/50×100 = 96。02:00Z の区間は収穫数だけで、損傷・誤収穫がないため欠損） |

#### 観点の元データの項目（viewpointSourceItemKeys）

| ID           | テスト名                                                                            | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-series-014 | 観点の入力のうち、項目カタログにある項目を返す（環境適応性は、判定する環境の4項目） | `viewpointSourceItemKeys` が、環境適応性で `['temperatureCelsius','humidityPercent','illuminanceLux','co2Ppm']`、収穫速度で `['harvestOperatingHours','travelStoppedHours','harvestCount','statusCode']` を、その順で返す（`toEqual`） |
| U-series-015 | 入力が集計値のみの観点（データ活用度合い）は、すべての観測値が対象（null）          | `viewpointSourceItemKeys(getViewpointDefinition('dataUtilization'))` が `null`                                                                                                                                                         |
| U-series-016 | すべての観点の元データの項目は、項目カタログにある                                  | 10観点の定義 `VIEWPOINT_DEFINITIONS` のそれぞれについて、戻り値が null でなければ、項目が 1 件以上あり、すべての項目が `findItemDefinition` で見つかる（null の観点（データ活用度合い）は検証対象外）                                  |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-series-017 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 区間の値は、前の区間の最後の値を基準にした増分（累積の値の全体を、区間の値にしない）。値が減ったら、リセット |
| U-series-018 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | データのない区間をまたいでも、基準は、その前の最後の値（空の区間は、欠損のまま） |
| U-series-019 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 期間の前の値（priorObservations）を、最初の区間の基準にする |
| U-series-020 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 取得元は、推移の期間の全体で決める。自動があれば、手動だけの区間は、欠損のまま（手動で補わない） |
| U-series-021 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 期間の全体に自動がなければ、手動だけで、増分を求める |
| U-series-022 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 区間をまたぐ基準も、取得元ごとに引き継ぐ（間の手動入力は、自動の基準にならない） |
| U-series-023 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 期間の前の値がなければ、0 から始まるとみなす |
| U-series-024 | 区間ごとのメトリクス（computeMetricSeries） | 割合の指標の期間の値は、日ごとの値の平均ではなく、期間の全体に算出式を当てた値（診断の値と同じ） |
| U-series-025 | 区間ごとのメトリクス（computeMetricSeries） | 長期の状態値の期間の値は、期間の全体の平均（日ごとの平均の平均ではない） |
| U-series-026 | 区間ごとのメトリクス: 累積の項目（収穫数・稼働時間など。区間の値 = 区間内の増分の合計。D-26） | 累積の項目の期間の値は、期間の全体の増分（区間の値の平均ではなく、合計） |

## `tests/unit/backend/domain/short-window.test.ts`

### 概要

「現在」（短期の評価）の窓の種類（ADR-0028 の D-1。evaluation.md 5 章）。 - 収穫速度: 最新の累積値（収穫稼働時間・走行停止時間・収穫数。同じ記録）から求める比と、最新のステータスコード - 環境適応性: 最新の値 - 最新の値の古さの上限は、計測日時から数える。上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、24 時間の窓 - 古さの上限を超えたときも、本日（JST の 0 時から）の最新の値で判定する（範囲の開始は、「0 時」と「評価時刻から上限だけ前」の早い方）。 古いこと（使った値のどれかの計測日時が、上限を超えている）は、`basisStale` で持つ。状態は、新しい値と同じに判定する - 収穫精度・操作性・メンテナンス性・安全性は、「現在」を持たない

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-short-window-001 | 「現在」を持つ観点は、重点 2 観点だけ | 収穫速度・環境適応性だけが、「現在」を持つ |
| U-short-window-002 | 「現在」を持つ観点は、重点 2 観点だけ | 画面が「現在」の見出しの基準に使う、観点ごとの窓の種類（共有の定数）は、観点の定義の窓の種類と一致する |
| U-short-window-003 | 「現在」を持つ観点は、重点 2 観点だけ | 重点観点（KEY_VIEWPOINT_IDS）は、「現在」を持つ観点の定義から導かれ、収穫速度・環境適応性の 2 観点になる |
| U-short-window-004 | 「現在」を持つ観点は、重点 2 観点だけ | 操作性・メンテナンス性・安全性は、観測値があっても、「現在」の結果を作らない（長期だけ） |
| U-short-window-005 | 収穫精度: 「現在」を持たない（期間の評価だけ） | 観測値が十分にあっても、「現在」（短期）の結果を作らない |
| U-short-window-006 | 収穫精度: 「現在」を持たない（期間の評価だけ） | 全視点の評価でも、長期（期間の評価）の結果だけを作る |
| U-short-window-007 | 収穫精度: 「現在」を持たない（期間の評価だけ） | 長期（期間の評価）には、最低件数を設けない（収穫数が少なくても、判定する） |
| U-short-window-008 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 比は、最新の累積値から求める（増分ではない）。平均処理時間 = 収穫稼働時間 × 3600 ÷ 収穫数 |
| U-short-window-009 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 最新の記録に欠けがあれば、その前の、そろった記録（上限の内）を使う |
| U-short-window-010 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | そろった記録が、古さの上限を超えていても、本日の記録なら、判定する（古いデータとして、`basisStale` を持つ） |
| U-short-window-011 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 古さの上限ちょうどの記録は、古くない（境界）。上限を 1 ミリ秒でも超えたら、古いデータ。どちらも判定する |
| U-short-window-012 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | ステータスコードが、古さの上限を超えていれば、累積値が新しくても、古いデータ（ステータスコードも、使った値に含める）。判定はする |
| U-short-window-013 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 累積値の比は、自動だけを使う（新しい手動入力の記録を、混ぜない）。手動だけでは、「不明」 |
| U-short-window-014 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | ステータスコードは、自動と手動のうち、新しい方を使う |
| U-short-window-015 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 累積の分母が 0（収穫数が 0）なら、「不明」（待てば解消する） |
| U-short-window-016 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 累積の分母が 0（収穫稼働時間が 0）でも、「不明」（待てば解消する） |
| U-short-window-017 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 停止率が高ければ、最新の累積値の比で、異常になる |
| U-short-window-018 | 収穫速度: 最新の累積値の比と、最新のステータスコード（古さの上限は、ロボットの例で 3 分） | 上限が決まらない設備（手動入力だけ）は、24 時間の窓の中の、最新の記録を使う。24 時間より前の記録は、使わない |
| U-short-window-019 | 環境適応性: 最新の値（古さの上限は、センサーの例で 15 分） | 上限の内の最新の値で判定する。基準値の範囲の中なら正常 |
| U-short-window-020 | 環境適応性: 最新の値（古さの上限は、センサーの例で 15 分） | 上限を超えた値も、本日の記録なら、判定する（古いデータ）。本日の値が 1 つもなければ、「不明」（データ不足） |
| U-short-window-021 | 環境適応性: 最新の値（古さの上限は、センサーの例で 15 分） | 一部の項目だけ上限の内でも、本日の最新の値は、項目ごとに使って判定する。使った値のどれかが上限を超えていれば、古いデータ（新しい項目に隠れない） |
| U-short-window-022 | 環境適応性: 最新の値（古さの上限は、センサーの例で 15 分） | 自動と手動のうち、新しい方の値を使う（古さの上限は、同じ） |
| U-short-window-023 | 環境適応性: 最新の値（古さの上限は、センサーの例で 15 分） | 上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、24 時間の窓の中の、最新の値を使う |
| U-short-window-024 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 収穫速度: 古い記録（3 時間前）でも、本日の記録なら、判定する。古いデータとして持つ。評価の窓は、本日の 0 時から |
| U-short-window-025 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 収穫速度: 本日の記録のうち、最も新しいものの値で判定する |
| U-short-window-026 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 収穫速度: 古い値が異常な値なら、異常と判定する（古い値でも、新しい値と同じに判定する。古いデータとして持つ） |
| U-short-window-027 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 収穫速度: 本日の記録がなければ（昨日の記録だけ）、「不明」（データ不足）。値は null、取得時刻も null。古いデータではない |
| U-short-window-028 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 環境適応性: 項目ごとに、本日の最新の値で判定する。古い値（温度 99）が異常なら、異常（古いデータ） |
| U-short-window-029 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 環境適応性: 本日の記録がなければ、「不明」。値は null、取得時刻も null |
| U-short-window-030 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 使った値の、新しい項目が、古い項目を隠さない: 古いかどうかは、最も古い値で決める（取得時刻は、最も新しい値のまま） |
| U-short-window-031 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 新しいデータ（すべて上限の内）の結果は、古いデータの導入の前と同じ（状態・指標・診断・取得時刻。古いデータではない） |
| U-short-window-032 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 上限が決まらない設備（手動入力だけ・ハウス自身の観測値）は、今のまま（24 時間の窓。窓の外の値は、使わない）。古いデータにはならない |
| U-short-window-033 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 評価の窓が、本日の 0 時より前から始まるとき（上限が長い設備）は、「評価時刻から上限だけ前」から始まる。その外の記録は、使わない |
| U-short-window-034 | 古さの上限を超えたときも、本日（日本時間の 0 時から）の最新の値で判定する（古いデータ。`basisStale`） | 0 時の直前の、新しい値（上限の内）は、0 時を境に消えない: 窓の開始は、「0 時」と「上限だけ前」の早い方 |
| U-short-window-035 | 取得時刻（最新の値で使った値のうち、最も新しい計測日時）は、観点が使う項目だけで決める | 環境適応性: 観点が使わない項目（ステータスコード・ほかの水準の項目）の新しい値は、取得時刻に含めない |
| U-short-window-036 | 取得時刻（最新の値で使った値のうち、最も新しい計測日時）は、観点が使う項目だけで決める | 環境適応性: 項目ごとに最新の値を使い、取得時刻は、使った値のうち最も新しい計測日時 |
| U-short-window-037 | 取得時刻（最新の値で使った値のうち、最も新しい計測日時）は、観点が使う項目だけで決める | 収穫速度: ほかの観点の項目の新しい値は、取得時刻に含めない |
| U-short-window-038 | 窓の違う観点を、同じ評価で一緒に評価しても、互いに影響しない | 収穫速度（最新の累積値）・環境適応性（最新の値）の結果が、単独で評価したときと同じ |

## `tests/unit/backend/domain/status-change-notification.test.ts`

### 概要

状態の変化の通知の判定（ADR-0019 の D-37・D-38・D-42）の単体テスト。 観点の最終ステータスが「注意」「異常」に変わるとき、通知するかを、状態の変化の履歴から判定する。 - 「不明」は、状態の変化とみなさない（直前の「不明でない」状態と比べる） - 「正常が一定時間（既定 15 分）続いたあとの悪化」を、新しい出来事として通知する。短い行き来は、同じ出来事 - 同じ出来事の中では、それまでに通知した重大度より重いときだけ通知する（改善は、通知しない）

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-status-change-notification-001 | 既定値 | 正常が続いた時間の既定は、15 分（評価の周期 5 分の 3 回分） |
| U-status-change-notification-002 | 通知の対象になる状態 | 新しい状態が「〈…〉」のときは、通知しない |
| U-status-change-notification-003 | 通知の対象になる状態 | 履歴がない（最初の評価が「〈…〉」）ときは、通知する |
| U-status-change-notification-004 | 通知の対象になる状態 | 履歴が「不明」だけのときも、履歴がないのと同じ（通知する） |
| U-status-change-notification-005 | 改善・悪化 | 異常 → 注意（改善）は、通知しない |
| U-status-change-notification-006 | 改善・悪化 | 注意 → 異常（悪化）は、通知する |
| U-status-change-notification-007 | 改善・悪化 | 同じ状態が続くとき（注意 → 注意、異常 → 異常）は、通知しない |
| U-status-change-notification-008 | 「不明」は、状態の変化とみなさない（D-37） | 異常 → 不明 → 異常 は、継続とみなし、通知しない |
| U-status-change-notification-009 | 「不明」は、状態の変化とみなさない（D-37） | 異常 → 不明 → 正常（20 分）→ 異常 は、正常を挟むので、新しい悪化として通知する |
| U-status-change-notification-010 | 「不明」は、状態の変化とみなさない（D-37） | 異常 → 不明 → 注意 は、直前の「不明でない」状態（異常）との比較で、改善とみなし、通知しない |
| U-status-change-notification-011 | 再発（正常が一定時間続いたあとの悪化。D-38） | 異常 → 正常（20 分）→ 異常 は、新しい出来事として通知する |
| U-status-change-notification-012 | 再発（正常が一定時間続いたあとの悪化。D-38） | 異常 → 正常（10 分）→ 異常 は、同じ出来事として通知しない |
| U-status-change-notification-013 | 再発（正常が一定時間続いたあとの悪化。D-38） | 正常が、ちょうど 15 分続いたときは、通知する（境界）。14 分のときは、通知しない |
| U-status-change-notification-014 | 再発（正常が一定時間続いたあとの悪化。D-38） | 正常が続いた時間は、指定できる（既定を変える） |
| U-status-change-notification-015 | 再発（正常が一定時間続いたあとの悪化。D-38） | 正常が長く続いたあとの「注意」も、新しい出来事として通知する |
| U-status-change-notification-016 | 同じ出来事の中の行き来（注意 ⇄ 異常。D-38・D-42） | 注意 → 異常 → 注意 → 異常 は、2 回目の「異常」を通知しない（この出来事で、異常は通知済み） |
| U-status-change-notification-017 | 同じ出来事の中の行き来（注意 ⇄ 異常。D-38・D-42） | 注意の出来事のあと、正常が短く続いて、異常になったときは、重くなったので通知する |
| U-status-change-notification-018 | 同じ出来事の中の行き来（注意 ⇄ 異常。D-38・D-42） | 異常の出来事のあと、正常が短く続いて、注意になったときは、軽いので通知しない |
| U-status-change-notification-019 | 同じ出来事の中の行き来（注意 ⇄ 異常。D-38・D-42） | 出来事の区切り（15 分以上の正常）より前の「異常」は、いまの出来事に数えない |

## `tests/unit/backend/domain/unregistered-status-code.test.ts`

### 概要

未登録のコード値（SC-12-5。ADR-0017 の D-23）の、純粋な規則の単体テスト。 集計（不正の品質のステータスコードの観測値だけ）・100 文字で切る・記録の上限・登録できる形式の判定・初期値の案（正規化）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-unregistered-status-code-001 | isUnregisteredStatusCode（定義がない、または論理削除されたコード値） | 登録済みは未登録でない。定義がない値と、論理削除したコード値は、未登録 |
| U-unregistered-status-code-002 | truncateStatusCodeValue（100 文字で切る） | 100 文字以内は、そのまま。超える分は切る（文字単位。サロゲートペアを割らない） |
| U-unregistered-status-code-003 | truncateStatusCodeValue（100 文字で切る） | 対になっていないサロゲートは、置換文字にする（保存できない文字を、残さない） |
| U-unregistered-status-code-004 | countUnregisteredStatusCodes（保存した不正のステータスコードの観測値だけを、コード値ごとに数える） | 不正で、定義にないコード値だけを数える。登録済み・数値・欠損・ほかの項目・有効な観測値は、数えない |
| U-unregistered-status-code-005 | countUnregisteredStatusCodes（保存した不正のステータスコードの観測値だけを、コード値ごとに数える） | 100 文字で切ったあとのコード値で、数える。空の値は、記録しない |
| U-unregistered-status-code-006 | planUnregisteredRecording（記録の上限） | 上限は、1 回の取り込みで新しい値 20 種類・全体で 50 件 |
| U-unregistered-status-code-007 | planUnregisteredRecording（記録の上限） | 上限の内なら、すべて記録する（件数つき） |
| U-unregistered-status-code-008 | planUnregisteredRecording（記録の上限） | 1 回の取り込みで新しく記録するのは、20 種類まで。件数の多い順（同じなら、コード値の順）に選び、残りは記録しない |
| U-unregistered-status-code-009 | planUnregisteredRecording（記録の上限） | 全体で 50 件に達していれば、新しい値は記録しない。すでにある値の件数の加算は、続ける |
| U-unregistered-status-code-010 | planUnregisteredRecording（記録の上限） | 全体の残りが 20 より少ないときは、残りの数まで |
| U-unregistered-status-code-011 | planUnregisteredRecording（記録の上限） | すでにある値は、新しい値の上限（20 種類）に数えない |
| U-unregistered-status-code-012 | planUnregisteredRecording（記録の上限） | 記録するものがなければ、空 |
| U-unregistered-status-code-013 | 登録できる形式と、登録ダイアログの初期値の案 | 登録できる形式か: 〈…〉 → 〈…〉 |
| U-unregistered-status-code-014 | 登録できる形式と、登録ダイアログの初期値の案 | 変換できる値は、大文字化・空白と区切り記号の置き換えで、初期値の案にする: 〈…〉 → 〈…〉 |
| U-unregistered-status-code-015 | 登録できる形式と、登録ダイアログの初期値の案 | 変換できない値は、案がない（先頭が数字・記号だけ・日本語・使えない記号・変換後に 100 文字を超える）: 〈…〉 |

## `tests/unit/backend/domain/viewpoint-definitions.test.ts`

### 対象のコード

- `src/backend/domain/evaluation/viewpoints/*.ts`（観点の定義。`defineViewpoint`・`passThrough` で記述）、`registry.ts`（`VIEWPOINT_DEFINITIONS`）

### 概要

- 観点の定義（判定する指標・ダッシュボードの主要メトリクス・詳細のメトリクス・必須の入力・算出するメトリクスのキーの並び）を、一覧で固定する単体テスト（Vitest `node`）。

### 関連する UC

UC-01〜UC-04・UC-19・UC-21（観点の定義は、評価・ダッシュボード・観点の詳細の根拠）

### テスト詳細

| ID | テスト名 | 検証内容 |
| -- | -------- | -------- |
| U-viewpoint-definitions-001 | 観点は、表示順に10観点ある | `VIEWPOINT_DEFINITIONS` の `id` の並びが、定義の一覧と一致する |
| U-viewpoint-definitions-022 | 画面に表示するメトリクス（判定の指標・ダッシュボード・詳細）の表示名は、すべて日本語を含む（英語の識別子名のまま表示しない） | 全観点の `judgedIndicators`・`dashboardMetrics`・`detailMetrics` の識別子を集め、`getMetricMeta(id).label` が、ひらがな・カタカナ・漢字のいずれも含まないものの一覧が、空である |
| U-viewpoint-definitions-025 | 収穫速度だけが使い、「現在」（短期の評価）を持つ。メンテナンス性・耐久性は、使わない | グループ「ステータスコードのカテゴリを判定に使う観点（ADR-0029）」。`VIEWPOINT_DEFINITIONS` のうち `usesStatusIndicator` が真の定義の `id` が `['harvestSpeed']` に等しい。その定義は、すべて `hasShortHorizon` が真 |
| U-viewpoint-definitions-026 | ステータスコードを必須の入力に持つのは、ステータスを使う観点だけ | グループ「ステータスコードのカテゴリを判定に使う観点（ADR-0029）」。`requiredInputs` に `statusCode` を含む定義の `id` が `['harvestSpeed']` に等しい |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-viewpoint-definitions-023 | 観点の定義の内容 | 〈…〉: 判定する指標・主要メトリクス・詳細のメトリクス・必須の入力が、順序を含めて定義どおりである |
| U-viewpoint-definitions-024 | 観点の定義の内容 | 〈…〉: 算出するメトリクスのキーの並びが、定義どおりである |

## `tests/unit/backend/domain/viewpoint-evaluation.test.ts`

### 対象のコード

- `src/backend/domain/evaluation/engine.ts`（`evaluateHorizon`。観点1つ・1つの期間の評価。必要な入力が未取得なら「不明」、指標ごとに判断基準で判定して最も悪い判定を最終ステータスにする）
- `src/backend/domain/evaluation/viewpoints/registry.ts`（`getViewpointDefinition`・`VIEWPOINT_DEFINITIONS`。10観点の定義の一覧）、同 `viewpoints/robot-viewpoints.ts`・`operation-viewpoints.ts`・`house-viewpoints.ts`・`helpers.ts`（観点ごとのメトリクスの算出式）
- `src/shared/constants/default-criteria.ts`（`getDefaultCriteria`。判断基準の既定値）
- `src/backend/domain/evaluation/messages.ts`（`CUSTOM_CRITERIA_NOTE`・`UNKNOWN_ACTION`、診断メッセージ・推奨アクションの文言）

### 概要

- 評価エンジンの純粋関数（DB・時計・API を使わない）を、観点ごとの判断基準の既定値で検証する単体テスト。テストコンテキストやスタブは使わない。
- 共通の準備: ヘルパー `evaluate(viewpointId, values, status, horizon)` が `evaluateHorizon({ definition: getViewpointDefinition(viewpointId), measures: { values, status }, criteria: getDefaultCriteria(viewpointId), horizon })` を呼ぶ（`horizon` を省略すると、長期〔「期間の評価」〕。ステータスコードは、短期〔「現在」〕の評価だけで判定に使う。ADR-0029）。ステータスコードの入力には、定数 `NORMAL_STATUS`（HARVESTING・収穫中・NORMAL）、`CAUTION_STATUS`（STOPPED・停止中・CAUTION）、`ERROR_STATUS`（FALLEN・転倒（姿勢異常）・ERROR）を使う。
- 「観点ごとの評価」は、`CASES` の配列（安全性の「稼働時間が0」の例外〔異常・不明〕と、収穫数 0 でも取り残しで判定できる収穫精度のケースを含む）（名称・観点・入力値・ステータス・期間〔省略は長期〕・期待するステータス）を `it.each` で展開したもの。各ケースは、入力値のうち `undefined` のものをキーごと取り除いて（未取得を表す）`evaluate` を呼び、`result.status` が期待値に一致することだけを検証する。ステータスコードを使うケース（収穫速度）は、短期（「現在」）を指定する。収穫速度の長期（「期間の評価」）・メンテナンス性・耐久性は、ステータスが異常・注意でも、ステータスが未取得でも、ほかの値だけで判定する（ステータスの値は、判定に影響しない）。
- 入力値の基準（定数）: 収穫精度 `ACCURACY_BASE`（収穫数100・果実損傷5・誤収穫5・取り残し5）、収穫速度 `SPEED_BASE`（収穫稼働時間1・走行停止時間0.04・収穫数100）、操作性 `OPERABILITY_BASE`（操作時間9分・操作ステップ数4・操作ステップ数の合計 `operationStepCountSum` 4・操作エラー数0。ステップ数は 1 作業あたりの平均、合計は期間内の合計で、1 件の入力なら同じ値）、メンテナンス性 `MAINTAINABILITY_BASE`（故障回数2・復旧時間0分）、コスト効率 `COST_BASE`（収穫数120・収穫稼働時間1・稼働時間2・故障0・復旧0分・損傷0・誤収穫0・ロボットコスト25円/時間・人件費25円/時間・メンテナンス費0・電気代0）、安全性 `SAFETY_BASE`（緊急停止0・ヒヤリハット0・稼働時間100）、耐久性 `DURABILITY_BASE`（稼働時間1000・故障1・復旧60分）、満足度 `SATISFACTION_BASE`（9観点のスコアがすべて4）。
- 判断基準の既定値（`default-criteria.ts`）: 収穫精度は可販果率・認識精度とも注意が90%未満・異常が80%未満。収穫速度は走行停止率が5%以上で注意・10%以上で異常、平均処理時間が60秒以上で注意・120秒以上で異常。環境適応性は温度（異常下限0・正常10〜25・異常上限35）、湿度（30・40〜80・90）、照度（10000・20000〜40000・50000）、CO2（200・800〜1000・3000）。操作性は操作ステップ数5・10、操作時間10分・30分、操作エラー率10%・30%（以上で注意・異常）。メンテナンス性は MTTR が4時間以上で注意・8時間以上で異常。コスト効率は可販果率・平均処理時間・稼働率（経済生産性は判断基準に含まない）。安全性は緊急停止頻度1・5、ヒヤリハット頻度5・20（回/100稼働時間。以上で注意・異常）。データ活用度合いは連携率90%未満で注意・70%未満で異常。耐久性は MTBF 500時間未満で注意・100時間未満で異常、稼働率95%・90%。満足度は総合満足度4.0未満で注意・3.0未満で異常。
- 「一部の指標が判定できないときの判定」は、収穫速度（収穫数 0 で平均処理時間が算出できない）・コスト効率・環境適応性に、個別の入力を与え、ステータス・理由の種類・診断メッセージ（「判定できなかった指標」）・保存済みの結果の再判定（`rejudgeStatus`）との一致を確認する（evaluation.md 4 章の部分判定）。
- 「メトリクスの算出」「診断メッセージと推奨アクション」は、個別に入力を作り、`result.metrics`・`result.statusDetail`・`result.diagnosticMessage`・`result.recommendedAction` を確認する。

### 関連する UC

UC-02, UC-04, UC-10, UC-19, UC-21（根拠: UC-02 は診断結果と根拠のメトリクスの確認で、判定・メトリクスの算出・診断メッセージの内容を検証する。UC-04 は推奨アクションの確認で、本ファイルの「診断メッセージと推奨アクション」が対応する。UC-10 は異常・注意の検知で、判定を検証する。UC-19 は判断基準の編集で、変更した判断基準による判定・閾値変更による判定の変化を検証する。UC-21 は満足度の確認で、総合満足度の算出と判定を検証する）。

### テスト詳細

#### 観点ごとの評価（viewpoint/ の判断基準）

各行は、入力値で `evaluate` を呼び、`result.status` が「期待するステータス」と一致することを確認する（既定の判断基準）。括弧内の数値は、入力から算出される指標の値（コードの算出式による）。表の「値（ケース）」は、基準に対する変更点を示す。

#### 観点ごとの評価（定義の一覧）

| ID                         | テスト名                                                                    | 検証内容（前提・操作・期待結果）                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| U-viewpoint-evaluation-069 | 10観点すべてに評価の定義がある                                              | `VIEWPOINT_DEFINITIONS` の各定義の `id` を並べた配列が、`VIEWPOINT_IDS`（表示順）と、順序も含めて等しい                           |

#### メトリクスの算出

| ID                         | テスト名                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-viewpoint-evaluation-071 | 収穫精度のメトリクスを、viewpoint/ の算出式どおりに算出する        | 収穫精度に、収穫数100・損傷4・誤収穫6・取り残し25を与える。`result.metrics` が、可販果率90・取り残し率20（25÷125）・認識精度80・損傷率4（%）を含む（`toMatchObject`）                                    |
| U-viewpoint-evaluation-072 | ステータスコードを判定に使わない観点は、ステータスを結果に含めない | 収穫精度に、ステータス NORMAL_STATUS を渡して、(a) 入力 `ACCURACY_BASE`、(b) 入力が空（不明になる）の2回評価する。どちらも `statusDetail` が null                                                        |
| U-viewpoint-evaluation-073 | 収穫速度の平均処理時間と走行停止率を算出する。ステータスは、「現在」の結果だけに含める | 収穫稼働時間2・走行停止時間0.1・収穫数120、ステータス NORMAL_STATUS を、短期（「現在」）と長期（「期間の評価」）で評価する。どちらも、メトリクスが平均処理時間60（秒/果実）・走行停止率5（%）を含む。短期の `statusDetail` が NORMAL_STATUS に等しい。長期の `statusDetail` が null で、`indicatorStatuses` に `status` のキーがない |
| U-viewpoint-evaluation-074 | メンテナンス性・耐久性は、ステータスを結果に含めない（ADR-0029） | メンテナンス性（`MAINTAINABILITY_BASE`）・耐久性（`DURABILITY_BASE`）に、ステータス ERROR_STATUS を渡して、長期で評価する。どちらも `statusDetail` が null で、`indicatorStatuses` に `status` のキーがない |
| U-viewpoint-evaluation-075 | コスト効率のMTBF・MTTR・稼働率・運用コスト（円/時間の合計）を算出する               | `COST_BASE` に、故障2・復旧240分・稼働10時間・メンテナンス費100・電気代50を与える。メトリクスが、MTBF5時間・MTTR2時間・稼働率71.428571・運用コスト200円/時間（25+25+100+50）・1時間あたり収穫数120を含む |
| U-viewpoint-evaluation-095 | 運用コストは、4つの費用（円/時間）の合計で、稼働時間を掛けない | `COST_BASE` の稼働時間を2と20にした2つの結果の運用コストが、どちらも50 |
| U-viewpoint-evaluation-096 | 経済生産性は、（可販果率 × 収穫速度 × 稼働率）÷ 運用コスト（円/時間）で、参考として算出する | `COST_BASE` に、損傷12・メンテナンス費30・電気代20を与える（可販果率90%・収穫速度120個/時間・稼働率100%・運用コスト100円/時間）。経済生産性が1.08 |
| U-viewpoint-evaluation-097 | 経済生産性は、判定の指標に含まれず、結果の指標ごとの判定にも出ない | `COST_BASE` の経済生産性が2.4。`indicatorStatuses` に `economicProductivity` がない |
| U-viewpoint-evaluation-098 | 判断基準に経済生産性が残っていても（以前に保存した値）、無視して判定する | 既定の判断基準に、経済生産性の条件（LOWER 100/90。値 2.4 なら異常になる値）を足して評価する。最終ステータスが正常で、`indicatorStatuses` に `economicProductivity` がない |
| U-viewpoint-evaluation-076 | 満足度の総合は、9観点の平均を小数第1位に丸める                     | `SATISFACTION_BASE`（全4）のうち、安全性を5、耐久性を3にする。`metrics.overallSatisfaction` が4（平均4.0）、安全性のスコアのメトリクスが5                                                                |
| U-viewpoint-evaluation-077 | 未取得の項目から作るメトリクスは、0 ではなく null にする           | 安全性に、緊急停止1のみ（稼働時間なし）を与える。`emergencyStopPerHour` が null、`emergencyStopCount` が1                                                                                                |

#### 診断メッセージと推奨アクション

| ID                         | テスト名                                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-viewpoint-evaluation-078 | 不明のときは、データ不足の旨・未取得の項目・取得または入力を確認する推奨アクションを示す | 安全性に緊急停止1のみを与える。ステータス UNKNOWN。診断メッセージが「データ不足のため評価できません」と「ヒヤリハット件数」（未取得の項目名）を含み、推奨アクションが `UNKNOWN_ACTION` に等しい |
| U-viewpoint-evaluation-079 | 不明の理由が算出不能（分母が0）のときは、その指標名を示す                                | 安全性に `SAFETY_BASE` の稼働時間を0にして与える。診断メッセージが「算出できない指標」と「緊急停止頻度」を含む                                                                                  |
| U-viewpoint-evaluation-099 | 稼働時間が0で回数が1以上のときは、異常とし、頻度は算出できないまま、回数と理由を診断メッセージに示す | 安全性に、緊急停止2・ヒヤリハット1・稼働時間0を与える。ステータス ERROR・不明の理由なし。2つの頻度が null、回数のメトリクスは2と1。指標ごとの判定が2頻度とも ERROR。診断メッセージが「安全性: 異常」「稼働時間が 0 のため頻度は算出できません」「緊急停止 2 回」「ヒヤリハット 1 回」を含み、「算出できない指標」を含まない。推奨アクションが「対応が必要」「現場で安全を確認」を含む |
| U-viewpoint-evaluation-080 | 正常のときも、診断メッセージと推奨アクションを付ける                                     | 安全性に `SAFETY_BASE` を与える。診断メッセージが「安全性: 正常」と「緊急停止頻度 0.0回/100稼働時間（正常）」を含み、推奨アクションが「維持」を含む                                                  |
| U-viewpoint-evaluation-081 | 注意・異常のときは、観点ごとの推奨アクションを付ける                                     | 安全性で、緊急停止1（注意）と緊急停止5（異常）を評価する。注意の推奨アクションが「確認が望ましい」を含む。異常の推奨アクションが「対応が必要」と「現場で安全を確認」を含む                      |
| U-viewpoint-evaluation-082 | ステータスコードの判定は、カテゴリ名ではなく名称で示す（収穫速度の「現在」） | 収穫速度（`SPEED_BASE`）に、ステータス CAUTION_STATUS（停止中）を、短期と長期で与える。短期の診断メッセージが「ステータス 停止中（注意）」を含む。長期の診断メッセージは、「ステータス」を含まない |
| U-viewpoint-evaluation-083 | 変更した判断基準による判定には、その旨を示す                                             | 安全性の既定の判断基準に `isDefault: false`・`version: 'v2'` を設定して `evaluateHorizon` を呼ぶ（入力 `SAFETY_BASE`）。診断メッセージが `CUSTOM_CRITERIA_NOTE` を含む                          |
| U-viewpoint-evaluation-084 | 不明の判定でも、変更した判断基準による判定である旨を示す                                 | 同上の判断基準で、入力を空にして `evaluateHorizon` を呼ぶ（不明になる）。診断メッセージが `CUSTOM_CRITERIA_NOTE` を含む                                                                         |
| U-viewpoint-evaluation-085 | 判断基準に指標の条件がなければ、判断基準が未設定として不明にする                         | 安全性の判断基準の `criteria` を空配列にして `evaluateHorizon` を呼ぶ（入力 `SAFETY_BASE`）。ステータス UNKNOWN。診断メッセージが「判断基準が未設定」を含む                                     |
| U-viewpoint-evaluation-086 | 判断基準の閾値を変更すると、判定が変わる                                                 | 安全性の緊急停止頻度（UPPER）の閾値を、注意0.1・異常0.2に変更（`isDefault: false`）。入力は `SAFETY_BASE` に緊急停止1（頻度1回/100稼働時間）。ステータス ERROR（既定の判断基準では CAUTION になる値）  |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-viewpoint-evaluation-087 | 観点ごとの評価（viewpoint/ の判断基準） | 〈…〉（`CASES` の各ケースの名称） |
| U-viewpoint-evaluation-088 | 観点ごとの評価（viewpoint/ の判断基準） | 短期評価（「現在」）を持つ観点は、重点 2 観点だけ。ほかの 8 観点は、持たない（ADR-0028 の D-1） |
| U-viewpoint-evaluation-089 | 「不明」の理由の種類（ADR-0028 の D-1） | 必要な項目が未取得なら、データ不足 |
| U-viewpoint-evaluation-090 | 「不明」の理由の種類（ADR-0028 の D-1） | 観測値が 1 つも取得できていなければ、データ不足 |
| U-viewpoint-evaluation-091 | 「不明」の理由の種類（ADR-0028 の D-1） | 判断基準が未設定なら、データ不足（これまでの診断メッセージは「データ不足のため」） |
| U-viewpoint-evaluation-092 | 「不明」の理由の種類（ADR-0028 の D-1） > 分母が 0 で算出できないとき | 短期（「現在」）は、待てば解消する（累積のリセットの直後など）。診断メッセージは、データ不足とは言わない |
| U-viewpoint-evaluation-093 | 「不明」の理由の種類（ADR-0028 の D-1） > 分母が 0 で算出できないとき | 長期、または視点を指定しないときは、データ不足（これまでの診断メッセージのまま） |
| U-viewpoint-evaluation-094 | 「不明」の理由の種類（ADR-0028 の D-1） | 「不明」以外の結果は、理由を持たない（null） |
| U-viewpoint-evaluation-100 | 一部の指標が判定できないときの判定（全観点の部分判定） | 判定できた指標が異常なら、判定できない指標があっても異常とし、判定できなかった指標を診断メッセージに添える |
| U-viewpoint-evaluation-101 | 一部の指標が判定できないときの判定（全観点の部分判定） | 判定できた指標が注意なら、注意とする |
| U-viewpoint-evaluation-102 | 一部の指標が判定できないときの判定（全観点の部分判定） | 判定できた指標がすべて正常で、判定できない指標が残るときは、不明のまま（理由の種類は、短期は待てば解消・長期はデータ不足） |
| U-viewpoint-evaluation-103 | 一部の指標が判定できないときの判定（全観点の部分判定） | 判定できた指標が 1 つもないときは、不明 |
| U-viewpoint-evaluation-104 | 一部の指標が判定できないときの判定（全観点の部分判定） | ステータスコードが異常なら、累積がすべて 0 で指標が算出できなくても、異常とする（「現在」だけ） |
| U-viewpoint-evaluation-105 | 一部の指標が判定できないときの判定（全観点の部分判定） | ステータスコードが正常で、指標がすべて算出できないときは、不明 |
| U-viewpoint-evaluation-106 | 一部の指標が判定できないときの判定（全観点の部分判定） | 判断基準が未設定の指標があるときは、ほかの指標が異常でも、不明のまま |
| U-viewpoint-evaluation-107 | 一部の指標が判定できないときの判定（全観点の部分判定） | コスト効率: 稼働率が算出できなくても、可販果率が異常なら、異常とする |
| U-viewpoint-evaluation-108 | 一部の指標が判定できないときの判定（全観点の部分判定） | コスト効率: 稼働率が算出できず、ほかの指標が正常なら、不明 |
| U-viewpoint-evaluation-109 | 一部の指標が判定できないときの判定（全観点の部分判定） | 環境適応性は、取得できた指標だけで判定する（すべて正常なら正常。診断メッセージに、判定できなかった指標は添えない） |
| U-viewpoint-evaluation-110 | 一部の指標が判定できないときの判定（全観点の部分判定） | 判定できない指標があっても、異常の判定を、保存済みの結果の再判定（rejudgeStatus）と同じにする |
| U-viewpoint-evaluation-111 | 一部の指標が判定できないときの判定（全観点の部分判定） | 耐久性: 稼働時間が 0 でも、故障が 1 回以上なら、MTBF は 0 時間で異常（記録された故障を見逃さない） |
| U-viewpoint-evaluation-112 | 一部の指標が判定できないときの判定（全観点の部分判定） | 耐久性: 稼働時間が 0 で故障も 0 回のとき、MTBF は 0 ではなく算出できない（null）。稼働時間が 0 でなければ、故障回数 0 の MTBF は稼働時間 |

## `tests/unit/backend/domain/worst-series.test.ts`

ハウスの推移（設備ごとの集計。D-19）。区間ごと・期間の値ごとに、判定後のステータスで最悪の設備を選ぶ規則は、ハウスの結果（worst-result.test.ts）と同じ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-worst-series-001 | 最悪の位置の選び方（pickWorstIndex） | 「不明」を除いて、最も悪い位置。同じ悪さは先頭 |
| U-worst-series-002 | 最悪の位置の選び方（pickWorstIndex） | すべて「不明」なら、先頭 |
| U-worst-series-003 | 配下の設備の推移から、ハウスの推移を求める（aggregateWorstSeries） | 区間ごとに、最悪の設備の値を採る。期間の値も、期間のステータスで最悪の設備の値 |
| U-worst-series-004 | 配下の設備の推移から、ハウスの推移を求める（aggregateWorstSeries） | 「不明」の設備は、ほかの設備が判定できる区間では選ばない。すべて「不明」の区間は、先頭の設備の値 |
| U-worst-series-005 | 配下の設備の推移から、ハウスの推移を求める（aggregateWorstSeries） | 設備が 1 つだけなら、その設備の系列と同じで、設備ごとの系列は空 |
| U-worst-series-006 | 配下の設備の推移から、ハウスの推移を求める（aggregateWorstSeries） | 設備がなければ、空 |
| U-worst-series-007 | 推移の区間ごとのステータス（computeMetricSeries の criteria） | 判断基準を渡すと、評価と同じ判定で、区間ごと（データのない区間は不明）と期間のステータスを返す |
| U-worst-series-008 | 推移の区間ごとのステータス（computeMetricSeries の criteria） | 判断基準を渡さなければ、すべて「不明」 |

## `tests/unit/backend/domain/worst-result.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-worst-result-001 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 最も悪い設備の結果を採り、どの設備かを診断メッセージの先頭に示す。メトリクス・推奨アクションも、その設備のもの |
| U-worst-result-002 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 異常 > 注意 > 正常の順に、悪い方を採る |
| U-worst-result-003 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 「不明」は除いて、最も悪い判定を採る（不明の設備があっても、判定できた設備の悪化を見逃さない） |
| U-worst-result-004 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | すべて「不明」なら「不明」。設備名は付けない（悪い設備がない） |
| U-worst-result-005 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 同じ悪さの設備が複数あるときは、登録順で先頭の設備を採る |
| U-worst-result-006 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 設備が 1 つだけ（1:1:1）なら、その設備の結果と同じ。診断メッセージに設備名を付けない |
| U-worst-result-007 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 観点・視点・期間ごとに、別々に最悪を採る（短期はロボット 2、長期の 7 日はロボット 1 が最悪） |
| U-worst-result-008 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 観点ごとに、その観点の結果を持つ設備だけから採る（センサーは環境適応性だけ） |
| U-worst-result-009 | ハウスの結果: 配下の設備の最も悪い結果（D-19） | 配下の設備に結果がなければ、結果を返さない |
| U-worst-result-010 | ハウスの「不明」の理由の集約（ADR-0028 の D-1） | 配下がすべて「不明」で、データ不足が 1 つでもあれば、データ不足（その設備の結果を採る） |
| U-worst-result-011 | ハウスの「不明」の理由の集約（ADR-0028 の D-1） | 配下がすべて「不明」で、データ不足がなければ、待てば解消する理由 |
| U-worst-result-012 | ハウスの「不明」の理由の集約（ADR-0028 の D-1） | 理由を持たない古い保存済みの「不明」は、データ不足として扱う（古いメッセージは「データ不足のため」） |
| U-worst-result-013 | ハウスの「不明」の理由の集約（ADR-0028 の D-1） | 待てば解消する理由の設備は、「不明」として、最も悪い結果の選択から除く（判定できた設備を採る） |
| U-worst-result-014 | ハウスの「不明」の結果: 古い値の表示 | すべて「不明」のとき、選んだ設備の結果の値（表示用）と取得時刻を、そのまま持つ。判定の印は付けない |
| U-worst-result-015 | ハウスの「不明」の結果: 古い値の表示 | データ不足の設備が複数あるとき、表示用の値（取得時刻）がある設備のうち、最も新しいものを採る。値がある設備がなければ、先頭 |
| U-worst-result-016 | ハウスの「不明」の結果: 古い値の表示 | 待てば解消する理由の設備は、表示用の値があっても、データ不足の設備より後（データ不足を先に採る） |
| U-worst-result-017 | ハウスの「不明」の結果: 古い値の表示 | 判定できた設備があれば、表示用の値を持つ「不明」の設備ではなく、判定できた設備を採る |
| U-worst-result-018 | ハウスの結果: 古いデータ（`basisStale`）は、採った設備の値を引き継ぐ | 最も悪い設備が古いデータで判定されていれば、ハウスの結果も古いデータ（新しい設備の正常に、隠さない） |
| U-worst-result-019 | ハウスの結果: 古いデータ（`basisStale`）は、採った設備の値を引き継ぐ | 最も悪い設備が新しいデータなら、古い設備があっても、ハウスの結果は古くない |
| U-worst-result-020 | ハウスの結果: 古いデータ（`basisStale`）は、採った設備の値を引き継ぐ | 項目を持たない結果（以前に保存した結果・「期間の評価」）は、項目を持たないまま（古くないものとして扱う） |
| U-worst-result-021 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | 悪い設備を選び、候補が複数のとき、その設備名を持たせる。診断メッセージの先頭の（設備名）も、そのまま残す |
| U-worst-result-022 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | 正常が最も悪い（異常・注意がない）ときも、悪い設備を選んでいるので、設備名を持たせる |
| U-worst-result-023 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | 同じ悪さの設備が複数あるときは、登録順で先頭の設備の名前 |
| U-worst-result-024 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | すべて「不明」のときは、悪い設備がないので null（診断メッセージにも設備名を付けない） |
| U-worst-result-025 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | その観点の候補が 1 つだけ（設備が 1 つ、または、その観点の結果を持つ設備が 1 つ）のときは、null |
| U-worst-result-026 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | 配下の設備の結果が持っていた設備名（以前の値）を、そのまま引き継がない |
| U-worst-result-027 | ハウスの結果: 悪い設備の名前（`worstEquipmentName`） | 観点・視点・期間ごとに、別々の設備名を持たせる |
