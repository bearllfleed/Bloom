/**
 * 关于页（手绘水彩手账版）：邮票花徽、版本号、更新说明、导出诊断日志、本地存储承诺。
 */
import { useRouter } from 'expo-router';
import { Image, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { trustCopy } from '@/copy/common';
import { changelogCopy } from '@/copy/project';
import { daziTrustCopy, isDaziEnabled } from '@/features/dazi/gate';
import { openChangelog } from '@/features/settings/ChangelogSheet';
import { useT } from '@/i18n';
import { appBuild, appVersion } from '@/platform/appInfo';
import { appVariant } from '@/platform/appVariant';
import { shareDiagnostics } from '@/platform/diagnostics';
import { latestChangelog } from '@/services/changelogService';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';
import { SketchBox, SketchRow, useSketchPalette, WashiTape } from '@/ui/windowJournal/SketchPrimitives';

const APP_ICON = require('../../../assets/images/icon.png');

export default function AboutScreen() {
  const { colors } = useTheme();
  const { t } = useT('settings');
  const sketch = useSketchPalette();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const variantLabel =
    appVariant === 'production' ? '' : appVariant === 'preview' ? t('about.variantPreview') : t('about.variantDev');
  const entry = latestChangelog();

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={t('about.title')} onBack={() => router.back()} />
      <DotPaper>
        <View style={styles.hero}>
          <View style={styles.stampWrap}>
            <WashiTape width={44} height={13} angle={2} style={styles.stampTape} />
            <SketchBox
              radius={20}
              seed={190}
              fill={colors.journalBg}
              stroke={sketch.inkMid}
              paperShadow
              style={styles.icon}
            >
              <Image
                source={APP_ICON}
                style={styles.iconImage}
                accessibilityLabel={t('a11y.appIcon', { ns: 'common' })}
              />
            </SketchBox>
          </View>
          <AppText variant="title1">{t('appName', { ns: 'common' })}</AppText>
          <AppText variant="callout" tone="secondary">
            {t('about.versionLine', {
              version: appVersion,
              build: appBuild,
              suffix: variantLabel ? ` · ${variantLabel}` : '',
            })}
          </AppText>
        </View>
        <View style={styles.list}>
          <SketchBox radius={16} seed={191} style={styles.card}>
            {entry ? (
              <SketchRow seed={192} icon="note" label={changelogCopy.entry} onPress={() => openChangelog(entry)} />
            ) : null}
            <SketchRow
              seed={193}
              icon="export"
              label={t('about.exportLogs')}
              onPress={() => void shareDiagnostics()}
              showDivider={!!entry}
            />
          </SketchBox>
        </View>
        <AppText variant="caption" tone="muted" align="center" style={styles.trust}>
          {isDaziEnabled() ? daziTrustCopy.localWithDazi : trustCopy.localOnly}
        </AppText>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hero: { alignItems: 'center', paddingTop: space.xxxl, gap: space.sm },
  stampWrap: { position: 'relative', paddingTop: 6, marginBottom: space.sm },
  stampTape: { position: 'absolute', top: 0, alignSelf: 'center' },
  icon: {
    width: 88,
    height: 88,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconImage: {
    width: 76,
    height: 76,
    borderRadius: 16,
  },
  list: { paddingHorizontal: inset.page, marginTop: space.xxxl },
  card: { paddingVertical: 4 },
  trust: { marginTop: space.xxxl, paddingHorizontal: inset.page },
});
