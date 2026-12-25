import { startNestNotifications } from '@/services/dazi/nestNotifications';
import { startRecoverySync } from '@/services/dazi/recoveryRuntime';
/**
 * 根布局：加载字体、启动数据库迁移、挂主题与全局弹层宿主。
 * 负责前后台切换（自动毕业、跨天刷新、彻底删除撤销期内的项目）和升级后的更新说明。
 * 启动失败时展示"数据升级没有成功"，可导出诊断日志。
 */
import { focusLink } from '@/features/detail/focusLink';
import { Inter_500Medium, Inter_600SemiBold, useFonts } from '@expo-google-fonts/inter';
import { Lora_400Regular, Lora_600SemiBold } from '@expo-google-fonts/lora';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { bootCopy, bootFailureCopyFor, trustCopy } from '@/copy/common';
import type { AppLocale } from '@/i18n';
import { useSystemLocaleSync } from '@/i18n/systemSync';
import { presentPendingUnlocks } from '@/features/achievement';
import { daziTrustCopy, isDaziEnabled } from '@/features/dazi/gate';
import { presentPendingGraduations } from '@/features/graduation/present';
import { openChangelog } from '@/features/settings/ChangelogSheet';
import { appBuild, appVersion } from '@/platform/appInfo';
import { appVariant, isDevToolsEnabled } from '@/platform/appVariant';
import { clock } from '@/platform/clock';
import { shareDiagnostics } from '@/platform/diagnostics';
import { files } from '@/platform/files';
import { createLogger } from '@/platform/logger';
import { notifications } from '@/platform/notifications';
import { flushPerfTrace, perfTrace } from '@/platform/perfTrace';
import { releaseSounds } from '@/platform/sound';
import { createStartupCommitGate } from '@/platform/startupCommit';
import { backupErrorText, parseBackup, stageBackup } from '@/services/backupService';
import { markChangelogSeen, pendingChangelog } from '@/services/changelogService';
import { events } from '@/services/events';
import { startWidgets, syncWidgets } from '@/services/widgetService';
import { bootstrap, onBackground, onForeground, type BootResult } from '@/services/lifecycleService';
import { achievementService } from '@/services/achievementService';
import { overlay } from '@/stores/overlayQueue';
import { normalizeNickname } from '@/domain/nickname';
import { usePrefs } from '@/stores/prefsStore';
import { useTodayStore } from '@/stores/todayStore';
import { AppText, FontAvailabilityProvider } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { TimeTravelBanner } from '@/ui/components/TimeTravelBanner';
import { Duoduo } from '@/ui/illustrations/Duoduo';
import { focusService } from '@/services/focusService';
import { healthWaterService } from '@/services/healthWaterService';
import { focusGateLayout } from '@/ui/motion/idle';
import { OverlayHost } from '@/ui/overlay/OverlayHost';
import { ThemeProvider, useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

const FONT_WAIT_TIMEOUT_MS = 2500;
const startupLog = createLogger('startup');
const perfLog = createLogger('performance');

perfTrace.mark('startup.js');
SplashScreen.preventAutoHideAsync().catch(() => undefined);

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function hideSplash(): void {
  perfTrace.mark('startup.splash_hide_request');
  void SplashScreen.hideAsync().then(
    () => {
      perfTrace.mark('startup.splash_hide_complete');
      flushPerfTrace(perfLog, { buildId: `${appVersion}(${appBuild})/${appVariant}` });
    },
    (error: unknown) => {
      startupLog.warn('启动画面隐藏失败', error);
    },
  );
}

const startupCommitGate = createStartupCommitGate((stage) => perfTrace.mark(stage), hideSplash);

function BootFailure({ result }: { result: Extract<BootResult, { ok: false }> }) {
  const { colors } = useTheme();
  const copy = bootFailureCopyFor(result.reason);
  return (
    <View style={[styles.boot, { backgroundColor: colors.background }]}>
      <Duoduo size={120} mood="puzzled" />
      <AppText variant="title2" align="center">
        {copy.title}
      </AppText>
      <AppText variant="body" tone="secondary" align="center">
        {copy.message}
      </AppText>
      <AppText variant="caption" tone="muted" align="center">
        {result.message}
      </AppText>
      <CandyButton label={bootCopy.exportLogs} onPress={() => void shareDiagnostics()} size="md" />
      <AppText variant="caption" tone="muted">
        {isDaziEnabled() ? daziTrustCopy.localWithDazi : trustCopy.localOnly}
      </AppText>
    </View>
  );
}

/** 前后台切换与零点翻日 */
function useLifecycle() {
  useEffect(startWidgets, []);
  useEffect(() => (isDaziEnabled() ? startNestNotifications() : undefined), []);
  useEffect(() => (isDaziEnabled() ? startRecoverySync() : undefined), []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        syncWidgets();
        focusService.refresh();
        void healthWaterService.refresh();
        onForeground();
        useTodayStore.getState().syncWithClock();
      } else if (state === 'background') {
        syncWidgets();
        releaseSounds();
        onBackground();
        flushPerfTrace(perfLog, { buildId: `${appVersion}(${appBuild})/${appVariant}` });
      }
    });
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnight = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(
        () => {
          syncWidgets();
          onForeground();
          useTodayStore.getState().syncWithClock();
          scheduleMidnight();
        },
        Math.max(1000, clock.nextDayBoundary() - clock.now() + 500),
      );
    };
    scheduleMidnight();
    const unsubscribe = clock.subscribe(scheduleMidnight);
    return () => {
      releaseSounds();
      sub.remove();
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);
}

