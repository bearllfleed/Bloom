import { useState } from 'react';
import { effectiveAppearance, effects, themes, type ThemeId, type CheckinEffect } from '@/domain/membership/appearance';
import { openMembership } from '@/features/membership/entry';
import { useT } from '@/i18n';
import { isDevToolsEnabled } from '@/platform/appVariant';
import { hasAppearancePro, setAppearanceDemo, useAppearanceDemo, useAppearancePro } from '@/stores/appearanceAccess';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { PetalBurst } from '@/ui/components/PetalBurst';
import { StickerCard } from '@/ui/components/StickerCard';
import { ListRow } from '@/ui/components/ListRow';
import { ProProjectIcon } from '@/ui/icons/ProProjectIcon';
import { ThemePreview, useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';
import { useMotionReduced } from '@/ui/motion';

function Sample({ id, effect }: { id: ThemeId; effect: CheckinEffect }) {
  const { colors } = useTheme();
  const { t } = useT('settings');
  return (
    <StickerCard background={colors.background} style={{ gap: space.sm }}>
      <AppText variant="title3" color={colors.link}>
        {t('personal.' + id)}
      </AppText>
      <ListRow
        leading={
          <ProProjectIcon
            id={
              id === 'moonlight'
                ? 'pro/orbit'
                : id === 'sea'
                  ? 'pro/sunrise'
                  : id === 'peach'
                    ? 'pro/cocoa'
                    : 'pro/sprout'
            }
            size={44}
            mono={false}
          />
        }
        label={t('personal.sample')}
        right={
          <>
            <AppText variant="callout" color={colors.primary}>
              {t('personal.done')}
            </AppText>
            {effect === 'blossom' || effect === 'leaves' ? (
              <PetalBurst
                trigger={1}
                tone={effect === 'leaves' ? 'moss' : 'petal'}
                count={effect === 'leaves' ? 6 : 8}
                radius={effect === 'leaves' ? 24 : 32}
              />
            ) : null}
          </>
        }
      />
    </StickerCard>
  );
}

export function AppearanceSheet({ close }: { close: () => void }) {
  const { t } = useT('settings');
  const { scheme } = useTheme();
  const prefs = usePrefs();
  const pro = useAppearancePro();
  const demo = useAppearanceDemo();
  const reduced = useMotionReduced();
  const current = effectiveAppearance(prefs.themeColor, prefs.checkinEffect, pro);
  const [theme, setTheme] = useState(current.theme);
  const [effect, setEffect] = useState(current.effect);
  const [mode, setMode] = useState(scheme);
  const [play, setPlay] = useState(0);
  const premium = theme !== 'sage' || effect === 'blossom' || effect === 'leaves';
  function apply() {
    if (premium && !hasAppearancePro()) {
      openMembership({ origin: 'appearance' });
      return;
    }
    prefs.update({ themeColor: theme, checkinEffect: effect });
    close();
  }
  return (
    <>
      <CandyButton variant="text" size="sm" label={t('membership.close')} onPress={close} />
      <ThemePreview id={theme} scheme={mode}>
        <Sample key={play} id={theme} effect={effect} />
      </ThemePreview>
      <KeyboardScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ gap: space.sm, paddingVertical: space.md }}
      >
        <CandyButton
          variant="text"
          size="sm"
          label={t(mode === 'light' ? 'personal.dark' : 'personal.light')}
          onPress={() => setMode(mode === 'light' ? 'dark' : 'light')}
        />
        <AppText variant="title3">{t('personal.theme')}</AppText>
        {themes.map((id) => (
          <ThemePreview key={id} id={id} scheme={mode}>
            <CandyButton
              size="md"
              label={(theme === id ? '✓  ' : '') + t('personal.' + id) + (id === 'sage' ? '' : '  ·  Pro')}
              variant={theme === id ? 'primary' : 'secondary'}
              onPress={() => setTheme(id)}
            />
          </ThemePreview>
        ))}
        <AppText variant="title3">{t('personal.effect')}</AppText>
        {reduced ? (
          <AppText variant="caption" tone="secondary">
            {t('personal.reduced')}
          </AppText>
        ) : null}
        {effects.map((id) => (
          <CandyButton
            key={id}
            size="md"
            label={
              (effect === id ? '✓  ' : '') + t('personal.' + id) + (['classic', 'off'].includes(id) ? '' : '  ·  Pro')
            }
            variant={effect === id ? 'primary' : 'secondary'}
            onPress={() => {
              setEffect(id);
              setPlay((v) => v + 1);
            }}
          />
        ))}
        <AppText variant="caption" tone="secondary">
          {t('personal.iconHint')}
        </AppText>
        {__DEV__ && isDevToolsEnabled ? (
          <CandyButton
            variant="text"
            size="sm"
            label={t(demo ? 'personal.endDemo' : 'personal.demo')}
            onPress={() => setAppearanceDemo(!demo)}
          />
        ) : null}
      </KeyboardScrollView>
      <CandyButton label={t(premium && !pro ? 'membership.learn' : 'personal.apply')} onPress={apply} />
    </>
  );
}
