/**
 * 图标选择面板（第 1 期 1-3c）：搜索 + 吸顶分类芯片 + 按分类分组的 5 列网格。
 * - 滚动时分类芯片联动高亮，点芯片滚动到对应分类；
 * - 点图标出现选中外圈并轻弹，200ms 后面板关闭；
 * - 搜索匹配中文名和关键词，无结果时朵朵疑惑 + "没找到，换个词试试"。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { specialIcons, isSpecialIcon } from '@/domain/membership/appearance';
import { hasAppearancePro } from '@/stores/appearanceAccess';
import { openMembership } from '@/features/membership/entry';
import { iconPickerCopy } from '@/copy/project';
import { useT } from '@/i18n';
import { haptics } from '@/platform/haptics';
import { kv } from '@/platform/kv';
import { AppText } from '@/ui/components/AppText';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { keyboardScrollProps } from '@/ui/components/KeyboardForm';

import { projectIconCategories, projectIconRegistry } from '@/ui/icons/generated/projectIcons';
import { SketchChip, SketchInputBox } from '@/ui/windowJournal/SketchPrimitives';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { springs } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space, type } from '@/ui/tokens';

const RECENT_KEY = 'recentIcons';
const RECENT_MAX = 10;
const CELL = 64;
const CLOSE_DELAY_MS = 200;
const PROGRAMMATIC_LOCK_MS = 700;

export function recentIcons(): string[] {
  return kv.getJSON<string[]>(RECENT_KEY) ?? [];
}

export function rememberIcon(id: string): void {
  kv.setJSON(RECENT_KEY, [id, ...recentIcons().filter((x) => x !== id)].slice(0, RECENT_MAX));
}

/** 图标所在分类的推荐颜色 */
export function recommendedColorOf(iconId: string): string | null {
  const category = iconId.split('/')[0];
  return projectIconCategories.find((c) => c.id === category)?.color ?? null;
}

function IconCell({ id, selected, onPress }: { id: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useT('project');
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const fallback = projectIconRegistry.find((i) => i.id === id)?.name ?? id;
  const name = isSpecialIcon(id)
    ? t('personal.' + id.slice(4), { ns: 'settings' })
    : t(`iconPicker.icons.${id.replace('/', '_')}`, { defaultValue: fallback });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      onPress={() => {
        scale.value = withSequence(withTiming(1.12, { duration: 90 }), withSpring(1, springs.bouncy));
        onPress();
      }}
      style={styles.cell}
    >
      <Animated.View style={[styles.cellInner, { borderColor: selected ? colors.accent : 'transparent' }, style]}>
        <SpotIllustration iconId={id} size={52} />
      </Animated.View>
    </Pressable>
  );
}

interface Section {
  id: string;
  title: string;
  icons: string[];
}

