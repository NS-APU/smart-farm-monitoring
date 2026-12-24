# 単体・結合テストの仕様: バックエンド: アプリケーション層

目的: バックエンド: アプリケーション層の単体・結合テスト（Vitest）の、対象のコード・概要・関連する UC・テストの検証内容を示す。テスト名・グループは、テストのコードと一致させる。

## `tests/unit/backend/application/api-route-time-limit.test.ts`

### 概要

API の経路（手動の取り込み実行・連携の接続テスト）の時間制限の単体テスト。 API の Lambda の上限（29 秒）と、画面の待ち時間の上限（20 秒）より短く収まるよう、「1 回の通信のタイムアウト × 試行回数 + 再試行の待ち」を検査する。 ジョブの経路の設定は、別に持つ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-api-route-time-limit-001 | API の経路の時間制限 | 手動の取り込み実行の一覧の取得は、最悪でも、画面の上限（20 秒）より短く、Lambda の上限（29 秒）に収まる |
| U-api-route-time-limit-002 | API の経路の時間制限 | 連携の接続テストの通信のタイムアウトは、画面の上限（20 秒）より短い |
| U-api-route-time-limit-003 | API の経路の時間制限 | ジョブの経路の設定（30 秒・3 回・待ち 1 秒の基準）は、API の経路と別に、変えずに持つ |

## `tests/unit/backend/application/audit-service-failure.test.ts`

### 概要

変更履歴の記録（`AuditService.record`）が失敗したときの単体テスト。失敗は、例外を投げず、`error` ログに 1 回残す。ログには、操作の種類・対象の種類・対象の ID・エラーを含め、変更前後の値を含めない。対象のコード: `src/backend/application/audit/audit-service.ts`。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-audit-service-failure-001 | 変更履歴の記録の失敗 | 記録に失敗しても、例外を投げず、ログ（error）に 1 回だけ残す |
| U-audit-service-failure-002 | 変更履歴の記録の失敗 | ログに、変更前後の値を含めない |
| U-audit-service-failure-003 | 変更履歴の記録の失敗 | Error でない失敗でも、例外を投げない |
| U-audit-service-failure-004 | 変更履歴の記録の失敗 | 記録の補助（作成・修正・削除）の経由でも、例外を投げない |

## `tests/unit/backend/application/audit-recorder.test.ts`

### 概要

変更履歴の記録の補助（`createAuditRecorder`）の単体テスト。作成・修正・削除の 3 つの操作が、正しい操作・対象の種類・対象の ID・変更者・変更前後で、`record` を呼ぶ。作成は変更前を、削除は変更後を、持たない（キーごと渡さない）。対象のコード: `src/backend/application/audit/audit-recorder.ts`。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-audit-recorder-001 | createAuditRecorder | 作成を、変更後だけで記録する（変更前のキーを持たない） |
| U-audit-recorder-002 | createAuditRecorder | 修正を、変更前と変更後で記録する |
| U-audit-recorder-003 | createAuditRecorder | 削除を、変更前だけで記録する（変更後のキーを持たない） |
| U-audit-recorder-004 | createAuditRecorder | 対象の種類は、作成時に指定したものを使う |

## `tests/unit/backend/application/auth.test.ts`

### 対象のコード

- `src/backend/application/auth/access-policy.ts`（認可の方針。ロール定義から権限を引く。`createAccessPolicy`、`DEFAULT_ROLE_CONFIG`）
- `src/backend/application/auth/auth-service.ts`（認証サービス。認証のポートの応答を API の応答の形に変換する。`createAuthService`）

### 概要

認可の方針（ロール → 権限）と、認証サービスの単体テスト。認証のポートは、スタブにする（外側の層に依存しない）。describe は 2 つ（認可の方針、認証サービス）。

- 認証サービスのテストは、認証のポート（`login`・`refresh`・`logout`・`revokeSessionsOf`・`verifyAccessToken`）を `vi.fn` のスタブにする。アクセストークンの有効期限は 2026-10-09T03:30:00Z、リフレッシュトークンの有効期限は 2026-10-16T03:00:00Z、利用者は user-1（ロール viewer。mustChangePassword は false）。`verifyAccessToken` は、トークンが 'valid' のときだけ利用者を返し、それ以外は null を返す。
- 時計の固定はない（時計を使う処理は検証しない）。

### 関連する UC

UC-13（認証サービス）。ロール（認可の方針）は、UC-14 のユーザーのロールの前提。

### テスト詳細

#### 認可の方針（ロール → 権限）

| ID                     | テスト名                                  | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-auth-001 | ロールに割り当てた権限だけを持つ          | 前提: ロール admin（権限 user:manage・criteria:edit）と、viewer（権限なし）の方針。操作: `permissionsOf`・`can`・`roleIds` を呼ぶ。期待結果: `permissionsOf('admin')` は ['user:manage','criteria:edit']。`can('admin','user:manage')` は true。`can('admin','equipment:manage')`（割り当てていない権限）は false。`can('viewer','user:manage')` は false。`roleIds` は ['admin','viewer']。 |
| U-auth-002 | 未知のロールは、権限を持たない            | 前提: 同じ方針。操作: 'admin'・'unknown'・'toString' で `isKnownRole`、'unknown' で `permissionsOf`・`can` を呼ぶ。期待結果: `isKnownRole('admin')` は true。'unknown' は false。'toString'（Object のプロトタイプにある名前）も false。`permissionsOf('unknown')` は []。`can('unknown','user:manage')` は false。                                                                            |
| U-auth-003 | 既定は、管理者（全権限）と一般（手動入力のみ）の 2 ロール | 前提: `DEFAULT_ROLE_CONFIG` から方針を作る。操作: `roleIds`・`roleOptions`・`permissionsOf` を呼ぶ。期待結果: `roleIds` は ['admin', 'general']。`roleOptions` は 管理者（admin）・一般（general）。`permissionsOf('admin')` は `PERMISSIONS`（全権限）。`permissionsOf('general')` は ['manual-entry:write']。 |
| U-auth-004 | 既定のロールに、農作業者（worker）はない。以前のロールの値は、未知のロールとして、権限を持たない | 前提: 同じ方針。操作: `isKnownRole('worker')`・`permissionsOf('worker')`。期待結果: false・[]。 |
| U-auth-005 | 取り込みの状況・ログの閲覧の権限（ingestion:read）は、管理者だけが持つ | 前提: 同じ方針。操作: `can('admin', 'ingestion:read')`・`can('general', 'ingestion:read')`。期待結果: true・false。`PERMISSIONS` に `ingestion:read` を含む。 |

#### 認証サービス

| ID                     | テスト名                                                             | 検証内容（前提・操作・期待結果）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U-auth-006 | ログイン・更新の応答に、有効期限（ISO 8601）と、ロールの権限を含める | 前提: ロール viewer（権限 audit:read）の方針。ポートのスタブは、セッション（トークン 'a'・'r'）を返す。操作: `login('user-1','pw','client')` と `refresh('r')` を呼ぶ。期待結果: ログインの応答は、accessToken 'a'、refreshToken 'r'、accessTokenExpiresAt '2026-10-09T03:30:00.000Z'、refreshTokenExpiresAt '2026-10-16T03:00:00.000Z'（Date を ISO 8601 の文字列に変換）、user {userId 'user-1'、userName 'ユーザー'、role 'viewer'、permissions ['audit:read']、mustChangePassword false} と等しい。更新の応答はログインの応答と等しい。ポートの `login` が `{userId:'user-1', password:'pw'}` と 'client' で呼ばれた。 |
| U-auth-007 | 有効なトークンから、権限つきの利用者を返す。無効なトークンは null    | 前提: 同じ。操作: `authenticate('valid')` と `authenticate('invalid')` を呼ぶ。期待結果: 'valid' は、userId 'user-1'、permissions ['audit:read'] を含む。'invalid' は null。                                                                                                                                                                                                                                                                                                                                                                                                                     |
| U-auth-008 | ログアウトを、認証のポートへ伝える                                   | 前提: 同じ。操作: `logout('a', 利用者 ID)` を呼ぶ。期待結果: ポートの `logout` が引数 'a' で呼ばれ、ポートの `verifyAccessToken` は呼ばれない（二重に検証しない）。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## `tests/unit/backend/application/auto-target.test.ts`

### 概要

自動取り込みの対象の判定（ADR-0016 の D-12。設備ごとの有効・無効は ADR-0031）の単体テスト。 ロボット・センサーは、自動取り込みが有効（省略は有効）で、取得先がある（設備ごとのファイルパスを持つ。ファイルサーバーは HTTP。ADR-0023）とき、 自動取り込みの対象。対象でない設備（手動のみの運用）は、「古い」「未取得」の警告を出さない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-auto-target-001 | 自動取り込みの対象 | ファイルパスがあり、自動取り込みの指定がなければ（有効）、対象 |
| U-auto-target-002 | 自動取り込みの対象 | 自動取り込みを有効にしていて、ファイルパスがあれば、対象 |
| U-auto-target-003 | 自動取り込みの対象 | 自動取り込みを無効にした設備は、ファイルパスがあっても、対象でない（手動のみ） |
| U-auto-target-004 | 自動取り込みの対象 | 同じ種別でも、設備ごとに決まる（一方を無効にしても、他方は対象） |
| U-auto-target-005 | 自動取り込みの対象 | 設備にファイルパスがなければ、有効でも、対象でない（取得されない） |
| U-auto-target-006 | 自動取り込みの対象 | ハウスは、対象でない |

## `tests/unit/backend/application/coverage-equipment.test.ts`

### 概要

データ連携率を数える設備と、スロットの長さ・登録日時（`coverageEquipmentOf`）、手動入力を数え始める下限（`coverageManualSinceOf`）の単体テスト。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-coverage-equipment-001 | coverageEquipmentOf | ハウスは、配下のロボット・センサーを、設備ごとの「古い」の基準（既定: 3 分・15 分）で並べる。ハウス自身は含めない |
| U-coverage-equipment-002 | coverageEquipmentOf | 取得間隔を指定した設備は、その間隔 × 倍数（最低 3 分）にする |
| U-coverage-equipment-003 | coverageEquipmentOf | 削除済みの配下の設備は、並べない |
| U-coverage-equipment-004 | coverageEquipmentOf | 自動取り込みを無効にした設備は、並べない（手動入力だけの設備） |
| U-coverage-equipment-005 | coverageEquipmentOf | 配下の設備がすべて無効のハウスは、空 |
| U-coverage-equipment-006 | coverageEquipmentOf | 設備を直接選んだときは、その設備だけ。無効なら空 |
| U-coverage-equipment-007 | coverageEquipmentOf | 設備のないハウスは空（基準のないハウス自身は、除かれる） |
| U-coverage-equipment-008 | coverageEquipmentOf: 設備の登録日時 | 設備の作成日時を、登録日時として持たせる（設備ごとに別の日時） |
| U-coverage-equipment-009 | coverageManualSinceOf: 手動入力を数え始める下限 | ハウスは、ハウス自身と配下の設備のうち、最も早い登録日時 |
| U-coverage-equipment-010 | coverageManualSinceOf: 手動入力を数え始める下限 | 自動取り込みを無効にした設備も含める。削除済みの配下の設備は含めない |
| U-coverage-equipment-011 | coverageManualSinceOf: 手動入力を数え始める下限 | 設備を直接選んだときは、その設備の登録日時 |

