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
| UC-11 | 農業情報基盤へデータを連携する | `UC-11-federate-data.ts` | `unit/backend/infrastructure/adapters.test.ts`、`integration/evaluation-notification.test.ts`、`integration/repository-contract.test.ts` |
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
