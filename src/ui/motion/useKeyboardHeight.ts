/**
 * 键盘高度：iOS 用 will 事件跟随动画，Android 用 did 事件。
 * 用于底部面板和吸底按钮随键盘上移。
 */
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', (event) => setHeight(event.endCoordinates.height)),
      Keyboard.addListener('keyboardDidHide', () => setHeight(0)),
    ];
    if (Platform.OS === 'ios') {
      subscriptions.push(
        Keyboard.addListener('keyboardWillShow', (event) => setHeight(event.endCoordinates.height)),
        Keyboard.addListener('keyboardWillHide', () => setHeight(0)),
      );
    }
    setHeight(Keyboard.metrics()?.height ?? 0);
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  return height;
}