## `tests/unit/backend/application/criteria-admin-service.test.ts`

### 概要

判断基準の編集サービス（UC-19。FR-5.7・FR-5.8）の単体テスト。ローカルのリポジトリで直接組み立て、検証・版の進み方・変更履歴・評価の状態（ADR-0014）・最終変更者の表示名を確かめる。変更履歴・評価は記録するスタブ。時計は固定。版の条件（同時の更新の検出）は、`criteria-admin-service-version.test.ts` が検証する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-admin-service-001 | 判断基準の編集サービス: 更新 | 指標の違反（不足・未知・重複）は、検証エラー。保存・変更履歴・評価のいずれもしない |
| U-criteria-admin-service-002 | 判断基準の編集サービス: 更新 | 版が DEFAULT → CUSTOM-1 → CUSTOM-2 と進み、変更者・日時が付く |
| U-criteria-admin-service-003 | 判断基準の編集サービス: 更新 | 変更履歴に、変更前（既定値）と変更後を残す |
| U-criteria-admin-service-004 | 判断基準の編集サービス: 更新 | 評価の状態: 同期では、評価して DONE。後回し（deferred）では、評価せず DEFERRED |
| U-criteria-admin-service-005 | 判断基準の編集サービス: 更新 | 評価に失敗しても、保存の結果は変わらない（失敗はログに残す） |
| U-criteria-admin-service-006 | 判断基準の編集サービス: 既定値へ戻す | 変更後の判断基準を消して既定値へ戻し、変更履歴に、変更前後を残す |
| U-criteria-admin-service-007 | 判断基準の編集サービス: 既定値へ戻す | 後回し（deferred）では、評価せず DEFERRED |
| U-criteria-admin-service-008 | 判断基準の編集サービス: 最終変更者の表示名（SC-07-7） | 現在のユーザー名を付ける。改名すると、新しい名前で出る |
| U-criteria-admin-service-009 | 判断基準の編集サービス: 最終変更者の表示名（SC-07-7） | 削除済みの利用者は、表示名の項目を出さない（ユーザー ID は残る） |
| U-criteria-admin-service-010 | 判断基準の編集サービス: 最終変更者の表示名（SC-07-7） | 最終変更者がいない（既定値）ときは、利用者の一覧を読まない |

## `tests/unit/backend/application/criteria-admin-service-version.test.ts`

### 概要

判断基準の更新・既定値へ戻す操作の、版の条件（同時の更新の検出）。 画面が読んだ版（expectedVersion）と、いまの版が違えば、保存せず 409。保存時には、読んだ版を条件にする（読んだあと、保存の前に入った更新を、上書きしない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-criteria-admin-service-version-001 | 判断基準の更新の版の条件 | 読んだ版（既定値の版）のままなら更新でき、版が CUSTOM-1 になる |
| U-criteria-admin-service-version-002 | 判断基準の更新の版の条件 | 読んだ版と、いまの版が違えば、競合（409）。保存も、変更履歴の記録も、しない |
| U-criteria-admin-service-version-003 | 判断基準の更新の版の条件 | 既定値へ戻す: 読んだ版と違えば、競合（409）で、残す。一致すれば、戻る |
| U-criteria-admin-service-version-004 | 判断基準の更新の版の条件 | 読んだ版の指定がなくても、保存時に、読んだ版を条件にする（読んだあとの更新を、上書きしない） |

## `tests/unit/backend/application/equipment-deletion-service.test.ts`

### 概要

設備の削除（D-28）のジョブ（JB-05）の本体: 設備のデータを削除し、残すものを残す。 削除が終わるまで（削除中）、設備の記録は削除済みで残る。取り込み・評価の実行中の書き込みを掃除するため、 一度削除したあと、待ってから、もう一度削除して、設備の記録を消す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-equipment-deletion-service-001 | 設備の削除ジョブ | 削除の要求で、削除中の記録（データの削除中）が残り、画面に出す一覧に、設備の名前が出る |
| U-equipment-deletion-service-002 | 設備の削除ジョブ | 1 回目: 設備のデータを削除し、残すものを残す。設備の記録は、削除済みのまま残り、掃除の待ちになる |
| U-equipment-deletion-service-003 | 設備の削除ジョブ | 掃除の待ちの間は、何もしない。待ちを過ぎたら、もう一度削除し（実行中の書き込みを掃除）、設備の記録と要求を消して、削除の記録（件数）を残す |
| U-equipment-deletion-service-004 | 設備の削除ジョブ | ハウスの削除: 配下のロボット・センサーも削除し、ハウスの閲覧の割り当ても削除する |
| U-equipment-deletion-service-005 | 設備の削除ジョブ | 途中で失敗したら、エラーの種類だけを記録して、次の実行で続きから削除する（再実行できる） |
| U-equipment-deletion-service-006 | 設備の削除ジョブ | 1 回の実行の時間の上限を超えたら、途中で止め、次の実行で、続きから削除する（観測値が多いとき） |
| U-equipment-deletion-service-007 | 設備の削除ジョブ | 削除の記録（変更履歴）が失敗しても、削除は完了し、ほかの設備の削除も続く |

## `tests/unit/backend/application/facility-scope.test.ts`

### 概要

閲覧範囲の判定（ADR-0013）の単体テスト。 管理者（権限 `equipment:view-all`）は全設備。ほかは、ハウスごとの割り当て（`facilityAccess`）に、ユーザーが含まれる ハウスと、その配下のロボット・センサー。存在しない・削除済みの設備は、範囲に含めない。割り当てがなければ、何も閲覧できない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-facility-scope-001 | 閲覧範囲の判定（ハウスごとの割り当て） | 全設備を閲覧する権限（equipment:view-all）がある利用者（管理者）は、全設備（割り当てを見ない） |
| U-facility-scope-002 | 閲覧範囲の判定（ハウスごとの割り当て） | 割り当てたハウスと、その配下のロボット・センサーだけを閲覧できる。ほかのハウスは、閲覧できない |
| U-facility-scope-003 | 閲覧範囲の判定（ハウスごとの割り当て） | 割り当てがない一般ユーザーは、何も閲覧できない（安全側）。ほかのユーザーの割り当ては、影響しない |
| U-facility-scope-004 | 閲覧範囲の判定（ハウスごとの割り当て） | 複数のハウスを割り当てると、その全部を閲覧できる |
| U-facility-scope-005 | 閲覧範囲の判定（ハウスごとの割り当て） | 削除済みのハウス・存在しないハウスの割り当ては、無効（範囲に含めない）。削除済みの配下の設備も、含めない |
| U-facility-scope-006 | 閲覧範囲の判定（ハウスごとの割り当て） | 割り当ての変更は、次の判定から反映される（キャッシュしない） |
| U-facility-scope-007 | 設備の階層の絞り込み | 管理者は、そのまま。一般は、閲覧できるハウス（と配下）だけ。割り当てがなければ、空 |

## `tests/unit/backend/application/federation-admin-service.test.ts`

### 概要

連携先の設定のユースケース（SC-11。ADR-0024）の単体テスト。 設定の取得・更新（変更履歴。接続先の値は、残さない）、連携を有効にしたとき既存の設備を積む、接続の確認。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-federation-admin-service-001 | 連携先の設定の取得 | 方式・既定の設定（無効）・接続先の状態（未設定）を返す |
| U-federation-admin-service-002 | 連携先の設定の取得 | 接続先を保存したあとは、設定済みと接続先の URL を返す |
| U-federation-admin-service-003 | 連携先の設定の更新 | 設定と接続先を保存し、更新後の内容を返す。接続先を省略すると、保存済みの接続先を保つ |
| U-federation-admin-service-004 | 連携先の設定の更新 | 変更履歴に、設定の変更前後と、接続先を更新したこと（値は、含めない）を残す |
| U-federation-admin-service-005 | 連携先の設定の更新 | 接続先を省略したときは、接続先の変更履歴を残さない |
| U-federation-admin-service-006 | 連携先の設定の更新 | 接続先が未設定のままでは、有効にできない（検証エラー） |
| U-federation-admin-service-007 | 連携先の設定の更新 | 無効のままなら、接続先がなくても、保存できる |
| U-federation-admin-service-008 | 連携先の設定の更新 | 連携を無効 → 有効にしたとき、既存の設備を連携キューに積む。すでに有効・無効にするときは、積まない |
| U-federation-admin-service-009 | 連携先の設定の更新 | 不正な接続先は、検証エラー（保存しない。値は、メッセージに含めない） |
| U-federation-admin-service-010 | 接続の確認 | 保存済みの接続先・テナント・context で、確認する（無効のときも、確認できる） |
| U-federation-admin-service-011 | 接続の確認 | 確認の失敗は、そのまま（失敗の理由）返す |
| U-federation-admin-service-012 | 接続の確認 | 接続先が未設定なら、確認せずに、その旨を返す |
| U-federation-admin-service-013 | 接続の確認 | モックの環境では、確認せずに、その旨を返す |

## `tests/unit/backend/application/federation-connection-store.test.ts`

### 概要

農業情報基盤の連携先の設定の保管（ADR-0024）の単体テスト。 接続先は、秘密情報（SecretPort）。状態には、URL を含める。テナント名・context の URL・有効／無効は、通常の設定。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-federation-connection-store-001 | 連携先の設定の保管 | 何も設定していなければ、接続先がなく（undefined）、設定は、既定（テナント smart_farm_monitoring・無効） |
| U-federation-connection-store-002 | 連携先の設定の保管 | 接続先は、秘密情報として保管し、設定の保管（通常の設定）には、含めない。状態（describe）には、設定済みと URL を示す |
| U-federation-connection-store-003 | 連携先の設定の保管 | 接続先と設定がそろえば、接続を返す（接続先は、プロトコル・ホスト・ポート・基準のパスに分ける） |
| U-federation-connection-store-004 | 連携先の設定の保管 | 無効のときも、接続先と設定を返す（enabled: false。送るかは、アダプタが決める） |
| U-federation-connection-store-005 | 連携先の設定の保管 | 不正な接続先・設定は、保存しない（検証エラー） |
| U-federation-connection-store-006 | 連携先の設定の保管 | 保管した接続先が読めない形（壊れている）なら、接続なし（undefined）として扱う |
| U-federation-connection-store-007 | 連携先の設定の保管 | 保管した設定が読めない形なら、既定に戻して扱う |
| U-federation-connection-store-008 | 連携先の設定の保管 | context の URL の既定は、ブランチではなく、リリースのタグ（vX.Y.Z）の URL |
| U-federation-connection-store-009 | 連携先の設定の保管 | context の URL の既定のタグは、package.json のバージョンと同じ（リリースで、一緒に更新する） |

