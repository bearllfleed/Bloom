import { useRouter, useLocalSearchParams } from 'expo-router';
import { Fragment, useState } from 'react';
import { Pressable, ScrollView, View, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path, Ellipse, Line } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { localDateFromTimestamp, formatMonthDay } from '@/domain/date';
import { stageInfoOf, PET_STAGES } from '@/domain/dazi/growth';
import { useT } from '@/i18n';

import { companionDaysOf, memberAliasOf, formatMessageBody, rowDisplayMeta, nestCopy } from '@/features/dazi/nest/copy';
import { ReactionGlyph } from '@/features/dazi/nest/PetScene';
import { useNestState, findNestById } from '@/features/dazi/nest/useNestClient';
import { kv } from '@/platform/kv';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { AppText } from '@/ui/components/AppText';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset } from '@/ui/tokens';

import { WindowScene } from '@/ui/windowJournal/WindowScene';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

function Footprint({ filled }: { filled: boolean }) {
  const { colors } = useTheme();
  const ink = filled ? colors.emphasis : colors.textSecondary;
  return (
    <Svg width={34} height={34} viewBox="0 0 36 36" fill={filled ? ink : 'none'} stroke={ink} strokeWidth={1.6}>
      <Ellipse cx={6} cy={15} rx={3.2} ry={4.6} transform="rotate(-22 6 15)" />
      <Ellipse cx={13.5} cy={8} rx={3.3} ry={4.9} transform="rotate(-9 13.5 8)" />
      <Ellipse cx={22.5} cy={8} rx={3.3} ry={4.9} transform="rotate(9 22.5 8)" />
      <Ellipse cx={30} cy={15} rx={3.2} ry={4.6} transform="rotate(22 30 15)" />
      <Path d="M7 27 Q7 24 13 18 Q18 12 23 18 Q29 24 29 27 Q29 33 23 32 Q18 30 13 32 Q7 33 7 27 Z" />
    </Svg>
  );
}