export function IconPickerSheet({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const { t } = useT('project');
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [picked, setPicked] = useState(value);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const chipsScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef<Record<string, number>>({});
  const chipLayouts = useRef<Record<string, { x: number; width: number }>>({});
  const chipsViewportWidth = useRef(0);
  const listViewportHeight = useRef(0);
  const listContentHeight = useRef(0);
  /** 程序滚动锁定：防止点击 Tab 后滚动途经中间分组或撞底回弹时，onScroll 把高亮强行拉回 */
  const programmaticScroll = useRef<{ active: boolean; settled: boolean; targetY: number }>({
    active: false,
    settled: true,
    targetY: 0,
  });
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (unlockTimer.current) clearTimeout(unlockTimer.current);
    };
  }, []);

  const sections = useMemo<Section[]>(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      const icons = projectIconRegistry
        .filter((i) => {
          const localized = t(`iconPicker.icons.${i.id.replace('/', '_')}`, { defaultValue: i.name }).toLowerCase();
          return (
            localized.includes(q) ||
            i.id.toLowerCase().includes(q) ||
            i.name.toLowerCase().includes(q) ||
            i.keywords.some((k) => {
              const kw = k.toLowerCase();
              return kw.includes(q) || q.includes(kw);
            })
          );
        })
        .map((i) => i.id);
      const extras = specialIcons.filter(
        (id) =>
          t('personal.' + id.slice(4), { ns: 'settings' })
            .toLowerCase()
            .includes(q) || id.includes(q),
      );
      return [
        { id: 'search', title: '', icons },
        ...(extras.length ? [{ id: 'pro', title: t('personal.icons', { ns: 'settings' }), icons: extras }] : []),
      ];
    }
    const recent = recentIcons().filter((id) => projectIconRegistry.some((i) => i.id === id));
    const byCategory: Section[] = projectIconCategories.map((c) => ({
      id: c.id,
      title: t(`iconPicker.categories.${c.id}`, { defaultValue: c.name }),
      icons: projectIconRegistry.filter((i) => i.category === c.id).map((i) => i.id),
    }));
    byCategory.push({ id: 'pro', title: t('personal.icons', { ns: 'settings' }), icons: [...specialIcons] });
    return recent.length > 0
      ? [{ id: 'recent', title: iconPickerCopy.recentTitle, icons: recent }, ...byCategory]
      : byCategory;
  }, [query, t]);

  const [active, setActive] = useState<string>(() => sections[0]?.id ?? 'health');

  const scrollChipIntoView = useCallback((id: string) => {
    const layout = chipLayouts.current[id];
    const viewport = chipsViewportWidth.current;
    if (!layout || viewport <= 0) return;
    const x = Math.max(0, layout.x + layout.width / 2 - viewport / 2);
    chipsScroll.current?.scrollTo({ x, animated: true });
  }, []);

  useEffect(() => {
    if (!query && !sections.some((s) => s.id === active)) {
      const first = sections[0]?.id ?? 'health';
      setActive(first);
    }
  }, [active, query, sections]);

  const pick = (id: string) => {
    if (isSpecialIcon(id) && id !== value && !hasAppearancePro()) {
      openMembership({ origin: 'appearance' });
      return;
    }
    haptics.selection();
    setPicked(id);
    setTimeout(() => {
      rememberIcon(id);
      onPick(id);
    }, CLOSE_DELAY_MS);
  };

  const handleChipPress = (id: string) => {
    setActive(id);
    scrollChipIntoView(id);
    const rawOffset = offsets.current[id] ?? 0;
    const maxScrollY = Math.max(0, listContentHeight.current - listViewportHeight.current);
    const targetY = maxScrollY > 0 ? Math.min(rawOffset, maxScrollY) : rawOffset;
    if (unlockTimer.current) clearTimeout(unlockTimer.current);
    programmaticScroll.current = {
      active: true,
      settled: false,
      targetY,
    };
    unlockTimer.current = setTimeout(() => {
      programmaticScroll.current.settled = true;
      unlockTimer.current = null;
    }, PROGRAMMATIC_LOCK_MS);
    scroll.current?.scrollTo({ y: targetY, animated: true });
  };

  const onScroll = (y: number) => {
    if (programmaticScroll.current.active) {
      const movedAway = Math.abs(y - programmaticScroll.current.targetY) > 20;
      if (!programmaticScroll.current.settled || !movedAway) return;
      programmaticScroll.current.active = false;
    }
    let current = sections[0]?.id ?? 'health';
    for (const s of sections) if ((offsets.current[s.id] ?? Infinity) <= y + 12) current = s.id;
    const maxScrollY = Math.max(0, listContentHeight.current - listViewportHeight.current);
    if (maxScrollY > 0 && y >= maxScrollY - 4 && sections.length > 0) {
      current = sections[sections.length - 1].id;
    }
    if (current !== active) {
      setActive(current);
      scrollChipIntoView(current);
    }
  };

  const chips = [
    ...(sections.some((s) => s.id === 'recent') ? [{ id: 'recent', name: iconPickerCopy.recent }] : []),
    ...projectIconCategories.map((c) => ({
      id: c.id,
      name: t(`iconPicker.categoryChips.${c.id}`, { defaultValue: c.name.slice(0, 2) }),
    })),
    { id: 'pro', name: 'Pro' },
  ];

  return (
    <View style={{ height: height - insets.top - 96, flexShrink: 1 }}>
      <SketchInputBox focused={searchFocused} seed={75}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          maxLength={24}
          placeholder={iconPickerCopy.search}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          returnKeyType="search"
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          style={[type.callout, styles.searchInput, { color: colors.text }]}
        />
      </SketchInputBox>
      {!query ? (
        <FadingHorizontalScroll
          ref={chipsScroll}
          fadeColor={scheme === 'dark' ? colors.card : colors.background}
          keyboardShouldPersistTaps="handled"
          style={styles.chipsScroll}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={styles.chips}
          onLayout={(e) => {
            chipsViewportWidth.current = e.nativeEvent.layout.width;
          }}
        >
          {chips.map((c) => (
            <View
              key={c.id}
              onLayout={(e) => {
                chipLayouts.current[c.id] = {
                  x: e.nativeEvent.layout.x,
                  width: e.nativeEvent.layout.width,
                };
              }}
            >
              <SketchChip
                size="md"
                label={c.name}
                active={active === c.id}
                onPress={() => {
                  haptics.selection();
                  handleChipPress(c.id);
                }}
              />
            </View>
          ))}
        </FadingHorizontalScroll>
      ) : null}
      <ScrollView
        showsVerticalScrollIndicator={false}
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={styles.body}
        contentInsetAdjustmentBehavior="never"
        {...keyboardScrollProps}
        scrollEventThrottle={16}
        onLayout={(e) => {
          listViewportHeight.current = e.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_w, h) => {
          listContentHeight.current = h;
        }}
        onScrollBeginDrag={() => {
          programmaticScroll.current.active = false;
        }}
        onScroll={(e) => onScroll(e.nativeEvent.contentOffset.y)}
      >
        {sections.map((section) => (
          <View
            key={section.id}
            onLayout={(e) => {
              offsets.current[section.id] = e.nativeEvent.layout.y;
            }}
          >
            {section.title ? (
              <AppText variant="callout" tone="secondary" style={styles.sectionTitle}>
                {section.title}
              </AppText>
            ) : null}
            <View style={styles.grid}>
              {section.icons.map((id) => (
                <IconCell key={`${section.id}-${id}`} id={id} selected={picked === id} onPress={() => pick(id)} />
              ))}
            </View>
          </View>
        ))}
        {query && sections.every((s) => !s.icons.length) ? (
          <View style={styles.empty}>
            <SpotIllustration spot="diary" size={110} />
            <AppText variant="body" tone="secondary">
              {iconPickerCopy.empty}
            </AppText>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  searchInput: { flex: 1, padding: 0, margin: 0 },
  chipsScroll: { flexGrow: 0 },
  chips: { gap: space.sm, paddingVertical: space.md },
  body: { paddingBottom: 120 },
  sectionTitle: { marginTop: space.md, marginBottom: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '20%', alignItems: 'center', marginBottom: space.sm },
  cellInner: {
    width: CELL,
    height: CELL,
    borderRadius: radius.small,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', gap: space.md, paddingTop: space.xxl },
});
