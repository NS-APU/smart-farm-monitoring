# UC-11 農業情報基盤へデータを連携する（E2E テスト）

目的: UC-11「農業情報基盤へデータを連携する」の E2E テストの、対応するテストファイル・前提・検証内容を示す。テスト名・グループは、テストのコード（`tests/e2e/`）と一致させる。

## 関連する要求

- RQ-006, RQ-007, RQ-020 / FR-8.1〜FR-8.4 / NFR-2.1、NFR-2.2
- 関連する単体・結合テスト: `tests/unit/backend/infrastructure/adapters.test.ts`、`tests/integration/evaluation-notification.test.ts`、`tests/integration/repository-contract.test.ts`

## 対応するテストファイル

- `tests/e2e/UC-11-federate-data.ts`

## テストの概要

- UI を持たないユースケースのため、連携キューに積まれたデータを、連携ジョブ JB-03（`POST /api/v1/dev/jobs/JB-03/run`）で送信し、結果を、SC-11 の連携の状況（取り込みの画面 `/settings/ingestion` の連携の欄）と、開発用 API（連携キューの件数 `GET /federation/logs` の `queue`、連携の結果の一覧 `GET /federation/logs?limit=100`、モックが受け取った内容 `GET /dev/mocks/federation/received`）で確認する。農業情報基盤の停止（DOWN）・拒否（REJECT）・遅延（SLOW）・復旧（UP）は、`PUT /dev/mocks/federation` で再現する。
- 基本フロー（連携対象を送り、結果を記録する）は E11-001〜E11-003。連携対象の内容（生データ・派生データ、人手入力の修正・削除、1 回の送信の上限 100 件）は E11-004〜E11-006。代替フロー「農業情報基盤が停止している場合は、連携を保留し、他の UC は継続する」は E11-007〜E11-009。拒否（失敗）と再送の間隔、応答の遅延は E11-010〜E11-012。UC をまたぐシナリオは E11-013。
- 共通の前提: 各テストの最初に `prepareApp(request)`（`POST /dev/reset` でデモの設備 HOUSE-01・ROBOT-01・SENSOR-01 を投入し、サーバーの時計を 2026-10-09T03:00:00Z（日本時間 12:00）に固定する。ファイルサーバーには触れない）。ファイルサーバーは、テストのプロセスの中で動く HTTP のテスト用ファイルサーバー（`tests/e2e/support/http-files.ts`）で、`placeFile` が、最初に使うときに、空にして、設備ごとの接続を保存する。
- 補助の `produceData`: 連携対象のデータを用意する。ファイルサーバーに、ロボットの取り込み元 `robot` の `robot.json`（0.5 時間前、harvestCount 10 の JSON のスナップショット 1 つ）、環境センサーの取り込み元 `environment-sensor` の `sensor.json`（0.5 時間前、温度 40℃・湿度 60・照度 30000・CO2 900 の JSON のスナップショット 1 つ）を、`placeFile` で置き（`placeFile` は、その種別の最初の設備のファイルのパスを `/<取り込み元>/<ファイル名>` にし、ファイルサーバーへの接続を保存する）、`POST /ingestion/robot/run`・`POST /ingestion/environment-sensor/run` で取り込み、手動入力（`POST /manual-entries`、設備 ROBOT-01、カテゴリ FAILURE、1 時間前、failureCount 1・recoveryMinutes 30）を登録する。評価結果（派生データ）も、連携キューに積まれる。
- 補助の `openStatus`: ブラウザの時計を固定し、`/settings/ingestion` を開き、連携の欄（`federation-section`）が表示されるのを待つ。連携先の設定は、補助 `openFederationSettings`（「連携先の設定」ボタンを押し、ダイアログの設定が読み込まれるのを待つ）で開く。連携キューの件数は、`queue-{PENDING|SENT|FAILED|HELD|EXPIRED}` の `strong` で確認する。連携の結果の行は `federation-log-row`。

