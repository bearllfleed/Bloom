/**
 * 创建项目（模态）：可带 template 参数预填模板（今日页空状态的模板芯片），
 * 也支持从搭子小窝上下文进入（daziReturn）或在创建时开启「和搭子一起」。
 * 种下后回到上一页；开始日期在未来时提示"会在 X 开始"。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { isSpecialIcon } from '@/domain/membership/appearance';
import { hasAppearancePro } from '@/stores/appearanceAccess';
import { formatMonthDay } from '@/domain/date';
import type { ProjectKind } from '@/domain/dazi/nest';
import { templateById } from '@/copy/templates';
import { toastCopy } from '@/copy/today';
import { graduationCopy } from '@/copy/phase2';
import { isDaziEnabled } from '@/features/dazi/gate';
import { openNestProjects, resumePendingNestProjects } from '@/features/dazi/project/NestProjects';
import { anotherRoundDraft, applyTemplate, defaultDraft } from '@/features/project/draft';
import { ProjectForm } from '@/features/project/ProjectForm';
import { usePlanted } from '@/features/today/celebration';
import { translate, useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { projectService } from '@/services/projectService';
import { getProject } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { ListRow } from '@/ui/components/ListRow';

function parseDaziKind(raw: unknown): ProjectKind | undefined {
  if (raw === 'count' || raw === 'seconds' || raw === 'amount') return raw;
  return undefined;
}

function recordModeForKind(kind: ProjectKind): 'count' | 'amount' | 'duration' {
  if (kind === 'seconds') return 'duration';
  if (kind === 'amount') return 'amount';
  return 'count';
}

export default function NewProjectScreen() {
  const router = useRouter();
  const { t } = useT('project');
  const { template, from, daziReturn, daziKind, daziName } = useLocalSearchParams<{
    template?: string;
    from?: string;
    daziReturn?: string;
    daziKind?: string;
    daziName?: string;
  }>();
  const weekStart = usePrefs((s) => s.weekStart);
  const [today] = useState(() => clock.today());
  const [source] = useState(() => (from ? getProject(from) : null));
  const daziEnabled = isDaziEnabled();
  const isDaziReturn = daziEnabled && daziReturn === '1';
  const requiredKind = isDaziReturn ? parseDaziKind(daziKind) : undefined;
  const [shareWithDazi, setShareWithDazi] = useState(false);

  const createdIdRef = useRef<string | undefined>(undefined);
  const shareRef = useRef(false);
  shareRef.current = shareWithDazi;
  const handledReturnRef = useRef(false);

  const [initial] = useState(() => {
    if (source) {
      const draft = anotherRoundDraft(source, today);
      if (isSpecialIcon(draft.iconId) && !hasAppearancePro()) draft.iconId = 'collect/star';
      return draft;
    }
    const base = defaultDraft(today);
    if (requiredKind) {
      const name = typeof daziName === 'string' ? daziName.slice(0, 20) : '';
      if (requiredKind === 'seconds') {
        return {
          ...base,
          name,
          unit: translate('units.minute', { ns: 'project', count: 30 }),
          rule: {
            kind: 'daily' as const,
            timesPerDay: 1800,
            measure: { mode: 'duration' as const, precision: 0 as const },
          },
        };
      }
      if (requiredKind === 'amount') {
        return {
          ...base,
          name,
          unit: translate('units.ml', { ns: 'project' }),
          rule: {
            kind: 'daily' as const,
            timesPerDay: 2000,
            measure: { mode: 'amount' as const, precision: 0 as const, quick: 250 },
          },
        };
      }
      return { ...base, name };
    }
    const t = templateById(template);
    return t ? applyTemplate(base, t) : base;
  });

  const scheduleReturn = () => {
    if (handledReturnRef.current) return;
    handledReturnRef.current = true;
    const createdId = createdIdRef.current;
    if (isDaziReturn) {
      setTimeout(() => {
        resumePendingNestProjects(createdId);
      }, 60);
    } else if (createdId && shareRef.current && daziEnabled) {
      setTimeout(() => {
        openNestProjects({ mode: 'share', projectId: createdId });
      }, 60);
    }
  };

  useEffect(() => {
    return () => {
      scheduleReturn();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ProjectForm
      mode="create"
      initial={initial}
      today={today}
      weekStart={weekStart}
      heading={source ? graduationCopy.againTitle(source.name) : undefined}
      lockedRecordMode={requiredKind ? recordModeForKind(requiredKind) : undefined}
      extraSettings={
        daziEnabled && !isDaziReturn ? (
          <ListRow
            compact
            label={t('form.shareWithDazi')}
            hint={t('form.shareWithDaziHint')}
            hintTone="secondary"
            right={
              <CandySwitch
                value={shareWithDazi}
                onValueChange={setShareWithDazi}
                accessibilityLabel={t('form.shareWithDazi')}
              />
            }
          />
        ) : undefined
      }
      onSubmit={(draft) => {
        const result = projectService.create(draft);
        if (!result.ok) return result;
        createdIdRef.current = result.id;
        feedback.mutateSuccess();
        usePlanted.getState().plant(result.id);
        if (draft.startDate > today)
          overlay.toast(toastCopy.futureStart(draft.name.trim(), formatMonthDay(draft.startDate)));
        return { ok: true };
      }}
      onClose={() => {
        scheduleReturn();
        router.back();
      }}
    />
  );
}
