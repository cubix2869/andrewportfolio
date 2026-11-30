/** Camera stations in DOM order (kept free of three.js so the page layer stays light). */
export const STATION_IDS = [
  'home',
  'about',
  'work-lab',
  'chess',
  'piano',
  'badminton',
  'awards-hall',
  'experience-archive',
  'contact',
] as const;
export type StationId = (typeof STATION_IDS)[number];