## テスト詳細

### 基本フロー: 連携対象のデータ（生データ・派生データ）を農業情報基盤へ送り、結果を記録する

**E11-001 ロボットデータ・環境センサーデータ・人手入力の生データと、評価結果の派生データを、連携キューに積み、連携ジョブ（JB-03）で送信すると、農業情報基盤が受け取り、送信済みを記録する**

- 検証内容: 連携キューに積まれた生データ・派生データが、JB-03 で送信され、モックが受け取り、送信済みが記録される。
- 前提: `prepareApp`、`produceData`。連携キューの PENDING（API）が 4 件以上。
- 操作: JB-03 を実行する。`/settings/ingestion` を開く。
- 期待結果: モックが受け取った項目の数が、実行前の PENDING の数と一致。そのうち、targetType が `OBSERVATION` のものが 3 件（取り込みごとに 2 件・人手入力 1 件）、`EVALUATION` のものが 1 件以上。画面の連携の結果の行が 1 件で、結果の欄が「送信済み」、3 列目（件数）が PENDING の数。キューの SENT が PENDING の数、PENDING が「0」。
- 観点: 通常ケース（基本フロー）
- データ: produceData の内容。レイアウトの検査あり（shot）: `uc11-sent`

**E11-002 送信済みの項目は、もう一度送らない（連携ジョブを繰り返しても、二重に送らない）**

- 検証内容: JB-03 を繰り返しても、送信済みの項目は再送されない。
- 前提: `prepareApp`、`produceData`。JB-03 を 1 回実行し、受け取った件数を記録。
- 操作: JB-03 をさらに 2 回実行する。
- 期待結果: モックが受け取った件数が、1 回目の後の件数のまま。
- 観点: 重複送信なし
- データ: produceData の内容

**E11-003 連携のジョブは、定期の実行（スケジューラ。5分ごと）でも、送信する**

- 検証内容: スケジューラの tick で、連携が送信される。
- 前提: `prepareApp`、`produceData`。
- 操作: `POST /dev/scheduler/tick` を呼ぶ。時計を 4 分進めて、tick を呼ぶ。さらに 1 分進めて（合計 5 分）、tick を呼ぶ。
- 期待結果: 1 回目の tick の応答の `executed` に `JB-03` を含み、モックが受け取った件数が 1 件以上。4 分後の tick の `executed` は `JB-03` を含まない。5 分後の tick の `executed` は `JB-03` を含む。
- 観点: 通常ケース（定期の経路）と、境界値（5 分の前後（4 分・5 分））
- データ: produceData の内容

### 連携対象の内容: 生データ（ロボット・環境センサー・人手入力）と、派生データ（メトリクス・診断結果・推奨アクション）

**E11-004 生データは、取り込み元・人手入力ごとに、設備・項目・値を含めて送る。派生データは、観点・ステータス・メトリクス・診断メッセージ・推奨アクションを含めて送る**

- 検証内容: 送信された内容（ペイロード）の項目。
- 前提: `prepareApp`、`produceData`。
- 操作: JB-03 を実行し、モックが受け取った内容を調べる。
- 期待結果: 対象の参照（`targetRef`）が `robot#` で始まる項目が 1 件で、targetType `OBSERVATION`、payload の `sourceId` が `robot`、`observations` に、設備 `ROBOT-01`・項目 `harvestCount`・値 10 を含む。`environment-sensor#` で始まる項目が 1 件で、`sourceId` が `environment-sensor`、`observations` に、項目 `temperatureCelsius`・値 40 を含む。`manual-entry#` で始まる項目が 1 件で、`observations` に、`failureCount`（値 1、`isDeleted: false`）と `recoveryMinutes`（値 30、`isDeleted: false`）を含む。targetType が `EVALUATION` で `targetRef` が `#environmentalAdaptability` で終わる項目に、payload が、`viewpointId: environmentalAdaptability`、`status: ERROR`、`metrics`（`temperatureCelsius` を含む）、`diagnosticMessage`（1 文字以上）、`recommendedAction`（値あり）、`evaluatedAt`（文字列）を含むものがある。
- 観点: 通常ケース
- データ: produceData の内容（温度 40℃ → 異常）

