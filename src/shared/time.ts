/**
 * 時間の単位換算とタイムゾーンの定数。時刻は UTC で扱い、画面に表示するときにのみ日本時間へ変換する
 * （coding-standards.md「型とデータ」）。
 */

export const SECONDS_PER_HOUR = 3600;
export const MINUTES_PER_HOUR = 60;
export const MS_PER_SECOND = 1000;
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

/** 日本時間（画面の表示と、日単位の集計の区切りに使う）。 */
export const TIME_ZONE_JST = 'Asia/Tokyo';
/** 日本時間の UTC からの差（分）。 */
export const JST_OFFSET_MINUTES = 9 * MINUTES_PER_HOUR;
/** 日本時間の UTC からの差（ISO 8601 の表記）。 */
export const JST_OFFSET_ISO = '+09:00';

/** 日本時間の暦日の 0 時（その日の開始。UTC の瞬間）。日単位の集計の区切りに使う（DB・API は UTC のまま）。 */
export function startOfJstDay(instant: Date): Date {
  const offsetMs = JST_OFFSET_MINUTES * MS_PER_MINUTE;
  return new Date(Math.floor((instant.getTime() + offsetMs) / MS_PER_DAY) * MS_PER_DAY - offsetMs);
}

const DATE_KEY_LENGTH = 'YYYY-MM-DD'.length;
const MONTH_KEY_LENGTH = 'YYYY-MM'.length;

/** 日本時間の暦日のキー（YYYY-MM-DD）。日ごとの集計・保存の区切りに使う。 */
export function jstDateKey(instant: Date): string {
  const offsetMs = JST_OFFSET_MINUTES * MS_PER_MINUTE;
  return new Date(instant.getTime() + offsetMs).toISOString().slice(0, DATE_KEY_LENGTH);
}

/** 日本時間の暦月のキー（YYYY-MM）。 */
export function jstMonthKey(instant: Date): string {
  return jstDateKey(instant).slice(0, MONTH_KEY_LENGTH);
}

/** 暦日のキー（YYYY-MM-DD）に、日数を足す（負は引く）。暦日は、タイムゾーンによらず、UTC の日として足す（夏時間がない）。 */
export function addJstDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * MS_PER_DAY)
    .toISOString()
    .slice(0, DATE_KEY_LENGTH);
}

/** 暦日のキーの 0 時（日本時間。UTC の瞬間）。 */
export function startOfJstDateKey(dateKey: string): Date {
  return new Date(Date.parse(`${dateKey}T00:00:00${JST_OFFSET_ISO}`));
}

/** 日本時間の暦月の日数（その時刻が属する月）。 */
export function daysInJstMonth(instant: Date): number {
  const [year, month] = jstMonthKey(instant).split('-').map(Number);
  // 翌月の 0 日 = 当月の末日
  return new Date(Date.UTC(year ?? 0, month ?? 1, 0)).getUTCDate();
}

/**
 * ISO 8601（UTC）の2つの日時の前後を比べる（負: left が前／0: 同時刻／正: left が後）。
 * 表記の長さが同じなら、文字列の比較（高速）。違う場合（ミリ秒の有無。`...:00Z` と `...:00.000Z`）は、
 * 文字列のままでは、同じ時刻でも順序がずれる（`Z` は `.` より後ろ）ため、日時として比べる（V-088）。
 */
export function compareIsoInstants(left: string, right: string): number {
  if (left.length === right.length) {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  return Date.parse(left) - Date.parse(right);
}

/** 日時（Date）を、ISO 8601（UTC）の文字列にする。値がない（null）ときは null のまま。 */
export function toIsoOrNull(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}
