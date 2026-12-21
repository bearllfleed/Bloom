/** 仅格式化用于展示的目标整数部分，编辑和保存始终使用原值。 */
export function groupTargetDigits(value: string) {
  return value.replace(/^\d+/, (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
}
