/**
 * 閲覧できるハウスがないときの案内（ダッシュボード・観点の詳細・満足度の詳細。ページ・ドロワーとも）。
 * 全ハウスを閲覧できる権限なら、設備の登録を案内する（設備管理への導線つき）。そうでなければ、ハウスの割り当てを管理者へ連絡するよう案内する。
 */

import type { ReactNode } from 'react';
import { usePermission } from '../hooks/use-permission.ts';
import { MESSAGES } from '../i18n/messages.ts';
import { PATHS } from '../router/paths.ts';
import { Link } from '../router/router.tsx';
import { Icon } from './icon.tsx';

export function NoFacilityNotice(): ReactNode {
  const canViewAll = usePermission('equipment:view-all');
  return (
    <div role="status" className="notice notice-info">
      <Icon name="info" size={18} />
      {canViewAll ? (
        <>
          <p>{MESSAGES.dashboard.noEquipment}</p>
          <p className="notice-links">
            <Link to={PATHS.settingsEquipment}>{MESSAGES.nav.equipment}</Link>
          </p>
        </>
      ) : (
        <p>{MESSAGES.dashboard.noViewableFacility}</p>
      )}
    </div>
  );
}
