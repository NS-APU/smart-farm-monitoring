# 要求とテストの対応（トレーサビリティ）

目的: ユースケース（UC）・機能要件（FR）・非機能要件（NFR）と、テストの対応を示す。

- 対応の根拠: [use-cases.md](../../10_design/requirements/use-cases.md) の各 UC の「関連する要求」の欄（RQ・FR・NFR の番号）。FR・NFR の内容は、[functional-requirements.md](../../10_design/requirements/functional-requirements.md)・[non-functional-requirements.md](../../10_design/requirements/non-functional-requirements.md) を参照する
- E2E は、ファイル名の UC 番号。単体・結合は、[unit-integration/](./unit-integration/README.md) の各ファイルの「関連する UC」の記載による
- 特定の UC に対応しない基盤の単体・結合テストは、この表に現れない（`unit-integration/` を参照する）
- E2E のシナリオ（`scenario-*.ts`）が通る UC は、[e2e/scenarios.md](./e2e/scenarios.md) を参照する

## UC とテストの対応

| UC | ユースケース | E2E | 関連する単体・結合テスト |
| --- | --- | --- | --- |
| UC-01 | 観点別の状態をダッシュボードで確認する | `UC-01-view-dashboard.ts` | `unit/backend/domain/viewpoint-definitions.test.ts`、`unit/backend/runtime/runtime.test.ts`、`unit/frontend/api-client.test.ts`、`unit/frontend/app.test.tsx`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/viewpoint-queries.test.ts`、`unit/shared/shared.test.ts` |
| UC-02 | 診断結果と根拠のメトリクスを確認する | `UC-02-view-viewpoint-detail.ts` | `unit/backend/domain/diagnostic-message.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/viewpoint-pages.test.tsx`、`integration/viewpoint-queries.test.ts`、`unit/shared/criteria-text.test.ts` |
| UC-03 | 状態の推移を確認する | `UC-03-view-trend.ts` | `unit/backend/domain/series.test.ts`、`unit/frontend/charts.test.tsx`、`integration/viewpoint-queries.test.ts` |
| UC-04 | 推奨アクションを確認する | `UC-04-view-recommended-action.ts` | `unit/backend/domain/viewpoint-definitions.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/charts.test.tsx`、`integration/viewpoint-queries.test.ts` |
| UC-05 | 異常の通知を受けて状況を確認する | `UC-05-check-alert.ts` | `unit/frontend/notifications-page.test.tsx`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts` |
| UC-06 | 復旧対応の結果を記録する | `UC-06-record-recovery.ts` | `unit/frontend/entry-pages.test.tsx`、`integration/management-manual-entry-create.test.ts` |
| UC-07 | 取得できないデータを手動で入力・補完する | `UC-07-input-missing-data.ts` | `integration/management-manual-entry-create.test.ts`、`integration/repository-contract.test.ts`、`unit/shared/manual-entry.test.ts`、`unit/shared/shared.test.ts` |
| UC-08 | ロボットデータを自動で取り込む | `UC-08-import-robot-data.ts` | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`integration/ingestion.test.ts`、`integration/repository-contract.test.ts` |
| UC-09 | 環境センサーデータを自動で取り込む | `UC-09-import-sensor-data.ts` | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`integration/ingestion.test.ts`、`integration/repository-contract.test.ts` |
| UC-10 | 異常・注意を検知して通知する | `UC-10-detect-and-notify.ts` | `unit/backend/domain/domain-rules.test.ts`、`unit/shared/criteria-bands.test.ts`、`unit/backend/domain/grading.test.ts`、`unit/backend/domain/measures.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`integration/evaluation-notification.test.ts`、`integration/management-manual-entry-create.test.ts` |
| UC-11 | 農業情報基盤へデータを連携する | `UC-11-federate-data.ts` | `unit/backend/infrastructure/adapters.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts`、`integration/intervention-federation.test.ts` |
| UC-12 | ハウス・ロボット・センサーの構成を管理する | `UC-12-manage-equipment.ts` | `unit/frontend/equipment-page.test.tsx`、`integration/api.test.ts`、`integration/application-services.test.ts`、`integration/ingestion.test.ts`、`integration/management-equipment.test.ts`、`integration/repository-contract.test.ts`、`unit/shared/shared.test.ts` |
| UC-13 | ログイン・ログアウトする | `UC-13-login-logout.ts` | `unit/backend/application/auth.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`unit/backend/runtime/config.test.ts`、`unit/backend/runtime/runtime.test.ts`、`unit/frontend/api-client.test.ts`、`unit/frontend/app.test.tsx`、`integration/api.test.ts`、`unit/shared/shared.test.ts` |
| UC-14 | ユーザーを管理する | `UC-14-manage-users.ts` | `unit/backend/application/auth.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`unit/backend/runtime/config.test.ts`、`unit/frontend/users-page.test.tsx`、`integration/management-users.test.ts`、`integration/repository-contract.test.ts`、`unit/shared/shared.test.ts` |
| UC-15 | 取り込みを設定し、接続テスト・即時取得を行う | `UC-15-configure-file-server-connection.ts`・`UC-15-configure-ingestion.ts`・`UC-15-place-source-file.ts` | `unit/backend/infrastructure/adapters.test.ts`、`unit/frontend/ingestion-page.test.tsx`、`integration/ingestion.test.ts`、`integration/management-ingestion-settings.test.ts` |
| UC-16 | 取り込み・連携の状況を確認する | `UC-16-check-ingestion-status.ts` | `unit/frontend/ingestion-page.test.tsx`、`integration/management-ingestion-settings.test.ts`、`integration/repository-contract.test.ts` |
| UC-17 | ステータスコードを管理する | `UC-17-manage-status-codes.ts` | `unit/frontend/status-codes-section.test.tsx`、`integration/api.test.ts`、`integration/application-services.test.ts`、`integration/management-status-code.test.ts`、`integration/repository-contract.test.ts` |
| UC-18 | 入力済みデータを管理する（一覧・修正・削除・履歴） | `UC-18-manage-entries.ts` | `unit/frontend/entry-pages.test.tsx`、`integration/management-manual-entry-manage.test.ts`、`integration/management-audit-log.test.ts`、`integration/repository-contract.test.ts`、`unit/shared/manual-entry.test.ts` |
| UC-19 | 判断基準を編集する | `UC-19-edit-criteria.ts` | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/domain/viewpoint-definitions.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`unit/frontend/criteria-edit-page.test.tsx`、`integration/application-services.test.ts`、`integration/management-criteria.test.ts`、`integration/repository-contract.test.ts`、`unit/shared/shared.test.ts` |
| UC-20 | 取り込み済みデータを一覧で確認する | `UC-20-view-observations.ts` | `unit/backend/infrastructure/seeded-data.test.ts`、`unit/frontend/observations-page.test.tsx`、`integration/repository-contract.test.ts`、`integration/viewpoint-queries.test.ts` |
| UC-21 | 満足度をレーダーチャートで確認する | `UC-21-view-satisfaction.ts` | `unit/backend/domain/viewpoint-definitions.test.ts`、`unit/backend/domain/viewpoint-evaluation.test.ts`、`integration/viewpoint-queries.test.ts`、`unit/shared/shared.test.ts` |
| UC-22 | 通知を一覧で確認し、既読にする | `UC-22-manage-notifications.ts` | `unit/backend/infrastructure/adapters.test.ts`、`unit/frontend/notifications-page.test.tsx`、`integration/api.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts` |
| UC-23 | Web Push 通知を設定する | `UC-23-configure-web-push.ts` | `unit/backend/infrastructure/adapters.test.ts`、`unit/frontend/push.test.tsx`、`integration/management-push-subscription.test.ts`、`integration/repository-contract.test.ts` |
| UC-24 | データ取り込みの失敗を通知する | `UC-24-notify-ingestion-failure.ts` | `unit/backend/domain/domain-rules.test.ts`、`unit/backend/infrastructure/adapters.test.ts`、`integration/api.test.ts`、`integration/ingestion.test.ts` |
| UC-25 | 人の介入を記録する（記録・修正・削除） | `UC-25-record-intervention.ts` | `unit/frontend/intervention-form-model.test.ts`、`unit/frontend/notification-interventions.test.tsx`、`unit/shared/intervention.test.ts`、`integration/intervention-api.test.ts`、`integration/intervention-service-contract.test.ts`、`integration/intervention-federation.test.ts` |
| UC-26 | 人の介入を一覧・集計で確認する | `UC-26-view-interventions.ts` | `unit/frontend/interventions-page.test.tsx`、`unit/frontend/intervention-format.test.ts`、`unit/frontend/charts.test.tsx`、`unit/frontend/notification-interventions.test.tsx`、`unit/backend/domain/intervention-summary.test.ts`、`integration/intervention-api.test.ts`、`integration/intervention-service-contract.test.ts` |

人の介入（UC-25・UC-26）のテストは、下の「人の介入のテストの方針」に沿って追加し、追加したら、この表の E2E・単体・結合の欄を埋める（「—」は、対応するテストを、この表に挙げていないことを示す）。

## FR・NFR と UC・テストの対応

use-cases.md の各 UC の「関連する要求」に挙げられた FR・NFR を、UC の側から引いた表。番号の範囲（例: FR-5.1〜FR-5.4）は、展開している。

| 要件 | 関連する UC | E2E のテストファイル |
| --- | --- | --- |
| FR-1.1 | UC-08 | `UC-08-import-robot-data.ts` |
| FR-1.2 | UC-09 | `UC-09-import-sensor-data.ts` |
| FR-1.3 | UC-08・UC-09・UC-15 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`、`UC-15-configure-file-server-connection.ts`、`UC-15-configure-ingestion.ts`、`UC-15-place-source-file.ts` |
| FR-1.4 | UC-15 | `UC-15-configure-file-server-connection.ts`、`UC-15-configure-ingestion.ts`、`UC-15-place-source-file.ts` |
| FR-1.5 | UC-15 | `UC-15-configure-file-server-connection.ts`、`UC-15-configure-ingestion.ts`、`UC-15-place-source-file.ts` |
| FR-1.6 | UC-08・UC-09 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts` |
| FR-1.7 | UC-15 | `UC-15-configure-file-server-connection.ts`、`UC-15-configure-ingestion.ts`、`UC-15-place-source-file.ts` |
| FR-1.8 | UC-16 | `UC-16-check-ingestion-status.ts` |
| FR-1.9 | UC-08・UC-09・UC-24 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts`、`UC-24-notify-ingestion-failure.ts` |
| FR-1.10 | UC-08・UC-09 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts` |
| FR-1.11 | UC-08・UC-09 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts` |
| FR-1.12 | UC-08・UC-09 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts` |
| FR-2.1 | UC-12 | `UC-12-manage-equipment.ts` |
| FR-2.2 | UC-12 | `UC-12-manage-equipment.ts` |
| FR-2.3 | UC-12 | `UC-12-manage-equipment.ts` |
| FR-2.4 | UC-12 | `UC-12-manage-equipment.ts` |
| FR-2.5 | UC-12 | `UC-12-manage-equipment.ts` |
| FR-2.6 | UC-12 | `UC-12-manage-equipment.ts` |
| FR-3.1 | UC-17 | `UC-17-manage-status-codes.ts` |
| FR-3.2 | UC-17 | `UC-17-manage-status-codes.ts` |
| FR-3.3 | UC-17 | `UC-17-manage-status-codes.ts` |
| FR-3.4 | UC-17 | `UC-17-manage-status-codes.ts` |
| FR-4.1 | UC-06・UC-07・UC-10 | `UC-06-record-recovery.ts`、`UC-07-input-missing-data.ts`、`UC-10-detect-and-notify.ts` |
| FR-4.2 | UC-18 | `UC-18-manage-entries.ts` |
| FR-5.1 | UC-01・UC-21 | `UC-01-view-dashboard.ts`、`UC-21-view-satisfaction.ts` |
| FR-5.2 | UC-01・UC-02 | `UC-01-view-dashboard.ts`、`UC-02-view-viewpoint-detail.ts` |
| FR-5.3 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-5.4 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-5.5 | UC-02・UC-04 | `UC-02-view-viewpoint-detail.ts`、`UC-04-view-recommended-action.ts` |
| FR-5.6 | UC-03 | `UC-03-view-trend.ts` |
| FR-5.7 | UC-19 | `UC-19-edit-criteria.ts` |
| FR-5.8 | UC-19 | `UC-19-edit-criteria.ts` |
| FR-6.1 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-6.2 | UC-01・UC-04 | `UC-01-view-dashboard.ts`、`UC-04-view-recommended-action.ts` |
| FR-6.3 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-6.4 | UC-02 | `UC-02-view-viewpoint-detail.ts` |
| FR-6.5 | UC-03 | `UC-03-view-trend.ts` |
| FR-6.6 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-6.7 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-6.8 | UC-20 | `UC-20-view-observations.ts` |
| FR-6.9 | UC-21 | `UC-21-view-satisfaction.ts` |
| FR-6.10 | UC-03 | `UC-03-view-trend.ts` |
| FR-6.11 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-6.12 | UC-01・UC-04 | `UC-01-view-dashboard.ts`、`UC-04-view-recommended-action.ts` |
| FR-6.13 | UC-01 | `UC-01-view-dashboard.ts` |
| FR-7.1 | UC-05・UC-10 | `UC-05-check-alert.ts`、`UC-10-detect-and-notify.ts` |
| FR-7.2 | UC-10・UC-23 | `UC-10-detect-and-notify.ts`、`UC-23-configure-web-push.ts` |
| FR-7.3 | UC-10 | `UC-10-detect-and-notify.ts` |
| FR-7.4 | UC-05・UC-24 | `UC-05-check-alert.ts`、`UC-24-notify-ingestion-failure.ts` |
| FR-7.5 | UC-05・UC-22 | `UC-05-check-alert.ts`、`UC-22-manage-notifications.ts` |
| FR-7.6 | UC-05・UC-22 | `UC-05-check-alert.ts`、`UC-22-manage-notifications.ts` |
| FR-7.7 | UC-10・UC-24 | `UC-10-detect-and-notify.ts`、`UC-24-notify-ingestion-failure.ts` |
| FR-8.1 | UC-11 | `UC-11-federate-data.ts` |
| FR-8.2 | UC-11 | `UC-11-federate-data.ts` |
| FR-8.3 | UC-11・UC-16 | `UC-11-federate-data.ts`、`UC-16-check-ingestion-status.ts` |
| FR-8.4 | UC-11 | `UC-11-federate-data.ts` |
| FR-9.1 | UC-13 | `UC-13-login-logout.ts` |
| FR-9.2 | UC-13 | `UC-13-login-logout.ts` |
| FR-9.3 | UC-13 | `UC-13-login-logout.ts` |
| FR-9.4 | UC-14 | `UC-14-manage-users.ts` |
| FR-9.5 | UC-14 | `UC-14-manage-users.ts` |
| FR-9.6 | UC-14 | `UC-14-manage-users.ts` |
| FR-10.1 | UC-25 | `UC-25-record-intervention.ts` |
| FR-10.2 | UC-22・UC-25 | `UC-25-record-intervention.ts` |
| FR-10.3 | UC-25・UC-26 | `UC-25-record-intervention.ts`、`UC-26-view-interventions.ts` |
| FR-10.4 | UC-26 | `UC-26-view-interventions.ts` |
| FR-10.5 | UC-26 | `UC-26-view-interventions.ts` |
| FR-10.6 | UC-25・UC-26 | `UC-25-record-intervention.ts`、`UC-26-view-interventions.ts` |
| FR-10.7 | UC-12 | — |
| FR-10.8 | UC-06 | — |
| FR-10.9 | UC-11・UC-25 | — |
| NFR-2.1 | UC-11 | `UC-11-federate-data.ts` |
| NFR-2.2 | UC-11 | `UC-11-federate-data.ts` |
| NFR-2.3 | UC-08・UC-09 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts` |
| NFR-2.4 | UC-12 | `UC-12-manage-equipment.ts` |
| NFR-3.3 | UC-01 | `UC-01-view-dashboard.ts` |
| NFR-3.4 | UC-01 | `stress-01-single-user.ts`、`smoke-02-performance.ts`（負荷・スモーク。E2E では判定しない） |
| NFR-4.4 | UC-08・UC-09 | `UC-08-import-robot-data.ts`、`UC-09-import-sensor-data.ts` |
| NFR-5.1 | UC-13・UC-14 | `UC-13-login-logout.ts`、`UC-14-manage-users.ts` |
| NFR-5.4 | UC-15 | `UC-15-configure-file-server-connection.ts`、`UC-15-configure-ingestion.ts`、`UC-15-place-source-file.ts` |
| NFR-5.7 | UC-18 | `UC-18-manage-entries.ts` |
| NFR-6.4 | UC-16 | `UC-16-check-ingestion-status.ts` |
| NFR-7.2 | UC-02 | `UC-02-view-viewpoint-detail.ts` |
| NFR-7.4 | UC-19 | `UC-19-edit-criteria.ts` |
| NFR-8.2 | UC-19 | `UC-19-edit-criteria.ts` |

