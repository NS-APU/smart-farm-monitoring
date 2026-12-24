# 単体・結合テストの仕様: バックエンド: インフラ層

目的: バックエンド: インフラ層の単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `tests/unit/backend/infrastructure/adapters.test.ts`

### 対象のコード

- `src/backend/infrastructure/local/clocks.ts`（`createSystemClock`・`createControllableClock`。システム時計と、固定・設定・進行ができる時計）
- `src/backend/infrastructure/local/ids.ts`（`createSequentialIdGenerator`・`createUuidGenerator`。識別子の生成）、`env-secret.ts`（`createEnvSecretPort`。環境変数 `SECRET_<参照名>` から秘密情報を読む）、`faults.ts`（`createFaultController`。停止・遅延・拒否の再現の設定）
- `src/backend/infrastructure/local/password-hasher.ts`（`hashPassword`・`verifyPassword`。ソルトつきハッシュ）、`initial-user.ts`（`ensureInitialUser`。最初のユーザーの作成）、`local-auth.ts`（`createLocalAuth`。ローカルの認証（AuthPort）。ログイン・トークン・リフレッシュ・ログアウト・失敗回数の制限。制限は `in-memory-login-throttle.ts` を使う）
- `src/backend/infrastructure/local/mock-federation.ts`（`createMockFederation`。農業情報基盤のモック）、`dummy-web-push.ts`（`createDummyWebPush`。Web Push のダミー）
- `src/backend/infrastructure/local/local-repositories.ts`（`createLocalRepositories`。メモリ上のリポジトリ。認証・最初のユーザーのテストの準備に使う）
- `src/backend/infrastructure/format-profiles/declarative-profile.ts`（`createDefaultFormatProfileRegistry`・`createDeclarativeProfile`・`createFormatProfileRegistry`。ロボット JSON・環境センサー JSON の読み取り）
- `src/backend/infrastructure/logging/json-logger.ts`（`createJsonLogger`・`maskSensitiveFields`・`STDOUT_SINK`。構造化ログ）
- `src/backend/infrastructure/local/synthetic-data.ts`（`createRandom`・`generateAutoObservations`・`generateManualObservations`・`buildDemoEquipment`。合成データの生成）

### 概要

- ローカル実行用のアダプタ（ポートの実装）の振る舞いを、ポートの契約に沿って検証する単体テスト。Repository 以外のアダプタの契約は、本ファイルで検証する（Repository は `repository-contract.test.ts`）。
- 共通の準備: 固定の現在時刻 `NOW`（2026-10-09T03:00:00Z）で `createControllableClock(NOW)` を作り、時刻を進める操作はこの時計で行う（実時間は待たない）。メモリ上のリポジトリは `createLocalRepositories`。FormatProfile のテストは、`tests/fixtures/file-server/` の合成データ（`robot/robot-sample-001.json`・`robot-sample-002-partial.json`・`robot-sample-003-broken.json`・`robot-sample-004-no-timestamp.json`、`environment-sensor/sensor-sample-001.json`・`sensor-sample-002-invalid.json`・`sensor-sample-003-bad-structure.json`）を読む。ロボット ID・センサー ID は `tests/support/builders.ts` の `ROBOT_ID`・`SENSOR_ID`。
- パスワード・秘密情報には、明らかにダミーの値（`Dummy-Passw0rd-a`・`dummy-secret` など）を使う。
- 実時間に依存するテストは、システム時計（U-adapters-001。5ms 待つ）と、固定を解除した時計（U-adapters-005。20ms 待つ。U-adapters-006 は待たず、実時間との差を 2000ms 未満の許容で検証する）のみ。

### 関連する UC

UC-08, UC-09, UC-11, UC-13, UC-14, UC-15, UC-22, UC-23, UC-24（本ファイルは、UC-08・09 の FormatProfile、UC-11 の農業情報基盤のモック、UC-13 のローカルの認証を担う。Web Push のダミーの配信・購読の無効は UC-23 の通知の配信に関わる。最初のユーザーの作成は UC-13・UC-14 の事前条件。時計・識別子・秘密情報・停止の再現・構造化ログ・合成データは、UC に直接対応しない基盤: 開発・テスト用の差し替え部品）。

### テスト詳細

#### 時計

| ID             | テスト名                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                  |
| -------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-001 | システム時計は、現在時刻を返し、指定した時間だけ待つ                   | `createSystemClock`。操作前に `Date.now()` を記録し、`sleep(5)`（実際に待つ）の後、`now().getTime()` が記録値以上であること（待った時間の長さは検証していない） |
| U-adapters-002 | 固定した時計は、時刻が進まず、sleep は待たずに時刻だけを進める         | `createControllableClock(NOW)`（既定で固定）に `sleep(60_000)`。`isFrozen` が true、`now` が NOW の1分後（2026-10-09T03:01:00Z）                              |
| U-adapters-003 | 固定中は、時刻の設定・進行が、固定した時刻に反映される                 | 固定中の時計に `set(2026-12-31T00:00:00Z)`、`advance(30分)`。`now` が 2026-12-31T00:30:00Z                                                                      |
| U-adapters-004 | 日時を省略して固定すると、その時点の時刻で固定する                     | 引数なしで時計を作り、`freeze` 後に `now` を2回呼ぶ。2回の値が等しい                                                                                          |
| U-adapters-005 | 固定を解除すると、設定した時刻から実時間で進む                         | `createControllableClock(NOW)` を `unfreeze` し、`sleep(20)`（実時間）。`isFrozen` が false。`now` が NOW+10ms より後、NOW+5000ms より前                    |
| U-adapters-006 | 固定していない時計に時刻を設定・進行すると、実時間との差として保持する | 固定を解除した時計に `set(2030-01-01T00:00:00Z)`、`advance(60秒)`。`now` と 2030-01-01T00:01:00Z との差が2000ms 未満                                            |
| U-adapters-007 | 固定の解除を、固定していない時計に行っても何も起きない                 | 固定を解除した時計にもう一度 `unfreeze`。例外を投げない                                                                                                         |

#### 識別子の生成・秘密情報・停止の再現

| ID             | テスト名                                                      | 検証内容（前提・操作・期待結果）                                                                                                                                                                |
| -------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-008 | 連番の識別子を作る                                            | `createSequentialIdGenerator('x')` の `next` 2回が `['x-000001', 'x-000002']`。接頭辞なしの `createSequentialIdGenerator.next` が `'id-000001'`                                           |
| U-adapters-009 | UUID の識別子は、毎回異なる                                   | `createUuidGenerator` の `next` 2回の値が異なる                                                                                                                                             |
| U-adapters-011 | 停止・遅延の設定を、一部だけ変更できる                        | `createFaultController`。初期値が `{ mode: 'UP', delayMs: 0 }`。`set({ mode: 'SLOW' })` が `{ mode: 'SLOW', delayMs: 0 }`。続けて `set({ delayMs: 500 })` が `{ mode: 'SLOW', delayMs: 500 }` |

#### パスワードのハッシュ化

| ID             | テスト名                                                                           | 検証内容（前提・操作・期待結果）                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-012 | 同じパスワードでも、毎回異なるハッシュ（ソルト）になり、元のパスワードで検証できる | `hashPassword('Dummy-Passw0rd')` を2回。2つのハッシュが異なり、平文を含まない。`verifyPassword('Dummy-Passw0rd', hash)` が true、`'Dummy-Passw0rd2'` が false |
| U-adapters-013 | 形式が不正なハッシュは、検証に失敗する                                             | `verifyPassword('x', ...)` に `'plain'`・`'scrypt$00'`・`'scrypt$00$00'`・`'bcrypt$00$00'` を渡す。すべて false                                               |

#### 最初のユーザーの作成

前提: 最初のユーザー `{ userId: 'first-user', userName: '最初のユーザー', password: 'Dummy-Passw0rd-1', role: 'worker' }`、メモリ上のリポジトリ。

| ID             | テスト名                                                   | 検証内容（前提・操作・期待結果）                                                                                                                                        |
| -------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-014 | ユーザーがいなければ作成し、パスワードはハッシュで保存する | `ensureInitialUser(users, initial, NOW)`。戻り値が true。保存されたユーザーの `passwordHash` が平文を含まず、`verifyPassword('Dummy-Passw0rd-1', passwordHash)` が true |
| U-adapters-015 | すでにユーザーがいれば、何もしない（冪等。上書きしない）   | 1回目の作成後、パスワードを `Dummy-Passw0rd-2` に変えて再度呼ぶ。戻り値が false。保存されたハッシュは `Dummy-Passw0rd-1` で検証できる（上書きされない）                 |

#### ローカルの認証（AuthPort）

前提: `setup` で、ユーザー `user-a`（ユーザーA・パスワード `Dummy-Passw0rd-a`・ロール `worker`）を作り、固定した時計（NOW）で `createLocalAuth` を作る。接続元は `client-1`。定数: アクセストークン30分、リフレッシュトークン7日、失敗の上限5回、制限の時間15分。

| ID             | テスト名                                                                                    | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-016 | 正しいユーザーIDとパスワードでログインでき、有効期限（アクセス30分・リフレッシュ7日）を返す | `login({ userId: 'user-a', password: 'Dummy-Passw0rd-a' }, 'client-1')`。`principal` が `{ userId: 'user-a', userName: 'ユーザーA', role: 'worker', mustChangePassword: false }`。アクセストークンの期限が NOW+30分、リフレッシュトークンの期限が NOW+7日。`verifyAccessToken(accessToken)` が principal と等しい |
| U-adapters-017 | ログインすると、最終ログイン日時を記録する                                                  | ログイン後、リポジトリのユーザーの `lastLoginAt` が NOW の ISO 文字列                                                                                                                                                                                                                  |
| U-adapters-018 | パスワードが違う場合は、原因を特定できない同じメッセージで失敗する                          | （`it.each` の1件目）ユーザーID `user-a`・パスワード `wrong-Passw0rd`。`login` が `code: 'UNAUTHENTICATED'`・メッセージ「ユーザーIDまたはパスワードが正しくありません。」で失敗                                                                                                          |
| U-adapters-019 | ユーザーIDが存在しない場合は、原因を特定できない同じメッセージで失敗する                    | （2件目）ユーザーID `nobody`・パスワード `Dummy-Passw0rd-a`。018 と同じコード・メッセージで失敗                                                                                                                                                                                        |
| U-adapters-020 | ユーザーIDの形式が不正場合は、原因を特定できない同じメッセージで失敗する                    | （3件目）ユーザーID `日本語`（形式が不正）・パスワード `Dummy-Passw0rd-a`。018 と同じコード・メッセージで失敗                                                                                                                                                                          |
| U-adapters-023 | ログインに成功しても、失敗の回数は、リセットされない                                        | 4回（上限-1）失敗 → 成功ログイン → 1回失敗（UNAUTHENTICATED）→ 正しいパスワードでログイン（RATE_LIMITED）                                                                                                                                                                   |
| U-adapters-024 | アクセストークンの有効期限が切れたら無効にする。不明なトークンも無効                        | ログイン後、`verifyAccessToken('unknown-token')` が null。時計をちょうど30分進めると、セッションのアクセストークンの検証が null（有効期限ちょうどで無効）                                                                                                                              |
| U-adapters-025 | ログアウトすると、トークンが無効になる                                                      | ログイン後に `logout(accessToken)` と `logout('unknown-token')`（不明なトークンでも失敗しない）。アクセストークンの検証が null。`refresh(refreshToken)` が `code: 'UNAUTHENTICATED'` で失敗                                                                                            |
| U-adapters-026 | リフレッシュトークンで、新しいセッションを得る（古いトークンは使えなくなる）                | 時計を30分＋1秒進めてから `refresh(refreshToken)`。新しいアクセストークンが有効（null でない）。古いアクセストークンの検証が null。同じリフレッシュトークンの再利用が `AppError` で失敗                                                                                                |
| U-adapters-027 | アクセストークンが期限切れと判定された後も、リフレッシュトークンで、セッションを更新できる  | 時計を30分＋1秒進め、期限切れのアクセストークンの検証が null であることを確認してから `refresh`。新しいアクセストークンが有効                                                                                                                                                          |
| U-adapters-028 | リフレッシュトークンの有効期限が切れたら、再ログインを求める                                | 時計をちょうど7日進める。`refresh(refreshToken)` が `code: 'UNAUTHENTICATED'` で失敗（期限ちょうどで無効）。`refresh('unknown-token')` も UNAUTHENTICATED                                                                                                                              |
| U-adapters-029 | ユーザーが削除されたら、トークンもリフレッシュも使えなくなる                                | ログイン後に、リポジトリからユーザー `user-a` を削除。アクセストークンの検証が null。`refresh` が UNAUTHENTICATED                                                                                                                                                                      |