## `tests/unit/backend/application/federation-enqueue-roundtrips.test.ts`

### 概要

連携キューに積むときの、設備の取得の往復の削減の単体テスト。 同じ設備は 1 回だけ取得し、全設備を積むときは、読んだ設備を使って、設備ごとの取得をしない。 結果（項目に付くハウス）は、変えない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-federation-enqueue-roundtrips-001 | 連携に積むときの設備の取得 | 同じ設備の観測値は、1 回の取得で、ハウスを決める（観測値が複数あっても、設備ごとに 1 回） |
| U-federation-enqueue-roundtrips-002 | 連携に積むときの設備の取得 | 全設備を積むときは、読んだ設備を使い、設備ごとの取得をしない。設備を取り出す呼び出しは分割代入でも動く |

## `tests/unit/backend/application/file-server-credentials.test.ts`

### 概要

ファイルサーバーの認証情報（ADR-0022）の単体テスト。 秘密情報の値（SecretPort）から、認証方式に合わせた、リクエストのヘッダーを組み立てる。値は、エラーに含めない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-file-server-credentials-001 | 秘密情報の参照名（設備ごと） | 設備ごとに、file-server/equipment/<設備 ID のハッシュ（16 進 32 文字）>。同じ設備 ID は、常に同じ参照名 |
| U-file-server-credentials-002 | 秘密情報の参照名（設備ごと） | 設備 ID は、大文字・100 文字まででも、参照名にできる（設備 ID そのものは、参照名に含めない） |
| U-file-server-credentials-003 | 認証のヘッダーの組み立て | NONE: ヘッダーなし。値は、読まなくてよい |
| U-file-server-credentials-004 | 認証のヘッダーの組み立て | BASIC: JSON {"username","password"} を、Authorization: Basic にする |
| U-file-server-credentials-005 | 認証のヘッダーの組み立て | BASIC: パスワードには、: を含められる。ユーザー名には、含められない（Basic 認証の仕様） |
| U-file-server-credentials-006 | 認証のヘッダーの組み立て | BASIC: 〈…〉 は、CREDENTIALS_INVALID |
| U-file-server-credentials-007 | 認証のヘッダーの組み立て | BEARER: トークンを、Authorization: Bearer にする（前後の空白は、取り除く） |
| U-file-server-credentials-008 | 認証のヘッダーの組み立て | API_KEY: 指定のヘッダー名に、API キーを入れる |
| U-file-server-credentials-009 | 認証のヘッダーの組み立て | 〈…〉: 値が未設定なら、CREDENTIALS_MISSING |
| U-file-server-credentials-010 | 認証のヘッダーの組み立て | BEARER・API_KEY: 〈…〉 は、CREDENTIALS_INVALID |
| U-file-server-credentials-011 | 認証のヘッダーの組み立て | エラーに、値を含めない |

## `tests/unit/backend/application/hosted-file-server.test.ts`

### 概要

自前のファイルサーバー（ADR-0027）の中核（createHostedFileServer）の単体テスト。 認証（読み取り用・書き込み用のトークン）・メソッド・ファイルパス・大きさ・JSON の検査・ログに秘密情報が出ないことを確かめる。 保管先・秘密情報は、メモリの実装（実際の S3・パラメータストアには、接続しない）。トークンは、明らかにダミーの値。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-hosted-file-server-001 | GET・HEAD（読み取り用のトークン） | GET: 置かれたファイルの内容を返す（JSON。Last-Modified・ETag つき。キャッシュしない） |
| U-hosted-file-server-002 | GET・HEAD（読み取り用のトークン） | HEAD: ヘッダーだけ（本文なし）。GET と同じヘッダーを返す |
| U-hosted-file-server-003 | GET・HEAD（読み取り用のトークン） | ファイルがなければ 404（GET・HEAD とも） |
| U-hosted-file-server-004 | GET・HEAD（読み取り用のトークン） | 形式が正しくないパスは、存在しない扱い（404）。上の階層への移動・エスケープ・空のパスも同じ |
| U-hosted-file-server-005 | PUT（書き込み用のトークン） | JSON のファイルを置く（204）。置いたファイルは、読み取り用のトークンで読める。上書きすると、新しい内容になる |
| U-hosted-file-server-006 | PUT（書き込み用のトークン） | 設備ごとのパスに、それぞれ置く（別のパスのファイルは、変わらない） |
| U-hosted-file-server-007 | PUT（書き込み用のトークン） | 大きさの上限（1 MiB）ちょうどは置ける。1 バイトでも超えたら 413（置かない） |
| U-hosted-file-server-008 | PUT（書き込み用のトークン） | JSON として読めない内容・空・UTF-8 でない内容は 400。置かず、すでにあるファイルを残す |
| U-hosted-file-server-009 | PUT（書き込み用のトークン） | 形式が正しくないパスには置けない（400） |
| U-hosted-file-server-010 | 認証 | トークンがない・違う・形式が違うときは 401（WWW-Authenticate を示す）。ファイルの内容を含めない |
| U-hosted-file-server-011 | 認証 | スキームは、大文字・小文字を区別しない |
| U-hosted-file-server-012 | 認証 | 読み取り用のトークンでは、置けない。書き込み用のトークンでは、読めない（権限を分ける） |
| U-hosted-file-server-013 | 認証 | 認証の失敗は、置く検査（大きさ・JSON・パス）より先。認証されない相手に、検査の結果を知らせない |
| U-hosted-file-server-014 | 認証 | トークンが未設定のあいだは、すべてのリクエストを拒否する（空のトークンで、通らない） |
| U-hosted-file-server-015 | 認証 | ローテーション: 値をカンマで 2 つ並べると、どちらでも通る（前後の空白は無視。3 つ目以降は無効） |
| U-hosted-file-server-016 | 認証 | 秘密情報（パラメータストア）を読めないときは 503（認証の失敗と区別する） |
| U-hosted-file-server-017 | メソッドと障害 | GET・HEAD・PUT 以外は 405（Allow を示す）。認証より先に判定する |
| U-hosted-file-server-018 | メソッドと障害 | メソッドは、大文字・小文字を区別しない |
| U-hosted-file-server-019 | メソッドと障害 | 保管先の障害は 503（読み取り・書き込みとも）。内容・パスを含めない |
| U-hosted-file-server-020 | ログ | トークン・本文・パスを、ログに出さない（認証の失敗・障害・置いた結果） |
| U-hosted-file-server-021 | 保管先の応答・失敗の形 | 保管先が ETag を返さなければ、ETag のヘッダーを付けない（Last-Modified は付ける） |
| U-hosted-file-server-022 | 保管先の応答・失敗の形 | Error でない値が投げられても、503（ログには、種類が分からない旨だけを出す。値は出さない） |

## `tests/unit/backend/application/ingestion-due-scope.test.ts`

### 概要

設備ごとの取得間隔の判定（`application/ingestion/due-scope.ts`。ADR-0016 の D-11）の単体テスト。 取得間隔は、設備の最終の開始から数える。記録のない設備は、間隔が来ている。定期の起動の時刻のずれ（5 秒）は、間隔が来たものとして扱う。自動取り込みの対象でない設備は、実行の対象にしない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-due-scope-001 | isIntervalDue: 取得間隔が来ているか | 最終の開始の記録がなければ、来ている |
| U-ingestion-due-scope-002 | isIntervalDue: 取得間隔が来ているか | 間隔に満たなければ、来ていない |
| U-ingestion-due-scope-003 | isIntervalDue: 取得間隔が来ているか | 間隔の許容（5 秒）の境界: 5 秒前までは来ているとし、それより前は来ていない |
| U-ingestion-due-scope-004 | isIntervalDue: 取得間隔が来ているか | 間隔を過ぎていれば、来ている |
| U-ingestion-due-scope-005 | isIntervalDue: 取得間隔が来ているか | 取得間隔の未設定は、種別の既定（ロボット 1 分・センサー 5 分）で判定する |
| U-ingestion-due-scope-006 | isIntervalDue: 取得間隔が来ているか | 間隔のないハウスは、1 分として判定する |
| U-ingestion-due-scope-007 | dueScopeOf: 取得間隔が来た設備 | 間隔が来た設備だけの識別子を返す |
| U-ingestion-due-scope-008 | dueScopeOf: 取得間隔が来た設備 | 記録のない設備は、来ているとして含める |
| U-ingestion-due-scope-009 | dueScopeOf: 取得間隔が来た設備 | 間隔が来た設備がなければ、undefined（実行しない） |
| U-ingestion-due-scope-010 | dueScopeOf: 取得間隔が来た設備 | 自動取り込みの対象でない設備（無効・ファイルパスなし・ハウス）は、間隔が来ていても含めない |

## `tests/unit/backend/application/ingestion-equipment-failures.test.ts`

### 概要

一覧を取得できなかったファイルの、設備ごとの失敗（`application/ingestion/equipment-failures.ts`。ADR-0026）の単体テスト。 失敗を、ファイルのパスの持ち主（設備）に結びつけ（`failuresByEquipment`）、通知の理由の文言にする（`equipmentFailureReason`）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-equipment-failures-001 | failuresByEquipment: 設備ごとの失敗 | ファイルのパスの持ち主の設備に結びつけ、設備 ID の順に並べる |
| U-ingestion-equipment-failures-002 | failuresByEquipment: 設備ごとの失敗 | 持ち主のいないパスの失敗は、含めない |
| U-ingestion-equipment-failures-003 | failuresByEquipment: 設備ごとの失敗 | 失敗がなければ空 |
| U-ingestion-equipment-failures-004 | failuresByEquipment: 設備ごとの失敗 | 同じ設備の失敗が重なれば、後のものを残す |
| U-ingestion-equipment-failures-005 | equipmentFailureReason: 通知の理由 | 設備の名前と、固定の理由を並べる |
| U-ingestion-equipment-failures-006 | equipmentFailureReason: 通知の理由 | 3 件までは、すべて表示する |
| U-ingestion-equipment-failures-007 | equipmentFailureReason: 通知の理由 | 3 件を超えた分は、「ほか N 件」にする |
| U-ingestion-equipment-failures-008 | equipmentFailureReason: 通知の理由 | 名前が分からない設備は、設備 ID を表示する |

## `tests/unit/backend/application/ingestion-equipment-index.test.ts`

### 概要

設備の対応表の読み出し（`application/ingestion/equipment-index.ts`）の単体テスト。 取り込み元と同じ種別・削除されていない設備だけを対象に、ハウスの決め方と、ファイルのパスの持ち主を確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-equipment-index-001 | loadEquipmentIndex: 設備の対応表 | 取り込み元と同じ種別で、削除されていない設備だけを対象にする（削除済みも読んだうえで除く） |
| U-ingestion-equipment-index-002 | loadEquipmentIndex: 設備の対応表 | センサーの取り込み元では、センサーだけを対象にする |
| U-ingestion-equipment-index-003 | loadEquipmentIndex: 設備の対応表 | ハウスは、親のハウスがあればそれ、なければ設備自身 |
| U-ingestion-equipment-index-004 | loadEquipmentIndex: 設備の対応表 | 設備 ID の順に見て、同じパスを共有する設備は、先の設備を持ち主にする。パスのない設備は、含めない |

