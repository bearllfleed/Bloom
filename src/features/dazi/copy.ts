/**
 * 搭子封闭验证界面文案（由 dazi 语言包动态驱动，默认 zh-Hans 保持完全兼容）。
 */
import type { Pet, Plan, Rule, Team } from '@/domain/dazi/contract';
import { i18n, translate } from '@/i18n/core';

export const BETA_MAX_TEAMS = 1;
export const BETA_MAX_CAPACITY = 3;
export const CHALLENGE_LENGTHS = [7, 14, 21, 30] as const;

const t = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'dazi', ...opts });

export function displayAlias(alias: string): string {
  const key = `presets.aliases.${alias}`;
  return i18n.exists(key, { ns: 'dazi' }) ? t(key) : alias;
}

export function displayTheme(theme: string): string {
  const key = `presets.themes.${theme}`;
  return i18n.exists(key, { ns: 'dazi' }) ? t(key) : theme;
}

function makePetInfo(pet: Pet) {
  const p = (field: string) => t(`v1.petInfo.${pet}.${field}`);
  return {
    get name() {
      return p('name');
    },
    get species() {
      return p('species');
    },
    get trait() {
      return p('trait');
    },
    get firstMeet() {
      return p('firstMeet');
    },
    get idleText() {
      return p('idleText');
    },
    get restText() {
      return p('restText');
    },
    get autoCleanText() {
      return p('autoCleanText');
    },
    get checkinText() {
      return p('checkinText');
    },
    get pawBumpText() {
      return p('pawBumpText');
    },
    get endedText() {
      return p('endedText');
    },
  };
}

export const petInfo: Record<
  Pet,
  {
    readonly name: string;
    readonly species: string;
    readonly trait: string;
    readonly firstMeet: string;
    readonly idleText: string;
    readonly restText: string;
    readonly autoCleanText: string;
    readonly checkinText: string;
    readonly pawBumpText: string;
    readonly endedText: string;
  }
> = {
  cat: makePetInfo('cat'),
  dog: makePetInfo('dog'),
};

export const daziCopy = {
  get title() {
    return t('v1.copy.title');
  },
  get heroTitle() {
    return t('v1.copy.heroTitle');
  },
  get heroSubtitle() {
    return t('v1.copy.heroSubtitle');
  },
  get betaBadge() {
    return t('v1.copy.betaBadge');
  },
  get betaLimitHint() {
    return t('v1.copy.betaLimitHint');
  },
  get unconfiguredTitle() {
    return t('v1.copy.unconfiguredTitle');
  },
  get unconfiguredBody() {
    return t('v1.copy.unconfiguredBody');
  },
  get connectTitle() {
    return t('v1.copy.connectTitle');
  },
  get connectPrivacy() {
    return t('v1.copy.connectPrivacy');
  },
  get connectCodeLabel() {
    return t('v1.copy.connectCodeLabel');
  },
  get connectCodePlaceholder() {
    return t('v1.copy.connectCodePlaceholder');
  },
  get connectCodeHint() {
    return t('v1.copy.connectCodeHint');
  },
  get connectAction() {
    return t('v1.copy.connectAction');
  },
  get connecting() {
    return t('v1.copy.connecting');
  },
  get offlineTitle() {
    return t('v1.copy.offlineTitle');
  },
  get offlineBody() {
    return t('v1.copy.offlineBody');
  },
  get retryAction() {
    return t('v1.copy.retryAction');
  },
  get refreshAction() {
    return t('v1.copy.refreshAction');
  },
  get createAction() {
    return t('v1.copy.createAction');
  },
  get tryLocalAction() {
    return t('v1.copy.tryLocalAction');
  },
  get joinAction() {
    return t('v1.copy.joinAction');
  },
  get privacyEntry() {
    return t('v1.copy.privacyEntry');
  },
  get activeSection() {
    return t('v1.copy.activeSection');
  },
  get memorialSection() {
    return t('v1.copy.memorialSection');
  },
  get emptyTeamsTitle() {
    return t('v1.copy.emptyTeamsTitle');
  },
  get emptyTeamsHint() {
    return t('v1.copy.emptyTeamsHint');
  },
  get freeForInvitee() {
    return t('v1.copy.freeForInvitee');
  },
  get departureDayNote() {
    return t('v1.copy.departureDayNote');
  },
  get inferenceWarning() {
    return t('v1.copy.inferenceWarning');
  },
  applyDisclosure: (alias: string) => t('v1.copy.applyDisclosure', { alias: displayAlias(alias) }),
  get beijingTimeNotice() {
    return t('v1.copy.beijingTimeNotice');
  },
  get noManualCheckinNotice() {
    return t('v1.copy.noManualCheckinNotice');
  },
  get petAutoCareNotice() {
    return t('v1.copy.petAutoCareNotice');
  },
  get reminderNotice() {
    return t('v1.copy.reminderNotice');
  },
  get reminderLockScreenPreview() {
    return t('v1.copy.reminderLockScreenPreview');
  },
  pendingRevocationsWarning: (count: number) => t('v1.copy.pendingRevocationsWarning', { count }),
} as const;