## 人の介入のテストの方針

人の介入（FR-10。[evaluation.md](../../10_design/viewpoint/evaluation.md) 9 章に、集計の条件）のテストは、次の方針で追加する。テストの名前・ID は、追加するときに、各文書の規則（[README.md](./README.md)）に従って決める。

| 種類 | 対象（観点） |
| --- | --- |
| E2E（UC-25） | 通知一覧からの記録（設備・通知が選ばれた状態で開く）と、「人の介入」からの記録。検証のエラー表示。修正（通知の付け替え・解除を含む）・削除（確認）。記録の権限がない利用者に、操作が出ないこと。閲覧範囲外の設備が選べないこと |
| E2E（UC-26） | 集計・内訳・推移・一覧の表示。待ち時間が未入力の記録が、作業時間の集計に混ざらず、対象の件数が示されること。通知の作成より前に始まった記録が、検知から着手までの時間から除かれ、除いた件数が示されること。**判定（正常・注意・異常）の印が出ないこと**。記録者が出ないこと。狭い画面 |
| 単体（ドメイン・共有） | 経過時間・人時・作業時間・検知から着手までの時間の導出（境界値: 開始 = 終了、待ち時間 = 経過時間、負の値）。入力の検証（開始 < 終了、未来の日時、作業人数、待ち時間、作業内容と種別の組み合わせ）。集計（不明を、分母に混ぜない） |
| 結合 | API の権限と閲覧範囲（範囲外は 404）、論理削除と変更履歴、通知との紐づけ（設備の固定・付け替え・解除）、設備の削除での介入記録・個別の変更履歴の削除、連携（送る項目・送らない項目・削除済みの印）、Repository の契約（アクセスパターン AP-14〜AP-16。設備別・通知別・期間別） |
| 負荷 | 介入記録を増やした状態での「人の介入」画面（集計・一覧）と、記録・修正・削除の応答（[stress.md](./stress.md)） |

- テストデータは、合成データだけを使う。記録者・メモに、実在の個人名や実データを使わない
- 農業情報基盤への実際の送信と、基盤が新しい型を受け取れるかは、自動のテストの対象外（連携の方式は、アダプタのテストで、HTTP のモックを使って検証する）
