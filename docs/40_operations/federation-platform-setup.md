# 農業情報基盤との連携の準備・確認の手順（ADR-0024）

農業情報基盤（FIWARE。NGSI-LD の Orion-LD と QuantumLeap）へ、本システムの連携を始めるための、基盤側の準備と、確認の手順。**実行は、ユーザー**（基盤の管理者）が行う。AI エージェントは、実際の農業情報基盤に接続しない。

- 接続先のホスト名・認証情報を、リポジトリ・Issue・PR に書かない（リポジトリは公開）。以下の `<接続先>` は、基盤の NGSI-LD のエンドポイント（例: `https://<ホスト>/api/orion/ngsi-ld/v1`）に置き換える。
- 基盤は、ふだん停止している。**EC2 を起動してから**行う。
- 確認の結果によって、データモデル（時刻の属性など）を見直す。見直しが要る場合は、確認を行う Issue に記録する。初回の結果は、[ADR-0024](../10_design/adr/0024-agri-platform-federation-ngsi-ld.md) の 6 章。

## 1. 本システムの設定（画面）

1. AWS の評価環境にデプロイする（`FEDERATION_MODE=ngsi-ld`。IaC の変更。デプロイは、ユーザーが実行する）。
2. 本システムにログインし、メニュー「農業情報基盤連携」（SC-11）の「連携先の設定」ボタンで開くダイアログで、次を設定する。
   - 接続先の URL: `<接続先>`（保存すると、次に開いたとき、入力欄に表示される）
   - テナント名: 既定 `smart_farm_monitoring`
   - コンテキストのURL（画面の項目名。ほかの箇所の context の URL も、これを指す）: 既定は、最新のリリースのタグの raw の URL（リリースのたびに更新する。git-workflow.md の「リリース時の context URL の更新」）。基盤（Orion-LD）から、インターネット経由で取得できる URL にする
3. 「接続を確認」を押す。成功すれば、基盤に接続でき、読み取りの要求が通っている（書き込みは、していない）。
4. 「連携を有効にする」にして保存する。**既存の設備の名前・ID が、連携キューに積まれ**、連携ジョブ（5 分ごと）が基盤へ送る。

接続先が未設定のあいだ、連携は「保留」のまま溜まる（破棄の期限は、既定 30 日）。

## 2. 基盤側の確認（6 点）

テナント名は、画面の設定と同じにする。`Link` ヘッダーの context は、画面の context URL と同じにする。

### 2.1 `entityOperations/upsert?options=update` が使えること

```bash
curl -i -X POST '<接続先>/entityOperations/upsert?options=update' \
  -H 'Content-Type: application/json' \
  -H 'NGSILD-Tenant: smart_farm_monitoring' \
  -H 'Link: <<context の URL>>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"' \
  --data-raw '[{"id":"urn:ngsi-ld:Greenhouse:CHECK-01","type":"Greenhouse","name":{"type":"Property","value":"確認用"}}]'
```

- 期待: `201` または `204`。
- 同じエンティティに、別の属性だけを送り（`options=update`）、最初の属性が残ることを、`GET <接続先>/entities/urn:ngsi-ld:Greenhouse:CHECK-01`（同じヘッダー）で確かめる。

### 2.2 QuantumLeap が、`observedAt` を時刻にすること