#### 農業情報基盤のモック

前提: 連携の項目 `item`（`federationItemId: 'f-1'`・`targetType: 'EVALUATION'`・`status: 'PENDING'`・`attempts: 0` など）。

| ID             | テスト名                                                                         | 検証内容（前提・操作・期待結果）                                                                                         |
| -------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| U-adapters-036 | 受け取った項目を記録する。リセットで消える                                       | `send([item])`。`received` が `[item]`。`reset` 後は空配列                                                           |
| U-adapters-037 | 停止中は連携先が利用できないエラー、拒否中は受け付けないエラーになり、記録しない | `DOWN` で `send` が `FederationUnavailableError`。`REJECT` で `send` が `FederationRejectedError`。`received` が空配列 |
| U-adapters-038 | 遅延中は、指定した時間の経過後に受け取る                                         | `SLOW`・`delayMs: 3000` で `send([item])`。時計が NOW+3000ms。`received` の件数が1                                     |

#### Web Push のダミー

前提: 通知 `n-1`（種別 `STATUS_CHANGE`）、購読 `s-1`（ユーザー `u-1`・`https://push.invalid/1`・有効）。

| ID             | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                    |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-039 | 配信した内容を記録する。リセットで消える                             | `deliver(notification, subscription, { ttlSeconds: 3600 })` が `'DELIVERED'`。`delivered` が `[{ notificationId: 'n-1', subscriptionId: 's-1' }]`。`reset` 後は空配列 |
| U-adapters-040 | 停止中は配信に失敗し、拒否中は購読が無効（解除・期限切れ）として扱う | `DOWN` で `deliver`（配信の有効時間 `{ ttlSeconds: 3600 }` つき）が `NotificationDeliveryError`。`REJECT` で `deliver` が `'SUBSCRIPTION_GONE'`。`delivered` が空配列                          |

#### FormatProfile（ロボット JSON・環境センサー JSON）

前提: `createDefaultFormatProfileRegistry` から `robot-json`・`environment-sensor-json` を取得（なければテスト全体を失敗させる）。

| ID             | テスト名                                                                                               | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-044 | ロボットデータ: JSON として読み取れない ファイルは、形式違いとして扱う                                 | （`it.each` 1件目）値 `robot-sample-003-broken.json`（途中で切れた JSON）。`parse` が `FormatError` を投げる                                                                                                                                                                           |
| U-adapters-045 | ロボットデータ: トップが配列 ファイルは、形式違いとして扱う | （2件目）値 `[]`。`parse` が `FormatError` |
| U-adapters-046 | ロボットデータ: トップが数値 ファイルは、形式違いとして扱う | （3件目）値 `1`。`parse` が `FormatError` |
| U-adapters-047 | ロボットデータ: 空のオブジェクト（計測日時も項目もない） ファイルは、形式違いとして扱う | （4件目）値 `{}`。`parse` が `FormatError` |
| U-adapters-048 | ロボットデータ: 旧構造（設備の識別子 + 記録の配列。読まない） ファイルは、形式違いとして扱う | （5件目）値 `{"robotId":"R","records":[{"timestamp":"2026-10-09T01:00:00Z","harvestCount":1}]}`。`parse` が `FormatError` |
| U-adapters-052 | 環境センサー: JSON として読み取れない ファイルは、形式違いとして扱う | （`it.each` 1件目）値 `header,only\n1,2\n`。`parse` が `FormatError` |
| U-adapters-053 | 環境センサー: 空の ファイルは、形式違いとして扱う | （2件目）値 空文字。`parse` が `FormatError` |
| U-adapters-100 | 環境センサー: 構造が仕様と異なる（計測日時も項目もない） ファイルは、形式違いとして扱う | （3件目）値 `sensor-sample-003-bad-structure.json`（`id`・`data` 配列の構造）。`parse` が `FormatError` |
| U-adapters-101 | 環境センサー: 旧構造（設備の識別子 sensorId + 記録の配列。読まない） ファイルは、形式違いとして扱う | （4件目）値 `{"sensorId":"S","records":[{"timestamp":"2026-10-09T01:00:00Z","temperature":20}]}`。`parse` が `FormatError` |
| U-adapters-055 | 設定が不正な FormatProfile は作れない                                                                  | `createDeclarativeProfile({ profileId: 'x' })`（他の設定なし）が例外を投げる                                                                                                                                                                                                           |
| U-adapters-056 | 設定から FormatProfile の一覧を作り、識別子で引ける                                                    | `createFormatProfileRegistry([robot]).get('robot-json')` が `robot` と同一のオブジェクト                                                                                                                                                                                               |

#### FormatProfile: 設定した項目のうち、ファイルに見つからなかったもの（missingFields）

前提: 上の FormatProfile と同じ。

| ID | テスト名 | 検証内容（前提・操作・期待結果） |
| --- | --- | --- |
| U-adapters-096 | すべて見つかれば、missingFields は持たない | `robot/robot-sample-001.json` を読む。`missingFields` が undefined。 |
| U-adapters-097 | 一部だけ見つからなければ、その項目の識別子（itemKey）を、設定の順に返す。値は含めない | ロボットの `harvestCount` だけのファイルを読む。`record.fields` が `{harvestCount: 12}`、`missingFields` が、残り 6 項目の itemKey（設定の順）。 |
| U-adapters-098 | 値が null の項目は、見つかったものとして扱う（欠損は、取り込みの検証で扱う） | 環境センサーの `temperature` が null のファイルを読む。`missingFields` が、湿度・照度・CO2 の itemKey のみ。 |
| U-adapters-099 | 全項目が見つからなければ、従来どおり形式違い（項目名が仕様と異なる）として扱う | ロボットの項目が 1 つもないファイルを読む。FormatError を投げる。 |

#### 構造化ログ

前提: 出力先（シンク）に、書き込まれた行を配列へ集めるスタブを使う。

| ID             | テスト名                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-057 | 1行1イベントの JSON で、時刻・レベル・メッセージ・項目を出力する   | `createJsonLogger({ sink, now: () => NOW })` で `info('開始', { jobId: 'JB-01' })`。出力を JSON として読むと `{ time: NOW の ISO 文字列, level: 'info', message: '開始', jobId: 'JB-01' }` に等しい。行末が改行 |
| U-adapters-058 | 最小のレベルより低いレベルは、出力しない                           | `minimumLevel: 'warn'` で debug・info・warn・error を出力。出力されたレベルが `['warn', 'error']`                                                                                                               |
| U-adapters-059 | デバッグのレベルも出力できる                                       | `minimumLevel: 'debug'` で `debug('d')`。出力が1行                                                                                                                                                              |
| U-adapters-060 | 子ロガーは、固定の項目を引き継ぐ                                   | `child({ requestId: 'r-1' })` で `info('x', { extra: 1 })`。出力の JSON が `requestId: 'r-1'`・`extra: 1` を含む                                                                                                |
| U-adapters-061 | パスワード・トークンなど秘密情報らしい名前の項目は、値をマスクする | `maskSensitiveFields({ password, accessToken, Authorization, apiKey, userId })`。`password`・`accessToken`・`Authorization`・`apiKey` の値が `'[MASKED]'`、`userId` は `'u'` のまま                             |
| U-adapters-062 | 標準出力へ書くシンクで、1行を出力する                              | `process.stdout.write` を `vi.spyOn` でスタブにし、`STDOUT_SINK.write('line\n')`。スタブが `'line\n'` で呼ばれる（終了後にスタブを元に戻す）                                                                    |

#### 合成データの生成

| ID             | テスト名                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-adapters-063 | 同じ種からは、同じデータになる（再現性）                                 | `createRandom(1)` を2つ作り、各2回の値が等しい。`createRandom(2)` が `createRandom(1)` と異なる                                                                                                                                                        |
| U-adapters-064 | 自動取り込み相当のデータを、間隔ごとにロボット6項目・センサー4項目で作る | `generateAutoObservations`（NOW〜NOW+30分・間隔15分・種1）。件数が 3×10=30 件。すべて `source: 'AUTO_IMPORT'`・`quality: 'VALID'`。センサーの観測値が12件（3時点×4項目）                                                                                   |
| U-adapters-065 | 温度の基準を指定でき、手動入力相当のデータは入力者を持てる               | 温度の基準40で NOW のみのデータを作ると、`temperatureCelsius` の値が40以上。`generateManualObservations` に `enteredBy: 'user-1'` を渡すと、すべて `source: 'MANUAL'`・`enteredBy: 'user-1'`。`enteredBy: undefined` では、すべて `enteredBy` が undefined |
| U-adapters-066 | デモの設備は、ハウス1・ロボット1・センサー1の階層                        | `buildDemoEquipment(NOW)`。`[設備種別, facilityId]` の並びが `[['FACILITY', undefined], ['ROBOT', 'HOUSE-01'], ['SENSOR', 'HOUSE-01']]`                                                                                                                    |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-adapters-067 | 識別子の生成・秘密情報・停止の再現 | 秘密情報は、参照名に対応する環境変数 SECRET_<参照名> から読む（非同期。参照名は小文字の形式） |
| U-adapters-068 | ローカルの認証（AuthPort） | 同じ接続元からの失敗が〈…〉回に達したら、正しい認証情報でも一時的に拒否する |
| U-adapters-069 | ローカルの認証（AuthPort） | ロック時のメッセージは、待ち時間（設定の時間。既定は 15 分）と、解除できないときは管理者に連絡する旨を示す（SC-01-3） |
| U-adapters-070 | ローカルの認証（AuthPort） | ロック時のメッセージの待ち時間は、設定の時間から作る（30 分に変えたら、30 分）（SC-01-3） |
| U-adapters-071 | ローカルの認証（AuthPort） | 制限の時間（〈…〉分）が過ぎたら、再び試行できる |
| U-adapters-072 | ローカルの認証（AuthPort） | 制限の回数・時間は、設定で変えられる（失敗 2 回 / 3 分）。既定の 5 回 / 15 分には、よらない |
| U-adapters-073 | ローカルの認証（AuthPort） | 追跡する接続元の数に上限があり、超えたら、最も古い接続元の失敗の記録を捨てる（キーの偽装によるメモリの消費を防ぐ） |
| U-adapters-074 | ローカルの認証（AuthPort） | ユーザーのセッションを失効できる。keepAccessToken を指定したセッションだけを残す |
| U-adapters-075 | ローカルの認証（AuthPort） | ほかのユーザーのセッションは、失効しない |
| U-adapters-076 | ローカルの認証（AuthPort） | 同じIDで再登録されたユーザー（作成日時が異なる）には、削除前のセッションを使えない |
| U-adapters-077 | ローカルの認証（AuthPort） | 期限切れのセッションは、新しいセッションの発行のときに掃除する |
| U-adapters-078 | Web Push のダミー | テスト通知（SC-15-2）: 通知の配信とは別に記録する（配信の記録には、含めない）。リセットで消える |
| U-adapters-079 | Web Push のダミー | テスト通知も、停止中は配信に失敗し、拒否中は購読が無効として扱う（記録しない） |
| U-adapters-080 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 版と状態（ロボット・環境センサーとも確定）を持ち、解釈に使った版の表記を作る |
| U-adapters-081 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | ロボットデータ（JSON）を、項目の識別子へ対応づけて読む。設備の識別子は、読まない |
| U-adapters-082 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 値が null の項目は、欠損（null）のまま渡す。計測日時がなければ、読み取れなかった数に数える |
| U-adapters-083 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | UTF-8 の BOM つきの JSON（Windows の道具の出力）も、読める。ロボットも、環境センサーも |
| U-adapters-084 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 環境センサー（JSON）を、ファイルの項目名（temperature・humidity・illuminance・co2）から、項目の識別子へ対応づけて読む。null は欠損（null）のまま渡す |
| U-adapters-085 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 環境センサー: 数値でない値は、そのまま渡す（検証で不正にする） |
| U-adapters-086 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 環境センサー: 計測日時のない記録は、読み取れなかった数に数える |
| U-adapters-087 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 環境センサー: 内部の識別子（temperatureCelsius など）の名前の項目は、読まない（ファイルの項目名は temperature など） |
| U-adapters-088 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） | 環境センサー: ファイルにない項目は、含めない |
| U-adapters-089 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 計測日時の解釈 | 〈…〉解釈する |
| U-adapters-090 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 計測日時の解釈 | 〈…〉の日時は、読み取れなかった記録として数える |
| U-adapters-091 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 計測日時の解釈 | タイムゾーンのない日時の解釈は、実行環境のタイムゾーン（TZ）に依存しない |
| U-adapters-092 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 計測日時の解釈 | プロファイルの utcOffsetMinutes で、解釈するタイムゾーンを変えられる。環境センサー（既定は日本時間）も同じ |
| U-adapters-093 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 構造の変更の検出 | JSON: 設定した項目が 1 つも読み取れなければ（項目名が変わった）、形式違いにする |
| U-adapters-094 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 構造の変更の検出 | JSON: 一部の項目だけがあるファイルは、読める |
| U-adapters-095 | FormatProfile（確定のロボット JSON・確定の環境センサー JSON。1 つのファイルは、その時点のスナップショット 1 つ。設備は、ファイルの中の識別子ではなく、ファイルのパスで決める） > 構造の変更の検出 | 環境センサー: 設定した項目が 1 つも読み取れなければ（項目名が変わった）、形式違いにする |