## `tests/unit/backend/application/ingestion-file-inspection.test.ts`

### 概要

取り込み用ファイルの検査（`application/ingestion/file-inspection.ts`。何も保存しない）の単体テスト。 読めない理由（空・形式違い・計測日時なし）と、取り込みで「欠損」「不正」になる項目の警告を確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-file-inspection-001 | createFileInspector: ファイルの検査 | 空のファイルは、置けない理由「ファイルが空です」にする（読み取りも、定義の読み出しもしない） |
| U-ingestion-file-inspection-002 | createFileInspector: ファイルの検査 | 形式が仕様と異なれば、版を示して、置けない理由にする。形式の違い以外のエラーは、そのまま投げる |
| U-ingestion-file-inspection-003 | createFileInspector: ファイルの検査 | 計測日時が読み取れなければ（記録なし・日時が不正）、置けない理由にする |
| U-ingestion-file-inspection-004 | createFileInspector: ファイルの検査 | 読み取れたら、計測日時と項目数を返す。警告はなし |
| U-ingestion-file-inspection-005 | createFileInspector: ファイルの検査 | 値がない項目・範囲外の項目は、項目名つきの警告にする（値は載せない） |
| U-ingestion-file-inspection-006 | createFileInspector: ファイルの検査 | 取り込み元がない・取り込みの定義がないときは、設定の誤りとして投げる |

## `tests/unit/backend/application/ingestion-file-listing.test.ts`

### 概要

ファイル一覧の取得と再試行（`application/ingestion/file-listing.ts`。NFR-4.4、ADR-0026）の単体テスト。 間隔を広げた再試行・設備ごとの失敗の再試行・上限と期限による打ち切り・想定外のエラーの扱いを確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-file-listing-001 | createFileLister: listFilesWithRetry | 取得できたら、更新日時の古い順（同じなら ID の順）に並べて、再試行しない |
| U-ingestion-file-listing-002 | createFileLister: listFilesWithRetry | 接続できないときは、間隔を倍にしながら再試行し、取得できたら成功にする |
| U-ingestion-file-listing-003 | createFileLister: listFilesWithRetry | 試行の回数を使い切っても取得できなければ、失敗（最後のエラーと試行回数）にする |
| U-ingestion-file-listing-004 | createFileLister: listFilesWithRetry | 一部の設備のパスだけ失敗したときは、失敗したパスだけを再試行し、前の結果に足す |
| U-ingestion-file-listing-005 | createFileLister: listFilesWithRetry | 再試行しても失敗が続く設備は、失敗として返す（取得できたファイルは残す） |
| U-ingestion-file-listing-006 | createFileLister: listFilesWithRetry | 一部の設備の再試行が、一覧そのものの失敗になったときは、再試行したパスを失敗のままにする |
| U-ingestion-file-listing-007 | createFileLister: listFilesWithRetry | 取得できたあとの想定外のエラー（接続の失敗以外）は、全体の失敗として伝える |
| U-ingestion-file-listing-008 | createFileLister: listFilesWithRetry | 期限に達していれば、一度も試行せずに、失敗（接続できない）にする |
| U-ingestion-file-listing-009 | createFileLister: listFilesWithRetry | 期限が再試行の待ちの途中に来たら、そこで再試行をやめる |
| U-ingestion-file-listing-010 | createFileLister: listFilesWithRetry | 通信の上限（ioTimeoutMs）を超えて応答がなければ、接続できなかったものとして扱う |

## `tests/unit/backend/application/ingestion-log-writer.test.ts`

### 概要

取り込みログの書き出しと、設備ごとの最終の実行の記録（`application/ingestion/ingestion-log-writer.ts`。ADR-0016 の D-48）の単体テスト。 ログの形（設備ごと・取り込み元単位・持ち越し・設備ごとの失敗）と、最終の実行の結果を確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-log-writer-001 | createIngestionLogWriter: writeLog | 識別子・開始と終了の日時・版を付けて 1 件書く。設備・エラー内容・ハウスがなければ、項目ごと省く |
| U-ingestion-log-writer-002 | createIngestionLogWriter: writeLog | 設備・エラー内容・ハウスごとの結果があれば、そのまま残す |
| U-ingestion-log-writer-003 | createIngestionLogWriter: writeCarryOverLog | 取り込み元単位の一部成功として、持ち越したことを残す。版は、取り込みの定義があるときだけ付ける |
| U-ingestion-log-writer-004 | createIngestionLogWriter: writeRunLogs | 新しいデータがあった設備・取り込めなかった設備ごとに 1 件。空振りの設備は残さない |
| U-ingestion-log-writer-005 | createIngestionLogWriter: writeRunLogs | 失敗したファイルがある設備は、失敗のハウスの結果にする。ハウスが分からない設備は、ハウスの項目を持たない |
| U-ingestion-log-writer-006 | createIngestionLogWriter: writeRunLogs | 設備に結びつかない結果は、取り込み元単位で 1 件（失敗したファイルがあれば失敗、なければ一部成功）。なければ書かない |
| U-ingestion-log-writer-007 | createIngestionLogWriter: recordEquipmentRuns | 設備ごとに、結果と、新しいデータの有無を、1 回の書き込みで記録する |
| U-ingestion-log-writer-008 | createIngestionLogWriter: recordEquipmentRuns | 集計がない（実行そのものの失敗）・一覧を取得できなかった設備は、失敗にする |
| U-ingestion-log-writer-009 | createIngestionLogWriter: writeEquipmentFailureLogs | 設備ごとに、失敗のログを 1 件ずつ。理由は、エラーの文言。ハウスが分かれば、ハウスの結果も付ける |

## `tests/unit/backend/application/ingestion-observation-mapper.test.ts`

### 概要

パース結果から観測値への変換（`application/ingestion/observation-mapper.ts`。副作用なし）の単体テスト。 定義にない項目・値の欠損・不正な値・設備に結びつかない・計測日時が読めない場合の、観測値と、却下の件数・理由の内訳を確認する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-observation-mapper-001 | toObservations: 観測値への変換 | 正常な項目は、品質 VALID の観測値になり、版・ファイル・受信日時を持つ |
| U-ingestion-observation-mapper-002 | toObservations: 観測値への変換 | 値が null の項目は、値を持たない MISSING の観測値になり、却下に数える（MISSING は却下の品質） |
| U-ingestion-observation-mapper-003 | toObservations: 観測値への変換 | 値が型・範囲に合わない項目は、不正（INVALID）の観測値として保存し、却下に数える（値は残す） |
| U-ingestion-observation-mapper-004 | toObservations: 観測値への変換 | 値が数値でも文字列でもない不正な値は、値を残さない（null） |
| U-ingestion-observation-mapper-005 | toObservations: 観測値への変換 | 定義にない項目は、観測値にせず、設備ごとの却下と、定義にない項目の数に数える |
| U-ingestion-observation-mapper-006 | toObservations: 観測値への変換 | 受信が計測より基準（遅れ）を超えて遅い項目は、LATE になる（却下ではない） |
| U-ingestion-observation-mapper-007 | toObservations: 観測値への変換 | 計測日時が、許容を超えて未来の項目は、不正（INVALID）になる |
| U-ingestion-observation-mapper-008 | toObservations: 観測値への変換 | 設備に結びつかない記録は、観測値を作らず、「設備に結びつかない」として却下 1 件に数える |
| U-ingestion-observation-mapper-009 | toObservations: 観測値への変換 | 記録の計測日時が日時として読めなければ、観測値を作らず、「計測日時が読めない」として却下 1 件に数える |
| U-ingestion-observation-mapper-010 | toObservations: 観測値への変換 | プロファイルが記録を読めなかった（記録なし・却下 1）ときは、「計測日時が読めない」の 1 件になる |
| U-ingestion-observation-mapper-011 | toObservations: 観測値への変換 | 見つからなかった項目（missingFields）は、そのまま返す。なければ空 |
| U-ingestion-observation-mapper-012 | toObservations: 観測値への変換 | 設備が決まらない記録は、計測日時が読めなくても、「設備に結びつかない」だけを数える |

## `tests/unit/backend/application/ingestion-settings.test.ts`

### 概要

取り込み設定の読み出しの単体テスト。 保存済みの設定にある FormatProfile の識別子 environment-sensor-csv は、読み出すときに、environment-sensor-json へ読み替える（保存の移行は、要らない）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-settings-001 | 取り込み設定の既定 | 保存がなければ、ロボットは robot-json、環境センサーは environment-sensor-json を使う |
| U-ingestion-settings-002 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | environment-sensor-csv は、environment-sensor-json として読む。ほかの項目は、変えない |
| U-ingestion-settings-003 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | 以前に保存された、取り込み元ごとの取得間隔は、読み込むときに無視する（取得間隔は、設備ごと）。保存し直すと、残らない |
| U-ingestion-settings-008 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | 以前に保存された、取り込み元ごとの有効／無効（isEnabled）は、読み込むときに無視する（自動取り込みの有効／無効は、設備ごと。ADR-0031）。保存し直すと、残らない |
| U-ingestion-settings-004 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | 以前に保存された、取り込み元の共通の接続（connection）・接続設定の参照名（connectionRef）は、読み込むときに無視する（接続は、設備ごと）。保存し直すと、残らない |
| U-ingestion-settings-005 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | 保存がなければ、既定の取り込み元は、接続・接続設定の参照名を持たない |
| U-ingestion-settings-006 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | 読み替えた設定を保存し直しても、新しい識別子になる（旧い識別子は、残らない） |
| U-ingestion-settings-007 | 保存済みの設定の、旧い FormatProfile の識別子の読み替え | 未知の識別子は、そのまま（読み替えない） |

## `tests/unit/backend/application/ingestion-source-order.test.ts`

### 概要

