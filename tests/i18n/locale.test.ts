import {
  getCurrentLocale,
  matchLocaleTag,
  matchSystemLocale,
  resolveEffectiveLocale,
  resolveSystemLocale,
  setCurrentLocale,
  translate,
} from '@/i18n';

describe('i18n locale resolution and core', () => {
  afterEach(() => {
    setCurrentLocale('zh-Hans');
  });

  it('maps BCP-47 tags accurately for zh-Hans, zh-Hant, and en', () => {
    expect(matchLocaleTag('zh-CN')).toBe('zh-Hans');
    expect(matchLocaleTag('zh-SG')).toBe('zh-Hans');
    expect(matchLocaleTag('zh-Hans')).toBe('zh-Hans');
    expect(matchLocaleTag('zh-Hans-US')).toBe('zh-Hans');
    expect(matchLocaleTag('zh-TW')).toBe('zh-Hant');
    expect(matchLocaleTag('zh-HK')).toBe('zh-Hant');
    expect(matchLocaleTag('zh-MO')).toBe('zh-Hant');
    expect(matchLocaleTag('zh-Hant')).toBe('zh-Hant');
    expect(matchLocaleTag('zh-Hant-US')).toBe('zh-Hant');
    expect(matchLocaleTag('en')).toBe('en');
    expect(matchLocaleTag('en-US')).toBe('en');
    expect(matchLocaleTag('en-GB')).toBe('en');
    expect(matchLocaleTag('ja-JP')).toBeNull();
    expect(matchLocaleTag('')).toBeNull();
  });

  it('resolves expo-localization Locale entries and falls back to en for unsupported languages', () => {
    expect(
      matchSystemLocale({
        languageTag: 'zh-Hant-TW',
        languageCode: 'zh',
        languageScriptCode: 'Hant',
        regionCode: 'TW',
      }),
    ).toBe('zh-Hant');
    expect(
      matchSystemLocale({
        languageTag: 'zh-Hans-CN',
        languageCode: 'zh',
        languageScriptCode: 'Hans',
        regionCode: 'CN',
      }),
    ).toBe('zh-Hans');
    expect(
      matchSystemLocale({ languageTag: 'zh-HK', languageCode: 'zh', languageScriptCode: null, regionCode: 'HK' }),
    ).toBe('zh-Hant');
    expect(
      resolveSystemLocale([
        { languageTag: 'ja-JP', languageCode: 'ja' },
        { languageTag: 'zh-TW', languageCode: 'zh', regionCode: 'TW' },
      ]),
    ).toBe('zh-Hant');
    expect(resolveSystemLocale([{ languageTag: 'fr-FR', languageCode: 'fr' }])).toBe('en');
    expect(resolveSystemLocale([])).toBe('en');
  });

  it('respects explicit user preference over system locale', () => {
    const sys = [{ languageTag: 'en-US', languageCode: 'en' }];
    expect(resolveEffectiveLocale('system', sys)).toBe('en');
    expect(resolveEffectiveLocale('zh-Hans', sys)).toBe('zh-Hans');
    expect(resolveEffectiveLocale('zh-Hant', sys)).toBe('zh-Hant');
  });

  it('translates synchronously across zh-Hans, zh-Hant, and en with plurals', () => {
    expect(getCurrentLocale()).toBe('zh-Hans');
    expect(translate('appName')).toBe('日芽');
    expect(translate('appName', { lng: 'zh-Hant' })).toBe('日芽');
    expect(translate('appName', { lng: 'en' })).toBe('Sunsprig');

    expect(translate('notifications.eveningBody', { lng: 'en', count: 1, names: 'Drink water', tail: '' })).toBe(
      '1 habit waiting for you: Drink water',
    );
    expect(translate('notifications.eveningBody', { lng: 'en', count: 3, names: 'Drink water, Read', tail: '' })).toBe(
      '3 habits waiting for you: Drink water, Read',
    );

    expect(setCurrentLocale('en')).toBe(true);
    expect(getCurrentLocale()).toBe('en');
    expect(translate('tabs.today')).toBe('Today');
  });
});