## `tests/unit/backend/infrastructure/address-guard.test.ts`

### 概要

接続先（ホスト・IP アドレス）の制限の判定（ADR-0022）の単体テスト。 管理者が接続先を設定できるため、Lambda から、内部のアドレス（ループバック・プライベート・リンクローカル。 AWS のメタデータの 169.254.169.254 を含む）へ、リクエストを送れないようにする（SSRF の対策）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-address-guard-001 | 拒否する IP アドレス（IPv4） | 〈…〉（〈…〉）は、拒否する |
| U-address-guard-002 | 拒否する IP アドレス（IPv4） | 〈…〉（〈…〉）は、許可する |
| U-address-guard-003 | 拒否する IP アドレス（IPv6） | 〈…〉（〈…〉）は、拒否する |
| U-address-guard-004 | 拒否する IP アドレス（IPv6） | 〈…〉（〈…〉）は、許可する |
| U-address-guard-005 | IP アドレスとして読めない値 | 〈…〉 は、拒否する（判定できない値は、安全側に倒す） |
| U-address-guard-006 | 拒否するホスト名 | 〈…〉 は、拒否する |
| U-address-guard-007 | 拒否するホスト名 | 〈…〉 は、許可する（名前の解決後の IP アドレスで、あらためて検査する） |
| U-address-guard-008 | 接続設定のホスト（IP アドレス・[IPv6]・名前）の判定 | 〈…〉 は、拒否する |
| U-address-guard-009 | 接続設定のホスト（IP アドレス・[IPv6]・名前）の判定 | 〈…〉 は、許可する |

## `tests/unit/backend/infrastructure/aws-client-config.test.ts`

### 概要

AWS SDK のクライアント（Cognito・SSM・S3・Secrets Manager）の、タイムアウトと試行回数の共通の設定の単体テスト。 各 Lambda（API の 29 秒・ファイルサーバーの 10 秒）のタイムアウトに、最悪の待ち時間（試行回数 ×（接続 + リクエスト））が収まることと、応答しない相手に、リクエストタイムアウトで失敗すること（ローカルの TCP サーバーで確認。AWS には接続しない）を確かめる。 値は仮定で、実測していない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-aws-client-config-001 | AWS クライアントの共通の設定 | Lambda のタイムアウトの値を、infra の定義から読めている（API は 29 秒・ファイルサーバーは 10 秒） |
| U-aws-client-config-002 | AWS クライアントの共通の設定 | 接続・リクエストのタイムアウトと試行回数を、クライアントに適用する |
| U-aws-client-config-003 | AWS クライアントの共通の設定 | 引数の値（ファイルサーバーの Lambda 用）を、そのまま適用する |
| U-aws-client-config-004 | AWS クライアントの共通の設定 | 接続タイムアウトは、コールドスタートの最初の接続で失敗しにくいよう、2 秒未満にしない（ファイルサーバー以外） |
| U-aws-client-config-005 | AWS クライアントの共通の設定 | API の Lambda（29 秒）に、SSM・S3・Secrets Manager の最悪の待ち時間が収まる |
| U-aws-client-config-006 | AWS クライアントの共通の設定 | API の Lambda（29 秒）に、1 リクエストで Cognito を 2 回呼ぶ経路の、最悪の合計が収まる |
| U-aws-client-config-007 | AWS クライアントの共通の設定 | ファイルサーバーの Lambda のタイムアウトに、1 回の処理で SSM と S3 を続けて呼ぶ、最悪の合計が収まる |
| U-aws-client-config-008 | AWS クライアントの共通の設定 | 応答しない相手には、リクエストタイムアウトで失敗する（再試行しても、無限に待たない） |
| U-aws-client-config-009 | AWS クライアントの共通の設定 | Cognito のクライアントにも、同じ形の設定を適用できる |

## `tests/unit/backend/infrastructure/cognito-identity.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-cognito-identity-001 | Cognito の実装（送る内容） | ログイン: サーバー側の認証（ADMIN_USER_PASSWORD_AUTH）で、ユーザーID をユーザー名として送る |
| U-cognito-identity-002 | Cognito の実装（送る内容） | ユーザーの作成: 招待のメッセージは送らず（SUPPRESS）、パスワードを、恒久のものとして設定する |
| U-cognito-identity-003 | Cognito の実装（ログイン） | Cognito の呼び出しの上限（スロットリング）は、試行の失敗として数えず、RATE_LIMITED にする |
| U-cognito-identity-004 | Cognito の実装（ログイン） | 接続元ごとのロック: 待ち時間（設定の時間。指定がなければ 15 分）と、管理者に連絡する旨を示す（SC-01-3） |
| U-cognito-identity-005 | Cognito の実装（ログイン） | 接続元ごとのロックの待ち時間は、設定の時間から作る（45 分に変えたら、45 分）（SC-01-3） |
| U-cognito-identity-006 | Cognito の実装（ログイン） | Cognito の呼び出しの上限のメッセージは、待ち時間を示さない（設定の時間とは、無関係）。管理者に連絡する旨を示す（SC-01-3） |
| U-cognito-identity-007 | Cognito の実装（ログイン） | 想定外の Cognito のエラー（障害など）は、そのまま投げる（ログインの失敗として、数えない） |
| U-cognito-identity-008 | Cognito の実装（ログイン） | Error でない値が投げられても、そのまま投げる |
| U-cognito-identity-009 | Cognito の実装（ログイン） | 記録（ロール）のない Cognito のユーザーは、ログインさせず、失敗として数える |
| U-cognito-identity-010 | Cognito の実装（ログイン） | 追加の認証（チャレンジ）が必要な応答は、ログインさせない |
| U-cognito-identity-011 | Cognito の実装（ログイン） | 有効期間の指定がない応答でも、セッションを作る（期限は、発行の時刻） |
| U-cognito-identity-012 | Cognito の実装（トークン・更新・ログアウト） | トークンの検証で、想定外の Cognito のエラーは、そのまま投げる |
| U-cognito-identity-013 | Cognito の実装（トークン・更新・ログアウト） | トークンの検証が、Cognito の呼び出し制限に当たったら、再試行できる SERVICE_UNAVAILABLE にする |
| U-cognito-identity-014 | Cognito の実装（トークン・更新・ログアウト） | 形式が不正なトークン（InvalidParameterException）は、無効として、null にする |
| U-cognito-identity-015 | Cognito の実装（トークン・更新・ログアウト） | ユーザー名が、ユーザーIDの形式でないトークンは、無効 |
| U-cognito-identity-016 | Cognito の実装（トークン・更新・ログアウト） | 更新で、想定外の Cognito のエラーは、そのまま投げる。応答に、アクセストークンがなければ、拒否する |
| U-cognito-identity-017 | Cognito の実装（トークン・更新・ログアウト） | 更新の応答に、新しいリフレッシュトークンがあれば、それを使う（回転する設定にしたとき） |
| U-cognito-identity-018 | Cognito の実装（トークン・更新・ログアウト） | ログアウトで、想定外の Cognito のエラーは、そのまま投げる |
| U-cognito-identity-019 | Cognito の実装（トークン・更新・ログアウト） | セッションの失効で、想定外の Cognito のエラーは、そのまま投げる |
| U-cognito-identity-020 | Cognito の実装（資格情報） | Cognito のパスワードの条件を満たさなければ、入力不正（VALIDATION_ERROR）にし、作ったユーザーを戻す |
| U-cognito-identity-021 | Cognito の実装（資格情報） | パスワードの設定に失敗し、戻す操作にも失敗しても、元のエラーを返す |
| U-cognito-identity-022 | Cognito の実装（資格情報） | 記録のないまま残っているユーザー（同じユーザー名）は、引き継ぎ、古いセッションを失効する |
| U-cognito-identity-023 | Cognito の実装（資格情報） | ユーザーの作成の想定外のエラーは、そのまま投げる |
| U-cognito-identity-024 | Cognito の実装（資格情報） | パスワードの再設定: 記録はあるのに Cognito にいないユーザーは、作り直す。想定外のエラーは、そのまま投げる |
| U-cognito-identity-025 | Cognito の実装（資格情報） | 削除: Cognito にいなければ、何もしない。想定外のエラーは、そのまま投げる |

## `tests/unit/backend/infrastructure/data-backup.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-data-backup-001 | データファイルのバックアップ・復元 | 日時つきの名前で複製し、一覧は新しい順。既定では、何も削除しない |
| U-data-backup-002 | データファイルのバックアップ・復元 | keep を指定したときだけ、古い世代を削除する（最新の1世代は常に残す） |
| U-data-backup-003 | データファイルのバックアップ・復元 | 壊れたファイル・版が新しいファイル・存在しないファイルは、バックアップしない |
| U-data-backup-004 | データファイルのバックアップ・復元 | 復元: 現在のファイルを退避してから、バックアップで置き換える。現在のファイルがなければ、退避なし |
| U-data-backup-005 | データファイルのバックアップ・復元 | 復元: 壊れたバックアップでは、現在のファイルに触れない |
| U-data-backup-009 | データファイルのバックアップ・復元 | バックアップは、所有者のみが読み書きできる権限で作る |
| U-data-backup-010 | データファイルのバックアップ・復元 | バックアップ名にミリ秒を含め、同じ秒の 2 回目が、1 回目を上書きしない。同じミリ秒なら、上書きせず失敗する |
| U-data-backup-011 | データファイルのバックアップ・復元 | 秒単位の名前の既存のバックアップも、一覧・復元の対象にし、日時の順に並べる |
| U-data-backup-012 | データファイルのバックアップ・復元 | 復元: 途中で失敗しても、現在のファイルは壊れず、一時ファイルも残さない（一時ファイル経由で置き換える） |
| U-data-backup-013 | データファイルのバックアップ・復元 | 復元: 置き換えは、一時ファイルのあと、名前の変更で行う（復元のあとに一時ファイルが残らない） |
| U-data-backup-006 | コマンド（pnpm data:backup） | backup・list・restore の一連の操作ができる |
| U-data-backup-007 | コマンド（pnpm data:backup） | 使い方の誤り（コマンドなし・不正な keep・復元のファイル名の不正）は、終了コード 2。失敗は、終了コード 1 |
| U-data-backup-008 | コマンド（pnpm data:backup） | 環境変数がなければ、既定の場所（.local-data）を使う |

U-data-backup-009 は、ファイルの権限（モード）を確かめるため、Windows では実行しない（`it.skipIf(process.platform === 'win32')`）。

## `tests/unit/backend/infrastructure/derive-key.test.ts`

### 概要

秘密から、用途のラベルごとの鍵を導く関数（`deriveKey`。HMAC-SHA256。ADR-0008 の更新）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-derive-key-001 | deriveKey | 同じ秘密・同じラベルなら、同じ鍵になる（複数の実行環境が、同じ鍵を持つ） |
| U-derive-key-002 | deriveKey | ラベルが違えば、鍵が違う（用途ごとに、鍵を分ける） |
| U-derive-key-003 | deriveKey | 秘密が違えば、鍵が違う |
| U-derive-key-004 | deriveKey | 秘密そのものを、鍵にしない。鍵は、32 バイト |