取り込み元の実行順（`application/ingestion/source-order.ts`）・設備指定の対象の検査（`equipment-scope.ts`）・接続テスト（`connection-test.ts`）の単体テスト。 取り込み元は、最後の開始が古い順（未取得の設備を持つものが最優先、自動取り込みの対象がないものは最後）に並べる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-source-order-001 | orderByOldestStart: 取り込み元の実行順 | 最後の開始が古い取り込み元を先にする |
| U-ingestion-source-order-002 | orderByOldestStart: 取り込み元の実行順 | 一度も開始していない設備を持つ取り込み元が、最優先。同じなら、元の順 |
| U-ingestion-source-order-003 | orderByOldestStart: 取り込み元の実行順 | 自動取り込みの対象の設備（ファイルのパスあり）を持たない取り込み元は、最後にする |
| U-ingestion-source-order-004 | orderByOldestStart: 取り込み元の実行順 | 読み出しに失敗したときは、並べ替えず、元の順を返す |
| U-ingestion-source-order-005 | singleEquipmentScope: 設備を指定した取り込みの対象 | 取り込み元と同じ種別で、ファイルのパスがある設備は、その設備だけの集合にする |
| U-ingestion-source-order-006 | singleEquipmentScope: 設備を指定した取り込みの対象 | 設備がない・削除済みなら、NOT_FOUND |
| U-ingestion-source-order-007 | singleEquipmentScope: 設備を指定した取り込みの対象 | 取り込み元と違う種別・ファイルのパスなしは、入力の誤り |
| U-ingestion-source-order-008 | runConnectionTest: 接続テスト | 成功したら、接続できたと返す |
| U-ingestion-source-order-009 | runConnectionTest: 接続テスト | 理由が分かる失敗は、理由を示す。それ以外の失敗は、理由なし |
| U-ingestion-source-order-010 | runConnectionTest: 接続テスト | 時間切れも、失敗として返す（内部の文言は載せない） |

## `tests/unit/backend/application/ingestion-stop-detector.test.ts`

### 概要

取り込みの失敗の通知（`application/ingestion/ingestion-failure-notifier.ts`）と、データ取得の停止の検知（`application/ingestion/ingestion-stop-detector.ts`。ADR-0016 の D-12、ADR-0019 の D-38）の単体テスト。 停止は、設備ごとの基準（取得間隔 × 倍数、最低 3 分）を超えて自動取り込みの受信がない設備。自動取り込みの対象外・未取得の設備は対象にしない。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-ingestion-stop-detector-001 | createStopDetector: データ取得の停止の検知 | 設備ごとの基準（間隔 10 分 × 3 = 30 分）を超えた設備を、停止として通知する |
| U-ingestion-stop-detector-002 | createStopDetector: データ取得の停止の検知 | 止まった設備の名前は先頭の 3 つまで示し、残りは「ほか N 件」にする。設備 ID の順に並べる |
| U-ingestion-stop-detector-003 | createStopDetector: データ取得の停止の検知 | 自動取り込みの対象外（無効・取得先なし）、削除済み、未取得の設備は、対象にしない |
| U-ingestion-stop-detector-004 | createStopDetector: データ取得の停止の検知 | 取り込み元の種別と違う設備（センサー）は、その取り込み元（ロボット）の停止に数えない |
| U-ingestion-stop-detector-005 | createStopDetector: データ取得の停止の検知 | 停止している設備がなければ通知せず、回復した項目を消す（取り込み元の全範囲。situation は STOPPED） |
| U-ingestion-stop-detector-006 | createStopDetector: データ取得の停止の検知 | 停止中の項目は、消さない項目（activeKeys）として渡す |
| U-ingestion-stop-detector-007 | createStopDetector: データ取得の停止の検知 | 通知の失敗は、検知の結果に影響させず、ログに残して、回復の消去は続ける |
| U-ingestion-stop-detector-008 | createStopDetector: データ取得の停止の検知 | 設定が無効なら、何も読まず、通知もしない |
| U-ingestion-stop-detector-009 | createStopDetector: データ取得の停止の検知 | 読み始めた設備の一覧が失敗したときは、静かに終わる。一覧を渡さないときは、失敗を投げる |
| U-ingestion-stop-detector-010 | createFailureNotifier: 取り込み失敗の通知と、回復した項目の消去 | 取り込み元の表示名・理由・項目・設備を、通知に渡す。設備の指定は、省略すると空 |
| U-ingestion-stop-detector-011 | createFailureNotifier: 取り込み失敗の通知と、回復した項目の消去 | 通知の失敗は、投げずに、ログに残す |
| U-ingestion-stop-detector-012 | createFailureNotifier: 取り込み失敗の通知と、回復した項目の消去 | 回復の消去は、situation の既定が FAILURE。失敗は、投げずに、ログに残す |

## `tests/unit/backend/application/job-execution.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-job-execution-001 | ジョブの排他の実行 | ロックを取れたら、ジョブを実行して、結果を返す。終わったら、ロックを解放する |
| U-job-execution-002 | ジョブの排他の実行 | 同じジョブが実行中なら、実行せずに終える（二重の取り込み・配信を避ける）。別のジョブは、実行できる |
| U-job-execution-003 | ジョブの排他の実行 | 時間の予算（期限）を渡すと、ジョブに渡す。渡さなければ、ジョブにも、期限を渡さない |
| U-job-execution-004 | ジョブの排他の実行 | ジョブが失敗しても、エラーを呼び出し元へ伝え、ロックは解放する（次の実行を、期限まで待たせない） |
| U-job-execution-005 | ジョブの排他の実行 | ロックの解放に失敗しても、ジョブの結果（成功）を隠さず、警告を残す |
| U-job-execution-006 | ジョブの排他の実行 | ロックの解放に失敗しても、ジョブの失敗は、そのまま伝える（解放の失敗で、置き換えない） |

## `tests/unit/backend/application/job-time-budget.test.ts`

### 概要

ジョブの時間の予算（期限）の単体テスト。期限の計算と、「通信の上限 × 試行回数 × 取り込み元の数」が、ジョブ Lambda のタイムアウトに収まる関係を検査する。収まらない場合（ファイルが多い・応答しない設備が多い）は、期限の仕組みで救う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-job-time-budget-001 | ジョブの期限 | 期限は、残り時間から、安全の余裕を引いた時刻。期限の時刻に達したら、達したと判定する |
| U-job-time-budget-002 | ジョブの期限 | 期限がなければ（ローカル・手動の実行・テスト）、達しない。残り時間は無制限（undefined） |
| U-job-time-budget-003 | ジョブの期限 | 期限までの残り時間は、0 以上（期限を過ぎたら 0。通信の中止の信号の期限に使える） |
| U-job-time-budget-004 | ジョブの期限 | 残り時間が余裕より短ければ、作った時点で、期限に達している |
| U-job-time-budget-005 | ジョブの時間の関係（通信の上限 × 試行回数 × 取り込み元の数 < タイムアウト） | ジョブ Lambda のタイムアウトは 300 秒。ロックの期限は、タイムアウトより長い |
| U-job-time-budget-006 | ジョブの時間の関係（通信の上限 × 試行回数 × 取り込み元の数 < タイムアウト） | 既定の取り込み元のすべてが、一覧の取得で、最悪の時間（上限 × 試行回数 + 再試行の待ち）を使っても、期限（タイムアウト - 余裕）に収まる |
| U-job-time-budget-007 | ジョブの時間の関係（通信の上限 × 試行回数 × 取り込み元の数 < タイムアウト） | ファイルの読み取り（1 回の上限 30 秒）まで含めると、取り込み元の数・ファイルの数しだいで、タイムアウトを超えうる。その場合は、期限が救う（余裕は、タイムアウトより十分短い） |

## `tests/unit/backend/application/scheduler-when-idle.test.ts`

### 概要

スケジューラの `whenIdle`（進行中の `tick` の完了を、上限つきで待つ）の単体テスト。ローカルのサーバーの停止処理が、実行中のジョブを待ってからデータを書き出すために使う。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-scheduler-when-idle-001 | スケジューラの whenIdle | 進行中の tick がなければ、すぐ true を返す |
| U-scheduler-when-idle-002 | スケジューラの whenIdle | 進行中の tick が上限内に完了したら、完了を待って true を返す |
| U-scheduler-when-idle-003 | スケジューラの whenIdle | 進行中の tick が上限を超えても完了しなければ、false を返す |
| U-scheduler-when-idle-004 | スケジューラの whenIdle | 待っても、stop と tick の動作は変わらない（停止後も tick を呼べる） |

## `tests/unit/backend/application/notification-delivery-bounds.test.ts`

### 概要

Web Push の配信ジョブ（JB-04）の上限の単体テスト。1 回の実行で配信を試みる通知の件数の上限・ジョブの期限・購読ごとの配信の並列数の上限を確かめる。上限・期限で残した通知は、欠落せず、次の実行で、古い順に配信される。

### 詳細を持たないテスト

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-notification-delivery-bounds-001 | 配信ジョブの上限（JB-04） | 配信を試みる通知の件数の上限を超えた分は、次の実行に回し、何回かの実行で、すべて 1 回ずつ配信する（欠落・重複なし） |
| U-notification-delivery-bounds-002 | 配信ジョブの上限（JB-04） | ジョブの期限に達していたら、配信せずに終わる（通知は残り、期限のない次の実行で配信する） |
| U-notification-delivery-bounds-003 | 配信ジョブの上限（JB-04） | 期限に余裕があれば、すべて配信する |
| U-notification-delivery-bounds-004 | 配信ジョブの上限（JB-04） | 再送を待っている通知（次の試行の前）は、件数の上限に数えない。新しい通知の配信が、止まらない |
| U-notification-delivery-bounds-005 | 配信ジョブの上限（JB-04） | 1 つの通知の購読ごとの配信は、並列（上限つき）。すべての購読に、1 回ずつ配信する |

## `tests/unit/backend/application/push-payload.test.ts`

### 概要

Web Push の本文（通知の見出し・本文・識別子）の単体テスト。形式は、共有のスキーマ（PushPayloadSchema）に合わせる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-push-payload-001 | buildPushPayload | 種別の表示名を見出しに、メッセージを本文に、通知の識別子を付ける。共有のスキーマ（PushPayloadSchema）に適合する |
| U-push-payload-002 | buildPushPayload | 上限（300 文字）ちょうどは、そのまま。超えると、末尾を「…」にして、上限に収める |
| U-push-payload-003 | buildPushPayload: 評価の種類 | 本文の先頭近くにある評価の種類（［現在］・［期間の評価］）は、上限を超えて切り詰めても、残る |
| U-push-payload-004 | buildTestPushPayload（テスト通知の本文。SC-15-2） | 見出しは「テスト通知」。通知の識別子は、固定の `test`（通知の記録に結び付かない）。共有のスキーマ（PushPayloadSchema）に適合する |

## `tests/unit/backend/application/push-subscription-service.test.ts`

### 概要

