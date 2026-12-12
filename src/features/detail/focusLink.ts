import type { Href } from 'expo-router';
export function focusLink(id: string): Href {
  return ('/focus/' + encodeURIComponent(id)) as Href;
}