/**
 * 从底部滑入的全屏表单。不用系统 modal：系统弹窗盖在全局弹层之上，
 * 换图标、放弃编辑的确认都会被挡在表单后面。
 */
const formScreenOptions = {
  animation: 'slide_from_bottom' as const,
  gestureDirection: 'vertical' as const,
};

function RootNavigator() {
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const hasNickname = usePrefs((s) => Boolean(normalizeNickname(s.nickname)));
  const onboarded = usePrefs((s) => s.onboarded);
  const languagePref = usePrefs((s) => s.language);
  const handleSystemLocaleChanged = useCallback((locale: AppLocale) => {
    events.emit({ type: 'localeChanged', locale });
  }, []);
  useSystemLocaleSync(languagePref, handleSystemLocaleChanged);
  const url = Linking.useURL();
  useLifecycle();
  useEffect(() => {
    focusService.load();
    void healthWaterService.refresh();
  }, []);

  useEffect(() => {
    void notifications.prepare();
    return notifications.onResponse((data) => {
      if (data.kind === 'dazi') {
        if (isDaziEnabled()) router.navigate({ pathname: '/dazi', params: { inbox: '1' } });
        return;
      }
      if (data.kind === 'focus' && typeof data.projectId === 'string') {
        focusService.refresh();
        router.navigate(focusLink(data.projectId));
        return;
      }
      const projectId = typeof data.projectId === 'string' ? data.projectId : null;
      useTodayStore
        .getState()
        .focusOn(
          projectId,
          typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : undefined,
        );
      router.navigate('/');
    });
  }, [router]);

  useEffect(() => {
    if (!hasNickname) return;
    presentPendingGraduations();
    presentPendingUnlocks();
    const stop = events.subscribe((event) => {
      if (event.type === 'projectChanged' || event.type === 'projectsChanged' || event.type === 'dataReplaced') {
        presentPendingGraduations();
      }
    });
    const stopUnlocks = achievementService.onUnlocked(() => presentPendingUnlocks());
    const entry = onboarded ? pendingChangelog() : null;
    const timer = entry ? setTimeout(() => openChangelog(entry, markChangelogSeen), 600) : null;
    return () => {
      stop();
      stopUnlocks();
      if (timer) clearTimeout(timer);
    };
  }, [hasNickname, onboarded]);

  useEffect(() => {
    if (!hasNickname || !url || !/^(file|content):/i.test(url)) return;
    try {
      if (!decodeURIComponent(url).includes('.bloom')) return;
      const parsed = parseBackup(files.adopt(url));
      if (!parsed.ok) {
        overlay.toast(backupErrorText(parsed.error));
        return;
      }
      stageBackup(parsed.parsed);
      router.push('/settings/import');
    } catch {
      overlay.toast(backupErrorText('corrupt'));
    }
  }, [hasNickname, router, url]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <TimeTravelBanner />
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
        screenLayout={focusGateLayout}
      >
        <Stack.Protected guard={!hasNickname}>
          <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={hasNickname}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="widget" options={{ animation: 'none' }} />
          <Stack.Screen name="projects" />
          <Stack.Screen name="me" />
          <Stack.Screen name="project/new" options={formScreenOptions} />
          <Stack.Screen name="project/[id]/index" />
          <Stack.Screen name="project/[id]/edit" options={formScreenOptions} />
          <Stack.Screen name="focus/[id]" options={{ animation: 'fade', gestureEnabled: true }} />
          <Stack.Screen name="history" />
          <Stack.Screen name="annual-review" />
          <Stack.Screen name="invite" />
          <Stack.Screen name="mood/index" />
          <Stack.Screen name="mood/[id]" />
          <Stack.Screen name="mood/editor" options={formScreenOptions} />
          <Stack.Screen name="project/[id]/review" />
          <Stack.Screen name="settings/about" />
          <Stack.Screen name="settings/reminders" />
          <Stack.Screen name="settings/backup" />
          <Stack.Screen name="settings/import" />
          <Stack.Screen name="settings/preferences" />
          {isDevToolsEnabled ? <Stack.Screen name="dev" /> : null}
          {/* iOS 26 的全屏右滑返回会取消小窝的横抚。保留屏幕边缘返回。 */}
          {isDaziEnabled() ? <Stack.Screen name="dazi" options={{ fullScreenGestureEnabled: false }} /> : null}
        </Stack.Protected>
      </Stack>
      <OverlayHost />
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_500Medium,
    Inter_600SemiBold,
    Lora_400Regular,
    Lora_600SemiBold,
  });
  const [fontWaitExpired, setFontWaitExpired] = useState(false);
  const [boot, setBoot] = useState<BootResult | null>(null);
  const loggedFontError = useRef<Error | null>(null);
  const fontTimeoutLogged = useRef(false);
  const fontsReady = fontsLoaded || fontError !== null || fontWaitExpired;

  useEffect(() => {
    startupCommitGate.onRootCommit();
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError !== null) return;
    const timer = setTimeout(() => {
      if (!fontTimeoutLogged.current) {
        fontTimeoutLogged.current = true;
        startupLog.warn('字体加载超时，改用系统字体');
      }
      setFontWaitExpired(true);
    }, FONT_WAIT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [fontError, fontsLoaded]);

  useEffect(() => {
    if (fontError === null || loggedFontError.current === fontError) return;
    loggedFontError.current = fontError;
    startupLog.warn('字体加载失败，改用系统字体', fontError);
  }, [fontError]);

  useEffect(() => {
    try {
      setBoot(bootstrap());
    } catch (error) {
      const failure = asError(error);
      startupLog.error('启动流程异常', failure);
      setBoot({ ok: false, reason: 'bootstrap', message: failure.message });
    }
  }, []);

  if (!fontsReady || !boot) return null;

  return (
    <GestureHandlerRootView style={styles.root} onLayout={startupCommitGate.onFirstRenderableLayout}>
      <FontAvailabilityProvider available={fontsLoaded}>
        <ThemeProvider>{boot.ok ? <RootNavigator /> : <BootFailure result={boot} />}</ThemeProvider>
      </FontAvailabilityProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  boot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl, gap: space.lg },
});