Web Push の購読のユースケース（UC-23。SC-15）の単体テスト。 購読が無効になったことの判定（SC-15-6）と、テスト通知（SC-15-2。宛先は自分のこの端末だけ・1 分に 1 回まで）を確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-push-subscription-service-001 | 購読が無効になったことの判定（status の isInvalidated。SC-15-6） | 端末（endpoint）を指定: その端末の購読が、自動で無効にされていれば true。有効・記録なし・解除した（記録を消した）端末は false |
| U-push-subscription-service-002 | 購読が無効になったことの判定（status の isInvalidated。SC-15-6） | もう一度有効にする（同じ端末で購読し直す）と、無効になったことの表示は消える |
| U-push-subscription-service-003 | 購読が無効になったことの判定（status の isInvalidated。SC-15-6） | 端末を指定しない: 有効な購読がなく、無効にされた購読がある利用者だけ true（この端末が、ブラウザの側で購読を失ったとき） |
| U-push-subscription-service-004 | 購読が無効になったことの判定（status の isInvalidated。SC-15-6） | 購読がない利用者は false |
| U-push-subscription-service-005 | テスト通知（sendTest。SC-15-2） | 自分のこの端末（購読）だけへ送る。ほかの端末・利用者には送らない。短い有効期限（TTL）を付ける |
| U-push-subscription-service-006 | テスト通知（sendTest。SC-15-2） | この端末が有効でない（購読がない）なら NOT_FOUND。送らない。ほかの利用者の購読の宛先を指定しても、同じ |
| U-push-subscription-service-007 | テスト通知（sendTest。SC-15-2） | 無効にされた購読（配信の結果で、自動で無効になった）なら CONFLICT。送らない |
| U-push-subscription-service-008 | テスト通知（sendTest。SC-15-2） | 1 分に 1 回まで: 1 分以内の再送は RATE_LIMITED（あと何秒かを示す）。送らない。1 分たてば、また送れる |
| U-push-subscription-service-009 | テスト通知（sendTest。SC-15-2） | 制限は、端末（購読）ごと。別の端末・別の利用者には、影響しない |
| U-push-subscription-service-010 | テスト通知（sendTest。SC-15-2） | 制限の記録は、購読の記録に残る（複数のサーバーの実行環境でも守る）。購読し直しても、1 分以内は送れない |
| U-push-subscription-service-011 | テスト通知（sendTest。SC-15-2） | 配信サービスが購読を無効（解除・期限切れ）と返したら、購読を無効にし、CONFLICT（もう一度有効にするよう促す） |
| U-push-subscription-service-012 | テスト通知（sendTest。SC-15-2） | 配信に失敗したら SERVICE_UNAVAILABLE（内部の情報を含まない）。失敗でも、1 分の制限に数える（配信サービスへ連打しない） |
| U-push-subscription-service-013 | テスト通知（sendTest。SC-15-2） | 応答がなければ（タイムアウト）、SERVICE_UNAVAILABLE |

## `tests/unit/backend/application/reevaluate-affected-on-write.test.ts`

### 概要

手動入力の保存の後の評価の更新（`reevaluateAffectedOnWrite`。ADR-0014）の単体テスト。`sync` は影響した設備を評価して `DONE`、`deferred` は「現在」だけを評価して `CURRENT`。失敗しても例外にせず、ログに残す（`sync` は `DONE`、`deferred` は `DEFERRED`）。対象のコード: `src/backend/application/evaluation/reevaluate-safely.ts`。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-reevaluate-affected-on-write-001 | reevaluateAffectedOnWrite | sync: 影響した設備を評価し、DONE を返す |
| U-reevaluate-affected-on-write-002 | reevaluateAffectedOnWrite | sync: 評価に失敗しても、ログに残して DONE を返す |
| U-reevaluate-affected-on-write-003 | reevaluateAffectedOnWrite | deferred: 「現在」だけを評価し、CURRENT を返す |
| U-reevaluate-affected-on-write-004 | reevaluateAffectedOnWrite | deferred: 「現在」の評価に失敗したら、ログに残して DEFERRED を返す |

## `tests/unit/backend/application/routing-file-source.test.ts`

### 概要

HTTP のファイルサーバーのファイルソース（ADR-0022・ADR-0025・ADR-0026）の単体テスト。 設備ごとの接続・認証情報（秘密情報）から認証のヘッダーを組み立て、設備ごとのファイルパス（ADR-0023）で、 接続テスト・一覧・取得をする。接続のない設備・取り込み元の設定がない場合の扱いも検証する。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-routing-file-source-001 | 設備に接続がない場合・取り込み元の設定がない場合 | 一覧は、取得の対象の設備（種別が合い、ファイルパスを持つ設備）がなければ、何も問い合わせず、空 |
| U-routing-file-source-002 | 設備に接続がない場合・取り込み元の設定がない場合 | 一覧は、取得の対象の設備があれば、NOT_CONFIGURED（paths で絞った対象があるときも） |
| U-routing-file-source-003 | 設備に接続がない場合・取り込み元の設定がない場合 | 取得は、NOT_FOUND（ファイルが見つかりません） |
| U-routing-file-source-004 | 設備に接続がない場合・取り込み元の設定がない場合 | 取り込み元の設定がない（未知の識別子）は、2 つの操作とも、「取り込み元がありません」で利用できない |
| U-routing-file-source-005 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 秘密情報から認証のヘッダーを組み立てて、接続テストをする |
| U-routing-file-source-006 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 認証なし（NONE）は、秘密情報を読まずに、接続テストをする |
| U-routing-file-source-007 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 秘密情報が未設定なら、接続せずに、CREDENTIALS_MISSING |
| U-routing-file-source-008 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 秘密情報を読み出せないとき（保管先の障害）は、CREDENTIALS_UNAVAILABLE（値・内部の情報を含めない） |
| U-routing-file-source-009 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 認証に失敗したら、秘密情報を取り直して（キャッシュを使わない）、値が変わっていれば、1 度だけ再試行する |
| U-routing-file-source-010 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 認証に失敗し、取り直しても値が同じなら、再試行せずに、AUTH_FAILED |
| U-routing-file-source-011 | 接続方式 HTTP: 設備の接続テスト（testEquipment） | 認証以外の失敗は、そのまま伝える（再試行しない） |
| U-routing-file-source-012 | 接続方式 HTTP: 一覧 | ファイルパスが設定された設備ごとに、ファイル（識別子はファイルパス・名前は最後の区間）を、更新日時の古い順に返す。同じ更新日時は、識別子の順 |
| U-routing-file-source-013 | 接続方式 HTTP: 一覧 | ファイルパスを指定すると、その設備のファイルだけを問い合わせて、返す（設備ごとの取得間隔のため）。指定のない設備のファイルは、問い合わせない |
| U-routing-file-source-014 | 接続方式 HTTP: 一覧 | ファイルパスの指定が空なら、何も問い合わせず、空の一覧。設備にないパスは、無視する |
| U-routing-file-source-015 | 接続方式 HTTP: 一覧 | 更新日時・大きさを示さないサーバーは、更新日時を 1970 年（書き換え直後とみなさない）、大きさを 0 として返す |
| U-routing-file-source-016 | 接続方式 HTTP: 一覧 | ファイルが見つからない設備は、一覧から除く（ほかの設備のファイルは、返す）。それ以外の失敗は、一覧全体の失敗 |
| U-routing-file-source-017 | 接続方式 HTTP: 一覧 | ファイルパスが設定された設備がなければ、空の一覧（接続しない） |
| U-routing-file-source-018 | 接続方式 HTTP: 一覧 | 取り込み元の種別（ロボット・センサー）に合う設備だけを対象にする |
| U-routing-file-source-019 | 接続方式 HTTP: 一覧 | 認証のヘッダーを付ける。認証に失敗したら、秘密情報を取り直して、値が変わっていれば、1 度だけ再試行する |
| U-routing-file-source-020 | 接続方式 HTTP: 一覧 | 秘密情報が未設定なら、接続せずに、CREDENTIALS_MISSING |
| U-routing-file-source-021 | 接続方式 HTTP: 取得 | 一覧に出るファイルの識別子（ファイルパス）で、内容を取得する。大きさの上限と、接続設定を渡す |
| U-routing-file-source-022 | 接続方式 HTTP: 取得 | 設備のファイルパスにない識別子は、取得せずに、NOT_FOUND（任意のパスを取得させない） |
| U-routing-file-source-023 | 接続方式 HTTP: 取得 | 認証に失敗したら、秘密情報を取り直して、値が変わっていれば、1 度だけ再試行する。値が同じなら、再試行せずに AUTH_FAILED |
| U-routing-file-source-024 | 接続方式 HTTP: 取得 | 取得の失敗（大きすぎる・見つからない）は、そのまま伝える |
| U-routing-file-source-025 | 設備ごとの接続（ADR-0026） > 接続の解決 | 設備ごとに、その設備の接続の接続先を使う（一覧・取得・設備の接続テスト） |
| U-routing-file-source-026 | 設備ごとの接続（ADR-0026） > 接続の解決 | 設備の接続があれば、その設備のファイルを一覧・取得できる |
| U-routing-file-source-027 | 設備ごとの接続（ADR-0026） > 接続の解決 | 設備に接続がない設備は、NOT_CONFIGURED（指定がなければ、最初の失敗を投げる）。その設備のファイルは、取得しない |
| U-routing-file-source-028 | 設備ごとの接続（ADR-0026） > 接続の解決 | 設備ごとの接続の一覧は、1 回の操作で、1 回だけ読む（設備の数だけ読まない） |
| U-routing-file-source-029 | 設備ごとの接続（ADR-0026） > 認証情報 | 設備の接続は、設備ごとの認証情報（設備ごとの参照名）を使う。設備ごとに値が違う |
| U-routing-file-source-030 | 設備ごとの接続（ADR-0026） > 認証情報 | 設備の接続の認証情報が未設定なら、以前の取り込み元の認証情報（file-server/<取り込み元>）にはフォールバックせず、CREDENTIALS_MISSING |
| U-routing-file-source-031 | 設備ごとの接続（ADR-0026） > 認証情報 | 認証に失敗したときの取り直しも、設備ごとの参照名で読む（取得・設備の接続テスト） |
| U-routing-file-source-032 | 設備ごとの接続（ADR-0026） > 一覧: 設備ごとの失敗 | onFailure があれば、失敗した設備のファイルを一覧から除き、失敗（パス・理由）を渡して、ほかの設備を続ける |
| U-routing-file-source-033 | 設備ごとの接続（ADR-0026） > 一覧: 設備ごとの失敗 | 見つからないファイルは、失敗として渡さない（一覧から除くだけ）。onFailure がなければ、最初の失敗を投げる |
| U-routing-file-source-034 | 設備ごとの接続（ADR-0026） > 一覧: 設備ごとの失敗 | 接続が解決できない設備（NOT_CONFIGURED）も、設備ごとの失敗として渡す。paths で絞ったときは、その設備だけ |
| U-routing-file-source-035 | 設備ごとの接続（ADR-0026） > 一覧: 設備ごとの失敗 | FileSourceUnavailableError でない想定外のエラーは、onFailure があっても、投げる（握りつぶさない） |
| U-routing-file-source-036 | 設備ごとの接続（ADR-0026） > 設備の接続テスト（testEquipment） | その設備のファイルパスに、設備の接続・認証情報で、接続する。ほかの設備には、接続しない |
| U-routing-file-source-037 | 設備ごとの接続（ADR-0026） > 設備の接続テスト（testEquipment） | 設備に接続がなければ、接続せずに、NOT_CONFIGURED（取り込み元の設定がない場合も） |
| U-routing-file-source-038 | 設備ごとの接続（ADR-0026） > 設備の接続テスト（testEquipment） | ファイルパスのない設備・ロボットでもセンサーでもない設備は、接続せずに、NO_FILE_PATH |
| U-routing-file-source-039 | 設備ごとの接続（ADR-0026） > 設備の接続テスト（testEquipment） | 設備がない・削除済みの設備は、「設備がありません」で利用できない（理由つきの失敗ではない） |
| U-routing-file-source-040 | 設備ごとの接続（ADR-0026） > 設備の接続テスト（testEquipment） | 認証に失敗し、取り直しても値が同じなら、AUTH_FAILED（センサーも、その設備の接続・認証情報を使う） |
| U-routing-file-source-041 | 中止の信号と、認証情報の取得の時間制限 | 一覧の取得に渡した中止の信号を、設備への要求に引き継ぐ |
| U-routing-file-source-042 | 中止の信号と、認証情報の取得の時間制限 | 一覧の取得の途中で中止されたら、残りの設備には要求を送らず、OperationTimeoutError で失敗する |
| U-routing-file-source-043 | 中止の信号と、認証情報の取得の時間制限 | 認証情報の取得が時間内に終わらなければ、認証情報を読み出せない失敗にし、要求は送らない |
| U-routing-file-source-044 | 中止の信号と、認証情報の取得の時間制限 | 呼び出し元の中止の信号が中止されたら、認証情報の取得を打ち切り、OperationTimeoutError で失敗する |
| U-routing-file-source-045 | 1 回の実行の間だけ、設定・設備・接続を保つ（往復の削減） | 同じ範囲の、一覧と取得（ファイルごと）は、設定・設備・接続を 1 回ずつだけ読む |
| U-routing-file-source-046 | 1 回の実行の間だけ、設定・設備・接続を保つ（往復の削減） | 範囲を指定しなければ、これまでどおり、呼び出しごとに読む |
| U-routing-file-source-047 | 1 回の実行の間だけ、設定・設備・接続を保つ（往復の削減） | 範囲をまたいでは保たない（次の実行は、読み直す。設定の変更が、次の実行で反映される） |
| U-routing-file-source-048 | 1 回の実行の間だけ、設定・設備・接続を保つ（往復の削減） | 読み取りに失敗した結果は保たない（同じ範囲の次の呼び出しは、読み直す） |

