import { Image, StyleSheet, View } from 'react-native';

import { AppText } from '@/ui/components/AppText';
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

function DayStat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <View style={styles.value}>
        <AppText allowFontScaling={false} style={styles.number}>
          {value}
        </AppText>
        <AppText allowFontScaling={false} style={styles.unit}>
          天
        </AppText>
      </View>
      <AppText allowFontScaling={false} style={styles.label}>
        {label}
      </AppText>
    </View>
  );
}

export function AnnualReviewShareCard({ year, days, perfectDays, onLoad, onError }: AnnualReviewShareCardProps) {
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
        <AppText allowFontScaling={false} style={styles.year}>
          {year}
        </AppText>
        <AppText allowFontScaling={false} style={styles.title}>
          年度回顾
        </AppText>
      </View>
      <View style={styles.stats}>
        <DayStat value={days} label="打卡日" />
        <View style={styles.divider} />
        <DayStat value={perfectDays} label="完美日" />
      </View>
      <View style={styles.signature}>
        <View style={styles.rule} />
        <SproutMark size={19} color={styles.brand.color} />
        <AppText allowFontScaling={false} style={styles.brand}>
          日芽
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
  divider: { width: 1, height: 54, backgroundColor: '#D7BD95' },
  signature: { position: 'absolute', bottom: 27, flexDirection: 'row', alignItems: 'center', gap: 6 },
  rule: { width: 34, height: 1, marginHorizontal: 6, backgroundColor: '#D7BD95' },
  brand: { fontFamily: fontFamily.form, fontSize: 15, lineHeight: 22, letterSpacing: 2, color: '#40513B' },
});