**E11-005 人手入力の修正・削除も、生データとして連携する（修正前の値は削除済みとして、修正後の値とあわせて送る）**

- 検証内容: 人手入力の修正と削除が、生データとして連携される。
- 前提: `prepareApp`。手動入力（カテゴリ SAFETY、3 時間前、emergencyStopCount 1）を登録し、JB-03 を実行。その時点の受け取り件数を記録。
- 操作: `PUT /manual-entries/{ID}`（設備 ROBOT-01、SAFETY、3 時間前、emergencyStopCount 2）で修正（応答 200）。`DELETE /manual-entries/{ID}`（応答 200）。JB-03 を実行する。
- 期待結果: 記録後に受け取った項目のうち、`targetRef` が `manual-entry#{ID}` のものが 2 件。1 件目の payload の `observations` に、`emergencyStopCount`（値 1、`isDeleted: true`）と（値 2、`isDeleted: false`）を含む。2 件目の payload の `observations` が、`emergencyStopCount`（値 2、`isDeleted: true`）の 1 件のみ。
- 観点: 修正・削除
- データ: emergencyStopCount 1 → 2 → 削除

**E11-006 連携の対象が、1回の送信の上限（100件）を超えても、次の連携ジョブで続きを、積んだ順に送る（失われない）**

- 検証内容: 1 回の送信の上限 100 件を超える場合の分割送信と順序。
- 前提: `prepareApp`。手動入力（カテゴリ SAFETY、emergencyStopCount 0、計測日時は現在から 1 分ずつ遡る）を 105 件登録し、登録順に ID を記録する。連携キューの PENDING の合計が 100 を超える。
- 操作: JB-03 を実行（1 回目）。JB-03 を実行（2 回目）。
- 期待結果: 1 回目の後、モックが受け取った件数が 100、PENDING が合計 − 100。2 回目の後、受け取った件数が合計に一致、PENDING が 0。`manual-entry#` の項目の参照の並びが、登録順の ID の並び（`manual-entry#{ID}`）と一致する。
- 観点: 境界値（送信の上限 100 件を超える。105 件の入力と、それに伴う評価結果）
- データ: 手動入力 105 件

### 代替フロー: 農業情報基盤が停止している場合は、連携を保留し、他のユースケースは影響を受けずに継続する

**E11-007 停止中は、連携を「保留」にして記録する（連携キューの保留の件数が増える）。取り込み・ダッシュボード・手動入力・通知は、通常どおり動く**

- 検証内容: 停止中の連携が保留として記録され、他の画面・機能が通常どおり動く。
- 前提: `prepareApp`。農業情報基盤のモックを DOWN にし、`produceData`（取り込み・手動入力。API が成功すること）。
- 操作: JB-03 を実行し、`/settings/ingestion` を開く。続けて `/`、`/notifications`、`/data-entry/list`、`/observations` を開く。
- 期待結果: モックが受け取った件数が 0。連携の結果の最新の行の結果が「保留」で、「農業情報基盤が利用できないため、連携を保留しました」を含む。キューの HELD が「0」ではなく、SENT が「0」。ダッシュボードの環境適応性が「異常」を含む。通知の最初の行が表示される。入力の一覧（`entry-row`）が 1 件。計測データの最初の行が表示される。
- 観点: 農業情報基盤の停止（保留）
- データ: produceData の内容、federation DOWN。レイアウトの検査あり（shot）: `uc11-held`

**E11-008 農業情報基盤が復旧すると、保留していた項目をすべて送る（失われない。停止中に増えたデータも含む）**