## `tests/unit/backend/infrastructure/dynamodb/keys-cursor-merge.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-keys-cursor-merge-001 | DynamoDB のキー（時刻の正規化） | 日時を、UTC・ミリ秒つきの固定長にする（ミリ秒なし・オフセットつきも、同じ時刻は同じ文字列） |
| U-keys-cursor-merge-002 | DynamoDB のキー（時刻の正規化） | 解釈できない文字列は、そのまま返す（キーの組み立てで、例外にしない） |
| U-keys-cursor-merge-003 | DynamoDB のキー（時刻の正規化） | 文字列の順が、時刻の順になる（ミリ秒の有無にかかわらず） |
| U-keys-cursor-merge-004 | DynamoDB のキー（時刻の正規化） | 時刻つきのソートキーは、`{日時}#{識別子}`。日時の部分を取り出せる |
| U-keys-cursor-merge-005 | DynamoDB のキー（時刻の正規化） | 範囲の上端は、その日時のすべてのソートキーを含み、次の日時は含まない |
| U-keys-cursor-merge-006 | DynamoDB のカーソル | 位置を、不透明な文字列にして、元に戻せる。省略なら undefined |
| U-keys-cursor-merge-007 | DynamoDB のカーソル | 不正なカーソル（〈…〉）は、入力不正（VALIDATION_ERROR）にする |
| U-keys-cursor-merge-008 | ストリームの併合 | 順序のついた複数のストリームを、1 つの順序に併合し、先頭から必要な件数だけ返す |
| U-keys-cursor-merge-009 | ストリームの併合 | すべて読み終えたら、件数に満たなくても終わる。ストリームがなくても、空 |
| U-keys-cursor-merge-010 | ストリームの併合 | 必要な分だけ読み、終わったら、残りのストリームを閉じる |
| U-keys-cursor-merge-011 | ストリームの併合 | 最初の読みは、同時に出す数を 12 以下に抑える。結果は、同じ（take が小さい場合も） |

## `tests/unit/backend/infrastructure/dynamodb/observation-mapping.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-observation-mapping-001 | 観測値と DynamoDB のアイテムの変換 | キーは、パーティション = 設備 × 項目、ソートキー = 計測日時 + 取得元（A・M） |
| U-observation-mapping-002 | 観測値と DynamoDB のアイテムの変換 | 自動取り込みの観測値: 短い属性名で、省略できる項目は持たない。元に戻せる |
| U-observation-mapping-003 | 観測値と DynamoDB のアイテムの変換 | 手動入力の観測値: 入力者・メモ・手動入力の ID・取り込み元などを持ち、疎なインデックスのキーが付く |
| U-observation-mapping-004 | 観測値と DynamoDB のアイテムの変換 | 計測日時が、正規化した形と違えば、元の文字列を持ち、そのまま返す（ソートキーは正規化） |
| U-observation-mapping-005 | 観測値と DynamoDB のアイテムの変換 | カテゴリは、項目カタログから導けるときは持たない。導けない（カタログにない・違う）ときは持つ |
| U-observation-mapping-006 | 観測値と DynamoDB のアイテムの変換 | 値は、数値・文字列・欠損（null）。ステータスコードは、文字列 |
| U-observation-mapping-007 | 観測値と DynamoDB のアイテムの変換 | 日時として解釈できない計測日時・受信日時は、保存の前に、例外にする |
| U-observation-mapping-008 | 観測値と DynamoDB のアイテムの変換 | 形式が不正なアイテム（取得元の符号・カテゴリが分からない）は、読み込みで例外にする |
| U-observation-mapping-009 | 観測値と DynamoDB のアイテムの変換 | 日時の正規化: 解釈できなければ undefined |

## `tests/unit/backend/infrastructure/dynamodb/operations.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-operations-001 | DynamoDB の操作（エラーの判定） | 条件つきの書き込みの失敗を判定する |
| U-operations-002 | DynamoDB の操作（エラーの判定） | トランザクションの取り消しは、条件を満たさない項目があるときだけ、条件の失敗とする |
| U-operations-003 | DynamoDB の操作（条件つきの更新） | 条件を満たせば true、満たさなければ false（何もしない） |
| U-operations-004 | DynamoDB の操作（条件つきの更新） | 条件の失敗以外のエラーは、そのまま投げる |
| U-operations-005 | DynamoDB の操作（Query） | 下端が上端より大きければ、読まない（範囲が空。DynamoDB は、このまま送ると、エラーにする） |
| U-operations-006 | DynamoDB の操作（Query） | 続きがあれば、読み続ける。空のページは、返さない |
| U-operations-007 | DynamoDB の操作（まとめての取得・書き込み） | 取得: 100 件ずつに分け、処理されなかったキーは、再び読む |
| U-operations-008 | DynamoDB の操作（まとめての取得・書き込み） | 取得: 応答が空（テーブルの項目なし）でも、空を返す |
| U-operations-009 | DynamoDB の操作（まとめての取得・書き込み） | 取得: 処理されない状態が続けば、上限の回数で、サービス利用不可（SERVICE_UNAVAILABLE）にする |
| U-operations-010 | DynamoDB の操作（まとめての取得・書き込み） | 書き込み: 25 件ずつに分け、処理されなかった分は、再び書く |
| U-operations-011 | DynamoDB の操作（まとめての取得・書き込み） | 書き込み: 処理されない状態が続けば、サービス利用不可（SERVICE_UNAVAILABLE）にする |
| U-operations-012 | 並列数を制限した処理 | 結果は、入力と同じ順。同時に動かす数は、上限まで |

## `tests/unit/backend/infrastructure/environment-sensor-data-definition.test.ts`

### 概要

環境センサーのデータ定義（確定。docs/10_design/data/environment-sensor-data-definition.md）の確認。 文書の項目の表・サンプル（合成データ）が、実際の形式定義（`environment-sensor-json`）・項目の定義（範囲・単位）と 食い違わないこと、文書のサンプルが取り込めることを確かめる。実データは使わない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-environment-sensor-data-definition-001 | 環境センサーのデータ定義: 形式定義（FormatProfile） | 状態は「確定」、版は 1.0.0。解釈に使った版の表記は、環境センサー JSON の確定の版になる |
| U-environment-sensor-data-definition-002 | 環境センサーのデータ定義: 形式定義（FormatProfile） | 根拠（basis）は、確定の位置づけと、専用文書の名前を示す |
| U-environment-sensor-data-definition-003 | 環境センサーのデータ定義: 文書と実装の一致 | 項目の表に、〈…〉 の、ファイルの項目名・識別子・日本語名・単位・範囲が、実装と同じ値で書かれている |
| U-environment-sensor-data-definition-004 | 環境センサーのデータ定義: 文書と実装の一致 | 形式定義の項目は、文書の 4 項目と同じ（追加なし）。ファイルの項目名は、temperature・humidity・illuminance・co2。レイアウトは、計測日時のキーだけ（設備の識別子・記録の配列は持たない） |
| U-environment-sensor-data-definition-005 | 環境センサーのデータ定義: 文書と実装の一致 | 文書は、確定の位置づけ・版・提供元の定義が示されたときの扱い・確認したい点・運用の仮定・設備への割り付け（ファイルのパス）を、示している |
| U-environment-sensor-data-definition-006 | 環境センサーのデータ定義: 文書のサンプル（合成データ） | 文書のサンプルは、テストの合成データ（fixture）と同じ内容 |
| U-environment-sensor-data-definition-007 | 環境センサーのデータ定義: 文書のサンプル（合成データ） | サンプル 1（通常）: 4 項目とも読め、すべて有効な値になる。設備の識別子は、ファイルにない |
| U-environment-sensor-data-definition-008 | 環境センサーのデータ定義: 文書のサンプル（合成データ） | サンプル 2（欠損・タイムゾーンなし・項目の省略）: null は欠損、日時は日本時間、省略した項目は含めない |
| U-environment-sensor-data-definition-009 | 環境センサーのデータ定義: 値の範囲（ADR-0016 の D-10）と、欠損・異常値の扱い | 〈…〉 = 〈…〉 は 〈…〉 |
| U-environment-sensor-data-definition-010 | 環境センサーのデータ定義: 値の範囲（ADR-0016 の D-10）と、欠損・異常値の扱い | 受信が計測から 60 分を超えて遅れた値は、遅延（評価に使う） |
| U-environment-sensor-data-definition-011 | 環境センサーのデータ定義: 値の範囲（ADR-0016 の D-10）と、欠損・異常値の扱い | 値のない項目を 0 で代用しない: null は、欠損のまま渡る |

## `tests/unit/backend/infrastructure/http-client.test.ts`

### 概要

HTTP の送信の共通の下位関数（guardedRequest。ADR-0022・ADR-0024）の、オプションごとの単体テスト。 手元（127.0.0.1）の HTTP サーバーに、実際に接続して確かめる（内部のアドレスは、通常は拒否するため、allowPrivateAddresses を指定する）。 内部のアドレスの拒否・タイムアウト・リダイレクトに従わないことは、呼び出し側（ファイル取得・NGSI-LD）のテストで確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-http-client-001 | guardedRequest の本文の読み方 | readBody を省略すると、本文を読まない（状態コードとヘッダーだけを返す） |
| U-http-client-002 | guardedRequest の本文の読み方 | when: 'SUCCESS' は、2xx のときだけ本文を読み、404 では本文が空 |
| U-http-client-003 | guardedRequest の本文の読み方 | when: 'ALWAYS' は、404 でも本文を読む |
| U-http-client-004 | guardedRequest の本文の読み方 | checkDeclaredLength が true のとき、Content-Length が上限を超えれば、本文を読まずに TOO_LARGE |
| U-http-client-005 | guardedRequest の本文の読み方 | checkDeclaredLength が false のとき、Content-Length の事前検査をしない（実際に読んだ大きさで判定する） |
| U-http-client-006 | guardedRequest の本文の読み方 | 実際に読んだ本文が上限を超えれば、TOO_LARGE |
| U-http-client-007 | guardedRequest の送信 | POST の本文が、そのまま届く |
| U-http-client-008 | guardedRequest の応答のエラーの扱い | responseErrorReason が 'CLASSIFY' のとき、応答の error を分類する（ETIMEDOUT は TIMEOUT） |
| U-http-client-009 | guardedRequest の応答のエラーの扱い | responseErrorReason が 'UNREACHABLE' のとき、応答の error は、常に UNREACHABLE |

## `tests/unit/backend/infrastructure/http-file-reader.test.ts`

### 概要

HTTP のファイルの一覧（メタデータ）・取得（ADR-0023）の単体テスト。 手元（127.0.0.1）の HTTP サーバーに、実際に接続して確かめる（内部のアドレスは、通常は拒否するため、allowPrivateAddresses を指定する）。 失敗の理由の文言に、接続先・ファイルパス・認証情報を含めない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-http-file-reader-001 | statHttpFile（ファイルのメタデータ） | HEAD で、大きさ（Content-Length）と更新日時（Last-Modified）を得る。本文は、取得しない |
| U-http-file-reader-002 | statHttpFile（ファイルのメタデータ） | Last-Modified・Content-Length がないサーバーは、更新日時・大きさを「不明」で返す |
| U-http-file-reader-003 | statHttpFile（ファイルのメタデータ） | 不正な Last-Modified は、更新日時を「不明」にする |
| U-http-file-reader-004 | statHttpFile（ファイルのメタデータ） | HEAD が使えない（405）ときは、先頭 1 バイトだけの GET（Range）で、大きさ（Content-Range）と更新日時を得る |
| U-http-file-reader-005 | statHttpFile（ファイルのメタデータ） | 空のファイルで GET の Range が 416 のときは、大きさ 0 で返す |
| U-http-file-reader-006 | statHttpFile（ファイルのメタデータ） | 認証のヘッダーを送る。リクエストのパスは、引数のパス（接続設定にはパスがない） |
| U-http-file-reader-007 | statHttpFile（ファイルのメタデータ） | 状態コード 〈…〉 は、理由 〈…〉 で失敗する |
| U-http-file-reader-008 | statHttpFile（ファイルのメタデータ） | 内部のアドレスは、拒否する（allowPrivateAddresses がないとき） |
| U-http-file-reader-009 | readHttpFile（ファイルの取得） | GET で、本文を UTF-8 のテキストとして返す（日本語を含む。分割して届いても、つなげる） |
| U-http-file-reader-010 | readHttpFile（ファイルの取得） | 空のファイルは、空の文字列 |
| U-http-file-reader-011 | readHttpFile（ファイルの取得） | 大きさの上限を超える本文は、Content-Length がなくても（途中で）失敗する |
| U-http-file-reader-012 | readHttpFile（ファイルの取得） | Content-Length が上限を超えるときは、本文を読まずに失敗する |
| U-http-file-reader-013 | readHttpFile（ファイルの取得） | 上限ちょうどの大きさは、読める |
| U-http-file-reader-014 | readHttpFile（ファイルの取得） | 状態コード 〈…〉 は、理由 〈…〉 で失敗する。リダイレクトには、従わない |
| U-http-file-reader-015 | readHttpFile（ファイルの取得） | 応答が途中で切れたとき・応答しないときは、接続の失敗として扱う |
| U-http-file-reader-016 | readHttpFile（ファイルの取得） | 内部のアドレスは、拒否する（allowPrivateAddresses がないとき） |
| U-http-file-reader-017 | readHttpFile（ファイルの取得） | 失敗の理由の文言に、接続先・ファイルパス・認証情報を含めない |

