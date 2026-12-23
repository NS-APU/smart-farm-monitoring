/**
 * 未読が増えたことを、画面を見ていない利用者（スクリーンリーダー）にも知らせる文言（V-182）。
 * 前回より増えたときだけ文言を返し、減った・変わらないときは空にする。
 * 件数が分からない間（undefined）は、知らせず、直前の件数を保つ（復帰したときに、増えていれば知らせる）。
 */

import { useEffect, useRef, useState } from 'react';
import { MESSAGES } from '../i18n/messages.ts';

export function useCountAnnouncement(count: number | undefined): string {
  const previousCount = useRef(count ?? 0);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    const increased = count !== undefined && count > previousCount.current;
    setAnnouncement(increased ? MESSAGES.common.newNotifications(count) : '');
    if (count !== undefined) {
      previousCount.current = count;
    }
  }, [count]);
  return announcement;
}