export default function NestMemories() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useNestState();
  const nest = findNestById(state, id);
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [info, setInfo] = useState(false);

  if (!nest)
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <TopBar title={t('nest.memories.title')} onBack={() => router.back()} />
        <AppText align="center">{state.busy ? t('nest.memories.loading') : t('nest.memories.unavailable')}</AppText>
      </View>
    );
  const stage = stageInfoOf(nest.footprints);
  const stageKey = 'nest.keepsake.' + nest.id + '.' + nest.me + '.' + stage.index;
  const opened = stage.index > 0 && (revealed === stageKey || kv.getString(stageKey) === 'yes');
  const next = PET_STAGES[stage.index + 1];
  const rows = [...nest.messages]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)
    .map((message) => {
      const row = nest.rows.find((r) => r.id === message.rowId);
      return {
        id: message.id,
        date: message.date,
        title: memberAliasOf(nest, message.from) + formatMessageBody(message, nest.petName),
        note: row ? rowDisplayMeta(row, nest.me).title : '',
        icon: <ReactionGlyph pet={nest.pet} reaction={message.reaction} size={52} />,
      };
    });
  if (nest.pawDate)
    rows.push({
      id: 'paw',
      date: nest.pawDate,
      title: t('nest.memories.pawEvent'),
      note: '',
      icon: <ReactionGlyph reaction="paw" size={52} />,
    });
  rows.push({
    id: 'home',
    date: localDateFromTimestamp(nest.createdAt),
    title: t('nest.memories.petArrived', { petName: nest.petName }),
    note: '',
    icon: <SpotIllustration spot="house" size={52} />,
  });
  rows.sort((a, b) => b.date.localeCompare(a.date));

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <TopBar title={t('nest.memories.title')} onBack={() => router.back()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <WindowScene
          kind={nest.pet === 'dog' ? 'dog' : 'memory'}
          height={Math.round(Math.min(width * 0.53, height * 0.26))}
          onPressPet={() => feedback.petAnimal()}
          accessibilityLabel={t('nest.memories.petA11y', { petName: nest.petName })}
        >
          {opened ? (
            <View
              style={{
                position: 'absolute',
                right: 20,
                bottom: 12,
                padding: 5,
                backgroundColor: colors.background,
                borderRadius: 28,
              }}
            >
              <SpotIllustration spot={(['house', 'paws', 'letter', 'poppy', 'pot'] as const)[stage.index]} size={42} />
            </View>
          ) : null}
        </WindowScene>
        <View style={[styles.body, { paddingHorizontal: width < 360 ? inset.compactPage : inset.page }]}>
          <AppText variant="title1">
            {t('nest.memories.companionHeading', {
              petName: nest.petName,
              days: companionDaysOf(nest.createdAt, clock.now()),
            })}
          </AppText>
          <View style={styles.line}>
            <AppText variant="title3" style={{ flex: 1 }}>
              {stage.name}
            </AppText>
            <AppText variant="callout" tone="secondary">
              {t('common.footprintsUnit', { count: nest.footprints })}
            </AppText>
          </View>
          {next ? (
            <View style={styles.progress}>
              {stage.index === 0 ? (
                [1, 2, 3].map((n) => (
                  <Fragment key={n}>
                    {n > 1 ? (
                      <View style={styles.connector}>
                        <Svg height={3} width="100%">
                          <Line
                            x1={0}
                            x2="100%"
                            y1={1.5}
                            y2={1.5}
                            stroke={colors.textMuted}
                            strokeWidth={1.2}
                            strokeDasharray="3 5"
                            strokeLinecap="round"
                          />
                        </Svg>
                      </View>
                    ) : null}
                    <Footprint filled={n <= stage.footprints} />
                  </Fragment>
                ))
              ) : (
                <View style={{ flex: 1, height: 6, borderRadius: 4, backgroundColor: colors.weak }}>
                  <View
                    style={{
                      borderRadius: 4,
                      height: 6,
                      width: (((nest.footprints - stage.minFootprints) / (next.minFootprints - stage.minFootprints)) *
                        100 +
                        '%') as `${number}%`,
                      backgroundColor: colors.chartBar,
                    }}
                  />
                </View>
              )}
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: info }}
            onPress={() => setInfo(!info)}
            style={styles.hint}
          >
            <View style={styles.hintLine}>
              <AppText variant="callout" tone="secondary" align="center" style={styles.shrink}>
                {next
                  ? t('nest.memories.remainingToNext', { count: stage.remainingToNext, next: next.name })
                  : t('nest.memories.howFootprintsWork')}
              </AppText>
              <AppText color={colors.emphasis} variant="callout">
                {info ? t('common.collapse') : 'ⓘ'}
              </AppText>
            </View>
            {info ? (
              <AppText variant="callout" tone="secondary">
                {nestCopy.autoCareHint}
              </AppText>
            ) : null}
          </Pressable>
          {stage.index > 0 && !opened ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (kv.getString(stageKey) === 'yes') return;
                kv.setString(stageKey, 'yes');
                setRevealed(stageKey);
                feedback.softState();
              }}
              style={styles.line}
            >
              <SpotIllustration spot="letter" size={44} />
              <AppText style={styles.shrink} tone="link">
                {t('nest.memories.revealKeepsake', { stage: stage.name })}
              </AppText>
            </Pressable>
          ) : null}
          {rows.map((r, i) => (
            <Fragment key={r.id}>
              {r.date !== rows[i - 1]?.date ? (
                <View style={[styles.line, styles.date]}>
                  <AppText variant="title2">
                    {r.date.slice(0, 4) !== clock.today().slice(0, 4)
                      ? t('nest.memories.yearMonthDay', {
                          year: r.date.slice(0, 4),
                          monthDay: formatMonthDay(r.date),
                        })
                      : formatMonthDay(r.date)}
                  </AppText>
                  <View style={[styles.rule, { backgroundColor: colors.hairline }]} />
                </View>
              ) : null}
              <View style={styles.line}>
                {r.icon}
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText variant="title3">{r.title}</AppText>
                  {r.note ? (
                    <AppText variant="caption" tone="secondary">
                      {r.note}
                    </AppText>
                  ) : null}
                </View>
              </View>
            </Fragment>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingTop: 18, gap: 16 },
  progress: { flexDirection: 'row', width: '78%', alignSelf: 'center', alignItems: 'center', gap: 8, paddingTop: 4 },
  connector: { flex: 1 },
  hint: { minHeight: 48, justifyContent: 'center', gap: 10, marginTop: -12 },
  hintLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  shrink: { flexShrink: 1 },
  date: { marginTop: 6 },
  line: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  rule: { flex: 1, height: 1 },
});
