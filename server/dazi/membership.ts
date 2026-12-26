/** V3 仅信任 AccountService 从数据库读取的当前账号等级。旧身份码服务不挂载这些路由。 */
export function allowsNestCommand(command: Record<string, unknown>): boolean {
  switch (command.type) {
    case 'preview':
    case 'revokeInvite':
    case 'leave':
    case 'disband':
    case 'deleteAccount':
      return true;
    case 'push':
      return command.token === null;
    case 'preferences':
      return command.allowReminders === false;
    default:
      return false;
  }
}

export function allowsRecoveryCommand(type: string): boolean {
  return ['recoveryOverview', 'operationStatus', 'unshare', 'leave', 'deleteAccount', 'revokeDevice'].includes(type);
}
