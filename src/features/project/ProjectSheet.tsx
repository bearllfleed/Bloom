import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { useFormFontStyle } from '@/ui/components/formFont';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { fontFamily } from '@/ui/tokens';
import { PencilLine } from '@/ui/windowJournal/PencilLine';

const artwork = {
  frequency: require('../../../assets/window-journal/form-frequency.webp'),
  reminder: require('../../../assets/window-journal/form-reminder.webp'),
  date: require('../../../assets/window-journal/form-date.webp'),
  seedling: require('../../../assets/window-journal/form-seedling.webp'),
};

export function ProjectSheet({
  title,
  children,
  disabled,
  onDone,
}: {
  title: string;
  children: ReactNode;
  disabled?: boolean;
  onDone: () => void;
}) {
  const { height } = useWindowDimensions();
  const { t } = useT('common');
  const formFont = useFormFontStyle();
  return (
    <View style={{ flexShrink: 1, maxHeight: height * 0.82 }}>
      <AppText accessibilityRole="header" align="center" style={[styles.title, formFont]}>
        {title}
      </AppText>
      <KeyboardScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {children}
      </KeyboardScrollView>
      <CandyButton serif label={t('actions.done')} onPress={onDone} disabled={disabled} style={styles.button} />
    </View>
  );
}

export function SheetHero({
  picture,
  label,
  value,
  unit,
  hint,
}: {
  picture: keyof typeof artwork;
  label: string;
  value: string;
  unit?: string;
  hint?: string;
}) {
  const { colors } = useTheme();
  const formFont = useFormFontStyle();
  const { width, height } = useWindowDimensions();
  const size = Math.min(picture === 'date' ? 134 : 172, width * 0.41, height * 0.21);
  const fontSize = Math.min(
    /^\d/.test(value) ? 62 : 34,
    (width - 48 - size) / (value.length * 0.61 + (unit ? 1.35 : 0.1)),
    size * 0.42,
  );
  return (
    <View style={[styles.hero, { borderBottomColor: colors.hairline }]}>
      <View style={styles.copy}>
        <AppText style={[styles.label, formFont]}>{label}</AppText>
        <View style={styles.valueRow}>
          <View style={styles.value}>
            <AppText
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.05}
              color={colors.primary}
              style={[{ fontFamily: fontFamily.form, fontSize, lineHeight: fontSize * 1.22 }, formFont]}
            >
              {value}
            </AppText>
            <PencilLine color={colors.primary} />
          </View>
          {unit ? <AppText style={[styles.unit, formFont]}>{unit}</AppText> : null}
        </View>
        {hint ? (
          <AppText variant="caption" tone="secondary">
            {hint}
          </AppText>
        ) : null}
      </View>
      <Image accessible={false} resizeMode="contain" source={artwork[picture]} style={{ width: size, height: size }} />
    </View>
  );
}

export function SheetChoice({
  label,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const formFont = useFormFontStyle();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      onPress={onPress}
      style={styles.choice}
    >
      <View>
        <AppText
          align="center"
          style={[styles.choiceLabel, formFont]}
          color={disabled ? colors.textMuted : selected ? colors.primary : colors.textSecondary}
        >
          {label}
        </AppText>
        <View style={{ height: 8 }}>{selected ? <PencilLine color={colors.primary} /> : null}</View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fontFamily.form, fontSize: 23, lineHeight: 34, marginBottom: 8 },
  scroll: { flexGrow: 0 },
  body: { paddingBottom: 4 },
  button: { marginTop: 16 },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, gap: 5, paddingLeft: 3 },
  label: { fontFamily: fontFamily.form, fontSize: 19, lineHeight: 26 },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 9 },
  value: { flexShrink: 1 },
  unit: { fontFamily: fontFamily.form, fontSize: 16, lineHeight: 24, flexShrink: 1 },
  choice: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingTop: 7 },
  choiceLabel: { fontFamily: fontFamily.form, fontSize: 16, lineHeight: 24 },
});
