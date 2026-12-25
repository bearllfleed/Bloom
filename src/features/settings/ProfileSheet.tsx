import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { translate } from '@/i18n/core';
import { meCopy } from '@/copy/project';
import { toastCopy } from '@/copy/today';
import { normalizeNickname } from '@/domain/nickname';
import { haptics } from '@/platform/haptics';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { TextField } from '@/ui/components/TextField';
import { DuoduoAvatar, PROFILE_AVATARS } from '@/ui/illustrations/DuoduoAvatar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

function ProfileContent({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const prefs = usePrefs();
  const [nickname, setNickname] = useState(prefs.nickname);
  const name = normalizeNickname(nickname);
  const [avatarId, setAvatarId] = useState(prefs.avatarId);

  return (
    <KeyboardScrollView contentContainerStyle={styles.root}>
      <SheetTitle title={meCopy.editTitle} />
      <TextField
        paper
        accessibilityLabel={translate('a11y.nickname', { ns: 'common' })}
        value={nickname}
        onChangeText={setNickname}
        maxLength={meCopy.nicknameMax}
        placeholder={meCopy.nicknamePlaceholder}
      />
      <AppText variant="caption" tone="secondary">
        {meCopy.avatar}
      </AppText>
      <View style={styles.grid}>
        {PROFILE_AVATARS.map((a) => {
          const selected = a.id === avatarId;
          return (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={a.name}
              accessibilityState={{ selected }}
              onPress={() => {
                haptics.selection();
                setAvatarId(a.id);
              }}
              style={styles.cell}
            >
              <View
                style={[
                  styles.avatar,
                  {
                    backgroundColor: selected ? colors.weak : 'transparent',
                    borderColor: selected ? colors.primary : 'transparent',
                  },
                ]}
              >
                <DuoduoAvatar avatarId={a.id} size={52} />
              </View>
            </Pressable>
          );
        })}
      </View>
      <CandyButton
        label={meCopy.save}
        disabled={!name}
        onPress={() => {
          if (!name) return;
          prefs.update({ nickname: name, avatarId });
          onClose();
          overlay.toast(toastCopy.saved);
        }}
      />
    </KeyboardScrollView>
  );
}

export function openProfileSheet() {
  overlay.openSheet((close) => <ProfileContent onClose={close} />);
}

const styles = StyleSheet.create({
  root: { gap: space.md, paddingBottom: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  cell: { width: '25%', alignItems: 'center' },
  avatar: { borderWidth: 1.5, borderRadius: 32, padding: 4 },
});
