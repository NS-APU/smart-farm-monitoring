/**
 * API のパス（api/paths.ts）と画面のパス（router/paths.ts）の、値の符号化の単体テスト。
 */

import { describe, expect, it } from 'vitest';
import { API_PATHS } from '../../../src/frontend/api/paths.ts';
import { PATHS } from '../../../src/frontend/router/paths.ts';

const SPECIAL = 'a/b?c#d e';
const ENCODED = 'a%2Fb%3Fc%23d%20e';

describe('API のパスの組み立て', () => {
  it('ハウスの閲覧の割り当てのパスは、ハウスの識別子を符号化する', () => {
    expect(API_PATHS.facilityAccess('HOUSE-01')).toBe('/facility-access/HOUSE-01');
    expect(API_PATHS.facilityAccess(SPECIAL)).toBe(`/facility-access/${ENCODED}`);
  });
});

describe('介入記録の API のパス', () => {
  it('介入記録の識別子を符号化する（通常の識別子は、そのまま）', () => {
    expect(API_PATHS.intervention('i-1')).toBe('/interventions/i-1');
    expect(API_PATHS.intervention(SPECIAL)).toBe(`/interventions/${ENCODED}`);
  });
});

describe('画面のパスの組み立て', () => {
  it('観点の詳細・判断基準の編集のパスは、観点の識別子を符号化する（通常の識別子は、そのまま）', () => {
    expect(PATHS.viewpoint('safety')).toBe('/viewpoints/safety');
    expect(PATHS.criteria('safety')).toBe('/viewpoints/safety/criteria');
    expect(PATHS.viewpoint(SPECIAL)).toBe(`/viewpoints/${ENCODED}`);
    expect(PATHS.criteria(SPECIAL)).toBe(`/viewpoints/${ENCODED}/criteria`);
  });
});