- 検証内容: 復旧後に、保留の項目と、停止中に増えた項目がすべて送られる。
- 前提: `prepareApp`。federation を DOWN にし、`produceData`、JB-03 を実行。HELD（API）が 1 件以上。停止中に、手動入力（SAFETY、2 時間前、emergencyStopCount 0）を 1 件追加する。
- 操作: federation を UP に戻し、時計を 6 分進め、JB-03 を実行する。
- 期待結果: HELD が 0、PENDING が 0、SENT が復旧前の HELD の数より大きい。モックが受け取った件数が SENT と一致。（「積んだ順」の確認はこのテストにはない）
- 観点: 復旧（停止中に増えたデータを含む）
- データ: produceData の内容、追加の手動入力 1 件、経過 6 分

**E11-009 停止が長く続いても（数日）、連携を保留したまま、本システムは単独で稼働し続ける。復旧後に、まとめて送る**

- 検証内容: 数日の停止中も、本システムの取り込みが動き、復旧後に送られる。
- 前提: `prepareApp`。federation を DOWN にし、`produceData`。
- 操作: 「時計を 24 時間進めて JB-03 を実行」を 3 回繰り返す。`POST /ingestion/robot/run`（成功が前提）。モックの受け取り件数を確認。federation を UP に戻し、時計を 24 時間進め、JB-03 を実行する。
- 期待結果: 停止中のモックの受け取りが 0 件。復旧後、キューの HELD が 0、モックの受け取りが 1 件以上。
- 観点: 長い停止（3 日間）
- データ: produceData の内容、経過 3 日 + 1 日

### 農業情報基盤が受け付けない場合（拒否）と、再送の間隔

**E11-010 拒否された場合は、「失敗」を記録し、連携キューの失敗の件数が増える。受け付けるようになれば、再送で送られる**

- 検証内容: 拒否（REJECT）時の失敗の記録と、再送。
- 前提: `prepareApp`。federation を REJECT にし、`produceData`。
- 操作: JB-03 を実行し、`/settings/ingestion` を開く。federation を UP に戻し、時計を 6 分進めて JB-03 を実行する。
- 期待結果: 連携の結果の最新の行の結果が「失敗」で、「農業情報基盤への連携に失敗しました」を含む。キューの FAILED が 1 件以上。再送後は FAILED が 0、モックの受け取りが、失敗していた件数以上。
- 観点: 拒否（失敗）と復旧
- データ: produceData の内容、経過 6 分

**E11-011 再送の間隔は、5分から倍々（5分・10分・20分）。次の試行の時刻の前は、再送しない（間隔の境界）**

- 検証内容: 再送の間隔の境界での、再送の有無（連携の結果の記録の件数の増減）。
- 前提: `prepareApp`。federation を DOWN にし、`produceData`。
- 操作: JB-03 を実行 → 記録件数 1。時計を 4 分進めて JB-03 → 記録件数 1。1 分進めて（合計 5 分）JB-03 → 2。9 分進めて（合計 14 分）JB-03 → 2。1 分進めて（合計 15 分）JB-03 → 3。19 分進めて（合計 34 分）JB-03 → 3。1 分進めて（合計 35 分）JB-03 → 4。
- 期待結果: 連携の結果の記録の件数（`GET /federation/logs?limit=100` の `items` の数）が、順に 1、1、2、2、3、3、4。
- 観点: 境界値（5 分の前後（4 分・5 分）、10 分の前後（14 分・15 分）、20 分の前後（34 分・35 分））
- データ: federation DOWN、produceData の内容

**E11-012 農業情報基盤の応答が遅くても（遅延）、連携は成功する（待たずに、時計だけが進む）**

