import { useState } from 'react';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { type } from '@/ui/tokens';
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

// 当天项目已经按打卡状态排好序。长名称也保留列表入口，以便查看全名。
function ringOptions(options: readonly ProjectOption[], selected: readonly string[]) {
  if (options.length <= 6 && options.every((item) => [...item.label].length <= 5)) return options;
  const ids = new Set(selected);
  const first = [...options.filter((item) => ids.has(item.id)), ...options.filter((item) => !ids.has(item.id))].slice(
    0,
    5,
  );
  return [...first.slice(0, 3), null, ...first.slice(3)];
}

export function MoodProjectPicker({ options, selected, onToggle, onClose }: PickerProps) {
  const { colors } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useMotionReduced();
  // 只在打开时排一次，连续点选时图标保持原位。
  const [items] = useState(() => ringOptions(options, selected));
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const available = Math.min(width - 28, height - insets.top - insets.bottom - 72);
  const single = items.length === 1;
  const diameter = Math.min(single ? 226 : items.length <= 3 ? 310 : 354, available);
  const listOnly = available < 288 || fontScale > 1.25;
  const showList = all || listOnly;
  const search = query.trim().toLowerCase();
  const matches = search ? options.filter((item) => item.label.toLowerCase().includes(search)) : options;
  const ids = new Set(selected);
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };
  const back = () => {
    if (all && !listOnly) {
      Keyboard.dismiss();
      setQuery('');
      setAll(false);
    } else close();
  };
  const status = selected.length ? '已选 ' + selected.length + ' 项' : single ? '未选择' : '可多选';
  const size = diameter < 320 ? 40 : 48;
  const cellWidth = single ? 142 : diameter * 0.26;
  const radius = single ? 50 : diameter * 0.332;
  return (
    <Modal transparent visible animationType={reduced ? 'none' : 'fade'} onRequestClose={back} statusBarTranslucent>
      <KeyboardAvoidingView
        style={[styles.root, { paddingTop: insets.top + 8 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭项目选择"
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        {showList ? (
          <View
            style={[
              styles.list,
              { backgroundColor: colors.background, paddingBottom: Math.max(12, insets.bottom), height: height * 0.76 },
            ]}
          >
            <View style={styles.head}>
              {listOnly ? null : (
                <Pressable
                  style={styles.back}
                  accessibilityLabel="返回环形选择"
                  accessibilityRole="button"
                  onPress={back}
                >
                  <Icon name="back" size={20} />
                </Pressable>
              )}
              <AppText variant="title2" style={styles.flex}>
                关联项目
              </AppText>
              <Pressable accessibilityRole="button" style={styles.finish} onPress={close}>
                <AppText variant="callout" tone="link">
                  {selected.length ? '完成 (' + selected.length + ')' : '完成'}
                </AppText>
              </Pressable>
            </View>
            <View style={[styles.search, { borderBottomColor: colors.hairline }]}>
              <Icon name="search" size={18} color={colors.textSecondary} />
              <TextInput
                style={[styles.flex, type.body, { color: colors.text }]}
                value={query}
                onChangeText={setQuery}
                placeholder="搜索项目"
                accessibilityLabel="搜索项目"
                placeholderTextColor={colors.textMuted}
                returnKeyType="search"
                autoCorrect={false}
              />
              {query ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="清除搜索"
                  style={styles.back}
                  onPress={() => setQuery('')}
                >
                  <Icon name="close" size={18} />
                </Pressable>
              ) : null}
            </View>
            <FlatList
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              data={matches}
              keyExtractor={(item) => item.id}
              ListEmptyComponent={
                <AppText align="center" tone="secondary" style={styles.empty}>
                  没有找到相关项目
                </AppText>
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: ids.has(item.id) }}
                  onPress={() => onToggle(item.id)}
                  style={[styles.row, { borderBottomColor: colors.hairline }]}
                >
                  <SpotIllustration iconId={item.iconId} name={item.label} size={42} />
                  <View style={styles.flex}>
                    <AppText>{item.label}</AppText>
                    {item.checkedIn ? (
                      <AppText variant="caption" tone="secondary">
                        已打卡
                      </AppText>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.check,
                      {
                        borderColor: ids.has(item.id) ? colors.primary : colors.textMuted,
                        backgroundColor: ids.has(item.id) ? colors.primary : 'transparent',
                      },
                    ]}
                  >
                    {ids.has(item.id) ? <Icon name="check" size={15} color={colors.onPrimary} /> : null}
                  </View>
                </Pressable>
              )}
            />
          </View>
        ) : (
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
            {items.map((item, index) => {
              const angle = (index * 2 * Math.PI) / items.length - (items.length === 2 ? Math.PI : Math.PI / 2);
              const checked = item !== null && ids.has(item.id);
              return (
                <Pressable
                  key={item ? 'project-' + item.id : 'more'}
                  accessibilityRole={item ? 'checkbox' : 'button'}
                  accessibilityLabel={item?.label ?? '全部项目'}
                  accessibilityState={item ? { checked } : undefined}
                  onPress={() => (item ? onToggle(item.id) : setAll(true))}
                  style={({ pressed }) => [
                    styles.item,
                    {
                      width: cellWidth,
                      left: (diameter - cellWidth) / 2 + radius * Math.cos(angle),
                      top: diameter / 2 - 38 + radius * Math.sin(angle),
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.art, { backgroundColor: checked ? colors.accentSoft : 'transparent' }]}>
                    {item ? (
                      <SpotIllustration iconId={item.iconId} name={item.label} size={size} />
                    ) : (
                      <SpotIllustration spot="folder" size={size} />
                    )}
                    {checked ? (
                      <View style={[styles.tick, { backgroundColor: colors.primary }]}>
                        <Icon name="check" size={13} color={colors.onPrimary} />
                      </View>
                    ) : null}
                  </View>
                  <AppText
                    variant="caption"
                    numberOfLines={1}
                    tone={checked || !item ? 'link' : 'primary'}
                    style={checked ? styles.bold : undefined}
                  >
                    {item?.label ?? '全部项目'}
                  </AppText>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'完成，' + status}
              onPress={close}
              style={({ pressed }) => [
                styles.center,
                single && { transform: [{ translateY: 46 }] },
                { backgroundColor: colors.accentSoft },
                pressed && styles.pressed,
              ]}
            >
              <AppText variant="title3" tone="link">
                完成
              </AppText>
              <AppText variant="micro" tone="secondary">
                {status}
              </AppText>
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  circle: { alignItems: 'center', justifyContent: 'center' },
  item: { position: 'absolute', height: 76, alignItems: 'center', justifyContent: 'center', gap: 3 },
  art: { alignItems: 'center', justifyContent: 'center', width: 50, height: 50, borderRadius: 25 },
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
  center: { alignItems: 'center', justifyContent: 'center', width: 90, height: 90, borderRadius: 45, gap: 3 },
  pressed: { opacity: 0.6 },
  bold: { fontWeight: '600' },
  list: {
    alignSelf: 'stretch',
    flexShrink: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  head: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  back: { minHeight: 48, minWidth: 44, justifyContent: 'center' },
  finish: { minHeight: 48, minWidth: 48, alignItems: 'flex-end', justifyContent: 'center' },
  search: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 48, borderBottomWidth: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { marginTop: 32 },
});
