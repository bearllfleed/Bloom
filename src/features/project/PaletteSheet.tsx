import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { CandyButton } from '@/ui/components/CandyButton';
import { TextField } from '@/ui/components/TextField';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { customColor, validColor } from '@/ui/tokens/customColor';
import { Icon } from '@/ui/icons/Icon';

const groups = [
  { key: 'nature', values: '487560 93AE65 D7AB64 58898D 358865 A75B42' },
  { key: 'morandi', values: 'BC8191 A690AC 859AAE A7A887 BA967D 8EADAC' },
  { key: 'vintage', values: '9E4946 36567C B77746 6E794A 946076 BCA368' },
  { key: 'bright', values: 'F15676 FF9436 FBD34C 1DB78F 458AF2 9061E2' },
  { key: 'dark', values: '23354F 215848 622944 512D71 572D20 364044' },
] as const;

export function PaletteSheet({ initial, save }: { initial: string; save: (hex: string) => void }) {
  const { t } = useT('project');
  const [value, setValue] = useState(initial);
  const hex = '#' + value.trim().replace(/^#/, '').toUpperCase();
  const color = customColor(validColor(hex) ? hex : initial);
  return (
    <KeyboardScrollView contentContainerStyle={{ gap: 10 }}>
      <SheetTitle title={t('palette.title')} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[color.tint, '#1D1E22'].map((backgroundColor, index) => (
          <View
            key={index}
            style={{
              backgroundColor,
              flex: 1,
              padding: 14,
              borderRadius: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <View style={{ backgroundColor: color.base, borderRadius: 15, padding: 6 }}>
              <Icon name="check" color={color.onBase} size={18} />
            </View>
            <AppText color={index ? '#FFFFFF' : '#191919'}>
              {index ? t('palette.darkPreview') : t('palette.lightPreview')}
            </AppText>
          </View>
        ))}
      </View>
      {groups.map(({ key, values }) => {
        const name = t(`palette.groups.${key}`);
        return (
          <View key={key}>
            <AppText variant="caption" tone="secondary">
              {name}
            </AppText>
            <View style={{ flexDirection: 'row' }}>
              {values.split(' ').map((code) => (
                <Pressable
                  key={code}
                  accessibilityRole="radio"
                  accessibilityLabel={name + ' ' + code}
                  accessibilityState={{ checked: hex === '#' + code }}
                  onPress={() => setValue('#' + code)}
                  style={{ height: 48, flex: 1, alignItems: 'center', justifyContent: 'center' }}
                >
                  <View
                    style={{
                      backgroundColor: '#' + code,
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {hex === '#' + code ? <Icon name="check" color={color.onBase} size={18} /> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
      <TextField
        value={value}
        onChangeText={setValue}
        maxLength={7}
        placeholder="#RRGGBB"
        autoCapitalize="characters"
      />
      <CandyButton disabled={!validColor(hex)} label={t('palette.apply')} onPress={() => save(hex)} />
    </KeyboardScrollView>
  );
}