## `tests/unit/backend/infrastructure/http-probe.test.ts`

### 概要

HTTP のファイルの接続テスト（ADR-0022）の単体テスト。 手元（127.0.0.1）の HTTP サーバーに、実際に接続して確かめる。内部のアドレスは、通常は拒否するため、 接続を試すテストでは、allowPrivateAddresses を指定する。失敗の理由の文言に、接続先・ファイルパス・認証情報を含めない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-http-probe-001 | 接続テストの成功 | HEAD で、ファイルがあることを確かめる（本文は、取得しない） |
| U-http-probe-002 | 接続テストの成功 | HEAD が使えない（405）ときは、先頭 1 バイトだけの GET（Range）で確かめる |
| U-http-probe-003 | 接続テストの成功 | 空のファイルで GET の Range が 416 のときも、ファイルがあるので、成功 |
| U-http-probe-004 | 接続テストの成功 | 認証のヘッダーを、そのまま送る。User-Agent は、固定の値 |
| U-http-probe-005 | 接続テストの失敗の理由 | HTTP 〈…〉 は、〈…〉 |
| U-http-probe-006 | 接続テストの失敗の理由 | リダイレクト（301・302・307）は、追従せず、REDIRECT（内部のアドレスへの誘導を避ける） |
| U-http-probe-007 | 接続テストの失敗の理由 | 接続できない（ポートを開けていない）は、UNREACHABLE |
| U-http-probe-008 | 接続テストの失敗の理由 | 応答が、時間内に返らないときは、TIMEOUT |
| U-http-probe-009 | 接続テストの失敗の理由 | エラーの文言に、接続先・ファイルパス・認証情報を含めない |
| U-http-probe-010 | 内部のアドレスの拒否（SSRF の対策） | 〈…〉（〈…〉）は、接続せずに、ADDRESS_BLOCKED |
| U-http-probe-011 | 内部のアドレスの拒否（SSRF の対策） | 名前の解決の結果が、内部のアドレスなら、接続の直前に拒否する（DNS リバインディングの対策） |
| U-http-probe-012 | 内部のアドレスの拒否（SSRF の対策） | 名前の解決の結果に、1 つでも内部のアドレスがあれば、拒否する |
| U-http-probe-013 | 内部のアドレスの拒否（SSRF の対策） | allowPrivateAddresses を指定すると、内部のアドレスにも、接続できる（ローカル・テスト用） |
| U-http-probe-014 | 内部のアドレスの拒否（SSRF の対策） | 名前を、解決できないときは、UNREACHABLE |
| U-http-probe-015 | ネットワークのエラーの分類 | 〈…〉 は、〈…〉 |
| U-http-probe-016 | ネットワークのエラーの分類 | コードのないエラーは、UNREACHABLE |

## `tests/unit/backend/infrastructure/in-memory-login-throttle.test.ts`

### 概要

ログインの試行回数の制限のメモリ実装（`src/backend/infrastructure/local/in-memory-login-throttle.ts`。ローカルの認証 `local-auth.ts` も、これを使う）の単体テスト。時計は `createControllableClock`（2026-10-09T03:00:00Z）で、時刻を進めて検証する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-in-memory-login-throttle-001 | ログインの試行回数の制限（メモリ実装） | 追跡する接続元の数に上限があり、超えたら、最も古い接続元の失敗の記録を捨てる |
| U-in-memory-login-throttle-002 | ログインの試行回数の制限（メモリ実装） | 制限の時間が過ぎたら、再び試行できる |

## `tests/unit/backend/infrastructure/ingestion-rules.test.ts`

### 対象のコード

- `src/backend/infrastructure/common/ingestion-rules.ts`（`matchesIngestionResult`・`compareFacilityLogsNewestFirst`。取り込みログ・連携ログの絞り込み・並べ替えの規則。ローカル実装と DynamoDB 実装が共有する）

### 概要

取り込みログの結果の絞り込みと、ハウス別の記録の並び（新しい順。同じ日時は、ログ ID・ハウスの降順）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-rules-001 | matchesIngestionResult | 指定がなければ、すべての結果に一致する |
| U-ingestion-rules-002 | matchesIngestionResult | 成功は SUCCESS だけ。失敗は FAILURE と一部成功（PARTIAL） |
| U-ingestion-rules-003 | compareFacilityLogsNewestFirst | 日時の降順、同じ日時はログ ID の降順、さらに同じならハウスの降順に並べる |

## `tests/unit/backend/infrastructure/local-secret.test.ts`

### 概要

ローカル・テスト用の SecretPort（メモリ・環境変数）の単体テスト。パラメータストアの実装と、同じ契約を満たす。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-local-secret-001 | メモリの SecretPort | 書き込んだ値を読める。未設定は undefined。状態は、設定済みと更新日時 |
| U-local-secret-002 | メモリの SecretPort | clear で、保存した値を、すべて消す（開発用のリセット。ローカル・テストのメモリだけ） |
| U-local-secret-003 | メモリの SecretPort | 上書きでき、更新日時が変わる。refresh を指定しても、同じ値 |
| U-local-secret-004 | メモリの SecretPort | 不正な参照名・空の値・4 KB を超える値は、拒否する（パラメータストアと同じ規則） |
| U-local-secret-005 | 環境変数の SecretPort | 読み取りは、環境変数 SECRET_<参照名>（英大文字・数字・_ に置き換える）から。階層の / や - は、_ になる |
| U-local-secret-006 | 環境変数の SecretPort | 書き込みは、メモリにだけ持つ（環境変数・プロセスの外は、変えない）。環境変数の値より、書き込みが優先する |
| U-local-secret-007 | 環境変数の SecretPort | 状態: 環境変数にだけある値は、設定済み（更新日時なし）。値は、状態に含まれない |
| U-local-secret-008 | SecretPort の削除（設備の削除。D-28） | メモリ: 削除すると未設定になる。未設定の削除は、成功する |
| U-local-secret-009 | SecretPort の削除（設備の削除。D-28） | 環境変数: 書き込んだ値は消える。環境変数の値は、プロセスの外のため、変えない（読めるまま） |
| U-local-secret-010 | SecretPort の削除（設備の削除。D-28） | 不正な参照名は、拒否する |

## `tests/unit/backend/infrastructure/local-store.test.ts`

### 対象のコード

- `src/backend/infrastructure/local/local-store.ts`（ローカルのデータ保持。`createLocalStore.collection`）

### 概要

ローカルのデータ保持（コレクション）の単体テスト。ファイルを持たないストアを使う。データファイルの版・破損・権限・書き込みの失敗とロガーは、`store-and-logging-hardening.test.ts`。

### 関連する UC

（UC に直接対応しない基盤。ローカルの保存先は、すべてのユースケースの前提）

### テスト詳細

#### ローカルのデータ保持（コレクション）

| ID                     | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-local-store-001 | 値の追加・取得・削除ができ、件数を数える。存在しない値の削除は false | 前提: ファイルを持たない `createLocalStore` に、キーを id とするコレクション 'items' を作る。操作: {id:'a'}・{id:'b'} を `put`。`get('a')`、`delete('a')` を2回、`values`、`flush`、`load` を呼ぶ。期待結果: `size` は 2。`get('a')` は {id:'a'}。`delete('a')` は1回目 true、2回目 false。`values` は [{id:'b'}]。ファイルを持たないストアでは `flush`・`load` の後も `size` は 1（何もしない）。 |

## `tests/unit/backend/infrastructure/log-retention.test.ts`

### 概要

ログ類の保存期間（90 日。ADR-0018 の D-30）のテスト。 共通の期限の計算と、ローカル実装での期限切れの扱い（DynamoDB の TTL による自動削除にそろえる）を確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-log-retention-001 | 期限の計算 | 保存期間は 90 日 |
| U-log-retention-002 | 期限の計算 | TTL の値は、日時の 90 日後（エポック秒）。ミリ秒の端数は、切り上げる |
| U-log-retention-003 | 期限の計算 | 期限（日時の 90 日後）の時刻から、期限切れとみなす。それより前は、期限切れではない |
| U-log-retention-004 | ローカル実装の期限切れ（時計を渡したとき） | 取り込みログ（設備ごと・ハウス別の内訳を含む）は、90 日後から、一覧に出ない |
| U-log-retention-005 | ローカル実装の期限切れ（時計を渡したとき） | 連携ログ（ハウス別の内訳を含む）は、90 日後から、一覧に出ない |
| U-log-retention-006 | ローカル実装の期限切れ（時計を渡したとき） | 送信済みの連携項目は、送信済みになった時点（更新日時）の 90 日後に消える。送信済みの件数は、消えた分を含む累計のまま |
| U-log-retention-007 | ローカル実装の期限切れ（時計を渡したとき） | 送信済みの件数は、消えたあとも増え続ける（消えた分と、新しく送った分の合計） |
| U-log-retention-008 | ローカル実装の期限切れ（時計を渡したとき） | 時計を渡さないときは、期限で消さない（テストで、固定の日付のデータを使えるように） |

## `tests/unit/backend/infrastructure/memory-hosted-file-store.test.ts`

### 概要

ファイルを置く保管先（HostedFileStorePort）の、ローカル・テスト用のメモリ実装の単体テスト。 書き込みの日時は、時計から取る。置き直すと置き換わり、ETag が変わる。ファイルがなければ undefined。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-memory-hosted-file-store-001 | メモリの保管先（createMemoryHostedFileStore） | ファイルがなければ、head・get は undefined |
| U-memory-hosted-file-store-002 | メモリの保管先（createMemoryHostedFileStore） | 置いたファイルを、内容・更新日時（時計の時刻）・大きさ・ETag つきで読める。head は、本文を含めない |
| U-memory-hosted-file-store-003 | メモリの保管先（createMemoryHostedFileStore） | 同じパスに置き直すと、内容・更新日時・ETag が変わる。別のパスは、変わらない |

## `tests/unit/backend/infrastructure/ngsi-ld-federation.test.ts`

### 概要