export const modeLabels: Record<Rule['mode'], string> = {
  get private() {
    return t('v1.copy.modeLabels.private');
  },
  get common() {
    return t('v1.copy.modeLabels.common');
  },
  get challenge() {
    return t('v1.copy.modeLabels.challenge');
  },
};

export const modeSummaries: Record<Rule['mode'], string> = {
  get private() {
    return t('v1.copy.modeSummaries.private');
  },
  get common() {
    return t('v1.copy.modeSummaries.common');
  },
  get challenge() {
    return t('v1.copy.modeSummaries.challenge');
  },
};

export const modeExamples: Record<Rule['mode'], string> = {
  get private() {
    return t('v1.copy.modeExamples.private');
  },
  get common() {
    return t('v1.copy.modeExamples.common');
  },
  get challenge() {
    return t('v1.copy.modeExamples.challenge');
  },
};

export const challengeUnitLabels: Record<'days' | 'seconds' | 'count', string> = {
  get days() {
    return t('v1.copy.challengeUnitLabels.days');
  },
  get seconds() {
    return t('v1.copy.challengeUnitLabels.seconds');
  },
  get count() {
    return t('v1.copy.challengeUnitLabels.count');
  },
};

export const phaseLabels: Record<Team['phase'], string> = {
  get forming() {
    return t('v1.copy.phaseLabels.forming');
  },
  get active() {
    return t('v1.copy.phaseLabels.active');
  },
  get settling() {
    return t('v1.copy.phaseLabels.settling');
  },
  get ended() {
    return t('v1.copy.phaseLabels.ended');
  },
};

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0 && secs > 0) return t('v1.copy.duration.seconds', { secs });
  if (secs === 0) return t('v1.copy.duration.minutes', { mins });
  return t('v1.copy.duration.minutesSeconds', { mins, secs });
}

export function formatBeijingDateTime(ms: number): string {
  const shifted = new Date(ms + 8 * 3600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return t('v1.copy.beijingDateTime', { datetime: `${y}-${m}-${d} ${hh}:${mm}` });
}

export function describeRule(rule: Rule): string {
  if (rule.mode === 'private') return t('v1.copy.rule.private');
  if (rule.mode === 'common') {
    return t('v1.copy.rule.common', { theme: displayTheme(rule.theme), target: rule.target });
  }
  if (rule.unit === 'days') {
    return t('v1.copy.rule.challengeDays', {
      theme: displayTheme(rule.theme),
      length: rule.length,
      target: rule.target,
    });
  }
  if (rule.unit === 'seconds') {
    return t('v1.copy.rule.challengeSeconds', {
      theme: displayTheme(rule.theme),
      length: rule.length,
      duration: formatDurationSeconds(rule.target),
    });
  }
  return t('v1.copy.rule.challengeCount', {
    theme: displayTheme(rule.theme),
    length: rule.length,
    target: rule.target,
  });
}

export function describePlanShort(plan: Plan): string {
  const pet = petInfo[plan.pet];
  return t('v1.copy.planShort', {
    rule: describeRule(plan.rule),
    species: pet.species,
    petName: pet.name,
    capacity: plan.capacity,
  });
}

export function formatMemberValue(rule: Rule, value: number | undefined): string {
  if (value === undefined) return t('v1.copy.memberValue.unshared');
  if (rule.mode === 'private') return `${value}%`;
  if (rule.mode === 'common') return t('v1.copy.memberValue.daysRatio', { value, target: rule.target });
  if (rule.unit === 'days') return t('v1.copy.memberValue.daysRatio', { value, target: rule.target });
  if (rule.unit === 'seconds') return formatDurationSeconds(value);
  return t('v1.copy.memberValue.count', { value });
}
