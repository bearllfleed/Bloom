/**
 * 心情编辑器（第 3 期 3-8）：表情、关联项目、文字、照片与草稿。
 * - 表情、文字、照片至少有一项才能保存；点选表情播放 M30，再点取消选择；
 * - 关联项目（可选）：环形选择当天有安排的项目，已打卡排在最前，支持多选；
 * - 粘贴超长文字截断到 500 字并提示；到上限后无法继续输入；
 * - 照片最多 5 张：相册多选上限为剩余张数，压缩处理中显示花瓣转圈，失败可重试；
 * - 草稿每 2 秒与切到后台时保存，再次进入恢复并提示"接着上次写"；
 * - 有未保存内容时离开先确认"放弃这次心情吗"；已有心情时标题栏提供删除。
 */
import { usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AppState, Keyboard, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  MAX_MOOD_PHOTOS,
  MOOD_TEXT_MAX_LENGTH,
  canSaveMood,
  editSession,
  hasMoodChanged,
  moodContentOf,
  movePhoto,
  remainingPhotoSlots,
  truncateMoodText,
  type MoodContent,
  type MoodEntity,
  type MoodFace,
} from '@/domain/mood';
import type { LocalDate } from '@/domain/types';
import { moodCopy } from '@/copy/phase3';
import { useT } from '@/i18n';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';
import { kv } from '@/platform/kv';
import { media } from '@/platform/media';
import { getDayView, getProject } from '@/services/queries';
import { moodService } from '@/services/moodService';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { dismissOnBlank, KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space, type } from '@/ui/tokens';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { MoodProjectPicker, type ProjectOption } from './MoodProjectPicker';
import { MoodFacePicker } from './MoodFacePicker';
import { MoodPhotoGrid, type AnchorRect, type PhotoTile } from './MoodPhotoGrid';
import { PhotoViewer } from './PhotoViewer';
import { formatMonthDay } from '@/domain/date';
import { Icon } from '@/ui/icons/Icon';
import { moodProjectLabel } from './heading';

export interface MoodEditorProps {
  date: LocalDate;
  saved: MoodEntity | null;
}

/** KV 适配层：键与 moodService 的草稿键一致 */
const draftStorage = {
  read: (key: string) => kv.getJSON<MoodContent>(key),
  write: (key: string, draft: MoodContent) => kv.setJSON(key, draft),
  remove: (key: string) => kv.remove(key),
};

let tileSeq = 0;
const nextKey = () => `tile-${++tileSeq}`;

function readyTiles(photos: readonly { id: string; fileName: string; width: number; height: number }[]): PhotoTile[] {
  return photos.map((photo) => ({ key: nextKey(), status: 'ready', photo }));
}

