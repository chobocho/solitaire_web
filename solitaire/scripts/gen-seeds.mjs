// 난이도별 시드 목록 생성: tsc 후 `node scripts/gen-seeds.mjs [시작] [끝] [노드한도] [난이도당최대] [뽑는장수]`
// 결과를 src/seeds.ts (한 장) 나 src/seeds3.ts (세 장) 로 저장한다. (풀이가 확인된 시드만 포함)
// 일꾼 여럿이 나눠 풀지만 시드 순서로 모으므로 결과는 늘 같다.
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { solve, layoutFromSeed } from '../dist/solver.js';
import { classify, DIFFICULTIES } from '../dist/difficulty.js';

if (!isMainThread) {
  const { cap, draw } = workerData;
  parentPort.on('message', seed => {
    const r = solve(layoutFromSeed(seed), { maxNodes: cap, draw });
    parentPort.postMessage([seed, r.status === 'solved' ? classify(r.nodes, draw) : null]);
  });
} else {
  const [from = 1, to = 2000, cap = 10000, perTier = 300, draw = 1] = process.argv.slice(2).map(Number);
  const found = new Map(), t0 = Date.now(), n = Math.max(1, Math.floor(availableParallelism() * 0.6));
  let next = from, done = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { cap, draw } });
    const more = () => { if (next <= to) w.postMessage(next++); else { void w.terminate(); ok(); } };
    w.on('error', no);
    w.on('message', ([seed, d]) => {
      if (d) found.set(seed, d);
      if (++done % 2000 === 0) console.log(`${done}/${to - from + 1}`, Math.round((Date.now() - t0) / 1000) + 's');
      more();
    });
    more();
  })));
  const seeds = [...found.keys()].sort((a, b) => a - b);
  const out = Object.fromEntries(DIFFICULTIES.map(d => [d, seeds.filter(s => found.get(s) === d).slice(0, perTier)]));
  const body = DIFFICULTIES.map(k => `  ${k}: [${out[k].join(', ')}],`).join('\n'), name = draw === 3 ? '3' : '';
  writeFileSync(new URL(`../src/seeds${name}.ts`, import.meta.url),
`// 자동 생성 파일 (scripts/gen-seeds.mjs). ${draw === 3 ? '세 장 뽑기로 ' : ''}풀이가 확인된 시드만 포함. 직접 수정 금지.
// 범위: seed ${from}~${to}, 노드 한도 ${cap}
export const SEEDS${name}: Record<'easy' | 'medium' | 'hard', number[]> = {
${body}
};
`);
  console.log('done', DIFFICULTIES.map(k => `${k}=${out[k].length}`).join(' '), Math.round((Date.now() - t0) / 1000) + 's');
}
