/** 別の URL へ、履歴に残さずに移す（以前の URL・権限のない画面の行き先）。 */

import { useEffect, type ReactNode } from 'react';
import { navigate } from './router.tsx';

export function Redirect(props: { readonly to: string }): ReactNode {
  const { to } = props;
  useEffect(() => {
    navigate(to, { replace: true });
  }, [to]);
  return null;
}
