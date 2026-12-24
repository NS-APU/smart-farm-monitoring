/**
 * 判断基準の編集サービス（UC-19。FR-5.7・FR-5.8）の単体テスト。
 * 検証・版の進み方・変更履歴・評価の状態（ADR-0014）・最終変更者の表示名を、ローカルのリポジトリで直接検証する。
 * 版の条件（同時の更新の検出）は、criteria-admin-service-version.test.ts が検証する。
 */

import { describe, expect, it } from 'vitest';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { getDefaultCriteria } from '@smart-farm/shared/constants/default-criteria';
import { createCriteriaAdminService } from '../../../../src/backend/application/evaluation/criteria-admin-service.ts';
import { createCriteriaService } from '../../../../src/backend/application/evaluation/criteria-service.ts';
import type { EvaluationOnWrite } from '../../../../src/backend/application/evaluation/evaluation-on-write.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';

const ACTOR = toUserId('admin-1');
const VIEWPOINT = 'environmentalAdaptability' as const;
const NOW = new Date('2026-12-23T00:00:00.000Z');

function setup(options: { evaluationOnWrite?: EvaluationOnWrite; failEvaluation?: boolean } = {}) {
  const { repositories } = createLocalRepositories();
  const audits: unknown[] = [];
  const evaluations: string[] = [];
  const errors: string[] = [];
  let userListReads = 0;
  const service = createCriteriaAdminService({
    criteriaService: createCriteriaService({ criteria: repositories.criteria }),
    criteriaRepository: repositories.criteria,
    users: {
      list: () => {
        userListReads += 1;
        return repositories.users.list();
      },
    },
    audit: {
      record: (input: unknown) => {
        audits.push(input);
        return Promise.resolve();
      },
    } as never,
    evaluation: {
      evaluateAll: (trigger: string) => {
        evaluations.push(trigger);
        return options.failEvaluation === true
          ? Promise.reject(new Error('評価の失敗（テスト）'))
          : Promise.resolve();
      },
    } as never,
    evaluationOnWrite: options.evaluationOnWrite ?? 'sync',
    clock: { now: () => NOW, sleep: () => Promise.resolve() },
    logger: {
      info: () => undefined,
      warn: () => undefined,
      error: (message: string) => {
        errors.push(message);
      },
    } as never,
  });
  return {
    repositories,
    service,
    audits,
    evaluations,
    errors,
    userListReads: () => userListReads,
    input: { criteria: getDefaultCriteria(VIEWPOINT).criteria },
  };
}

async function addUser(
  repositories: ReturnType<typeof setup>['repositories'],
  userId: typeof ACTOR,
  userName: string,
) {
  await repositories.users.save({
    userId,
    userName,
    role: 'admin',
    createdAt: '2026-10-09T00:00:00.000Z',
  });
}

