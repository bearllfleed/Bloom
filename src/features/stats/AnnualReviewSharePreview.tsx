import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, PixelRatio, Platform, StyleSheet, View, type HostInstance } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { useT } from '@/i18n';
import { annualReviewImages } from '@/platform/annualReviewImages';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { useFormFontStyle } from '@/ui/components/formFont';
import { CandyButton } from '@/ui/components/CandyButton';
import { RoundIconButton } from '@/ui/components/TopBar';
import { fontFamily, space } from '@/ui/tokens';

import { AnnualReviewShareCard, POSTER_SIZE } from './AnnualReviewShareCard';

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
  const { t } = useT('stats');
  const formFont = useFormFontStyle();
  const cardRef = useRef<HostInstance>(null);
  const imageUriRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const [scale, setScale] = useState(0);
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
      // view-shot 的 iOS 渲染器按点绘制，Android 直接接收目标像素数。
      const density = Platform.OS === 'ios' ? PixelRatio.get() : 1;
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
      if (mountedRef.current) setError(t('annualShare.generateError'));
    }
  }, [t]);

  const save = async () => {
    if (!imageUri || saving) return;
    setSaving(true);
    try {
      const result = await annualReviewImages.save(imageUri);
      if (result === 'saved') {
        overlay.toast(t('annualShare.savedToast'));
      } else {
        overlay.toast(t('annualShare.photoPermissionToast'), {
          actionLabel: t('annualShare.openSettings'),
          onAction: () => void annualReviewImages.openSettings(),
          durationMs: 6000,
        });
      }
    } catch (saveError) {
      overlay.toast(saveError instanceof Error ? saveError.message : t('annualShare.saveError'));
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
      overlay.toast(shareError instanceof Error ? shareError.message : t('annualShare.shareError'));
    } finally {
      if (mountedRef.current) setSharing(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <AppText variant="title2" accessibilityRole="header" style={[styles.title, formFont]}>
          {t('annualShare.previewTitle')}
        </AppText>
        <View style={styles.close}>
          <RoundIconButton icon="close" label={t('actions.close', { ns: 'common' })} onPress={onClose} />
        </View>
      </View>
      <View
        style={styles.stage}
        onLayout={({ nativeEvent: { layout } }) => {
          setScale(Math.min(layout.width / POSTER_SIZE.width, layout.height / POSTER_SIZE.height, 1));
        }}
      >
        {error ? (
          <View style={styles.errorRow}>
            <AppText variant="caption" tone="danger">
              {error}
            </AppText>
            <CandyButton
              label={t('annualShare.regenerate')}
              variant="secondary"
              size="sm"
              onPress={() => setError(null)}
            />
          </View>
        ) : scale > 0 ? (
          <View
            style={[styles.previewFrame, { transform: [{ scale }] }]}
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('annualShare.previewA11y', {
              year,
              active: t('annualShare.activeDays', { count: days }),
              perfect: t('annualShare.perfectDays', { count: perfectDays }),
            })}
          >
            {imageUri ? (
              <Image source={{ uri: imageUri }} fadeDuration={0} style={POSTER_SIZE} />
            ) : (
              <View ref={cardRef} collapsable={false} style={POSTER_SIZE}>
                <AnnualReviewShareCard
                  year={year}
                  days={days}
                  perfectDays={perfectDays}
                  onLoad={() => requestAnimationFrame(() => void generate())}
                  onError={() => setError(t('annualShare.artError'))}
                />
              </View>
            )}
          </View>
        ) : null}
      </View>
      {excludesHealth ? (
        <AppText variant="caption" tone="secondary" align="center">
          {t('annualShare.healthExcludedNote')}
        </AppText>
      ) : null}
      <View style={styles.footer}>
        <View style={styles.actionButton}>
          <CandyButton
            label={saving ? t('annualShare.saving') : t('annualShare.saveImage')}
            serif
            variant="secondary"
            disabled={!imageUri || saving || sharing}
            onPress={() => void save()}
          />
        </View>
        <View style={styles.actionButton}>
          <CandyButton
            label={sharing ? t('annualShare.openingShare') : t('annualShare.shareImage')}
            serif
            disabled={!imageUri || saving || sharing}
            onPress={() => void share()}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexShrink: 1 },
  header: { height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fontFamily.form, fontWeight: '400', letterSpacing: 1 },
  close: { position: 'absolute', right: -space.sm },
  stage: {
    flexShrink: 1,
    height: POSTER_SIZE.height,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.md,
    marginBottom: space.lg,
  },
  previewFrame: {
    ...POSTER_SIZE,
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: '#FFF2DE',
    boxShadow: '0 5px 18px rgba(86, 55, 23, 0.14)',
  },
  errorRow: { alignItems: 'center', gap: space.xs },
  footer: { flexDirection: 'row', gap: space.sm, paddingTop: space.xs },
  actionButton: { flex: 1 },
});