1. Orion-LD から QuantumLeap への購読を、型ごと（`IndoorEnvironmentObserved`・`EquipmentObserved`・`ViewpointEvaluation`）に、テナントを指定して作る。スクリプト `pnpm federation:subscriptions` を使う（ユーザーが実行する。値は、`.env` か、環境変数に置く。コマンド履歴・画面に、接続先・通知先を残さない）。

   | 環境変数 | 内容 |
   | --- | --- |
   | `FEDERATION_ENDPOINT`（必須） | 基盤の NGSI-LD の URL（`<接続先>`） |
   | `QUANTUMLEAP_NOTIFY_URI`（必須） | Orion-LD から届く、QuantumLeap の通知先 `uri` の全体（`http://<QuantumLeap の内部ホスト>:8668/v2/notify`。公開のホスト名とは限らない。リポジトリ・Issue・PR に書かない） |
   | `FEDERATION_TENANT` | テナント名。省略すると `smart_farm_monitoring`。画面の設定と同じにする |
   | `FEDERATION_CONTEXT_URL` | context の URL。省略すると、本システムの既定。画面の設定と同じにする |

   1. 確認だけ（既定。基盤の読み取りだけ）: `pnpm federation:subscriptions`。型ごとに、「作る予定です」「既にあります」「内容が違います」を示す。
   2. 作る: `pnpm federation:subscriptions --apply`。無い型だけ作り、作成後に `active` を確認する。

   - 期待: 作った購読が `201`（スクリプトが確認する）。終了コードは、すべてそろえば 0。
   - **`NGSILD-Tenant` と、`receiverInfo` の `fiware-service` は、同じテナント名**にする（QuantumLeap は、`fiware-service` でテナントを知る。ずれると、別のスキーマに入る）。スクリプトは、1 つの `FEDERATION_TENANT` から両方を作る。
   - 既存の購読は、型・通知先・テナント・`@context` が同じなら、作らない。同じ型で内容が違うときは、違う項目の名前を示して異常終了し、**変更しない**（基盤の管理者が、確認して直す）。
   - 購読の本文は、`entities` の型・`notification.format: normalized`・`receiverInfo`・`@context`。`watchedAttributes`・`attributes` は、書かない（`EquipmentObserved` の属性は、項目ごとに変わるため、すべての属性を対象にする）。
   - 確認: `GET <接続先>/subscriptions/`（`NGSILD-Tenant` と `Link` ヘッダー付き）で、3 件の `status` が `active`。通知が出たあとは、`notification` に `timesSent`・`lastNotification`・`lastSuccess` が付く（通知が出る前は付かない）。`lastFailure` が付いたら、QuantumLeap のアドレスと、context の展開を確認する。
   - スクリプトを使えないときの手動の作成（`curl`。型ごとに、`entities` の型だけを変える）:

```bash
curl -i -X POST '<接続先>/subscriptions/'   -H 'Content-Type: application/ld+json' -H 'NGSILD-Tenant: smart_farm_monitoring'   --data-raw '{
    "description": "EquipmentObserved を QuantumLeap へ",
    "type": "Subscription",
    "entities": [{"type": "EquipmentObserved"}],
    "notification": {
      "format": "normalized",
      "endpoint": {
        "uri": "http://<QuantumLeap の内部ホスト>:8668/v2/notify",
        "accept": "application/json",
        "receiverInfo": [{"key": "fiware-service", "value": "smart_farm_monitoring"}]
      }
    },
    "@context": "<context の URL>"
  }'
```

2. 次のように、`observedAt` の違う値を、2 回送る。

```bash
curl -i -X POST '<接続先>/entityOperations/upsert?options=update' \
  -H 'Content-Type: application/json' -H 'NGSILD-Tenant: smart_farm_monitoring' \
  -H 'Link: <<context の URL>>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"' \
  --data-raw '[{"id":"urn:ngsi-ld:EquipmentObserved:CHECK-01","type":"EquipmentObserved","harvestCount":{"type":"Property","value":1,"observedAt":"2026-11-13T00:00:00Z"}}]'
```

2 回目は、`value` を 2、`observedAt` を `2026-11-13T00:05:00Z` にする。

- 期待: QuantumLeap に、2 行（時刻が `00:00` と `00:05`）が入る。時刻が、送った時刻ではなく、`observedAt` であること。
- 読み方: QuantumLeap の API `GET <QuantumLeap の URL>/v2/entities/<ID>?type=<型>`（直近だけなら、`&lastN=5`）に、ヘッダー `Fiware-Service: <テナント名>`（書き込みと同じ値）を付ける。応答の `index` が時刻、`attributes[].values` が値。Grafana の Infinity データソースでも、同じ API を読める。

### 2.3 再送で、時系列に行が重なること（重複を受け入れる）

2.2 の 2 回目と**同じ内容**（同じエンティティ・属性・`observedAt`）を、もう一度送る。前の確認の行が混ざらないよう、新しいエンティティの ID（`CHECK-02` など）で行い、再送の前後の `index` の点の数を比べる。

- 挙動: QuantumLeap の行が、**増える**（同じ時刻の行が重なる）。Orion-LD は、値が変わらなくても通知を出す（購読の `timesSent` が増える）。
- **重複は受け入れる**（本システム・基盤は変えない。[ADR-0024](../10_design/adr/0024-agri-platform-federation-ngsi-ld.md) の 5 章）。時系列の集計では、同じ時刻の行を除く。

### 2.4 テナントが、初回の書き込みで作られること

まだ使っていないテナント名（例: `check_tenant_01`）で、2.1 の要求を送る。

- 期待: 事前にテナントを作らなくても、`201` または `204` になる。

