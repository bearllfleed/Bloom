import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

export interface ProjectOption {
  id: string;
  label: string;
  iconId?: string;
  checkedIn: boolean;
}

interface PickerProps {
  options: readonly ProjectOption[];
  selected: readonly string[];
  onToggle: (id: string) => void;
  onClose: () => void;
}

const MAX_DIRECT = 6;
const PAGE_SIZE = 5;
const NAV_SLOT_INDEX = 3;
// 当超过 6 个项目时，保留底部槽位固定给「换一组」，方便连续点击循环浏览且按钮位置不跳动。
const PAGED_ANGLES = [
  -Math.PI / 2,
  -Math.PI / 6,
  Math.PI / 6,
  Math.PI / 2,
  (5 * Math.PI) / 6,
  (-5 * Math.PI) / 6,
] as const;

function orderOptions(options: readonly ProjectOption[], selected: readonly string[]): ProjectOption[] {
  const ids = new Set(selected);
  return [...options.filter((item) => ids.has(item.id)), ...options.filter((item) => !ids.has(item.id))];
}

function pageItemsOf(ordered: readonly ProjectOption[], page: number): { item: ProjectOption | null; angle: number }[] {
  if (ordered.length <= MAX_DIRECT) {
    return ordered.map((item, index) => ({
      item,
      angle: (index * 2 * Math.PI) / ordered.length - (ordered.length === 2 ? Math.PI : Math.PI / 2),
    }));
  }
  const slice = ordered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const projectSlots = [0, 1, 2, 4, 5] as const;
  const entries: { item: ProjectOption | null; angle: number }[] = slice.map((item, idx) => ({
    item,
    angle: PAGED_ANGLES[projectSlots[idx]!]!,
  }));
  entries.push({ item: null, angle: PAGED_ANGLES[NAV_SLOT_INDEX]! });
  return entries;
}

export function MoodProjectPicker({ options, selected, onToggle, onClose }: PickerProps) {
  const { t } = useT('mood');
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  // 只在打开时排一次，连续点选时图标保持原位。
  const [ordered] = useState(() => orderOptions(options, selected));
  const [page, setPage] = useState(0);

  const pageCount = ordered.length <= MAX_DIRECT ? 1 : Math.ceil(ordered.length / PAGE_SIZE);
  const currentPage = page % pageCount;
  const entries = pageItemsOf(ordered, currentPage);

  const available = Math.min(width - 24, height - insets.top - insets.bottom - 56);
  const single = ordered.length === 1;
  const diameter = Math.min(single ? 226 : ordered.length <= 3 ? 310 : 356, available);
  const ids = new Set(selected);
  const status = selected.length
    ? t('picker.selectedCount', { count: selected.length })
    : single
      ? t('picker.unselected')
      : t('picker.multiSelect');
  const size = diameter < 310 ? 38 : diameter < 340 ? 42 : 48;
  const cellWidth = single ? 142 : diameter * 0.27;
  const cellHeight = diameter < 310 ? 74 : 84;
  const radius = single ? 50 : diameter * 0.335;
  const centerSize = diameter < 310 ? 78 : 90;

  const nextPage = () => {
    haptics.selection();
    setPage((prev) => (prev + 1) % pageCount);
  };

  return (
    <Modal transparent visible animationType={reduced ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('picker.closeA11y')}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.circle,
            {
              width: diameter,
              height: diameter,
              borderRadius: diameter / 2,
              backgroundColor: colors.background,
              marginBottom: Math.max(insets.bottom, 12) + 14,
            },
          ]}
        >
          <Animated.View
            key={currentPage}
            entering={reduced ? undefined : FadeIn.duration(180)}
            style={StyleSheet.absoluteFill}
          >
            {entries.map(({ item, angle }) => {
              const checked = item !== null && ids.has(item.id);
              const navLabel = t('picker.nextGroupA11y', { current: currentPage + 1, total: pageCount });
              return (
                <Pressable
                  key={item ? 'project-' + item.id : 'next-page'}
                  accessibilityRole={item ? 'checkbox' : 'button'}
                  accessibilityLabel={item ? item.label : navLabel}
                  accessibilityState={item ? { checked } : undefined}
                  onPress={() => {
                    if (item) {
                      haptics.selection();
                      onToggle(item.id);
                    } else {
                      nextPage();
                    }
                  }}
                  style={({ pressed }) => [
                    styles.item,
                    {
                      width: cellWidth,
                      height: cellHeight,
                      left: (diameter - cellWidth) / 2 + radius * Math.cos(angle),
                      top: (diameter - cellHeight) / 2 + radius * Math.sin(angle),
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <View
                    style={[
                      styles.art,
                      {
                        width: size + 4,
                        height: size + 4,
                        borderRadius: (size + 4) / 2,
                        backgroundColor: !item || checked ? colors.accentSoft : 'transparent',
                      },
                    ]}
                  >
                    {item ? (
                      <SpotIllustration iconId={item.iconId} name={item.label} size={size} />
                    ) : (
                      <Icon name="chevron-right" size={22} color={colors.primary} />
                    )}
                    {checked ? (
                      <View style={[styles.tick, { backgroundColor: colors.primary }]}>
                        <Icon name="check" size={13} color={colors.onPrimary} />
                      </View>
                    ) : null}
                  </View>
                  <AppText
                    variant="caption"
                    align="center"
                    numberOfLines={2}
                    tone={checked || !item ? 'link' : 'primary'}
                    style={[styles.itemLabel, checked && styles.bold]}
                  >
                    {item ? item.label : t('picker.nextGroup', { current: currentPage + 1, total: pageCount })}
                  </AppText>
                </Pressable>
              );
            })}
          </Animated.View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('picker.doneA11y', { status })}
            onPress={onClose}
            style={({ pressed }) => [
              styles.center,
              {
                width: centerSize,
                height: centerSize,
                borderRadius: centerSize / 2,
                backgroundColor: colors.accentSoft,
              },
              single && { transform: [{ translateY: 46 }] },
              pressed && styles.pressed,
            ]}
          >
            <AppText variant="title3" tone="link">
              {t('picker.done')}
            </AppText>
            <AppText variant="micro" tone="secondary">
              {status}
            </AppText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  circle: { alignItems: 'center', justifyContent: 'center' },
  item: { position: 'absolute', alignItems: 'center', justifyContent: 'center', gap: 3 },
  art: { alignItems: 'center', justifyContent: 'center' },
  tick: {
    position: 'absolute',
    right: -3,
    bottom: 0,
    borderRadius: 10,
    width: 19,
    height: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: { lineHeight: 15 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 3 },
  pressed: { opacity: 0.6 },
  bold: { fontWeight: '600' },
});
