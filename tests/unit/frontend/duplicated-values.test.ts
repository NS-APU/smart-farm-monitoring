/**
 * 二重に持つ値（CSS のメディアクエリの画面幅、Service Worker の既定の文言）が、
 * TypeScript の定数・MESSAGES とずれないことの検査。
 * CSS と sw.js は、TypeScript の定数を読めない（ビルドの対象外）ため、値を書き写している。
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPACT_QUERY } from '../../../src/frontend/components/radar-chart.tsx';
import { WIDE_TABLE_QUERY } from '../../../src/frontend/components/sortable-header.tsx';
import { NARROW_QUERY } from '../../../src/frontend/hooks/use-narrow-viewport.ts';
import { MESSAGES } from '../../../src/frontend/i18n/messages.ts';

const STYLES_DIR = join(process.cwd(), 'src/frontend/styles');
const SW_PATH = join(process.cwd(), 'src/frontend/public/sw.js');

const css = readdirSync(STYLES_DIR)
  .filter((name) => name.endsWith('.css'))
  .map((name) => readFileSync(join(STYLES_DIR, name), 'utf-8'))
  .join('\n');

/** `(max-width: 900px)` → `max-width`・`900`。 */
function parseQuery(query: string): { feature: string; px: number } {
  const matched = /^\((max-width|min-width):\s*(\d+)px\)$/.exec(query);
  if (matched?.[1] === undefined || matched[2] === undefined) {
    throw new Error(`想定しない形のメディアクエリ: ${query}`);
  }
  return { feature: matched[1], px: Number(matched[2]) };
}

describe('画面幅の境目: TypeScript の定数と CSS の @media が一致する', () => {
  it.each([
    ['NARROW_QUERY', NARROW_QUERY],
    ['WIDE_TABLE_QUERY', WIDE_TABLE_QUERY],
    ['COMPACT_QUERY', COMPACT_QUERY],
  ])('%s の値が、CSS の @media にある', (_name, query) => {
    const { feature, px } = parseQuery(query);
    // `(max-width: 480px)` と、範囲の書き方 `(width <= 480px)` の両方を認める
    const range = feature === 'max-width' ? '<=' : '>=';
    const pattern = new RegExp(
      String.raw`@media[^{]*\((?:${feature}:\s*${String(px)}px|width\s*${range}\s*${String(px)}px)\)`,
    );
    expect(css).toMatch(pattern);
  });

  it('広い表の境目は、狭い幅の境目の 1px 上', () => {
    expect(parseQuery(WIDE_TABLE_QUERY).px).toBe(parseQuery(NARROW_QUERY).px + 1);
  });
});

describe('sw.js の既定の文言: MESSAGES と一致する', () => {
  const sw = readFileSync(SW_PATH, 'utf-8');

  it('既定の本文が、MESSAGES.push.defaultBody と同じ', () => {
    expect(sw).toContain(`: '${MESSAGES.push.defaultBody}'`);
  });

  it('既定のタイトルが、MESSAGES.appName と同じ', () => {
    expect(sw).toContain(`: '${MESSAGES.appName}'`);
  });
});