## `tests/unit/backend/application/scope-member-order.test.ts`

### 概要

ハウスの配下の設備の並び（`memberEquipmentOf`）の単体テスト。並びは、作成日時順（同じなら ID の昇順）。ハウスの結果・推移で、同じ悪さの設備のうち先頭を採る規則の土台。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-scope-member-order-001 | memberEquipmentOf | 一覧の順や ID の昇順ではなく、作成日時の早い順に並べる |
| U-scope-member-order-002 | memberEquipmentOf | 作成日時が同じときは、ID の昇順 |
| U-scope-member-order-003 | memberEquipmentOf | 渡した一覧の順は、変えない |

## `tests/unit/backend/application/secret-reference.test.ts`

### 概要

秘密情報の参照名の検証（D-55）の単体テスト。パラメータストアのパスになるため、形式を限る。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-secret-reference-001 | 秘密情報の参照名 | 正しい形式: 〈…〉 |
| U-secret-reference-002 | 秘密情報の参照名 | 不正: 〈…〉 |
| U-secret-reference-003 | 秘密情報の参照名 | 境界: 1 階層 64 文字・4 階層は、有効 |
| U-secret-reference-004 | 秘密情報の参照名 | 不正な参照名のエラーは、参照名の値を、メッセージに含めない（秘密の値を誤って渡した場合に、出ないように） |

## `tests/unit/backend/application/simulation-scenario.test.ts`

### 概要

シミュレーションのシナリオの単体テスト。シナリオの検証（時間帯・ステータスコード・値の範囲）・ある時刻の状態・累積の積み上げ（日本時間の 0 時でリセット）・センサーの値の補間を確かめる。合成データだけ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-simulation-scenario-001 | 時刻の表記（minutesOf） | HH:MM を、0 時からの分に直す。24:00 は、1440（一日の終わり） |
| U-simulation-scenario-002 | 時刻の表記（minutesOf） | 形式が正しくない表記は、エラー |
| U-simulation-scenario-003 | シナリオの検証（parseScenario） | 内蔵の標準シナリオは、検証を通る（ロボットは一日を隙間なく覆い、センサーの値は範囲の内側） |
| U-simulation-scenario-004 | シナリオの検証（parseScenario） | 最小のシナリオは通る |
| U-simulation-scenario-005 | シナリオの検証（parseScenario） | ロボットの時間帯に、隙間・重なり・逆順があると、エラー（一日を、隙間なく覆う） |
| U-simulation-scenario-006 | シナリオの検証（parseScenario） | 設備を限定した時間帯（equipment）どうしが重なると、エラー。重ならなければ通る |
| U-simulation-scenario-007 | シナリオの検証（parseScenario） | ステータスコードの形式（英大文字・数字・アンダースコア）・活動の種類・収穫の速さの範囲が正しくないと、エラー |
| U-simulation-scenario-008 | シナリオの検証（parseScenario） | センサーの値が、データ定義の範囲の外・時刻が増えない・点が 1 つだけ・項目が欠けていると、エラー |
| U-simulation-scenario-009 | シナリオの検証（parseScenario） | 名前の形式が正しくない・余分な項目があると、エラー |
| U-simulation-scenario-010 | ある時刻の、ロボットの状態（robotStateAt） | 標準シナリオ: 夜は電源なし（待機中。時間は加算しない）・06:00 に稼働開始・ピークは収穫中 |
| U-simulation-scenario-011 | ある時刻の、ロボットの状態（robotStateAt） | 時間帯の境界は、開始を含み、終了を含まない（11:00 は待機） |
| U-simulation-scenario-012 | ある時刻の、ロボットの状態（robotStateAt） | 異常と復旧・バッテリー不足は、1 台目だけ（equipment: [1]）。2 台目は、同じ時刻も、収穫を続ける |
| U-simulation-scenario-013 | ある時刻の、ロボットの状態（robotStateAt） | 収穫中でない時間帯は、1 果実あたりの収穫時間が null。収穫中は、数値 |
| U-simulation-scenario-014 | ある時刻の、ロボットの状態（robotStateAt） | 一日（1440 分）を超えた時刻は、日の中の時刻に直す（翌日の 08:00 も、収穫中） |
| U-simulation-scenario-015 | 累積の積み上げ（advanceRobotTotals） | 収穫中の 1 時間で、収穫数・稼働時間・収穫稼働時間が増える（走行停止時間は、2% だけ）。待機時間は増えない |
| U-simulation-scenario-016 | 累積の積み上げ（advanceRobotTotals） | 速さの係数（設備ごとのばらつき）は、収穫数だけに掛かる |
| U-simulation-scenario-017 | 累積の積み上げ（advanceRobotTotals） | 日本時間の 0 時（一日の終わり）で、累積を 0 に戻す。そのあとの分だけが、新しい日の値になる |
| U-simulation-scenario-018 | 累積の積み上げ（advanceRobotTotals） | 活動ごとの積み上げ: 待機（稼働・待機）・走行（稼働だけ）・停止（稼働・走行停止）・電源なし（なし） |
| U-simulation-scenario-019 | 累積の積み上げ（advanceRobotTotals） | 時刻が進まない（同じ時刻・逆戻り）ときは、何も足さない |
| U-simulation-scenario-020 | 累積の積み上げ（advanceRobotTotals） | 標準シナリオの一日を通すと、夜は 0 のまま・日中に増え、異常の時間帯（1 台目）は、収穫が増えない |
| U-simulation-scenario-021 | センサーの値（sensorValuesAt） | キーフレームの時刻は、その値。間は、直線で補間する。最初より前・最後より後は、端の値 |
| U-simulation-scenario-022 | センサーの値（sensorValuesAt） | 標準シナリオ: 夜は照度 0・日中のピークは 60,000 lx 前後。13:20 前後に、温度が 35℃ 以上（環境適応性の異常の範囲） |
| U-simulation-scenario-023 | センサーの値（sensorValuesAt） | 一日を超えた時刻は、日の中の時刻に直す |
| U-simulation-scenario-024 | 安全のための既定（検証を通っていないシナリオを渡された場合） | 時間帯が見つからない時刻は、電源なし（待機のコード・収穫なし）として扱う |
| U-simulation-scenario-025 | 安全のための既定（検証を通っていないシナリオを渡された場合） | 収穫中でも、1 果実あたりの収穫時間の指定がなければ、null |
| U-simulation-scenario-026 | 安全のための既定（検証を通っていないシナリオを渡された場合） | 点のない項目は 0。最後の点より後の時刻は、最後の値のまま |
| U-simulation-scenario-027 | 介入記録の定義（interventions） | 内蔵の標準シナリオは、介入記録を持ち、計画外・計画的・通知つき・待ち時間の不明を、すべて含む |
| U-simulation-scenario-028 | 介入記録の定義（interventions） | 省略した作業人数は 1、通知との紐づけは なし になる。定義を持たないシナリオも通る |
| U-simulation-scenario-029 | 介入記録の定義（interventions） | 開始が終了以降・作業内容が種別に合わない・待ち時間が経過時間を超える・人数が範囲外・余分な項目は、エラー |

## `tests/unit/backend/application/simulation-simulator.test.ts`

### 概要

