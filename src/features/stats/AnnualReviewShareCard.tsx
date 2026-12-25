import { Image, StyleSheet, View, type TextStyle } from 'react-native';

import { useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { useFormFontStyle } from '@/ui/components/formFont';
import { fontFamily } from '@/ui/tokens';
import { SproutMark } from '@/ui/windowJournal/SproutMark';

// 排版固定在这张画布上，预览只缩放整张纸，避免字号和画面比例随设备变化。
export const POSTER_SIZE = { width: 360, height: 640 } as const;

export interface AnnualReviewShareCardProps {
  year: number;
  days: number;
  perfectDays: number;
  onLoad: () => void;
  onError: () => void;
}

function DayStat({
  value,
  unit,
  label,
  formFont,
  isEnglish,
}: {
  value: number;
  unit: string;
  label: string;
  formFont: TextStyle;
  isEnglish: boolean;
}) {
  return (
    <View style={styles.stat}>
      <View style={styles.value}>
        <AppText allowFontScaling={false} style={[styles.number, formFont]}>
          {value}
        </AppText>
        <AppText allowFontScaling={false} style={[styles.unit, formFont]}>
          {unit}
        </AppText>
      </View>
      <AppText allowFontScaling={false} style={[styles.label, formFont, isEnglish && styles.enTight]}>
        {label}
      </AppText>
    </View>
  );
}

export function AnnualReviewShareCard({ year, days, perfectDays, onLoad, onError }: AnnualReviewShareCardProps) {
  const { t, locale } = useT('stats');
  const formFont = useFormFontStyle();
  const isEnglish = locale === 'en';
  return (
    <View style={styles.card}>
      <Image
        source={require('../../../assets/window-journal/annual-review.webp')}
        style={styles.art}
        accessible={false}
        fadeDuration={0}
        onLoad={onLoad}
        onError={onError}
      />
      <View style={styles.heading}>
        <AppText allowFontScaling={false} style={[styles.year, formFont]}>
          {year}
        </AppText>
        <AppText allowFontScaling={false} style={[styles.title, formFont, isEnglish && styles.enTitle]}>
          {t('annualPoster.title')}
        </AppText>
      </View>
      <View style={styles.stats}>
        <DayStat
          value={days}
          unit={t('annualPoster.dayUnit', { count: days })}
          label={t('annualPoster.daysLabel')}
          formFont={formFont}
          isEnglish={isEnglish}
        />
        <View style={styles.divider} />
        <DayStat
          value={perfectDays}
          unit={t('annualPoster.dayUnit', { count: perfectDays })}
          label={t('annualPoster.perfectLabel')}
          formFont={formFont}
          isEnglish={isEnglish}
        />
      </View>
      <View style={styles.signature}>
        <View style={styles.rule} />
        <SproutMark size={19} color={styles.brand.color} />
        <AppText allowFontScaling={false} style={[styles.brand, formFont, isEnglish && styles.enBrand]}>
          {t('appName', { ns: 'common' })}
        </AppText>
        <View style={styles.rule} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...POSTER_SIZE, backgroundColor: '#FFF2DE', alignItems: 'center' },
  art: { position: 'absolute', ...POSTER_SIZE },
  heading: { marginTop: 30, alignItems: 'center', gap: 4 },
  year: { fontFamily: fontFamily.form, fontSize: 58, lineHeight: 72, letterSpacing: 2, color: '#344E38' },
  title: { fontFamily: fontFamily.form, fontSize: 23, lineHeight: 32, letterSpacing: 5, color: '#463629' },
  enTitle: { letterSpacing: 0.4, fontSize: 21, lineHeight: 28 },
  stats: {
    position: 'absolute',
    bottom: 81,
    width: 304,
    flexDirection: 'row',
    alignItems: 'center',
  },
  stat: { flex: 1, alignItems: 'center', gap: 3 },
  value: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  number: { fontFamily: fontFamily.form, fontSize: 44, lineHeight: 56, color: '#344E38' },
  unit: { fontFamily: fontFamily.form, fontSize: 16, lineHeight: 22, color: '#4E4933' },
  label: { fontFamily: fontFamily.form, fontSize: 16, lineHeight: 24, letterSpacing: 2, color: '#594331' },
  enTight: { letterSpacing: 0, fontSize: 14, lineHeight: 20 },
  divider: { width: 1, height: 54, backgroundColor: '#D7BD95' },
  signature: { position: 'absolute', bottom: 27, flexDirection: 'row', alignItems: 'center', gap: 6 },
  rule: { width: 34, height: 1, marginHorizontal: 6, backgroundColor: '#D7BD95' },
  brand: { fontFamily: fontFamily.form, fontSize: 15, lineHeight: 22, letterSpacing: 2, color: '#40513B' },
  enBrand: { letterSpacing: 0.4 },
});
