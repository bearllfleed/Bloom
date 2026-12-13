/**
 * 项目详情页的「和搭子一起」区块：展示当前项目的已关联小窝与分享入口。
 */
import { StyleSheet, View } from 'react-native';

import { waterBinding } from '@/services/healthWaterService';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { ListRow } from '@/ui/components/ListRow';
import { StickerCard } from '@/ui/components/StickerCard';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

import { useNestState } from '@/features/dazi/nest/useNestClient';
import { NestPetAvatar } from './NestPetAvatar';
import { activeBindingsForProject, findNestById, visibilityLabel } from './nestProjectHelpers';
import { openNestProjects } from './NestProjects';

export interface ProjectNestCardProps {
  projectId: string;
  active: boolean;
}

export function ProjectNestCard({ projectId, active }: ProjectNestCardProps) {
  const { colors } = useTheme();
  const state = useNestState();
  const linked = state.connected ? activeBindingsForProject(state, projectId) : [];
  const isHealthLinked = waterBinding()?.projectId === projectId;

  if (!active && linked.length === 0) return null;

  return (
    <View style={styles.root}>
      <AppText variant="title3">和搭子一起</AppText>
      {linked.length > 0 ? (
        <StickerCard padding={0}>
          {linked.map((binding, index) => {
            const nest = findNestById(state.nests, binding.nestId);
            if (!nest) return null;
            const hintText = `可见范围：${visibilityLabel(binding.visibility)}${binding.pending ? ' · 待联网同步' : ''}`;
            return (
              <ListRow
                key={`${binding.nestId}:${binding.rowId}`}
                label={nest.name}
                value="已关联"
                valueTone="link"
                hint={hintText}
                hintTone="secondary"
                showDivider={index > 0}
                right={
                  <View style={styles.rowRight}>
                    <NestPetAvatar pet={nest.pet} size={24} />
                    <Icon name="chevron-right" size={18} color={colors.textMuted} />
                  </View>
                }
                onPress={() => openNestProjects({ mode: 'manage', nestId: binding.nestId, rowId: binding.rowId })}
              />
            );
          })}
        </StickerCard>
      ) : null}

      {active ? (
        isHealthLinked ? (
          <StickerCard>
            <AppText variant="caption" tone="muted">
              已关联健康数据的项目暂不支持分享给搭子，个人记录正常保留在本机。
            </AppText>
          </StickerCard>
        ) : (
          <CandyButton
            label={linked.length > 0 ? '分享给更多小窝' : '和搭子一起'}
            variant="secondary"
            icon={<Icon name="share" size={18} color={colors.text} />}
            onPress={() => openNestProjects({ mode: 'share', projectId })}
          />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space.sm },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
