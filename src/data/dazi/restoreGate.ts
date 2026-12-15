/**
 * 搭子恢复门控与个人数据集标识（技术方案 04）。
 * 零数据库/网络/原生模块副作用：仅在内存中维护恢复阻断状态，供 backupService 在替换数据库前同步止损。
 */
export const DAZI_DATASET_KEY = 'private_dazi_dataset';

export interface DaziRestoreListener {
  onBegin(): void;
  onEnd(replaced: boolean): void;
}

const listeners = new Set<DaziRestoreListener>();
let restoreInFlight = false;
let uncertainReason: string | null = null;

function notifyBegin(): void {
  for (const listener of listeners) {
    try {
      listener.onBegin();
    } catch {
      // 恢复门控通知异常不应阻断本地备份流程
    }
  }
}

export const daziRestoreGate = {
  isBlocked(): boolean {
    return restoreInFlight || uncertainReason !== null;
  },

  isUncertain(): boolean {
    return uncertainReason !== null;
  },

  blockedReason(): string | null {
    return uncertainReason;
  },

  register(listener: DaziRestoreListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  beginRestore(): void {
    restoreInFlight = true;
    notifyBegin();
  },

  endRestore(replaced: boolean): void {
    restoreInFlight = false;
    for (const listener of listeners) {
      try {
        listener.onEnd(replaced);
      } catch {
        // 恢复门控通知异常不应阻断本地备份流程
      }
    }
  },

  /** 恢复中断、回滚失败或清理未完成时持久化阻断上传，直到恢复流程确认状态一致后才解除 */
  markUncertain(reason: string): void {
    uncertainReason = reason;
    notifyBegin();
  },

  clearUncertain(): void {
    uncertainReason = null;
  },
};
