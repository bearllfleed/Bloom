import { StyleSheet, View } from 'react-native';

import { AppText } from '@/ui/components/AppText';

export interface AnnualReviewShareCardProps {
  year: number;
  days: number;
  perfectDays: number;
}

export function AnnualReviewShareCard({ year, days, perfectDays }: AnnualReviewShareCardProps) {
  return (
    <View style={styles.card} accessibilityLabel={`${year} 年年度回顾，有记录 ${days} 天，完美日 ${perfectDays} 天`}>
      <View style={styles.sun} />
      <View style={styles.leafOne} />
      <View style={styles.leafTwo} />

      <View style={styles.brandRow}>
        <View style={styles.brandMark}>
          <AppText style={styles.brandMarkText}>日</AppText>
        </View>
        <AppText variant="callout" style={styles.brandText}>
          日芽
        </AppText>
      </View>

      <View style={styles.heading}>
        <AppText variant="title1" style={styles.year}>
          {year}
        </AppText>
        <AppText variant="title2" style={styles.title}>
          我的年度回顾
        </AppText>
        <View style={styles.rule} />
        <AppText variant="body" style={styles.intro}>
          每一次记下，都让日子有了清晰的纹理。
        </AppText>
      </View>

      <View style={styles.stats}>
        <View style={styles.statBlock}>
          <View style={styles.numberRow}>
            <AppText style={styles.number}>{days}</AppText>
            <AppText variant="title3" style={styles.unit}>
              天
            </AppText>
          </View>
          <AppText variant="callout" style={styles.statLabel}>
            留下了记录
          </AppText>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statBlock}>
          <View style={styles.numberRow}>
            <AppText style={styles.number}>{perfectDays}</AppText>
            <AppText variant="title3" style={styles.unit}>
              天
            </AppText>
          </View>
          <AppText variant="callout" style={styles.statLabel}>
            成为了完美日
          </AppText>
        </View>
      </View>

      <View style={styles.footer}>
        <View style={styles.sprout}>
          <View style={styles.stem} />
          <View style={styles.leftLeaf} />
          <View style={styles.rightLeaf} />
        </View>
        <AppText variant="callout" style={styles.footerTitle}>
          慢慢来，也是在向前
        </AppText>
        <AppText variant="caption" style={styles.footerCaption}>
          来自日芽的年度记录
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    paddingHorizontal: 30,
    paddingVertical: 32,
    backgroundColor: '#FBF3E3',
    borderColor: '#C9BFA9',
    borderWidth: StyleSheet.hairlineWidth,
  },
  sun: {
    position: 'absolute',
    top: -44,
    right: -42,
    width: 146,
    height: 146,
    borderRadius: 73,
    backgroundColor: '#E5B55D',
    opacity: 0.2,
  },
  leafOne: {
    position: 'absolute',
    top: 98,
    right: -24,
    width: 74,
    height: 132,
    borderTopLeftRadius: 72,
    borderBottomRightRadius: 72,
    backgroundColor: '#8A9A72',
    opacity: 0.18,
    transform: [{ rotate: '24deg' }],
  },
  leafTwo: {
    position: 'absolute',
    bottom: 34,
    left: -34,
    width: 92,
    height: 158,
    borderTopRightRadius: 86,
    borderBottomLeftRadius: 86,
    backgroundColor: '#B65A3A',
    opacity: 0.12,
    transform: [{ rotate: '-14deg' }],
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
    backgroundColor: '#52684A',
  },
  brandMarkText: { color: '#FFF9ED', fontSize: 13, fontWeight: '700' },
  brandText: { color: '#40533B', fontWeight: '700', letterSpacing: 3 },
  heading: { marginTop: 72, alignItems: 'center' },
  year: { color: '#43543D', fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: 3 },
  title: { marginTop: 5, color: '#382F29', fontSize: 26, lineHeight: 34, fontWeight: '700' },
  rule: { width: 38, height: 2, marginVertical: 20, borderRadius: 1, backgroundColor: '#B65A3A' },
  intro: { maxWidth: 250, color: '#71665A', lineHeight: 24, textAlign: 'center' },
  stats: {
    marginTop: 62,
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 25,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#C9BFA9',
  },
  statBlock: { flex: 1, alignItems: 'center', gap: 5 },
  statDivider: { width: StyleSheet.hairlineWidth, backgroundColor: '#C9BFA9' },
  numberRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  number: { color: '#A34E31', fontSize: 42, lineHeight: 50, fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { color: '#6F5A4C', fontSize: 15 },
  statLabel: { color: '#5D554C' },
  footer: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingBottom: 4 },
  sprout: { width: 50, height: 54, marginBottom: 8 },
  stem: { position: 'absolute', bottom: 0, left: 24, width: 2, height: 42, backgroundColor: '#52684A' },
  leftLeaf: {
    position: 'absolute',
    left: 5,
    top: 14,
    width: 23,
    height: 15,
    borderTopLeftRadius: 16,
    borderBottomRightRadius: 16,
    backgroundColor: '#788A65',
    transform: [{ rotate: '24deg' }],
  },
  rightLeaf: {
    position: 'absolute',
    right: 4,
    top: 2,
    width: 25,
    height: 17,
    borderTopRightRadius: 17,
    borderBottomLeftRadius: 17,
    backgroundColor: '#52684A',
    transform: [{ rotate: '-20deg' }],
  },
  footerTitle: { color: '#40533B', fontWeight: '700', letterSpacing: 1 },
  footerCaption: { color: '#84786B' },
});