- 検証内容: 応答が遅い（SLOW）場合も、送信される。
- 前提: `prepareApp`。`PUT /dev/mocks/federation` で、mode SLOW・delayMs 30000 にする。`produceData`。
- 操作: JB-03 を実行する。
- 期待結果: モックが受け取った件数が 1 件以上。
- 観点: 遅延（30 秒）
- データ: delayMs 30000

### シナリオ: 取り込み → 評価・通知 → 連携 → 連携の結果の確認（UC-09 → UC-10 → UC-11 → UC-16）

**E11-013 異常なセンサーデータを取り込んで通知が作られ、農業情報基盤の停止中は保留し、復旧後に、評価結果を含めて送られ、連携の状況に反映される**

- 検証内容: UC-09 → UC-10 → UC-11 → UC-16 の一連（1 人の利用者、E2E のユーザー）。
- 前提: `prepareApp`。federation を DOWN にし、`environment-sensor` に `sensor.json`（0.5 時間前、温度 40℃・湿度 60・照度 30000・CO2 900 の JSON のスナップショット 1 つ）を `placeFile` で置く。ブラウザの時計を固定。
- 操作（利用者の切替はなく、E2E のユーザーのみ）: (1) `/settings/ingestion` で、環境センサーデータのタブで「すべての設備を即時取得」を押す（UC-09）。(2) `/notifications` を開く（UC-10）。(3) JB-03 を実行し（UC-11。停止中）、`/settings/ingestion` を開いて「最新の状況を読み込む」を押す（UC-16）。(4) federation を UP に戻し、時計を 6 分進めて JB-03 を実行し、「最新の状況を読み込む」を押す。
- 期待結果: (1) 結果欄に「取得しました（成功）」。(2) 「環境適応性」の最初の通知の行が「異常」を含む。(3) 連携の結果の最新の行の結果が「保留」。(4) 最新の行の結果が「送信済み」、キューの HELD が「0」。モックが受け取った項目に、targetType `EVALUATION` と `OBSERVATION` の両方がある。
- 観点: UC をまたぐ流れ（停止 → 保留 → 復旧 → 送信）
- データ: 温度 40℃（0.5 時間前）。レイアウトの検査あり（shot）: `uc11-scenario`

## 詳細を持たないテスト

次のテストは、テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | ファイル | グループ | テスト名 |
| --- | --- | --- | --- |
| E11-014 | `UC-11-federate-data.ts` | 代替フロー: 農業情報基盤が停止している場合は、連携を保留し、他のユースケースは影響を受けずに継続する | 停止が、破棄の期限（30 日）を過ぎて続くと、送れていない項目を破棄し、連携のログに「期限切れ」で記録して、通知する。復旧しても、破棄した項目は送らない |
| E11-015 | `UC-11-federate-data.ts` | 連携先の設定（SC-11。ADR-0024。接続先の URL は、入力欄に表示する） | モックの環境では、設定が使われない旨を示す。設定は、ページに置かず、「連携先の設定」ボタンのダイアログで行う。項目は 1 行に 1 項目で、縦に並ぶ。接続先・テナント名・コンテキストのURL を保存でき（保存すると、ダイアログを閉じ、結果をページに示す）、開き直すと、保存した接続先の URL が、伏字にならず、入力欄に表示される。ページ（ダイアログの外）には、URL を出さない |
| E11-016 | `UC-11-federate-data.ts` | 連携先の設定（SC-11。ADR-0024。接続先の URL は、入力欄に表示する） | 接続の確認: モックの環境では、確認できない旨を示す。不正な入力は、項目のエラーで保存しない |
| E11-017 | `UC-11-federate-data.ts` | 連携先の設定（SC-11。ADR-0024。接続先の URL は、入力欄に表示する） | 接続先が未設定のまま、連携を有効にして保存すると、エラーになる |
| E11-018 | `UC-11-federate-data.ts` | 連携先の設定（SC-11。ADR-0024。接続先の URL は、入力欄に表示する） | スマートフォン幅（375px）でも、設定の欄が、横にはみ出さない |
