import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, PixelRatio, ScrollView, StyleSheet, View, type HostInstance } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { annualReviewImages } from '@/platform/annualReviewImages';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { space } from '@/ui/tokens';

import { AnnualReviewShareCard } from './AnnualReviewShareCard';

const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1920;

export interface AnnualReviewSharePreviewProps {
  year: number;
  days: number;
  perfectDays: number;
  excludesHealth: boolean;
  onClose: () => void;
}

export function AnnualReviewSharePreview({
  year,
  days,
  perfectDays,
  excludesHealth,
  onClose,
}: AnnualReviewSharePreviewProps) {
  const cardRef = useRef<HostInstance>(null);
  const imageUriRef = useRef<string | null>(null);
  const queuedRef = useRef(false);
  const mountedRef = useRef(true);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (imageUriRef.current) releaseCapture(imageUriRef.current);
    };
  }, []);

  const generate = useCallback(async () => {
    if (!cardRef.current) return;
    setError(null);
    try {
      const density = PixelRatio.get();
      const uri = await captureRef(cardRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
        width: Math.round(OUTPUT_WIDTH / density),
        height: Math.round(OUTPUT_HEIGHT / density),
      });
      if (!mountedRef.current) {
        releaseCapture(uri);
        return;
      }
      if (imageUriRef.current) releaseCapture(imageUriRef.current);
      imageUriRef.current = uri;
      setImageUri(uri);
    } catch {
      if (mountedRef.current) setError('图片生成失败，请重试');
    }
  }, []);

  const queueGenerate = useCallback(() => {
    if (queuedRef.current) return;
    queuedRef.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => void generate()));
  }, [generate]);

  const retry = () => {
    queuedRef.current = false;
    queueGenerate();
  };

  const save = async () => {
    if (!imageUri || saving) return;
    setSaving(true);
    try {
      const result = await annualReviewImages.save(imageUri);
      if (result === 'saved') {
        overlay.toast('年度回顾已保存到相册');
      } else {
        overlay.toast('需要照片权限才能保存', {
          actionLabel: '打开设置',
          onAction: () => void annualReviewImages.openSettings(),
          durationMs: 6000,
        });
      }
    } catch (saveError) {
      overlay.toast(saveError instanceof Error ? saveError.message : '保存失败，请稍后重试');
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const share = async () => {
    if (!imageUri || sharing) return;
    setSharing(true);
    try {
      await annualReviewImages.share(imageUri);
    } catch (shareError) {
      overlay.toast(shareError instanceof Error ? shareError.message : '未能打开分享，请重试');
    } finally {
      if (mountedRef.current) setSharing(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <SheetTitle title="分享预览" subtitle="预览、保存和分享的内容都是这张图片。" />
        <AppText variant="caption" tone="secondary">
          图片只包含年份、记录天数和完美日数量，不含项目名称、心情、照片或备注。
        </AppText>
        {excludesHealth ? (
          <AppText variant="caption" tone="secondary">
            已排除健康关联项目并重新统计，图片数字可能与年报不同。
          </AppText>
        ) : null}

        <View style={styles.previewFrame}>
          {imageUri ? (
            <Image
              source={{ uri: imageUri }}
              resizeMode="contain"
              style={styles.previewImage}
              accessibilityLabel="年度回顾分享图片预览"
            />
          ) : (
            <View ref={cardRef} collapsable={false} onLayout={queueGenerate} style={styles.cardCapture}>
              <AnnualReviewShareCard year={year} days={days} perfectDays={perfectDays} />
            </View>
          )}
        </View>

        {error ? (
          <View style={styles.errorRow}>
            <AppText variant="caption" tone="danger">
              {error}
            </AppText>
            <CandyButton label="重新生成" variant="secondary" size="sm" onPress={retry} />
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.actions}>
          <View style={styles.actionButton}>
            <CandyButton
              label={saving ? '保存中…' : '保存图片'}
              variant="secondary"
              disabled={!imageUri || saving || sharing}
              onPress={() => void save()}
            />
          </View>
          <View style={styles.actionButton}>
            <CandyButton
              label={sharing ? '打开中…' : '分享图片'}
              disabled={!imageUri || saving || sharing}
              onPress={() => void share()}
            />
          </View>
        </View>
        <CandyButton label="关闭" variant="text" onPress={onClose} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexShrink: 1 },
  scroll: { flexShrink: 1 },
  scrollContent: { gap: space.sm, paddingBottom: space.sm },
  previewFrame: {
    width: '100%',
    maxWidth: 306,
    aspectRatio: OUTPUT_WIDTH / OUTPUT_HEIGHT,
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: 12,
    backgroundColor: '#FBF3E3',
  },
  cardCapture: { width: '100%', height: '100%' },
  previewImage: { width: '100%', height: '100%' },
  errorRow: { alignItems: 'center', gap: space.xs },
  footer: { gap: space.xs, paddingTop: space.xs },
  actions: { flexDirection: 'row', gap: space.sm },
  actionButton: { flex: 1 },
});
