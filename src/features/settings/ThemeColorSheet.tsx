import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { TextField } from '@/ui/components/TextField';
import { radius, space } from '@/ui/tokens';
import { resolveCustomTheme, resolveThemeColor, themeFor } from '@/ui/tokens/themes';

function ThemePreview({ scheme, hex }: { scheme: 'light' | 'dark'; hex: string | null }) {
  const choice = usePrefs((state) => resolveThemeColor(state.themeColor));
  const { colors, heat } = useMemo(() => themeFor(scheme, choice, hex), [scheme, choice, hex]);
  return (
    <View style={[styles.preview, { backgroundColor: colors.background, borderColor: colors.cardEdge }]}>
      <AppText variant="callout" color={colors.text}>
        {scheme === 'light' ? '浅色' : '深色'}
      </AppText>
      <AppText variant="caption" color={colors.textSecondary}>
        正文预览
      </AppText>
      <View style={styles.scale} accessibilityLabel="热力等级预览">
        {heat.map((color, index) => (
          <View key={index} style={[styles.level, { backgroundColor: color }]} />
        ))}
      </View>
      <View style={[styles.chip, { backgroundColor: colors.accentSofter }]}>
        <AppText variant="caption" color={colors.link}>
          ✓ 已选中
        </AppText>
      </View>
      <View style={[styles.chip, { backgroundColor: colors.primary }]}>
        <AppText variant="caption" color={colors.onPrimary}>
          主按钮
        </AppText>
      </View>
    </View>
  );
}

function ThemeColorSheet({ close }: { close: () => void }) {
  const initial = usePrefs((state) => state.customTheme);
  const [value, setValue] = useState(initial ?? '#2F6F5E');
  const hex = resolveCustomTheme(value);
  return (
    <KeyboardScrollView contentContainerStyle={styles.content}>
      <SheetTitle title="自定义主题色" subtitle="输入六位 HEX 色值。浅色和深色会分别调整，以保持文字清晰。" />
      <TextField
        accessibilityLabel="主题色 HEX 色值"
        autoCapitalize="characters"
        autoCorrect={false}
        countFrom={8}
        maxLength={7}
        placeholder="#2F6F5E"
        value={value}
        onChangeText={setValue}
      />
      {!hex ? (
        <AppText tone="secondary" variant="caption">
          请输入有效的色值，例如 #417A9B。
        </AppText>
      ) : null}
      <View style={styles.previews}>
        <ThemePreview scheme="light" hex={hex} />
        <ThemePreview scheme="dark" hex={hex} />
      </View>
      <CandyButton
        label="保存主题色"
        disabled={!hex}
        onPress={() => {
          if (!hex) return;
          usePrefs.getState().update({ customTheme: hex });
          close();
        }}
      />
      <CandyButton
        label="恢复默认松绿"
        variant="text"
        onPress={() => {
          usePrefs.getState().update({ themeColor: 'sage', customTheme: null });
          close();
        }}
      />
    </KeyboardScrollView>
  );
}

export function openThemeColorSheet() {
  overlay.openSheet((close) => <ThemeColorSheet close={close} />);
}

const styles = StyleSheet.create({
  content: { gap: space.sm },
  previews: { flexDirection: 'row', gap: space.sm },
  preview: { flex: 1, gap: space.xs, padding: space.sm, borderWidth: 1, borderRadius: radius.input },
  scale: { flexDirection: 'row', gap: 3, marginVertical: space.xs },
  level: { flex: 1, height: 12, borderRadius: 3 },
  chip: { padding: space.xs, borderRadius: radius.small, alignItems: 'center' },
});
