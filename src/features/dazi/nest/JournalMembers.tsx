import { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useMotionReduced } from '@/ui/motion';
import { MEMBER_INBOX, type Nest } from '@/domain/dazi/nest';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { kv } from '@/platform/kv';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { PetalBurst } from '@/ui/components/PetalBurst';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { MOOD_ART } from '@/ui/windowJournal/assets';
import { memberAliasOf } from './copy';
import { ReactionGlyph } from './PetScene';

const actions = [
  { reaction: 'flower', label: '送花' },
  { reaction: 'highFive', label: '击掌' },
  { reaction: 'encourage', label: '鼓励' },
] as const;
type DirectReaction = (typeof actions)[number]['reaction'];
const hintKey = 'nest.memberInteractionHint.v1';

export function JournalMembers({
  nest,
  partnerId,
  offline,
  onSwitch,
  onSent,
}: {
  nest: Nest;
  partnerId: string;
  offline: boolean;
  onSwitch: () => void;
  onSent: (reaction: DirectReaction) => void;
}) {
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const reveal = useSharedValue(0);
  const menuStyle = useAnimatedStyle(() => ({
    opacity: reveal.value,
    transform: [{ translateY: (reveal.value - 1) * 10 }],
  }));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(() => !kv.getJSON<boolean>(hintKey));
  const [burst, setBurst] = useState({ seq: 0, green: false });
  const pending = useRef<Partial<Record<DirectReaction, string>>>({});
  const sending = useRef(false);
  const multiple = nest.members.length > 2;
  const alias = memberAliasOf(nest, partnerId);

  function dismissHint() {
    if (!hint) return;
    kv.setJSON(hintKey, true);
    setHint(false);
  }

  async function send(reaction: DirectReaction) {
    if (sending.current) return;
    if (offline) return overlay.toast('联网后再发送互动');
    sending.current = true;
    setBusy(true);
    const request = (pending.current[reaction] ??= `member_${clock.now()}_${Math.random().toString(36).slice(2)}`);
    try {
      await nestClient.send(
        {
          type: 'react',
          nestId: nest.id,
          rowId: MEMBER_INBOX,
          memberId: partnerId,
          reaction,
          ...(reaction === 'encourage' ? { text: '一起加油呀！' } : {}),
        },
        request,
      );
      delete pending.current[reaction];
      setOpen(false);
      setBurst((prev) => ({ seq: prev.seq + 1, green: reaction === 'encourage' }));
      if (reaction === 'flower') feedback.sendFlower(request);
      else if (reaction === 'highFive') feedback.highFive(request);
      else feedback.mutateSuccess();
      onSent(reaction);
      overlay.toast(
        reaction === 'flower'
          ? `已给${alias}送花`
          : reaction === 'highFive'
            ? `已向${alias}发出击掌`
            : `已给${alias}加油`,
      );
    } catch (err) {
      feedback.error(request);
      overlay.toast(err instanceof Error ? err.message : '发送失败，请重试');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <View>
      <View style={styles.header}>
        <View style={{ width: '40%' }}>
          {multiple ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="切换搭子"
              onPress={onSwitch}
              style={styles.identity}
            >
              <AppText variant="caption" color={colors.primary}>
                切换搭子
              </AppText>
              <JournalIcon name="down" size={14} color={colors.primary} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.identity}>
          <Image source={MOOD_ART.calm} style={styles.avatar} resizeMode="contain" />
          <AppText variant="callout">我</AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`和${alias}互动，成员头像`}
          accessibilityState={{ expanded: open }}
          accessibilityHint={multiple ? '轻点互动，长按切换搭子' : '轻点送花、击掌或鼓励'}
          onLongPress={
            multiple
              ? () => {
                  dismissHint();
                  setOpen(false);
                  onSwitch();
                }
              : undefined
          }
          onPress={() => {
            dismissHint();
            if (!open) {
              reveal.value = 0;
              reveal.value = reduced ? 1 : withTiming(1, { duration: 180 });
            }
            setOpen(!open);
          }}
          style={styles.identity}
        >
          <Image source={MOOD_ART.happy} style={styles.avatar} resizeMode="contain" />
          <AppText variant="callout" numberOfLines={1} style={{ flexShrink: 1 }}>
            {alias}
          </AppText>
          <JournalIcon name="down" size={12} color={colors.textSecondary} />
          <PetalBurst trigger={burst.seq} tone={burst.green ? 'moss' : 'petal'} />
        </Pressable>
      </View>
      {hint ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="知道了，关闭互动提示"
          style={styles.hint}
          onPress={dismissHint}
        >
          <AppText variant="caption" tone="secondary">
            {multiple ? '点头像互动，长按切换搭子' : '点头像互动，点进度查看项目'}
          </AppText>
          <AppText variant="caption" color={colors.primary}>
            知道了
          </AppText>
        </Pressable>
      ) : null}
      {open ? (
        <Animated.View style={[styles.menu, menuStyle]}>
          {actions.map(({ reaction, label }) => (
            <Pressable
              key={reaction}
              accessibilityRole="button"
              accessibilityLabel={`给${alias}${label}`}
              disabled={busy}
              onPress={() => void send(reaction)}
              style={({ pressed }) => [
                styles.item,
                reaction === 'highFive' && { marginTop: 10 },
                { opacity: pressed || busy ? 0.5 : 1 },
              ]}
            >
              <ReactionGlyph reaction={reaction} size={30} />
              <AppText variant="caption">{label}</AppText>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  identity: { flex: 1, flexDirection: 'row', minHeight: 44, alignItems: 'center', gap: 3 },
  avatar: { width: 28, height: 28 },
  hint: {
    minHeight: 44,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  menu: { alignSelf: 'flex-end', width: '75%', maxWidth: 260, flexDirection: 'row', paddingVertical: 6 },
  item: { flex: 1, alignItems: 'center', gap: 3, minHeight: 48 },
});
