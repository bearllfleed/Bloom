import { Redirect, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import * as Linking from 'expo-linking';
import { Platform, StyleSheet, View } from 'react-native';

import { inviteAppUrl, inviteStoreUrls, normalizeInviteCode } from '@/features/dazi/nest/inviteLinks';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { inset, space } from '@/ui/tokens';

export default function PublicInviteRoute() {
  const { token } = useLocalSearchParams<{ token?: string | string[] }>();
  const rawToken = Array.isArray(token) ? token[0] : token;
  const code = normalizeInviteCode(rawToken ?? '');

  if (Platform.OS !== 'web') {
    return <Redirect href={{ pathname: '/dazi/join', params: { token: code } }} />;
  }

  const stores = inviteStoreUrls();
  const valid = code.length === 8;

  return (
    <View style={styles.root}>
      <Head>
        <title>朋友邀请你加入日芽搭子</title>
        <meta name="description" content="打开日芽，加入朋友的搭子小窝。" />
        <meta property="og:title" content="朋友邀请你加入日芽搭子" />
        <meta property="og:description" content="打开日芽，查看搭子小窝并决定是否加入。" />
        <meta property="og:type" content="website" />
      </Head>
      <DotPaper>
        <View style={styles.content}>
          <View style={styles.card}>
            <SpotIllustration spot="letter" size={112} />
            <AppText variant="title1" align="center">
              朋友邀请你加入搭子小窝
            </AppText>
            <AppText variant="body" tone="secondary" align="center">
              {valid ? '打开日芽后，可以查看小窝并决定是否加入。' : '这份邀请链接不完整，请让朋友重新发送。'}
            </AppText>
            {valid ? (
              <>
                <View style={styles.codeBox}>
                  <AppText variant="caption" tone="muted" align="center">
                    备用邀请码
                  </AppText>
                  <AppText variant="numberL" tone="link" align="center" selectable>
                    {code}
                  </AppText>
                </View>
                <CandyButton label="用日芽打开" onPress={() => void Linking.openURL(inviteAppUrl(code))} />
                <AppText variant="caption" tone="muted" align="center">
                  还没有安装日芽
                </AppText>
                <View style={styles.storeRow}>
                  <View style={styles.storeButton}>
                    <CandyButton
                      label="前往 App Store"
                      variant="secondary"
                      size="sm"
                      onPress={() => void Linking.openURL(stores.ios)}
                    />
                  </View>
                  <View style={styles.storeButton}>
                    <CandyButton
                      label="前往 Android 应用市场"
                      variant="secondary"
                      size="sm"
                      onPress={() => void Linking.openURL(stores.android)}
                    />
                  </View>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: '100%' },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: inset.page,
    paddingVertical: 48,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    alignItems: 'center',
    gap: space.md,
    padding: 28,
    borderRadius: 24,
    backgroundColor: '#FFFCF5',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#D9D0BD',
  },
  codeBox: {
    alignSelf: 'stretch',
    gap: space.xs,
    padding: space.md,
    borderRadius: 16,
    backgroundColor: '#F4EEDF',
  },
  storeRow: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  storeButton: { flexGrow: 1, minWidth: 180 },
});