### 2.5 一部の項目が不正なとき、207 の `errors` の識別子の形式

本システムは、207 の `errors`（BatchOperationResult）の `entityId` で、失敗した項目だけを失敗にする。基盤が、`entityId` にどの形式の識別子を返すかを確かめる（形式が違うと、バッチ全体が失敗として扱われる）。

1. 確認用に、受け付けられない要求を作る。正常な 1 件（`id` を `urn:ngsi-ld:EquipmentObserved:CHECK-GOOD`、`type` を `EquipmentObserved`）と、不正な 1 件（`id` を `urn:ngsi-ld:EquipmentObserved:CHECK-BAD` にし、`type` を持たせない、または属性の形を壊す）を、1 つの配列にする。
2. 2.1 と同じヘッダーで、`POST <接続先>/entityOperations/upsert?options=update` に送る。
3. 期待: 状態コードが `207` で、本文の `errors` に、不正な項目の識別子（`entityId`）が **`urn:ngsi-ld:EquipmentObserved:CHECK-BAD` と同じ文字列**で入り、`success` に正常な項目が入る。
4. 結果（状態コードと、`errors` の形。識別子は、確認用のものだけ）を、確認を行う Issue に記録する。`400` などで、全体が失敗する場合や、識別子の形が違う場合も、その形を記録する（本システムの対応づけの見直しにつなげる）。
5. 確認用のエンティティ（`CHECK-GOOD`）は、削除する（3 章）。

### 2.6 介入記録（`HumanIntervention`）を、`options=replace` で送れること

介入記録は、この型だけ、エンティティ全体の置き換え（`options=replace`）で送る（ADR-0024 の 7）。基盤が受け付けるか（この機能は、**実基盤で未確認**）と、送らなかった属性が消えることを確かめる。

1. 2.1 と同じヘッダーで、`POST <接続先>/entityOperations/upsert?options=replace` に、確認用のエンティティを送る。

```bash
curl -i -X POST '<接続先>/entityOperations/upsert?options=replace' \
  -H 'Content-Type: application/json' \
  -H 'NGSILD-Tenant: smart_farm_monitoring' \
  -H 'Link: <<context の URL>>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json"' \
  --data-raw '[{"id":"urn:ngsi-ld:HumanIntervention:CHECK-01","type":"HumanIntervention","kind":{"type":"Property","value":"UNPLANNED"},"workerCount":{"type":"Property","value":2,"unitCode":"C62"},"waitMinutes":{"type":"Property","value":10,"unitCode":"MIN"},"deleted":{"type":"Property","value":false}}]'
```

2. 期待: `201` または `204`。
3. `waitMinutes` を含めず、同じ `id` で、もう一度送る。`GET <接続先>/entities/urn:ngsi-ld:HumanIntervention:CHECK-01`（同じヘッダー）で、**`waitMinutes` が消えている**ことを確かめる（`options=update` では、消えない）。
4. QuantumLeap の購読の対象に、`HumanIntervention` を加える必要があるかを、確認を行う Issue に記録する（購読の作成スクリプト `pnpm federation:subscriptions` の型の一覧には、現時点では加えていない）。
5. 確認用のエンティティ（`CHECK-01`）は、削除する（3 章）。

## 3. 結果の記録

- 2 章の確認の結果（成功・失敗）と、基盤の版（Orion-LD・QuantumLeap）を、確認を行う Issue に記録する（ホスト名・認証情報は書かない）。
- 失敗した点は、データモデル・要求の形の見直しにつなげる（ADR-0024）。
- 確認用のエンティティ（`CHECK-01` など）は、削除する。Orion-LD は、`DELETE <接続先>/entities/<ID>`（`NGSILD-Tenant` 付き。`204`）。QuantumLeap の時系列の行は、Orion-LD のエンティティを消しても、残る可能性がある。消す場合は、基盤の運用の手順に従う。

## 4. 長い停止のあとの、送信の時間

基盤を長く停止したあと（30 日分など）に起動すると、溜まった項目を、5 分ごとに最大 100 項目ずつ送る。**1 回の送信（30 秒の上限）の時間**を確かめる: 基盤の応答が遅いと（1 回 0.4 秒以上など）、1 回の送信に要求が数十回かかり、30 秒を超えて「保留」のままになりうる。連携の結果（SC-11）で、「保留」が続くときは、確認を行う Issue に記録する（バッチの件数・時間の上限の見直し）。この確認は、未確認（実機で確認が要る）。
