/**
 * theme.ts - 고를 수 있는 배경, 카드 앞면, 카드 뒷면의 목록 (DOM 을 모르는 자료).
 * 그림은 gamemaker 의 solitaire_art 묶음에서 온다(tools/sync-assets.sh).
 */

export interface Background {
  id: string;
  name: string;
  /** 화면이 다 그려지기 전과 가장자리에 보이는 바탕색 */
  base: string;
  /** 단추와 강조에 쓰는 색 */
  accent: string;
  /** 세로 화면에서 90도 돌려 쓸 수 있는 그림인가 (위아래가 있는 풍경은 돌리지 않는다) */
  turn: boolean;
}

/** 묶음에는 11장이 있지만 파일 크기 때문에 둘만 담는다. 늘리려면 여기와 tools/sync-assets.sh 의 목록을 함께 고친다. */
export const BACKGROUNDS: readonly Background[] = [
  { id: 'felt',   name: '초록 펠트', base: '#0f5a2c', accent: '#e6c46a', turn: true  },
  { id: 'walnut', name: '호두나무',  base: '#4a2412', accent: '#e9b872', turn: true  },
];

export interface Front { id: string; name: string; about: string; sheet: string }

/** 앞면은 모두 13열이고 행은 스페이드, 하트, 다이아몬드, 클로버 순서다. */
export const FRONTS: readonly Front[] = [
  { id: 'art',     name: '그림',     about: '진짜 카드처럼',   sheet: 'asset/img/cards_art.webp' },
  { id: 'big',     name: '큰 숫자',  about: '작은 화면에 좋음', sheet: 'asset/img/cards_big.webp' },
  { id: 'classic', name: '클래식',   about: '예전 카드 그대로', sheet: 'asset/img/cards_classic.png' },
];

export interface Back { id: string; name: string; sheet: string; col: number; row: number; cols: number; rows: number }

const BACK_SHEET = { sheet: 'asset/img/cards_backs.webp', row: 0, cols: 5, rows: 1 };
export const BACKS: readonly Back[] = [
  { id: 'red',     name: '빨강',      col: 0, ...BACK_SHEET },
  { id: 'blue',    name: '파랑',      col: 1, ...BACK_SHEET },
  { id: 'green',   name: '초록과 금', col: 2, ...BACK_SHEET },
  { id: 'violet',  name: '보라 꽃',   col: 3, ...BACK_SHEET },
  { id: 'ring',    name: '보라 고리', col: 4, ...BACK_SHEET },
  { id: 'classic', name: '클래식',    sheet: 'asset/img/cards_classic.png', col: 0, row: 4, cols: 13, rows: 5 },
];

const SUIT_ROW = 'shdc';
const RANKS = ['a', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'j', 'q', 'k'];

/** 카드 이름('h10') → 앞면 시트의 칸. O(1) */
export function frontCell(front: Front, name: string): { col: number; row: number; cols: number; rows: number } {
  return { col: RANKS.indexOf(name.slice(1)), row: SUIT_ROW.indexOf(name[0]), cols: 13, rows: front.id === 'classic' ? 5 : 4 };
}

export const bgImage = (id: string): string => `asset/img/bg_${id}.webp`;
export const bgThumb = (id: string): string => `asset/img/bg_${id}_s.webp`;

const find = <T extends { id: string }>(list: readonly T[], id: string): T => list.find(x => x.id === id) ?? list[0];
export const backgroundOf = (id: string): Background => find(BACKGROUNDS, id);
export const frontOf = (id: string): Front => find(FRONTS, id);
export const backOf = (id: string): Back => find(BACKS, id);
