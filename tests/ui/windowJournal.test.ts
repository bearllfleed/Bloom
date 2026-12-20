import { ACHIEVEMENTS } from '@/domain/achievement/catalog';
import { projectIcons } from '@/ui/icons/generated/projectIcons';
import { ALBUM_PRINTS, resolveSpotObject, SPOT_OBJECTS } from '@/ui/windowJournal/assets';

it('每个成就都能按原编号找到纪念画', () => {
  expect(Object.keys(ALBUM_PRINTS).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
  for (const a of ACHIEVEMENTS) expect(ALBUM_PRINTS[a.id]?.source).toBeDefined();
});

it('项目选择的每个图标都有对应的手绘物件，项目名不能替换用户选中的图标', () => {
  const artwork = Object.keys(projectIcons).map((id) => resolveSpotObject(id));
  expect(new Set(artwork).size).toBe(Object.keys(projectIcons).length);
  for (const spot of artwork) expect(spot && SPOT_OBJECTS[spot]).toBeTruthy();
  expect(resolveSpotObject('study/book', '喝水')).toBe('book');
  expect(resolveSpotObject('collect/star', '喝水')).toBe('water');
  expect(resolveSpotObject(undefined, '浇花')).toBe('watering');
});