export function MoodEditor({ date, saved }: MoodEditorProps) {
  const { t } = useT('mood');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { colors } = useTheme();
  const moodId = saved?.id ?? null;
  const didSave = useRef(false);
  // 进入时读一次当日项目列表与草稿；保存后不再重读，避免覆盖正在输入的内容
  const [initial] = useState(() => {
    const savedContent = saved ? moodContentOf(saved) : null;
    const session = editSession({ ...draftStorage, date, moodId, original: savedContent });
    const restored = session.restore();
    session.dispose();
    const draft = restored.draft ? { ...restored.draft, projectIds: restored.draft.projectIds ?? [] } : null;
    // 草稿里的照片文件可能已被清理（例如上一次放弃后）；与原文相同也不算改动
    const usable =
      draft !== null &&
      hasMoodChanged(savedContent, draft) &&
      draft.photos.every((photo) => media.exists(photo.fileName));

    const dayItems = getDayView(date).items;
    const sortedDayItems = [...dayItems].sort((a, b) => {
      const rank = (item: typeof a) => (item.state.dayCompleted ? 0 : item.state.count > 0 ? 1 : 2);
      return rank(a) - rank(b);
    });
    const projectOptions: ProjectOption[] = sortedDayItems.map((item) => ({
      id: item.project.id,
      label: item.project.name,
      iconId: item.project.iconId,
      checkedIn: item.state.count > 0 || item.state.dayCompleted,
    }));
    const seen = new Set(projectOptions.map((option) => option.id));
    for (const ref of saved?.projects ?? []) {
      if (seen.has(ref.projectId)) continue;
      seen.add(ref.projectId);
      const live = getProject(ref.projectId);
      projectOptions.push({
        id: ref.projectId,
        iconId: live?.iconId,
        label: moodProjectLabel(live?.name ?? ref.projectNameSnapshot, live !== null),
        checkedIn: false,
      });
    }

    // 草稿恢复时，已关联的项目可能已移出当天的计划。
    if (usable) {
      for (const id of draft.projectIds) {
        if (seen.has(id)) continue;
        const live = getProject(id);
        if (!live) continue;
        seen.add(id);
        projectOptions.push({ id, label: live.name, iconId: live.iconId, checkedIn: false });
      }
    }

    return {
      savedContent,
      draft: usable ? { ...draft, projectIds: draft.projectIds.filter((id) => seen.has(id)) } : null,
      projectOptions,
    };
  });

  const savedPhotoIds = useRef(new Set(saved?.photos.map((photo) => photo.id) ?? []));
  const [face, setFace] = useState<MoodFace | null>(initial.draft?.face ?? saved?.face ?? null);
  const [text, setText] = useState(initial.draft?.text ?? saved?.text ?? '');
  const [projectIds, setProjectIds] = useState<string[]>(() => [
    ...(initial.draft?.projectIds ?? initial.savedContent?.projectIds ?? []),
  ]);
  const [tiles, setTiles] = useState<PhotoTile[]>(() => readyTiles(initial.draft?.photos ?? saved?.photos ?? []));
  const [viewer, setViewer] = useState<{ index: number; sourceRect: AnchorRect | null } | null>(null);
  const sessionRef = useRef<ReturnType<typeof editSession> | null>(null);
  const moreAnchor = useRef<ComponentRef<typeof View>>(null);
  const photoCellRefs = useRef<Map<number, ComponentRef<typeof View>>>(new Map());

  const registerPhotoCell = useCallback((readyIndex: number, node: ComponentRef<typeof View> | null) => {
    if (node) photoCellRefs.current.set(readyIndex, node);
    else photoCellRefs.current.delete(readyIndex);
  }, []);

  const resolvePhotoCellRect = useCallback(
    (readyIndex: number, onResolved: (rect: AnchorRect | null) => void) => {
      const node = photoCellRefs.current.get(readyIndex);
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

  const photos = useMemo(() => tiles.flatMap((tile) => (tile.status === 'ready' ? [tile.photo] : [])), [tiles]);
  const processing = tiles.some((tile) => tile.status === 'processing');
  const dirty = hasMoodChanged(initial.savedContent, { face, text, photos, projectIds });
  const canSave = dirty && canSaveMood({ face, text, photoCount: photos.length }) && !processing;

  // 草稿会话：卸载时只取消计时，不清除（下次进入接着写）
  useEffect(() => {
    const session = editSession({
      ...draftStorage,
      date,
      moodId,
      original: initial.savedContent,
    });
    sessionRef.current = session;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') session.background();
    });
    return () => {
      sub.remove();
      session.dispose();
      sessionRef.current = null;
    };
  }, [date, initial.savedContent, moodId]);

  useEffect(() => {
    if (initial.draft) overlay.toast(moodCopy.draft);
  }, [initial.draft]);

  // 内容变化时重新计时，2 秒后写草稿；与原文相同时调度器自己会清掉草稿
  useEffect(() => {
    sessionRef.current?.update({ face, text, photos, projectIds });
  }, [face, text, photos, projectIds]);

  const toggleProject = (id: string) => {
    haptics.selection();
    setProjectIds((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  };

  const removeTile = (key: string) => {
    const tile = tiles.find((item) => item.key === key);
    if (!tile) return;
    haptics.soft();
    setTiles((list) => list.filter((item) => item.key !== key));
    // 还没进数据库的新照片直接删文件；已保存的照片等保存时由服务清理
    if (tile.status === 'ready' && !savedPhotoIds.current.has(tile.photo.id)) media.remove(tile.photo.fileName);
  };

  const runProcess = async (tileKey: string, sourceUri: string) => {
    try {
      const photo = await media.process(sourceUri);
      setTiles((list) => list.map((item) => (item.key === tileKey ? { key: tileKey, status: 'ready', photo } : item)));
    } catch {
      setTiles((list) =>
        list.map((item) => (item.key === tileKey ? { key: tileKey, status: 'failed', sourceUri } : item)),
      );
    }
  };

  const addUris = (uris: readonly string[]) => {
    const entries = uris.map((uri) => ({ key: nextKey(), uri }));
    setTiles((list) => [...list, ...entries.map(({ key }): PhotoTile => ({ key, status: 'processing' }))]);
    entries.forEach(({ key, uri }) => void runProcess(key, uri));
  };

  const addFromLibrary = async () => {
    const result = await media.pickFromLibrary(remainingPhotoSlots(tiles.length));
    if (result.kind === 'picked') addUris(result.uris);
  };

  const addFromCamera = async () => {
    const result = await media.takePhoto();
    if (result.kind === 'denied') overlay.toast(moodCopy.cameraDenied);
    else if (result.kind === 'picked') addUris(result.uris);
  };

  const openAddMenu = () => {
    let pick: (() => Promise<void>) | undefined;
    const actions = [
      { label: moodCopy.library, spot: 'landscape', run: addFromLibrary },
      { label: moodCopy.camera, spot: 'camera', run: addFromCamera },
    ] as const;
    overlay.openSheet(
      (close) => (
        <View style={styles.photoActions}>
          {actions.map(({ label, spot, run }) => (
            <Pressable
              key={spot}
              accessibilityRole="button"
              style={({ pressed }) => [styles.photoAction, pressed && styles.dim]}
              onPress={() => {
                pick = run;
                close();
              }}
            >
              <SpotIllustration spot={spot} size={40} />
              <AppText>{label}</AppText>
            </Pressable>
          ))}
        </View>
      ),
      {
        onClosed: () => {
          void pick?.();
        },
      },
    );
  };

  /** 放弃或保存前：清掉草稿；放弃时把新加的照片文件也删掉 */
  const discardDraft = (removeNewPhotos: boolean) => {
    sessionRef.current?.discard();
    if (!removeNewPhotos) return;
    for (const tile of tiles) {
      if (tile.status === 'ready' && !savedPhotoIds.current.has(tile.photo.id)) media.remove(tile.photo.fileName);
    }
  };

  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    void overlay
      .confirm({
        title: moodCopy.discardTitle,
        confirmLabel: moodCopy.discard,
        cancelLabel: moodCopy.keepWriting,
        destructive: true,
      })
      .then((discard) => {
        if (!discard) return;
        discardDraft(true);
        repeat();
      });
  });

  const close = () => {
    if (!dirty) {
      discardDraft(true);
      disablePrevention();
    }
    // 有未保存内容时由 usePreventRemove 拦截并询问
    router.back();
  };

  const save = () => {
    if (!canSave || didSave.current) return;
    const result = moodService.saveDraft({
      id: moodId,
      date,
      face,
      text,
      photos,
      projectIds,
    });
    if (!result) {
      feedback.error('mood-save');
      overlay.toast(moodCopy.saveConflict);
      return;
    }
    didSave.current = true;
    sessionRef.current?.saved();
    feedback.mutateSuccess();
    disablePrevention();
    overlay.toast(moodCopy.saved);
    router.back();
  };

  const removeSaved = (entity: MoodEntity) => {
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
        sessionRef.current?.discard();
        moodService.delete(entity.id);
        // 已保存照片随记录删除；刚加的新照片也要清理
        for (const tile of tiles) {
          if (tile.status === 'ready' && !savedPhotoIds.current.has(tile.photo.id)) media.remove(tile.photo.fileName);
        }
        feedback.softState();
        disablePrevention();
        overlay.toast(moodCopy.deleted);
        router.back();
      });
  };

  const onMore = () => {
    if (!saved) return;
    moreAnchor.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      overlay.openMenu(
        [{ label: moodCopy.delete, icon: 'trash', destructive: true, onPress: () => removeSaved(saved) }],
        y,
        { anchorHeight: h },
      );
    });
  };

  const title = formatMonthDay(date);
  const [showLinks, setShowLinks] = useState(false);
  const photosFull = tiles.length >= MAX_MOOD_PHOTOS;
  const firstProject = initial.projectOptions.find((item) => item.id === projectIds[0]);
  const textLen = [...text].length;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.topBar} {...dismissOnBlank}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={close} style={styles.titleSide}>
          <AppText variant="callout" tone="secondary">
            {moodCopy.cancel}
          </AppText>
        </Pressable>
        <AppText variant="title2" numberOfLines={1} style={styles.title}>
          {title}
        </AppText>
        <View style={[styles.titleSide, styles.titleRight]}>
          {saved ? (
            <View ref={moreAnchor} collapsable={false}>
              <Pressable
                accessibilityLabel={moodCopy.more}
                accessibilityRole="button"
                onPress={onMore}
                style={styles.more}
              >
                <Icon name="more" color={colors.textSecondary} size={22} />
              </Pressable>
            </View>
          ) : null}
          <Pressable accessibilityRole="button" hitSlop={8} disabled={!canSave} onPress={save}>
            <AppText variant="title3" tone={canSave ? 'link' : 'muted'}>
              {moodCopy.save}
            </AppText>
          </Pressable>
        </View>
      </View>
      <KeyboardForm>
        <KeyboardScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.giant }]}>
          <AppText variant="title2">{saved ? moodCopy.editDay : moodCopy.question}</AppText>
          <MoodFacePicker value={face} onChange={setFace} />
          <View>
            <TextInput
              value={text}
              onChangeText={(next) => {
                const result = truncateMoodText(next, MOOD_TEXT_MAX_LENGTH);
                setText(result.text);
                if (result.wasTruncated) overlay.toast(moodCopy.maxLength);
              }}
              maxLength={MOOD_TEXT_MAX_LENGTH * 4}
              placeholder={t('editor.textPlaceholder')}
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.accent}
              multiline
              textAlignVertical="top"
              style={[type.body, styles.journalInput, { color: colors.text }]}
            />
            {textLen >= 400 ? (
              <AppText align="right" variant="micro" tone={textLen >= MOOD_TEXT_MAX_LENGTH - 10 ? 'warning' : 'muted'}>
                {textLen}/{MOOD_TEXT_MAX_LENGTH}
              </AppText>
            ) : null}
          </View>
          {tiles.length > 0 ? (
            <MoodPhotoGrid
              tiles={tiles}
              onAdd={openAddMenu}
              onRemove={removeTile}
              onRetry={(key) => {
                const tile = tiles.find((item) => item.key === key);
                if (!tile || tile.status !== 'failed') return;
                setTiles((list) => list.map((item) => (item.key === key ? { key, status: 'processing' } : item)));
                void runProcess(key, tile.sourceUri);
              }}
              onReorder={(from, to) => {
                if (from !== to) feedback.dragSlot();
                setTiles((list) => movePhoto(list, from, to));
              }}
              onRegisterReadyRef={registerPhotoCell}
              onOpen={(index, rect) => {
                Keyboard.dismiss();
                setViewer({ index, sourceRect: rect ?? null });
              }}
            />
          ) : null}
        </KeyboardScrollView>
        <View style={[styles.toolbar, { borderTopColor: colors.hairline, paddingBottom: Math.max(insets.bottom, 10) }]}>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.tool, (photosFull || pressed) && styles.dim]}
            disabled={photosFull}
            onPress={openAddMenu}
          >
            <SpotIllustration spot="camera" size={30} />
            <AppText variant="callout" tone="secondary">
              {t('editor.photoCounter', { count: tiles.length, max: MAX_MOOD_PHOTOS })}
            </AppText>
          </Pressable>
          {initial.projectOptions.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showLinks }}
              accessibilityLabel={
                projectIds.length
                  ? t('editor.linkProjectsSelectedA11y', { count: projectIds.length })
                  : t('editor.linkProjectsLabel')
              }
              style={({ pressed }) => [styles.tool, styles.links, pressed && styles.dim]}
              onPress={() => {
                Keyboard.dismiss();
                haptics.selection();
                setShowLinks(true);
              }}
            >
              {firstProject ? (
                <SpotIllustration iconId={firstProject.iconId} name={firstProject.label} size={30} />
              ) : (
                <SpotIllustration spot="folder" size={30} />
              )}
              <AppText
                variant="callout"
                tone={projectIds.length ? 'link' : 'secondary'}
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {firstProject?.label ?? t('editor.linkProjectsLabel')}
              </AppText>
              {projectIds.length > 1 ? (
                <AppText variant="callout" tone="link">
                  +{projectIds.length - 1}
                </AppText>
              ) : null}
            </Pressable>
          ) : null}
        </View>
      </KeyboardForm>
      {showLinks ? (
        <MoodProjectPicker
          options={initial.projectOptions}
          selected={projectIds}
          onToggle={toggleProject}
          onClose={() => setShowLinks(false)}
        />
      ) : null}
      {viewer !== null ? (
        <PhotoViewer
          photos={photos.map((photo) => ({
            fileName: photo.fileName,
            width: photo.width,
            height: photo.height,
          }))}
          initialIndex={viewer.index}
          sourceRect={viewer.sourceRect}
          resolveSourceRect={resolvePhotoCellRect}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: inset.page,
    gap: space.sm,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: inset.page,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tool: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  links: { flex: 1, justifyContent: 'flex-end' },
  more: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  photoActions: { paddingHorizontal: inset.page, paddingBottom: space.md },
  photoAction: { flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: space.md },
  dim: { opacity: 0.55 },
  titleSide: { width: 86, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  titleRight: { justifyContent: 'flex-end' },
  title: { flex: 1, textAlign: 'center' },
  content: { padding: inset.page, gap: space.lg, paddingTop: space.sm },
  journalInput: { minHeight: 108, padding: 0, margin: 0, lineHeight: 26 },
});
