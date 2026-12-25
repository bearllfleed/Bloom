import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatMonthDayWeekday } from '@/domain/date';
import { photoColumns } from '@/domain/mood';
import { moodCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { media } from '@/platform/media';
import { moodService } from '@/services/moodService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { EmptyState } from '@/ui/components/EmptyState';
import { TopBar } from '@/ui/components/TopBar';
import { useMotionReduced } from '@/ui/motion';
import type { SourceRect } from '@/ui/motion/flip';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, screenLayer, space } from '@/ui/tokens';

import { writeMoodPath } from './links';
import { MoodFaceIcon } from './MoodFace';
import { MoodProjectTags } from './MoodProjectTags';
import { PhotoViewer } from './PhotoViewer';

const GAP = space.sm;

interface GridPhoto {
  id: string;
  fileName: string;
  width: number;
  height: number;
}

function PhotoGrid({
  photos,
  width,
  registerRef,
  onOpen,
}: {
  photos: readonly GridPhoto[];
  width: number;
  registerRef: (index: number, node: ComponentRef<typeof View> | null) => void;
  onOpen: (index: number, rect: SourceRect | null) => void;
}) {
  const cols = photoColumns(photos.length);
  const cell = (width - GAP * (cols - 1)) / cols;
  const itemRefs = useRef<Map<number, ComponentRef<typeof View>>>(new Map());
  return (
    <View style={styles.grid}>
      {photos.map((photo, index) => {
        // 单张按原始宽高比给一个舒服的高度，不裁掉太多
        const height = cols === 1 ? Math.min(width * 0.9, (width * photo.height) / Math.max(1, photo.width)) : cell;
        return (
          <View
            key={photo.id}
            ref={(node) => {
              if (node) itemRefs.current.set(index, node);
              else itemRefs.current.delete(index);
              registerRef(index, node);
            }}
            collapsable={false}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={moodCopy.photoAlt(index + 1)}
              onPress={() => {
                const node = itemRefs.current.get(index);
                if (node?.measureInWindow) {
                  node.measureInWindow((x, y, w, h) => {
                    onOpen(index, w > 0 && h > 0 ? { x, y, width: w, height: h } : null);
                  });
                  return;
                }
                onOpen(index, null);
              }}
            >
              <Image
                source={{ uri: media.thumbUri(photo.fileName) }}
                style={{ width: cols === 1 ? width : cell, height, borderRadius: radius.small }}
                resizeMode="cover"
              />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

export function MoodDetail({ id }: { id: string }) {
  const { t } = useT('mood');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const [width, setWidth] = useState(0);
  const [viewer, setViewer] = useState<{ index: number; sourceRect: SourceRect | null } | null>(null);
  const moreAnchor = useRef<ComponentRef<typeof View>>(null);
  const photoRefs = useRef<Map<number, ComponentRef<typeof View>>>(new Map());

  const registerPhotoRef = useCallback((index: number, node: ComponentRef<typeof View> | null) => {
    if (node) photoRefs.current.set(index, node);
    else photoRefs.current.delete(index);
  }, []);

  const resolvePhotoRect = useCallback(
    (index: number, onResolved: (rect: SourceRect | null) => void) => {
      const node = photoRefs.current.get(index);
      if (!node?.measureInWindow) {
        onResolved(null);
        return;
      }
      node.measureInWindow((x, y, w, h) => {
        const visible = w > 0 && h > 0 && y + h > 0 && y < windowHeight;
        onResolved(visible ? { x, y, width: w, height: h } : null);
      });
    },
    [windowHeight],
  );

  // 数据版本变化（编辑、删除、导入、项目改名/删除）后自动重读
  const mood = useLiveQuery(() => moodService.getById(id), [id], ['moods', 'projects']);

  // 进入时表情轻弹一次；减弱动态时直接显示
  const faceScale = useSharedValue(reduced ? 1 : 0.82);
  useEffect(() => {
    if (reduced) return;
    faceScale.value = 0.82;
    faceScale.value = withSpring(1, { damping: 11, stiffness: 260 });
  }, [faceScale, reduced]);
  const faceStyle = useAnimatedStyle(() => ({ transform: [{ scale: faceScale.value }] }));

  if (!mood) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <TopBar title={moodCopy.title} onBack={() => router.back()} />
        <EmptyState message={moodCopy.empty} mood="puzzled" />
      </View>
    );
  }

  const confirmDelete = () => {
    void overlay
      .confirm({
        title: moodCopy.deleteTitle,
        message: moodCopy.deleteMessage,
        confirmLabel: moodCopy.delete,
        cancelLabel: moodCopy.cancel,
        destructive: true,
      })
      .then((confirmed) => {
        if (!confirmed) return;
        moodService.delete(mood.id);
        feedback.softState();
        overlay.toast(moodCopy.deleted);
        router.back();
      });
  };

  const openMore = () => {
    moreAnchor.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      overlay.openMenu(
        [
          {
            label: moodCopy.edit,
            icon: 'edit',
            onPress: () => router.push(writeMoodPath(mood.date, mood.id)),
          },
          { label: moodCopy.delete, icon: 'trash', destructive: true, onPress: confirmDelete },
        ],
        y + h / 2,
      );
    });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View ref={moreAnchor} collapsable={false} style={styles.topWrap}>
        <TopBar
          title={moodCopy.title}
          onBack={() => router.back()}
          right={
            <Pressable accessibilityRole="button" accessibilityLabel={moodCopy.more} hitSlop={8} onPress={openMore}>
              <AppText variant="callout" tone="link">
                {moodCopy.more}
              </AppText>
            </Pressable>
          }
        />
      </View>
      <DotPaper>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.giant }]}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width - inset.page * 2)}
        >
          {mood.face ? (
            <Animated.View style={[styles.face, faceStyle]}>
              <MoodFaceIcon face={mood.face} size={104} />
              <AppText variant="title2">{moodCopy.faces[mood.face]}</AppText>
            </Animated.View>
          ) : null}
          <View style={[styles.dateLine, { borderBottomColor: colors.hairline }]}>
            <AppText variant="caption" tone="secondary">
              {t('detail.dateLine', { year: mood.date.slice(0, 4), date: formatMonthDayWeekday(mood.date) })}
            </AppText>
          </View>
          <MoodProjectTags
            projects={mood.projects}
            centered
            onPressProject={(projectId) => router.push(`/project/${projectId}`)}
          />
          {mood.text ? (
            <AppText variant="body" style={styles.prose}>
              {mood.text}
            </AppText>
          ) : null}
          {mood.photos.length > 0 && width > 0 ? (
            <PhotoGrid
              photos={mood.photos}
              width={width}
              registerRef={registerPhotoRef}
              onOpen={(index, sourceRect) => setViewer({ index, sourceRect })}
            />
          ) : null}
        </ScrollView>
      </DotPaper>
      {viewer !== null ? (
        <PhotoViewer
          photos={mood.photos.map((photo) => ({
            fileName: photo.fileName,
            width: photo.width,
            height: photo.height,
          }))}
          initialIndex={viewer.index}
          sourceRect={viewer.sourceRect}
          resolveSourceRect={resolvePhotoRect}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topWrap: { zIndex: screenLayer.header },
  content: { padding: inset.page, gap: space.lg },
  face: { alignItems: 'center', gap: 8 },
  dateLine: { alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 20 },
  prose: { lineHeight: 29 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
});
