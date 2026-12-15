/**
 * 搭子 M1 账号客户端桥接导出与只读数据查找辅助。
 */
import type { RecoveryNest, RecoveryOverviewData } from '@/domain/dazi/recoveryContract';
import { accountClient, useAccountState } from '@/services/dazi/accountClient';

export { accountClient, useAccountState };

export function findRecoveryNestById(
  overview: RecoveryOverviewData | null | undefined,
  nestId: string | undefined,
): RecoveryNest | undefined {
  if (!overview || !nestId) return undefined;
  return overview.nests.find((item) => item.id === nestId);
}
