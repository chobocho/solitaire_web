// ─── 난이도 분류 ─────────────────────────────────────────────────────────────
// 솔버가 풀이를 찾기까지 탐색한 노드 수를 난이도 지표로 쓴다.
// (많이 헤맬수록 사람에게도 어려운 판이라고 본다.)

import { SEEDS } from './seeds.js';
import { SEEDS3 } from './seeds3.js';
import type { DrawCount } from './solitaire.js';
import { nextLfsrIndex } from './lfsr.js';

export type Difficulty = 'easy' | 'medium' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: '하', medium: '중', hard: '상',
};

/**
 * 노드 수 상한 [하, 중]: 이 값 이하면 해당 난이도. 세 장 뽑기는 같은 판도 훨씬 깊이 찾아야 풀리므로 따로 둔다.
 * 풀린 판 가운데 하 : 중 : 상 이 두 규칙에서 모두 3 : 4 : 3 쯤 되는 값이다.
 */
const MAX_NODES: Record<DrawCount, readonly [number, number]> = { 1: [45, 200], 3: [80, 800] };

export function classify(nodes: number, draw: DrawCount = 1): Difficulty {
  const [easy, medium] = MAX_NODES[draw];
  return nodes <= easy ? 'easy' : nodes <= medium ? 'medium' : 'hard';
}

/** 그 규칙으로 풀이가 확인된 판들. 한 장 뽑기로 풀리는 판이 세 장 뽑기로도 풀린다는 보장은 없다. */
const seedsOf = (draw: DrawCount): Record<Difficulty, number[]> => draw === 3 ? SEEDS3 : SEEDS;

/**
 * 해당 난이도의 (풀이가 확인된) 시드 중 하나를 무작위로 고른다.
 * @param exclude 최근에 한 시드 등 제외할 시드 (후보가 모두 제외되면 무시)
 */
export function pickSeed(
  d: Difficulty,
  rand: () => number = Math.random,
  exclude?: ReadonlySet<number>,
): number {
  let list = SEEDS[d];
  if (exclude && exclude.size > 0) {
    const rest = list.filter(s => !exclude.has(s));
    if (rest.length > 0) list = rest;
  }
  return list[Math.floor(rand() * list.length)];
}

const _seedLevel = new Map<DrawCount, Map<number, Difficulty>>();

/** 시드가 그 규칙에서 속한 난이도. 목록에 없는 시드(랜덤 게임)는 null */
export function difficultyOfSeed(seed: number, draw: DrawCount = 1): Difficulty | null {
  let levels = _seedLevel.get(draw);
  if (!levels) {
    levels = new Map();
    for (const d of DIFFICULTIES) for (const s of seedsOf(draw)[d]) levels.set(s, d);
    _seedLevel.set(draw, levels);
  }
  return levels.get(seed) ?? null;
}

/**
 * LFSR 순서로 다음 시드를 고른다. 한 바퀴(목록 길이만큼) 동안 같은 시드가 나오지 않는다.
 * @param state 현재 LFSR 상태 (저장된 값)
 * @returns 고른 시드와 새 LFSR 상태 (새 상태를 저장해야 한다)
 */
export function pickSeedByLfsr(d: Difficulty, state: number, draw: DrawCount = 1): { seed: number; state: number } {
  const list = seedsOf(draw)[d];
  const r = nextLfsrIndex(state, list.length);
  return { seed: list[r.index], state: r.state };
}
