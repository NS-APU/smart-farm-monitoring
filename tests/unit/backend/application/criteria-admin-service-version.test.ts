/**
 * 判断基準の更新・既定値へ戻す操作の、版の条件（同時の更新の検出）の単体テスト。
 * 画面が読んだ版（expectedVersion）と、いまの版が違えば、保存せず 409。保存時には、読んだ版を条件にする。
 */

import { describe, expect, it } from 'vitest';
import { ConcurrencyConflictError } from '@smart-farm/shared/errors';
import { toUserId } from '@smart-farm/shared/schemas/common';
import { getDefaultCriteria } from '@smart-farm/shared/constants/default-criteria';
import { createCriteriaAdminService } from '../../../../src/backend/application/evaluation/criteria-admin-service.ts';
import { createCriteriaService } from '../../../../src/backend/application/evaluation/criteria-service.ts';
import { createLocalRepositories } from '../../../../src/backend/infrastructure/local/local-repositories.ts';

const ACTOR = toUserId('admin-1');
const VIEWPOINT = 'environmentalAdaptability' as const;

function setup() {
  const { repositories } = createLocalRepositories();
  const calls: string[] = [];
  const service = createCriteriaAdminService({
    criteriaService: createCriteriaService({ criteria: repositories.criteria }),
    criteriaRepository: repositories.criteria,
    users: repositories.users,
    audit: {
      record: () => {
        calls.push('audit');
        return Promise.resolve();
      },
    } as never,
    evaluation: {} as never,
    evaluationOnWrite: 'deferred',
    clock: { now: () => new Date('2026-12-23T00:00:00.000Z'), sleep: () => Promise.resolve() },
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined } as never,
  });
  return {
    repositories,
    service,
    calls,
    input: { criteria: getDefaultCriteria(VIEWPOINT).criteria },
  };
}

describe('判断基準の更新の版の条件', () => {
  it('読んだ版（既定値の版）のままなら更新でき、版が CUSTOM-1 になる', async () => {
    const { service, input, repositories } = setup();

    await service.update(VIEWPOINT, input, ACTOR, getDefaultCriteria(VIEWPOINT).version);

    expect((await repositories.criteria.get(VIEWPOINT))?.version).toBe('CUSTOM-1');
  });

  it('読んだ版と、いまの版が違えば、競合（409）。保存も、変更履歴の記録も、しない', async () => {
    const { service, input, repositories, calls } = setup();
    await service.update(VIEWPOINT, input, ACTOR);

    await expect(
      service.update(VIEWPOINT, input, ACTOR, getDefaultCriteria(VIEWPOINT).version),
    ).rejects.toBeInstanceOf(ConcurrencyConflictError);

    expect((await repositories.criteria.get(VIEWPOINT))?.version).toBe('CUSTOM-1');
    expect(calls).toEqual(['audit']);
  });

  it('既定値へ戻す: 読んだ版と違えば、競合（409）で、残す。一致すれば、戻る', async () => {
    const { service, input, repositories } = setup();
    await service.update(VIEWPOINT, input, ACTOR);

    await expect(service.reset(VIEWPOINT, ACTOR, 'CUSTOM-0')).rejects.toBeInstanceOf(
      ConcurrencyConflictError,
    );
    expect(await repositories.criteria.get(VIEWPOINT)).toBeDefined();
    await service.reset(VIEWPOINT, ACTOR, 'CUSTOM-1');

    expect(await repositories.criteria.get(VIEWPOINT)).toBeUndefined();
  });

  it('読んだ版の指定がなくても、保存時に、読んだ版を条件にする（読んだあとの更新を、上書きしない）', async () => {
    const { service, input, repositories } = setup();
    const original = repositories.criteria.saveIf.bind(repositories.criteria);
    let interfered = false;
    repositories.criteria.saveIf = async (item, expected) => {
      if (!interfered) {
        // 読んだあと、保存の前に、別の更新が入る
        interfered = true;
        await original({ ...item, version: 'CUSTOM-1' }, undefined);
      }
      return original(item, expected);
    };

    await expect(service.update(VIEWPOINT, input, ACTOR)).rejects.toBeInstanceOf(
      ConcurrencyConflictError,
    );
  });
});