describe('判断基準の編集サービス: 更新', () => {
  it('指標の違反（不足・未知・重複）は、検証エラー。保存・変更履歴・評価のいずれもしない', async () => {
    const { service, repositories, audits, evaluations } = setup();
    const [first] = getDefaultCriteria(VIEWPOINT).criteria;
    if (first === undefined) {
      throw new Error('既定の判断基準が空');
    }

    const inputs = [
      { criteria: [] },
      { criteria: [{ ...first, indicator: 'unknownIndicator' }] },
      { criteria: [first, first] },
    ];
    for (const input of inputs) {
      await expect(service.update(VIEWPOINT, input as never, ACTOR)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }

    expect(await repositories.criteria.get(VIEWPOINT)).toBeUndefined();
    expect(audits).toEqual([]);
    expect(evaluations).toEqual([]);
  });

  it('版が DEFAULT → CUSTOM-1 → CUSTOM-2 と進み、変更者・日時が付く', async () => {
    const { service, input, repositories } = setup();

    const first = await service.update(VIEWPOINT, input, ACTOR);
    const second = await service.update(VIEWPOINT, input, ACTOR);

    expect(first).toMatchObject({
      version: 'CUSTOM-1',
      isDefault: false,
      updatedBy: ACTOR,
      updatedAt: NOW.toISOString(),
    });
    expect(second.version).toBe('CUSTOM-2');
    expect((await repositories.criteria.get(VIEWPOINT))?.version).toBe('CUSTOM-2');
  });

  it('変更履歴に、変更前（既定値）と変更後を残す', async () => {
    const { service, input, audits } = setup();

    await service.update(VIEWPOINT, input, ACTOR);

    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      operation: 'UPDATE',
      targetType: 'criteria',
      targetId: VIEWPOINT,
      actor: ACTOR,
      before: { version: 'DEFAULT', isDefault: true },
      after: { version: 'CUSTOM-1', isDefault: false, criteria: input.criteria },
    });
  });

  it('評価の状態: 同期では、評価して DONE。後回し（deferred）では、評価せず DEFERRED', async () => {
    const sync = setup({ evaluationOnWrite: 'sync' });
    const deferred = setup({ evaluationOnWrite: 'deferred' });

    const syncResponse = await sync.service.update(VIEWPOINT, sync.input, ACTOR);
    const deferredResponse = await deferred.service.update(VIEWPOINT, deferred.input, ACTOR);

    expect(syncResponse.evaluation).toBe('DONE');
    expect(sync.evaluations).toEqual(['CRITERIA_CHANGE']);
    expect(deferredResponse.evaluation).toBe('DEFERRED');
    expect(deferred.evaluations).toEqual([]);
  });

  it('評価に失敗しても、保存の結果は変わらない（失敗はログに残す）', async () => {
    const { service, input, repositories, errors } = setup({ failEvaluation: true });

    const response = await service.update(VIEWPOINT, input, ACTOR);

    expect(response.version).toBe('CUSTOM-1');
    expect((await repositories.criteria.get(VIEWPOINT))?.version).toBe('CUSTOM-1');
    expect(errors).toEqual(['判断基準の変更後の評価に失敗しました']);
  });
});

describe('判断基準の編集サービス: 既定値へ戻す', () => {
  it('変更後の判断基準を消して既定値へ戻し、変更履歴に、変更前後を残す', async () => {
    const { service, input, repositories, audits, evaluations } = setup();
    await service.update(VIEWPOINT, input, ACTOR);

    const response = await service.reset(VIEWPOINT, ACTOR);

    expect(response).toMatchObject({ version: 'DEFAULT', isDefault: true, evaluation: 'DONE' });
    expect(response.updatedBy).toBeUndefined();
    expect(await repositories.criteria.get(VIEWPOINT)).toBeUndefined();
    expect(audits[1]).toMatchObject({
      operation: 'UPDATE',
      targetType: 'criteria',
      targetId: VIEWPOINT,
      before: { version: 'CUSTOM-1' },
      after: { version: 'DEFAULT', isDefault: true },
    });
    expect(evaluations).toEqual(['CRITERIA_CHANGE', 'CRITERIA_CHANGE']);
  });

  it('後回し（deferred）では、評価せず DEFERRED', async () => {
    const { service, input, evaluations } = setup({ evaluationOnWrite: 'deferred' });
    await service.update(VIEWPOINT, input, ACTOR);

    const response = await service.reset(VIEWPOINT, ACTOR);

    expect(response.evaluation).toBe('DEFERRED');
    expect(evaluations).toEqual([]);
  });
});

describe('判断基準の編集サービス: 最終変更者の表示名（SC-07-7）', () => {
  it('現在のユーザー名を付ける。改名すると、新しい名前で出る', async () => {
    const { service, input, repositories } = setup();
    await addUser(repositories, ACTOR, '管理者 A');
    await service.update(VIEWPOINT, input, ACTOR);

    expect((await service.get(VIEWPOINT)).updatedByName).toBe('管理者 A');

    await addUser(repositories, ACTOR, '管理者 B');
    expect((await service.get(VIEWPOINT)).updatedByName).toBe('管理者 B');
  });

  it('削除済みの利用者は、表示名の項目を出さない（ユーザー ID は残る）', async () => {
    const { service, input } = setup();
    await service.update(VIEWPOINT, input, ACTOR);

    const view = await service.get(VIEWPOINT);

    expect(view.updatedBy).toBe(ACTOR);
    expect('updatedByName' in view).toBe(false);
  });

  it('最終変更者がいない（既定値）ときは、利用者の一覧を読まない', async () => {
    const { service, userListReads } = setup();

    const view = await service.get(VIEWPOINT);

    expect(view.isDefault).toBe(true);
    expect('updatedByName' in view).toBe(false);
    expect(userListReads()).toBe(0);
  });
});