農業情報基盤への連携のアダプタ（NGSI-LD の upsert。ADR-0024）の単体テスト。 送信は、差し替えた transport で確かめる（実際の接続先に依存しない）。介入記録（HumanIntervention）だけ、エンティティ全体の置き換え（options=replace）で送る。基盤が replace を受け付けるかは、実基盤で未確認。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ngsi-ld-federation-001 | NGSI-LD のアダプタ（FederationPort） | upsert（options=update）に、設備ごとのエンティティを POST する。テナント・context・内容の形式のヘッダーを付ける |
| U-ngsi-ld-federation-002 | NGSI-LD のアダプタ（FederationPort） | ポートの指定は、そのまま使う。基準のパスがなくても、動く |
| U-ngsi-ld-federation-003 | NGSI-LD のアダプタ（FederationPort） | 複数の項目をまとめて送る。同じエンティティの複数の時刻は、古い順の別の要求にする |
| U-ngsi-ld-federation-004 | NGSI-LD のアダプタ（FederationPort） | 送るものがない項目（不正・欠損のみ）は、要求を送らず、成功にする |
| U-ngsi-ld-federation-005 | NGSI-LD のアダプタ（FederationPort） | 連携先が未設定・無効のときは、送らずに、利用できない（保留）として扱う |
| U-ngsi-ld-federation-006 | NGSI-LD のアダプタ（FederationPort） | 状態コード 〈…〉 は、成功 |
| U-ngsi-ld-federation-007 | NGSI-LD のアダプタ（FederationPort） | 207 で、エラーがなければ成功。エラーがあれば、失敗（受け付けなかった）にする |
| U-ngsi-ld-federation-008 | NGSI-LD のアダプタ（FederationPort） > 207 で、一部のエンティティだけが失敗したとき | 失敗した識別子の項目だけを失敗にし、ほかの項目は成功にする |
| U-ngsi-ld-federation-009 | NGSI-LD のアダプタ（FederationPort） > 207 で、一部のエンティティだけが失敗したとき | 失敗の文言に、識別子・応答の本文を含めない |
| U-ngsi-ld-federation-010 | NGSI-LD のアダプタ（FederationPort） > 207 で、一部のエンティティだけが失敗したとき | 1 つの項目の複数のエンティティの一部が失敗しても、その項目を失敗にする |
| U-ngsi-ld-federation-011 | NGSI-LD のアダプタ（FederationPort） > 207 で、一部のエンティティだけが失敗したとき | 〈…〉 ときは、安全側で、全体を失敗（FederationRejectedError）にする（識別子が文字列でない・識別子がない・送っていない識別子） |
| U-ngsi-ld-federation-012 | NGSI-LD のアダプタ（FederationPort） > 207 で、一部のエンティティだけが失敗したとき | 要求を分けて送るとき、成功した要求の項目は成功のまま、207 で失敗した要求の項目だけを失敗にする |
| U-ngsi-ld-federation-013 | NGSI-LD のアダプタ（FederationPort） | 途中の要求の全体が失敗したら、送信済みの要求の項目は成功のまま、残りの項目だけを保留にする |
| U-ngsi-ld-federation-014 | NGSI-LD のアダプタ（FederationPort） | 状態コード 〈…〉 は、失敗（受け付けなかった） |
| U-ngsi-ld-federation-015 | NGSI-LD のアダプタ（FederationPort） | 状態コード 〈…〉 は、利用できない（保留。あとで再試行する） |
| U-ngsi-ld-federation-016 | NGSI-LD のアダプタ（FederationPort） | 送信の失敗 〈…〉 の扱い（証明書・TLS の失敗は、保留） |
| U-ngsi-ld-federation-017 | NGSI-LD のアダプタ（FederationPort） | 途中の要求で、証明書・TLS の失敗が起きたら、送信済みの項目は成功のまま、残りの項目だけを保留にする |
| U-ngsi-ld-federation-018 | NGSI-LD のアダプタ（FederationPort） | 失敗の文言に、接続先・応答の本文・データを含めない |
| U-ngsi-ld-federation-019 | NGSI-LD のアダプタ（FederationPort） | 途中の要求が失敗したら、そこで止めて、その項目を保留にする（前の要求は、送信済み。再送は、冪等） |
| U-ngsi-ld-federation-020 | NGSI-LD の接続の確認（probeNgsiLd） | テナント・context つきで、読み取り（GET /entities?type=Greenhouse&limit=1）だけを送る（書き込みは、しない） |
| U-ngsi-ld-federation-021 | NGSI-LD の接続の確認（probeNgsiLd） | 状態コード 〈…〉 は、成功ではない（理由だけを示し、本文・接続先を含めない） |
| U-ngsi-ld-federation-022 | NGSI-LD の接続の確認（probeNgsiLd） | 送信の失敗 〈…〉 は、固定の文言で示す（接続先を含めない） |
| U-ngsi-ld-federation-023 | NGSI-LD のアダプタ: 介入記録の送り方（options=replace） | 介入記録は options=replace で送る。型の異なるエンティティは、方式ごとに、別の要求にする |
| U-ngsi-ld-federation-024 | NGSI-LD のアダプタ: 介入記録の送り方（options=replace） | 既存の型だけの送信は、options=update のまま。介入記録だけの送信は、replace の 1 回だけ |
| U-ngsi-ld-federation-025 | NGSI-LD のアダプタ: 介入記録の送り方（options=replace） | 同じ介入記録の複数の状態は、古い順の別の要求にし、いずれも replace で送る |
| U-ngsi-ld-federation-026 | NGSI-LD のアダプタ: 介入記録の送り方（options=replace） | 207 で、介入記録だけが失敗したときは、その項目だけを失敗にする（update の項目は成功のまま） |
| U-ngsi-ld-federation-027 | NGSI-LD のアダプタ: update と replace が混在するときの、要求の全体の失敗 | replace の要求が 4xx で全体失敗: 先に送った update の項目は送信済みのまま、介入記録の項目だけを失敗にする |
| U-ngsi-ld-federation-028 | NGSI-LD のアダプタ: update と replace が混在するときの、要求の全体の失敗 | replace の要求が 5xx・接続の失敗で全体失敗: 介入記録の項目だけを保留（HELD）にする |
| U-ngsi-ld-federation-029 | NGSI-LD のアダプタ: update と replace が混在するときの、要求の全体の失敗 | 介入記録だけの送信（最初の要求）が全体失敗したら、バッチ全体の失敗（例外）にする |

## `tests/unit/backend/infrastructure/ngsi-ld-http-transport.test.ts`

### 概要

農業情報基盤への HTTP の送信（NGSI-LD。ADR-0024）の単体テスト。 手元の HTTP サーバー（ローカルのテスト用。内部のアドレスを許可）に送り、内容・ヘッダー・状態コードを確かめる。 管理者が接続先を設定できるため、内部のアドレスへの接続・リダイレクトを拒否する（SSRF の対策。ADR-0022 と同じ）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ngsi-ld-http-transport-001 | NGSI-LD の HTTP の送信 | POST で、パス・ヘッダー・本文を送り、状態コードと本文を返す |
| U-ngsi-ld-http-transport-002 | NGSI-LD の HTTP の送信 | GET（接続の確認）は、本文を送らず、パス・ヘッダーを送る |
| U-ngsi-ld-http-transport-003 | NGSI-LD の HTTP の送信 | 204（本文なし）も、返す |
| U-ngsi-ld-http-transport-004 | NGSI-LD の HTTP の送信 | リダイレクトには、従わない（状態コードを、そのまま返す） |
| U-ngsi-ld-http-transport-005 | NGSI-LD の HTTP の送信 | 接続できなければ UNREACHABLE。応答がなければ TIMEOUT |
| U-ngsi-ld-http-transport-006 | NGSI-LD の HTTP の送信 | 内部のアドレス（IP の直接の指定・名前の解決の結果）には、接続しない（ADDRESS_BLOCKED）。許可するのは、ローカル・テストだけ |
| U-ngsi-ld-http-transport-007 | NGSI-LD の HTTP の送信 | 応答の本文が大きすぎるときは、TOO_LARGE |
| U-ngsi-ld-http-transport-008 | NGSI-LD の HTTP の送信 | 状態コードが 4xx・5xx でも、本文と状態コードを返す（常に本文を読む） |
| U-ngsi-ld-http-transport-009 | NGSI-LD の HTTP の送信 | 応答が途中で切れたときは、UNREACHABLE |
| U-ngsi-ld-http-transport-010 | NGSI-LD の HTTP の送信 | 状態コードが 2xx でなくても、上限を超える本文は TOO_LARGE |
| U-ngsi-ld-http-transport-011 | NGSI-LD の HTTP の送信 | 失敗の文言に、接続先・本文を含めない |

## `tests/unit/backend/infrastructure/notification-rules.test.ts`

### 対象のコード

- `src/backend/infrastructure/common/notification-rules.ts`（`matchesNotification`・`compareNotificationsNewestFirst`・`latestNotification`。通知の絞り込み・並べ替えの規則。ローカル実装と DynamoDB 実装が共有する）

### 概要

通知の絞り込み（種別・`until`・ハウス・既読状態）と、新しい順の比較（作成日時の降順。同じなら通知 ID の降順）、重複抑制の最新の 1 件の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-notification-rules-001 | matchesNotification | 条件がなければ、すべて一致する |
| U-notification-rules-002 | matchesNotification | 種別が違えば、一致しない |
| U-notification-rules-003 | matchesNotification | until は、作成日時がちょうど同じなら含み、1 ミリ秒でも後なら含めない |
| U-notification-rules-004 | matchesNotification | ハウスの指定は、そのハウスの通知だけを含み、ハウスのない通知・空の指定は含めない |
| U-notification-rules-005 | matchesNotification | 既読状態で絞り込める |
| U-notification-rules-006 | compareNotificationsNewestFirst | 作成日時の降順に並べ、同じ作成日時は通知 ID の降順に並べる |
| U-notification-rules-007 | latestNotification | 候補がなければ undefined |
| U-notification-rules-008 | latestNotification | 最も新しい 1 件を返す。同じ作成日時は、通知 ID が大きい方（並びの順に依らない） |

## `tests/unit/backend/infrastructure/origin-secret-reader.test.ts`

### 概要

オリジンの秘密（Secrets Manager。ADR-0010 の追記）を読むアダプタの単体テスト。 実際の AWS には接続せず、クライアントの偽物で、送るコマンドの内容・値の検証・失敗時に値が出ないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-origin-secret-reader-001 | オリジンの秘密を読むアダプタ（Secrets Manager） | 指定した ARN の秘密の値（SecretString）を、GetSecretValue で読んで返す |
| U-origin-secret-reader-002 | オリジンの秘密を読むアダプタ（Secrets Manager） | 秘密の値が正しくない（〈…〉）ときは、失敗する。エラーに、値を含めない |
| U-origin-secret-reader-003 | オリジンの秘密を読むアダプタ（Secrets Manager） | AWS の呼び出しに失敗したときは、エラーの種類の名前だけを伝える（AWS のエラーの内容・ARN を含めない） |

## `tests/unit/backend/infrastructure/performance-structures.test.ts`

### 概要

索引・キャッシュ・上位件数の選択が、全件走査・全件の並べ替えと同じ結果を返すことのテスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-performance-structures-001 | paginatedSorted（上位の件数だけを選ぶページ分割） | 件数 〈…〉・カーソル 〈…〉: 全件を並べ替えた結果と同じ項目・次のカーソルを返す |
| U-performance-structures-002 | paginatedSorted（上位の件数だけを選ぶページ分割） | 次のページがなければ nextCursor は null。空の入力でも動く。不正なカーソルは拒否する |
| U-performance-structures-003 | 観測値の Repository（索引・キャッシュ） | findByKey: 一意キー（設備・項目・計測日時・取得元）で直接引く。論理削除済みも返し、キーが違えば undefined |
| U-performance-structures-004 | 観測値の Repository（索引・キャッシュ） | latestReceivedAt: 結果を再利用するが、書き込み・全消去・読み込みの後は、最新の値を返す |
| U-performance-structures-005 | 取り込み済みファイルの記録（ファイルごとに最新の 1 件。以前は、内容のハッシュの索引） | 記録したファイルを、見つける。同じ識別子・同じ内容のときだけ一致し（失敗の記録も同じ）、全消去で、なくなる |
| U-performance-structures-006 | キーワード検索 | キーワード「〈…〉」: 期待した観測値だけに一致する（項目・設備・値・ステータスコード名・大文字小文字・空白） |
| U-performance-structures-007 | 日時の文字列の比較 | 表記の長さが違っても（ミリ秒の有無）、同じ時刻は 0、前後は正しく返す |
| U-performance-structures-008 | 日時の文字列の比較 | ミリ秒のない計測日時の観測値が、期間の境界（同じ時刻）で、除かれない |
| U-performance-structures-009 | 計測日時の順の比較（表記の長さが混在するとき） | compareIso: 表記の長さが違っても（ミリ秒の有無）、時刻の順で比べる |
| U-performance-structures-010 | 計測日時の順の比較（表記の長さが混在するとき） | 観測値の一覧: ミリ秒の有無が混在していても、昇順・降順とも、時刻の順に並ぶ |

## `tests/unit/backend/infrastructure/robot-data-definition.test.ts`

### 概要

