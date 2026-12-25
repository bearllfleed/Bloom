/**
 * 第三期界面文案：成就、心情与照片（由 achievement / mood / stats 语言包动态驱动）。
 */
import { TIER_LABEL } from '@/domain/achievement/catalog';
import { translate } from '@/i18n/core';

const ta = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'achievement', ...opts });
const tm = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'mood', ...opts });
const tstat = (key: string, opts?: Record<string, unknown>) => translate(key, { ns: 'stats', ...opts });

export const achievementCopy = {
  get title() {
    return ta('title');
  },
  collected: (owned: number, total: number) => ta('collected', { owned, total }),
  get recent() {
    return ta('recent');
  },
  get all() {
    return ta('all');
  },
  get owned() {
    return ta('owned');
  },
  get locked() {
    return ta('locked');
  },
  get mystery() {
    return ta('mystery');
  },
  get newBadge() {
    return ta('newBadge');
  },
  get accept() {
    return ta('accept');
  },
  acceptAll: (count: number) => ta('acceptAll', { count }),
  get visit() {
    return ta('visit');
  },
  get reissueTitle() {
    return ta('reissueTitle');
  },
  reissueCount: (count: number) => ta('reissueCount', { count }),
  get sameSeries() {
    return ta('sameSeries');
  },
  get mysteryHint() {
    return ta('mysteryHint');
  },
  remaining: (count: number, unit: string) => ta('remaining', { count, unit }).trim(),
  get annualBadges() {
    return ta('annualBadges');
  },
  earnedFrom: (date: string, project: string) => ta('earnedFrom', { date, project }),
  seriesTitle: (name: string, owned: number, total: number) => ta('seriesTitle', { name, owned, total }),
  get emptyGallery() {
    return ta('emptyGallery');
  },
  tierLabel: TIER_LABEL as Record<string, string>,
  get replay() {
    return ta('replay');
  },
};

export const moodCopy = {
  get title() {
    return tm('title');
  },
  get dayTitle() {
    return tm('dayTitle');
  },
  get question() {
    return tm('question');
  },
  get placeholder() {
    return tm('placeholder');
  },
  get save() {
    return tm('save');
  },
  get cancel() {
    return tm('cancel');
  },
  get saved() {
    return tm('saved');
  },
  get all() {
    return tm('all');
  },
  get withPhotos() {
    return tm('withPhotos');
  },
  get empty() {
    return tm('empty');
  },
  get firstEntry() {
    return tm('firstEntry');
  },
  get emptyPhotos() {
    return tm('emptyPhotos');
  },
  get write() {
    return tm('write');
  },
  get writeShort() {
    return tm('writeShort');
  },
  get read() {
    return tm('read');
  },
  get remember() {
    return tm('remember');
  },
  get editDay() {
    return tm('editDay');
  },
  get saveConflict() {
    return tm('saveConflict');
  },
  get linkProjects() {
    return tm('linkProjects');
  },
  get draft() {
    return tm('draft');
  },
  get discardTitle() {
    return tm('discardTitle');
  },
  get keepWriting() {
    return tm('keepWriting');
  },
  get discard() {
    return tm('discard');
  },
  get more() {
    return tm('more');
  },
  get edit() {
    return tm('edit');
  },
  get delete() {
    return tm('delete');
  },
  get deleteTitle() {
    return tm('deleteTitle');
  },
  get deleteMessage() {
    return tm('deleteMessage');
  },
  get deletedProject() {
    return tm('deletedProject');
  },
  get pickPhoto() {
    return tm('pickPhoto');
  },
  get library() {
    return tm('library');
  },
  get camera() {
    return tm('camera');
  },
  get retry() {
    return tm('retry');
  },
  get remove() {
    return tm('remove');
  },
  get maxLength() {
    return tm('maxLength');
  },
  faces: {
    get ecstatic() {
      return tm('faces.ecstatic');
    },
    get happy() {
      return tm('faces.happy');
    },
    get calm() {
      return tm('faces.calm');
    },
    get tired() {
      return tm('faces.tired');
    },
    get sad() {
      return tm('faces.sad');
    },
  },
  get processing() {
    return tm('processing');
  },
  get close() {
    return tm('close');
  },
  get deleted() {
    return tm('deleted');
  },
  photoAlt: (index: number) => tm('photoAlt', { index }),
  morePhotos: (count: number) => tm('morePhotos', { count }),
  get cameraDenied() {
    return tm('cameraDenied');
  },
  get journalEmptyTitle() {
    return tm('journalEmptyTitle');
  },
  get dayWrite() {
    return tm('dayWrite');
  },
  get dayRead() {
    return tm('dayRead');
  },
};

/** 毕业回顾里的徽章与心情节点 */
export const reviewCopy = {
  get badges() {
    return tstat('graduation.badges');
  },
  badgeCount: (count: number) => tstat('graduation.badgeCount', { count }),
  get mood() {
    return tstat('graduation.mood');
  },
  moodCount: (count: number) => tstat('graduation.moodCount', { count }),
  get openMood() {
    return tstat('graduation.openMood');
  },
};