シミュレーションの実行の中核（runSimulation）の単体テスト。仮想の時計（待つと、時刻が進む）と、置く関数の偽物で、 計測日時が実際の時刻であること・値がシナリオの時刻に従うこと・累積の積み上げと 0 時のリセット・再開・失敗の扱い・ファイルの形式（確定の形式定義で読める）を確かめる。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-simulation-simulator-001 | 実行（runSimulation）: 時間の進み方 | 最初に、すぐ 1 回置き、その後は、間隔ごとに置く。倍速 60 で一日分（1440 分）は、25 回（最初 + 24 回）。設備ごとに置く |
| U-simulation-simulator-002 | 実行（runSimulation）: 時間の進み方 | 計測日時（timestamp）は、実際の時刻（置いた時刻）。シナリオの時刻ではない（未来・遅延として扱われないため） |
| U-simulation-simulator-003 | 実行（runSimulation）: 時間の進み方 | 倍速 1・間隔 60 秒では、1 回ごとに、シナリオの時刻が 1 分進む |
| U-simulation-simulator-004 | 実行（runSimulation）: 時間の進み方 | 終了のシナリオの時刻を越えて進めない。最後の回は、終了の時刻（completed） |
| U-simulation-simulator-005 | 実行（runSimulation）: 時間の進み方 | 回の情報（onTick）に、シナリオの時刻（HH:MM）・何日目か・置いたファイルのステータスが入る |
| U-simulation-simulator-006 | 実行（runSimulation）: ファイルの内容 | 値は、シナリオの時刻に従う（03:00 は電源なしで 0・08:00 は収穫中・センサーは夜に照度 0） |
| U-simulation-simulator-007 | 実行（runSimulation）: ファイルの内容 | 1 台目だけ、13:00 台に異常・停止になり、2 台目は、収穫を続ける。1 台目の収穫数は、異常の間、増えない |
| U-simulation-simulator-008 | 実行（runSimulation）: ファイルの内容 | 累積（収穫数・稼働時間など）は、一日のうちは、減らない。日本時間の 0 時（シナリオの一日の終わり）で、0 に戻る |
| U-simulation-simulator-009 | 実行（runSimulation）: ファイルの内容 | 設備ごとに、少しずつ違う（収穫の速さ・センサーの温度のばらつき）。同じ入力なら、同じ内容（再現できる） |
| U-simulation-simulator-010 | 実行（runSimulation）: ファイルの内容 | ロボット・センサーのファイルは、確定した形式定義（robot-json・environment-sensor-json）で、そのまま読める。項目は、データ定義のとおり |
| U-simulation-simulator-011 | 実行（runSimulation）: ファイルの内容 | 収穫数は整数。収穫中でない間は、1 果実あたりの収穫時間が null。値は、データ定義の範囲の内側（センサーのばらつきを足しても、はみ出さない） |
| U-simulation-simulator-012 | 実行（runSimulation）: 停止・再開・失敗 | 停止の指示（shouldStop）で、その回のあとに止まる（stopped）。状態（シナリオの時刻・累積）を返し、続きから再開できる（累積が、途切れない） |
| U-simulation-simulator-013 | 実行（runSimulation）: 停止・再開・失敗 | 1 つの置く操作が失敗（fatal でない）しても、数えて、続ける。置いた回数は、失敗を含めて数える |
| U-simulation-simulator-014 | 実行（runSimulation）: 停止・再開・失敗 | 認証の失敗など、続けても無駄な失敗（fatal）は、すぐに止める（failed）。それ以降は、置かない |
| U-simulation-simulator-015 | 実行（runSimulation）: 停止・再開・失敗 | すべての置く操作が、連続して 5 回、失敗すると、止める（failed） |
| U-simulation-simulator-016 | 実行（runSimulation）: 停止・再開・失敗 | 1 回でも成功すれば、連続の失敗の数は、数え直す |
| U-simulation-simulator-017 | ファイルの生成（buildRobotFile・buildSensorFile） | ロボット: スナップショット 1 つ（設備の識別子・記録の配列なし）。累積は小数の誤差を丸める |
| U-simulation-simulator-018 | ファイルの生成（buildRobotFile・buildSensorFile） | センサー: 4 項目。ばらつきは、種で決まる（同じ種は、同じ値）。値は、範囲の内側に収める |

## `tests/unit/backend/application/simulation-interventions.test.ts`

### 概要

シミュレーションの介入記録の単体テスト。記録する時刻が来た定義の求め方・定義から介入記録の入力への変換・介入記録のサービスでの記録・実行（runSimulation）での記録を確かめる。合成データだけ。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-simulation-interventions-001 | 記録する時刻が来た定義（dueInterventions） | 終了の時刻（to）が、前の回（含まない）から今の回（含む）の間にある定義だけを返す |
| U-simulation-interventions-002 | 記録する時刻が来た定義（dueInterventions） | 最初の回（前の回と同じ時刻）や、時刻が戻るときは、何も返さない。介入記録のないシナリオも、何も返さない |
| U-simulation-interventions-003 | 記録する時刻が来た定義（dueInterventions） | 一日を通すと、すべての定義が 1 回ずつ。二日を通すと、2 回ずつ（日ごと） |
| U-simulation-interventions-004 | 記録する時刻が来た定義（dueInterventions） | 回を分けて進めても、同じ定義を 2 回返さない（再開しても、二重に記録しない） |
| U-simulation-interventions-005 | 定義から介入記録の入力への変換（buildInterventionInput） | 終了は記録した時刻・開始は、作業の長さ（to − from）だけ前。種別・作業内容・人数・待ち時間は、定義のとおり |
| U-simulation-interventions-006 | 定義から介入記録の入力への変換（buildInterventionInput） | 待ち時間が不明（省略）の定義は、待ち時間を入力に含めない（0 とは区別する） |
| U-simulation-interventions-007 | 定義から介入記録の入力への変換（buildInterventionInput） | 通知つきの定義は、通知があれば紐づける。通知の作成が開始より後なら、開始を通知の作成に合わせる（検知から着手までが、負にならない） |
| U-simulation-interventions-008 | 定義から介入記録の入力への変換（buildInterventionInput） | 通知がない・通知なしの定義・通知の作成が終了以降のときは、紐づけない。待ち時間は、経過時間を超えない |
| U-simulation-interventions-009 | 定義から介入記録の入力への変換（buildInterventionInput） | 標準シナリオのすべての定義が、介入記録の検証（validateIntervention）を通る（通知つきも、なしも） |
| U-simulation-interventions-010 | 記録（createInterventionRecorder） | 通知つきの定義は、その設備の通知に紐づけて、サービスで記録する |
| U-simulation-interventions-011 | 記録（createInterventionRecorder） | 通知がなければ、紐づけずに記録する。環境センサーの定義は、センサーの設備に記録する |
| U-simulation-interventions-012 | 記録（createInterventionRecorder） | 設備が登録されていない・サービスが失敗したときは、例外を投げず、記録しなかった結果を返す（理由に値を含めない） |
| U-simulation-interventions-013 | 実行での記録（runSimulation の recordIntervention） | 一日を通すと、定義の数だけ、終了の時刻が来た回で記録する。記録した時刻（実際の時計）は、時間順に進む |
| U-simulation-interventions-014 | 実行での記録（runSimulation の recordIntervention） | 記録に失敗した定義は、失敗として数えて、続ける。記録先がなければ、記録しない（0 件） |

## `tests/unit/backend/application/user-service-password.test.ts`

### 概要

本人によるパスワード変更の、新しいセッションの発行（D-45）。 Cognito は、全セッションの失効（AdminUserGlobalSignOut）と同じ秒に発行したトークンも、失効として扱うことがある。新しいセッションが、有効になるまで、間を置いて、やり直す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-user-service-password-001 | 本人によるパスワード変更: 新しいセッションの発行 | 新しいセッションが、すぐに有効なら、待たずに返す |
| U-user-service-password-002 | 本人によるパスワード変更: 新しいセッションの発行 | 失効として扱われたら（全セッションの失効と同じ秒の発行）、間を置いて、ログインし直し、有効なセッションを返す |
| U-user-service-password-003 | 本人によるパスワード変更: 新しいセッションの発行 | 何度やり直しても有効にならなければ、パスワードは変更済みのまま、ログインし直す旨のエラー（UNAUTHENTICATED）にする |

## `tests/unit/backend/application/user-service-revoke-failure.test.ts`

### 概要

パスワード再設定の途中失敗。パスワードの再設定は済み、セッションの失効だけが失敗したとき、利用者には、パスワードが変更済みであることを伝え、変更履歴には、途中の失敗を残す。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-user-service-revoke-failure-001 | パスワード再設定で、セッションの失効だけが失敗したとき | 管理者による再設定: パスワードは変更済みである旨のエラーを返し、変更履歴に、途中の失敗を残す |
| U-user-service-revoke-failure-002 | パスワード再設定で、セッションの失効だけが失敗したとき | 管理者による再設定: パスワードを変えない更新では、履歴に、途中の失敗を含めない |
| U-user-service-revoke-failure-003 | パスワード再設定で、セッションの失効だけが失敗したとき | 本人によるパスワード変更: パスワードは変更済みである旨のエラーを返し、変更履歴に、途中の失敗を残す |

## `tests/unit/backend/application/user-service.test.ts`

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-user-service-001 | ユーザー管理（資格情報の預け先が、ユーザーの記録の外にあるとき） | 作成: 資格情報を預けてから、記録を書く。記録に、パスワードのハッシュは持たない |
| U-user-service-002 | ユーザー管理（資格情報の預け先が、ユーザーの記録の外にあるとき） | 作成: 記録を書けなかったら、預けた資格情報を戻し、元のエラーを返す |
| U-user-service-003 | ユーザー管理（資格情報の預け先が、ユーザーの記録の外にあるとき） | 作成: 資格情報を戻せなくても、元のエラーを返す |
| U-user-service-004 | ユーザー管理（資格情報の預け先が、ユーザーの記録の外にあるとき） | 更新: パスワードを変えなければ、資格情報には触れない。変えれば、再設定する |
| U-user-service-005 | ユーザー管理（資格情報の預け先が、ユーザーの記録の外にあるとき） | 削除: 資格情報を先に消す。消せなかったら、記録は残り、やり直せる |
| U-user-service-006 | ユーザー管理（資格情報の預け先が、ユーザーの記録の外にあるとき） | 削除: 資格情報を消してから、記録を消す |
| U-user-service-007 | 自身のユーザー名の編集（FR-9.7） | ユーザー名だけを変える。ロール・資格情報（パスワード）・セッションには触れない |
| U-user-service-008 | 自身のユーザー名の編集（FR-9.7） | 操作履歴に、操作者を本人として、変更前・変更後を残す（パスワードのハッシュは、含めない） |
| U-user-service-009 | 自身のユーザー名の編集（FR-9.7） | 存在しないユーザーは、見つからない（NOT_FOUND） |
| U-user-service-010 | 同時の更新で、ユーザー管理の権限を持つ利用者が、0 人にならない | 2 人の管理者が、同時に、互いを一般ロールへ変更しても、どちらか一方だけが成功する（409） |
| U-user-service-011 | 同時の更新で、ユーザー管理の権限を持つ利用者が、0 人にならない | 2 人の管理者が、同時に、互いを削除しても、どちらか一方だけが成功する（409） |
| U-user-service-012 | 同時の更新で、ユーザー管理の権限を持つ利用者が、0 人にならない | 古い版を指定した更新は、409 で拒否し、記録を変えない |

## `tests/unit/backend/application/with-timeout.test.ts`

### 概要

withTimeout の単体テスト。時間切れで、処理に渡した中止の信号を中止する（通信を破棄させるため）。

### 詳細を持たないテスト

テスト名（コードのとおり）が検証内容を表す。前提・操作・期待結果は、テストのコードを参照する。

| ID | グループ | テスト名 |
| --- | --- | --- |
| U-with-timeout-001 | withTimeout | 時間内に完了したら、値を返し、信号は中止しない |
| U-with-timeout-002 | withTimeout | 時間切れで、OperationTimeoutError で失敗し、処理に渡した信号を中止する |
| U-with-timeout-003 | withTimeout | 信号を受け取らない処理も、これまでどおり、使える |
| U-with-timeout-004 | withTimeout | 時間制限なし（0 以下）は、時間切れにならず、信号も中止されない |
| U-with-timeout-005 | withTimeout | 中止された処理が、あとから失敗しても、未処理の拒否にならない |