収穫ロボットのデータ定義（確定。docs/10_design/data/robot-data-definition.md）の確認。 文書の項目の表・サンプル（合成データ）が、実際の形式定義（`robot-json`）・項目の定義（範囲・単位・集計の種類）と 食い違わないこと、文書のサンプルが取り込めることを確かめる。実データは使わない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-robot-data-definition-001 | ロボットのデータ定義: 形式定義（FormatProfile） | 状態は「確定」、版は 1.0.0。解釈に使った版の表記は、ロボット JSON の確定の版になる |
| U-robot-data-definition-002 | ロボットのデータ定義: 形式定義（FormatProfile） | 根拠（basis）は、確定の位置づけと、専用文書の名前を示し、累積の基準が想定であることを残す |
| U-robot-data-definition-003 | ロボットのデータ定義: 文書と実装の一致 | 項目の表に、〈…〉 の、ファイルの項目名（識別子と同じ）・日本語名・単位・値の範囲が、実装と同じ値で書かれている |
| U-robot-data-definition-004 | ロボットのデータ定義: 文書と実装の一致 | 合計の 5 項目は、項目の定義でも、累積（CUMULATIVE）。文書の表でも、累積と書かれている。1 果実あたりの収穫時間は、その時点の値（LEVEL） |
| U-robot-data-definition-005 | ロボットのデータ定義: 文書と実装の一致 | 時間の項目の単位は「時間」（小数）。文書に、単位の確認したい点が残っている |
| U-robot-data-definition-006 | ロボットのデータ定義: 文書と実装の一致 | 形式定義の項目は、文書の 7 項目と同じ（追加なし）。ファイルの項目名は、システム内の識別子と同じ。レイアウトは、計測日時のキーだけ（設備の識別子・記録の配列は持たない） |
| U-robot-data-definition-007 | ロボットのデータ定義: 文書と実装の一致 | 文書は、確定の位置づけ・版・提供元の定義が示されたときの扱い・累積の値の扱い・ステータスコード・確認したい点・設備への割り付け（ファイルのパス）を、示している |
| U-robot-data-definition-008 | ロボットのデータ定義: 文書と実装の一致 | 文書に、累積か増分かで食い違う記述がない（合計の項目を「増分」の値と書いていない） |
| U-robot-data-definition-009 | ロボットのデータ定義: 文書のサンプル（合成データ） | 文書のサンプルは、テストの合成データ（fixture）と同じ内容 |
| U-robot-data-definition-010 | ロボットのデータ定義: 文書のサンプル（合成データ） | サンプル 1（通常）: 7 項目とも読め、すべて有効な値になる。設備の識別子は、ファイルにない |
| U-robot-data-definition-011 | ロボットのデータ定義: 文書のサンプル（合成データ） | サンプル 2（欠損・タイムゾーンなし・項目の省略）: null は欠損、日時は日本時間、省略した項目は含めない |
| U-robot-data-definition-012 | ロボットのデータ定義: 文書のサンプル（合成データ） | 累積の項目は、ファイルの値（累積のスナップショット）のまま読む（増分に変えない）。同じ項目で、2 つのファイルの値が増えている |
| U-robot-data-definition-013 | ロボットのデータ定義: 値の範囲と、欠損・異常値の扱い | 〈…〉 = 〈…〉 は 〈…〉 |
| U-robot-data-definition-014 | ロボットのデータ定義: 値の範囲と、欠損・異常値の扱い | ステータスコード: 登録済みの値は有効。未登録の値・論理削除の値・文字列でない値は不正。null は欠損 |
| U-robot-data-definition-015 | ロボットのデータ定義: 値の範囲と、欠損・異常値の扱い | 受信が計測から 60 分を超えて遅れた値は、遅延（評価に使う）。計測日時が受信より 5 分を超えて未来なら、不正 |
| U-robot-data-definition-016 | ロボットのデータ定義: 値の範囲と、欠損・異常値の扱い | 値のない項目を 0 で代用しない: null は、欠損のまま渡る |
| U-robot-data-definition-017 | ロボットのデータ定義: 値の範囲と、欠損・異常値の扱い | タイムゾーンのない日時は日本時間、オフセットつき・UTC は UTC にそろえる。読めない日時は、読み取れなかった記録 |

## `tests/unit/backend/infrastructure/s3-hosted-file-store.test.ts`

### 概要

自前のファイルサーバー（ADR-0027）の、S3 の保管先（createS3HostedFileStore）の単体テスト。 実際の AWS には接続せず、クライアントの偽物で、送るコマンドの内容・見つからない場合・障害・キーの範囲を確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-s3-hosted-file-store-001 | S3 の保管先（createS3HostedFileStore） | put: 設備ごとのパスを、接頭辞（files）つきのキーで、JSON として置く。get で、内容とメタデータを読める |
| U-s3-hosted-file-store-002 | S3 の保管先（createS3HostedFileStore） | head: 内容を読まず、メタデータだけを返す（HeadObject） |
| U-s3-hosted-file-store-003 | S3 の保管先（createS3HostedFileStore） | ファイルがないとき（NoSuchKey・NotFound）は undefined。ほかの失敗（権限・障害）は、そのまま投げる |
| U-s3-hosted-file-store-004 | S3 の保管先（createS3HostedFileStore） | 接頭辞の外を指せない: / で始まらない・.. を含む・空のパスは、保管先に送らず、拒否する |
| U-s3-hosted-file-store-005 | S3 の応答の項目が欠けているとき | 更新日時がなければ 1970 年・ETag がなければ省略・大きさがなければ 0（head）。本文がなければ空（get） |
| U-s3-hosted-file-store-006 | S3 の応答の項目が欠けているとき | 大きさがなければ、本文のバイト数（get）。ETag があれば、そのまま返す |

## `tests/unit/backend/infrastructure/seeded-data.test.ts`

### 対象のコード

- `src/backend/infrastructure/local/synthetic-data.ts`（開発用 API・E2E のデータ投入のための観測値の生成。`buildSeededObservation`、`expandSeededSeries`、`generateAutoObservations`、上限 `MAX_EXPANDED_OBSERVATIONS`＝200000）
- `src/backend/application/query/observation-query.ts`（計測データ一覧のキーワード検索。`createKeywordMatcher`）

### 概要

開発用 API と E2E のデータ投入で使う観測値の生成（1件を作る関数、一定間隔の系列に展開する関数）と、観測値のキーワード一致の判定を、関数の直接呼び出しで検証する単体テスト。スタブ・時計の固定はない。共通の定数は、基準時刻 `AT`＝2026-10-09T01:00:00.000Z と、`tests/support/builders.ts` の ROBOT_ID（ROBOT-T1）。キーワード一致のテストは、設備名の対応表（ROBOT-T1 → 'テストロボット'）とステータスコード名の対応表（HARVESTING → '収穫中'）を渡す。観測値は `observation`（ビルダー）で作り、既定は source AUTO_IMPORT、quality VALID。

### 関連する UC

UC-20（根拠: `createKeywordMatcher` は、計測データの一覧（UC-20）のキーワード検索の判定。U-seeded-data-007〜009）。データ投入の関数（U-seeded-data-001〜006）は、（UC に直接対応しない基盤: 開発用 API・E2E のデータ投入）。

### テスト詳細

#### buildSeededObservation

| ID                | テスト名                                                                                           | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                             |
| ----------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-seeded-data-001 | カテゴリを項目カタログから決め、受信日時は計測日時（遅延なし）。自動取り込みはファイルの情報を持つ | 前提: 設備 ROBOT-T1、項目 'harvestCount'、計測日時 AT、値 10、source 'AUTO_IMPORT'、quality 'VALID'（receivedAt の指定なし）。操作: `buildSeededObservation`。期待結果: 結果は、category 'HARVEST'（項目カタログから）、observedAt と receivedAt がともに AT の ISO 文字列、sourceFileId 'seeded'、formatProfileVersion 'seeded@0'、isDeleted false を含む形と完全に等しい。 |
| U-seeded-data-002 | 手動入力は、ファイルの情報を持たない。受信日時を指定できる                                         | 前提: 項目 'damagedFruitCount'、値 2、source 'MANUAL'、quality 'LATE'、receivedAt 2026-10-09T02:00:00.000Z（AT の1時間後）。操作: `buildSeededObservation`。期待結果: 結果に sourceFileId を持たない。receivedAt は指定した ISO 文字列。quality は 'LATE'。                                                                                                                  |
| U-seeded-data-003 | 項目カタログにない項目は、入力不正                                                                 | 前提: 項目 'noSuchItem'（カタログにない）。操作: `buildSeededObservation`。期待結果: `AppError` を投げる（無効な項目の例。エラーコード・メッセージは検証しない）。                                                                                                                                                                                                           |

#### expandSeededSeries

共通の前提: 設備 ROBOT-T1、項目 'operatingHours'、source 'AUTO_IMPORT'、quality 'VALID'、値 0.25、間隔 15 分。

| ID                | テスト名                                              | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                       |
| ----------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-seeded-data-004 | from 以上 to 以下を、一定の間隔で並べる（両端を含む） | 前提: from AT（01:00）、to AT の60分後（02:00）、間隔 15 分。操作: `expandSeededSeries`。期待結果: observedAt は 2026-10-09T01:00・01:15・01:30・01:45・02:00（いずれも :00.000Z）の5件（両端を含む）。累積の項目（稼働時間）のため、value は 1 件ごとの増分として積み上がり、各要素の値は [0.25, 0.5, 0.75, 1, 1.25]。                       |
| U-seeded-data-005 | from と to が同じなら1件。to が from より前なら、空   | 前提: (a) from＝to＝AT。(b) from AT、to が AT の1分前。間隔 15 分。操作: `expandSeededSeries`。期待結果: (a) 長さ 1（境界: 同じ日時）。(b) 空配列（無効: 範囲が逆）。                                                                                  |
| U-seeded-data-006 | 展開すると上限を超える指定は、入力不正                | 前提: 間隔 1 分、from AT、to が AT の (MAX_EXPANDED_OBSERVATIONS+1) 分後（展開すると 200002 件になる指定）。操作: `expandSeededSeries`。期待結果: `AppError` を投げる（上限を1件超える無効なケース。ちょうど上限の件数のケースは、このテストにない）。 |

#### createKeywordMatcher

共通の前提（判定関数は `createKeywordMatcher(キーワード, 対応表)(観測値)`）: 設備名の対応表 {ROBOT-T1: 'テストロボット'}、ステータスコード名の対応表 {HARVESTING: '収穫中'}。

| ID                | テスト名                                                                 | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-seeded-data-007 | 空のキーワード（空白のみを含む）は、すべてに一致する                     | 前提: 観測値（項目 harvestCount、値 1）。操作: キーワード ''、' '（空白3つ）で判定。期待結果: どちらも true。                                                                                                                                                                                           |
| U-seeded-data-008 | 値が欠損（null）の観測値は、値では一致せず、他の表示名では一致する       | 前提: 観測値（項目 harvestCount、値 null、quality 'MISSING'）。操作: キーワード '収穫数'、'欠損'、'null' で判定。期待結果: '収穫数'（項目の表示名）は true。'欠損'（品質の表示名）は true。'null'（値が null のため、値の文字列としては一致しない）は false。                                           |
| U-seeded-data-009 | 登録のない設備・ステータスコードでも、一致しないだけで、エラーにならない | 前提: 観測値（設備 UNKNOWN-EQUIPMENT（対応表にない）、項目 statusCode、値 'UNKNOWN_CODE'（対応表にない））。操作: キーワード 'ロボット'、'unknown_code' で判定。期待結果: 'ロボット' は false（設備名を引けないので一致しない。例外なし）。'unknown_code' は true（値に、大文字小文字を区別せず一致）。 |

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-seeded-data-010 | expandSeededSeries | 累積でない項目（状態値）は、同じ値を並べる |
| U-seeded-data-011 | generateAutoObservations: 累積の項目（D-26） | 収穫数・稼働時間などは、「今日（日本時間）これまでの累計」。日本時間の 0 時に、リセット（減る） |
| U-seeded-data-012 | generateAutoObservations: 累積の項目（D-26） | 状態値（温度など）は、累積にしない |
| U-seeded-data-013 | generateAutoObservations: 累積の項目（D-26） | 間隔が 0 以下・数値でないときは、無限ループにせず、入力不正にする |

## `tests/unit/backend/infrastructure/ssm-secret.test.ts`

### 概要

