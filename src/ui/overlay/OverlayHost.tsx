/**
 * 全局弹层宿主：挂在根布局最上层，按层级渲染排队弹层、面板、菜单、确认框、撤销条。
 * 层级从下到上：排队弹层 → 底部面板 → 长按菜单 → 确认框 → 撤销条。
 */
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { overlay, useOverlayStore, type QueuedOverlay } from '@/stores/overlayQueue';
import { useMotionReduced } from '@/ui/motion';
import { duration } from '@/ui/tokens';

import { DialogView } from './DialogView';
import { MenuView } from './MenuView';
import { SheetView } from './SheetView';
import { ToastView } from './ToastView';

function ActiveOverlayView({ active }: { active: QueuedOverlay }) {
  const reduced = useMotionReduced();
  const transitionMs = reduced ? duration.reduced : duration.base;
  return (
    <Animated.View
      entering={FadeIn.duration(transitionMs)}
      exiting={FadeOut.duration(transitionMs)}
      style={StyleSheet.absoluteFill}
    >
      {active.render(() => overlay.closeActive())}
    </Animated.View>
  );
}

export function OverlayHost() {
  const { toast, dialog, sheets, menu, modal, active } = useOverlayStore();
  const hasAny = toast || dialog || sheets.length > 0 || menu || modal || active;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={hasAny ? 'box-none' : 'none'}>
      {active ? <ActiveOverlayView key={active.id} active={active} /> : null}
      {modal ? (
        modal.selfAnimated ? (
          <View key={modal.id} style={StyleSheet.absoluteFill}>
            {modal.render(() => overlay.closeModal(modal.id))}
          </View>
        ) : (
          <Animated.View
            key={modal.id}
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(140)}
            style={StyleSheet.absoluteFill}
          >
            {modal.render(() => overlay.closeModal(modal.id))}
          </Animated.View>
        )
      ) : null}
      {sheets.map((sheet) => (
        <SheetView key={sheet.id} sheet={sheet} />
      ))}
      {menu ? <MenuView key={menu.id} menu={menu} /> : null}
      {dialog ? <DialogView key={dialog.id} dialog={dialog} /> : null}
      {toast ? <ToastView key={toast.id} toast={toast} /> : null}
    </View>
  );
}