パラメータストア（SecureString）の SecretPort（D-55）の単体テスト。 実際の AWS には接続せず、クライアントの偽物で、送るコマンドの内容・キャッシュ・取り直し・値が出ないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ssm-secret-001 | パラメータストアの SecretPort: 読み取り | 参照名に、パスの接頭辞をつけて、復号つきで読む |
| U-ssm-secret-002 | パラメータストアの SecretPort: 読み取り | 未設定の参照名は、undefined |
| U-ssm-secret-003 | パラメータストアの SecretPort: 読み取り | 不正な参照名は、パラメータストアに送らず、拒否する |
| U-ssm-secret-004 | パラメータストアの SecretPort: キャッシュ（5 分）と取り直し | 5 分以内の読み取りは、キャッシュを使い、パラメータストアを呼ばない |
| U-ssm-secret-005 | パラメータストアの SecretPort: キャッシュ（5 分）と取り直し | 5 分が過ぎたら、取り直す（期限は、5 分ちょうど）。値が変わっていれば、新しい値になる |
| U-ssm-secret-006 | パラメータストアの SecretPort: キャッシュ（5 分）と取り直し | refresh を指定すると、期限を待たず、すぐ取り直す（認証に失敗したとき） |
| U-ssm-secret-007 | パラメータストアの SecretPort: キャッシュ（5 分）と取り直し | 未設定の結果も、5 分は、キャッシュする（未設定の参照名への、繰り返しの問い合わせを避ける） |
| U-ssm-secret-008 | パラメータストアの SecretPort: キャッシュ（5 分）と取り直し | 書き込むと、そのプロセスのキャッシュは、新しい値になる |
| U-ssm-secret-009 | パラメータストアの SecretPort: 書き込みと状態の確認 | SecureString で、上書きして保存する（標準のパラメータ） |
| U-ssm-secret-010 | パラメータストアの SecretPort: 書き込みと状態の確認 | 空の値・4 KB を超える値は、保存しない（パラメータストアの標準の上限） |
| U-ssm-secret-011 | パラメータストアの SecretPort: 書き込みと状態の確認 | 状態: 設定済みと更新日時を返す。値は、復号せず、読まない |
| U-ssm-secret-012 | パラメータストアの SecretPort: 書き込みと状態の確認 | 状態: 未設定は、configured: false（更新日時なし） |
| U-ssm-secret-013 | パラメータストアの SecretPort: 書き込みと状態の確認 | 状態は、キャッシュしない（画面が、保存の直後に、最新の状態を示すため） |
| U-ssm-secret-014 | パラメータストアの SecretPort: 失敗と、値が出ないこと | 読み取りの失敗は、サービスが利用できない旨のエラーにする（AWS のエラーの内容は、出さない） |
| U-ssm-secret-015 | パラメータストアの SecretPort: 失敗と、値が出ないこと | 書き込みの失敗は、書き込もうとした値を、エラーに含めない |
| U-ssm-secret-016 | パラメータストアの SecretPort: 失敗と、値が出ないこと | 状態の確認の失敗も、エラーの内容を出さない |
| U-ssm-secret-017 | パラメータストアの SecretPort: 失敗と、値が出ないこと | 失敗した読み取りは、キャッシュしない（次の呼び出しで、取り直せる） |
| U-ssm-secret-018 | パラメータストアの SecretPort: 削除（設備の削除。D-28） | 参照名に、パスの接頭辞をつけて削除し、以降は未設定になる。キャッシュに残った値も、返さない |
| U-ssm-secret-019 | パラメータストアの SecretPort: 削除（設備の削除。D-28） | 未設定の参照名の削除は、何もせず成功する（再実行できる） |
| U-ssm-secret-020 | パラメータストアの SecretPort: 削除（設備の削除。D-28） | 削除に失敗したら、値を含まないメッセージで、使えない状態（SERVICE_UNAVAILABLE）にする。不正な参照名は、送らず拒否する |
| U-ssm-secret-021 | 中止の信号 | 読み取りに渡した中止の信号を、パラメータストアへの要求（abortSignal）に引き継ぐ |

## `tests/unit/backend/infrastructure/store-and-logging-hardening.test.ts`

### 概要

データファイル（ローカルの永続化）とロガーの堅牢性のテスト。 プロセスの終了処理は tests/unit/backend/runtime/process-shutdown.test.ts、 アクセスログは tests/integration/access-log.test.ts にある（層ごとに分けている）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-store-and-logging-hardening-001 | データファイルの読み込み | 版が、このアプリより新しいファイルは、読み込まず、原因を示すエラーにする。元のファイルは残し、控えを作る |
| U-store-and-logging-hardening-002 | データファイルの読み込み | 壊れたファイル（JSON でない・値がスキーマに合わない）は、明確なエラーにし、控えを残す（自動では消さない） |
| U-store-and-logging-hardening-003 | データファイルの読み込み | 版が現在と同じ、または版の記載がないファイルは読み込める |
| U-store-and-logging-hardening-009 | データファイルの権限 | データファイルは所有者のみ、ディレクトリも所有者のみが読み書きできる権限で作る |
| U-store-and-logging-hardening-004 | 書き込みの失敗 | タイマーでの書き込みが失敗しても、例外でプロセスを落とさず、通知して、メモリ上の変更を保持し、再び書き込む |
| U-store-and-logging-hardening-005 | 書き込みの失敗 | onFlushError がなくても、タイマーの失敗で例外を投げない。明示的な flush は、失敗を呼び出し元へ伝える |
| U-store-and-logging-hardening-006 | ロガー | ネストした秘密情報（ヘッダーの authorization など）も、値をマスクする |
| U-store-and-logging-hardening-007 | ロガー | 循環参照・BigInt・Error・Date・関数を含む値でも、例外を投げずに出力する |
| U-store-and-logging-hardening-008 | ロガー | 深すぎる値は切り詰める。値の取得で例外を投げるプロパティがあっても、出力の失敗で呼び出し元を止めない |
| U-store-and-logging-hardening-010 | ロガー | Web Push の購読の鍵・宛先・秘密鍵・JWT・セッションは、キー名の大文字小文字・区切りによらず、値をマスクする |
| U-store-and-logging-hardening-011 | ロガー | monkey・author・clientKey など、秘密でないキー名は、誤ってマスクしない |
| U-store-and-logging-hardening-012 | ロガー | フィールドが time・level・message を上書きしても、ログの値が保たれ、フィールドは fields に退避する |
| U-store-and-logging-hardening-013 | ロガー | 子ロガーの固定の項目が予約キーと衝突しても、上書きしない |
| U-store-and-logging-hardening-014 | ロガー | Buffer・Uint8Array・ArrayBuffer は、中身を展開せず、バイト数だけを出力する |

U-store-and-logging-hardening-009 は、ファイルの権限（モード）を確かめるため、Windows では実行しない（`it.skipIf(process.platform === 'win32')`）。

## `tests/unit/backend/infrastructure/web-push-library-sender.test.ts`

### 概要

Web Push の送信（ライブラリ web-push の呼び出し）の単体テスト。 ライブラリを偽物に差し替え、渡す宛先・本文・オプション（有効期限・緊急度・待ち時間・VAPID）と、 結果の変換（2xx 以外のエラーは、状態コードとして返す。それ以外の例外は、そのまま投げる）を確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-web-push-library-sender-001 | Web Push の送信（ライブラリの呼び出し） | 購読・本文・オプション（有効期限・緊急度・待ち時間・VAPID）を渡し、状態コードを返す |
| U-web-push-library-sender-002 | Web Push の送信（ライブラリの呼び出し） | 鍵・本文がない（以前の購読）ときは、宛先だけの購読と、本文なし（null）を渡す |
| U-web-push-library-sender-003 | Web Push の送信（ライブラリの呼び出し） | プッシュサービスが 2xx 以外を返した（ライブラリが WebPushError を投げた）ときは、例外にせず、状態コードを返す |
| U-web-push-library-sender-004 | Web Push の送信（ライブラリの呼び出し） | 接続できない・設定の誤り（WebPushError 以外の例外）は、そのまま投げる |
| U-web-push-library-sender-005 | Web Push の送信: 接続の直前のアドレス検査 | 宛先の名前が内部のアドレス（〈…〉）に解決されたら、接続せずに ADDRESS_BLOCKED で失敗する |
| U-web-push-library-sender-006 | Web Push の送信: 接続の直前のアドレス検査 | 名前の解決に失敗したときは、その失敗のまま（ADDRESS_BLOCKED にしない） |
| U-web-push-library-sender-007 | Web Push の送信: 接続の直前のアドレス検査 | 送信のたびに、検査つきの agent を、オプションに渡す |
| U-web-push-library-sender-008 | ライブラリ（実物）に渡す値の形式 | 実在の形式の VAPID 鍵・購読の鍵で、本文を暗号化し、VAPID の署名・有効期限・緊急度つきのリクエストを組み立てられる（送信はしない） |

## `tests/unit/backend/infrastructure/web-push-notifier.test.ts`

### 概要

Web Push の実配信（NotifierPort の実装。ADR-0019 の D-36・D-38）の単体テスト。 実際のプッシュサービスには送らず、送信の関数の偽物で、送る内容（宛先・本文・有効期限・VAPID）と、結果の扱い （購読が無効・一時的な失敗・秘密鍵の未設定）、秘密情報・宛先がエラーメッセージに出ないことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-web-push-notifier-001 | Web Push の実配信: 送る内容 | 購読の宛先・鍵へ、通知の見出し・本文・識別子を送る。VAPID（連絡先・公開鍵・秘密鍵）と、有効期限・緊急度を付ける |
| U-web-push-notifier-002 | Web Push の実配信: 送る内容 | 見出しは、通知の種別（〈…〉）の表示名（〈…〉） |
| U-web-push-notifier-003 | Web Push の実配信: 送る内容 | 鍵を持たない購読（鍵の保存より前に登録した購読）には、本文なしで送る（端末は、既定の文言で表示する） |
| U-web-push-notifier-004 | Web Push の実配信: 送る内容 | 長いメッセージは、本文の上限に収まるよう、切り詰める（送信の上限を超えない） |
| U-web-push-notifier-005 | Web Push の実配信: 送る内容 | 有効期限（秒）は、そのまま渡す。負の値は 0 にする（すでに期限切れ） |
| U-web-push-notifier-006 | Web Push の実配信: 結果の扱い | HTTP 〈…〉 は、配信できた |
| U-web-push-notifier-007 | Web Push の実配信: 結果の扱い | HTTP 〈…〉（購読の解除・期限切れ）は、購読が無効（SUBSCRIPTION_GONE） |
| U-web-push-notifier-008 | Web Push の実配信: 結果の扱い | HTTP 〈…〉 は、一時的な失敗（再送の対象） |
| U-web-push-notifier-009 | Web Push の実配信: 結果の扱い | HTTP 〈…〉（鍵・連絡先の問題）も、失敗として扱う。メッセージに、設定の確認を促す |
| U-web-push-notifier-010 | Web Push の実配信: 結果の扱い | HTTP 〈…〉 は、再送する失敗（retryable） |
| U-web-push-notifier-011 | Web Push の実配信: 結果の扱い | HTTP 413（本文が大きすぎる）は、再送しない失敗。メッセージは、状態コードだけで、宛先・内部の情報を含めない |
| U-web-push-notifier-012 | Web Push の実配信: 結果の扱い | 接続できない・タイムアウトなどの例外は、再送する失敗（retryable） |
| U-web-push-notifier-013 | Web Push の実配信: 結果の扱い | 内部のアドレスに解決されて止めた送信は、一時的な失敗（再送）のまま。ログに、理由の種類（ADDRESS_BLOCKED）を記録し、宛先は含めない |
| U-web-push-notifier-014 | Web Push の実配信: 結果の扱い | 接続できない・タイムアウトなどの例外は、一時的な失敗。メッセージに、例外の内容・宛先を含めない |
| U-web-push-notifier-015 | Web Push の実配信: 秘密鍵 | 秘密鍵が未設定なら、送らずに、一時的な失敗にする（設定後の再送で、届く）。メッセージに、設定の場所を示す |
| U-web-push-notifier-016 | Web Push の実配信: 秘密鍵 | 秘密鍵の読み取りに失敗したら、一時的な失敗にする。メッセージに、読み取りの例外の内容を含めない |
| U-web-push-notifier-017 | Web Push の実配信: 秘密鍵 | エラーのメッセージに、秘密鍵・購読の鍵を含めない |
| U-web-push-notifier-018 | Web Push の実配信: テスト通知（deliverTest。SC-15-2） | 購読の宛先・鍵へ、テスト通知の本文を送る。通知の記録（通知の識別子）は、持たない。VAPID と有効期限を付ける |
| U-web-push-notifier-019 | Web Push の実配信: テスト通知（deliverTest。SC-15-2） | 鍵を持たない購読には、本文なしで送る |
| U-web-push-notifier-020 | Web Push の実配信: テスト通知（deliverTest。SC-15-2） | HTTP 〈…〉 は、購読が無効（SUBSCRIPTION_GONE） |
| U-web-push-notifier-021 | Web Push の実配信: テスト通知（deliverTest。SC-15-2） | HTTP 503・例外・秘密鍵の未設定は、配信の失敗（NotificationDeliveryError）。メッセージに、宛先・鍵を含めない |

## `tests/unit/backend/infrastructure/web-push-timeout-order.test.ts`

### 概要

Web Push の時間切れの順序の単体テスト。 web-push ライブラリは中止の信号（AbortSignal）を受けないため、進行中の通信は、ライブラリの時間切れが止める。 外側の時間切れが先に来て、通信が残らないよう、ライブラリの時間切れが短いことを確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-web-push-timeout-order-001 | Web Push の時間切れの順序 | ライブラリの時間切れ（送信 1 回）は、配信全体の時間切れ（通知サービスの ioTimeoutMs）より短い |

