/**
 * layout.ts - 판의 자리 계산. 그리기와 누르기 판정이 같은 함수를 쓴다 (DOM 을 모른다).
 */

export interface BoardLayout {
  W: number; H: number;
  cardW: number; cardH: number;
  padX: number; padY: number; colGap: number;
  /** 열린 카드와 닫힌 카드가 아래로 겹치는 간격 */
  stackGap: number; stackGapClosed: number;
  /** 웨이스트에서 옆으로 겹치는 간격 */
  wasteGap: number;
  topRowY: number; tableauY: number;
  stockX: number; wasteX: number;
  foundX: number[]; tabX: number[];
}

/** 카드의 세로 ÷ 가로. 그림이 모두 2:3 이다. */
export const CARD_RATIO = 1.5;
const MAX_CARD_W = 180;

/**
 * 폭과 높이 가운데 모자란 쪽에 맞춰 카드의 크기를 정한다.
 * 높이로는 "윗줄 한 장 + 태블로 2.5장"이 들어가게 한다: 그보다 긴 줄은 columnYs 가 간격을 줄인다.
 */
export function calcLayout(W: number, H: number): BoardLayout {
  const padX   = Math.max(6, Math.min(24, W * 0.015));
  const padY   = Math.max(6, Math.min(20, H * 0.02));
  const byWidth  = (W - padX * 2) / (7 + 6 * 0.09);
  const byHeight = (H - padY * 3) / 3.5 / CARD_RATIO;
  const cardW  = Math.max(28, Math.floor(Math.min(MAX_CARD_W, byWidth, byHeight)));
  const cardH  = Math.floor(cardW * CARD_RATIO);
  // 높이에 맞춰 카드가 작아졌으면 남는 폭으로 줄 사이를 벌리되, 판이 양 끝으로 흩어지지 않게 막는다.
  const colGap = Math.max(3, Math.floor(Math.min((W - padX * 2 - cardW * 7) / 6, cardW * 0.28)));

  const total  = cardW * 7 + colGap * 6;
  const startX = Math.floor((W - total) / 2);
  const tabX   = Array.from({ length: 7 }, (_, i) => startX + i * (cardW + colGap));
  const topRowY  = Math.floor(padY);
  const tableauY = Math.floor(topRowY + cardH + Math.max(padY, cardH * 0.12));
  return {
    W, H, cardW, cardH, padX, padY, colGap,
    stackGap:       Math.max(16, Math.floor(cardH * (H > W * 1.5 ? 0.33 : 0.28))),
    stackGapClosed: Math.max(5, Math.floor(cardH * (H > W * 1.5 ? 0.17 : 0.12))),
    wasteGap:       Math.min(26, Math.floor(cardW * 0.2)),
    topRowY, tableauY,
    stockX: tabX[0], wasteX: tabX[1], foundX: tabX.slice(3), tabX,
  };
}

/**
 * 태블로 한 줄의 카드마다 y 좌표. 줄이 화면 아래로 넘치면 간격만 고르게 줄인다.
 * @param opens 아래에 깔린 카드부터, 앞면인가
 * O(카드 수)
 */
export function columnYs(opens: readonly boolean[], L: BoardLayout): number[] {
  const n = opens.length;
  if (n === 0) return [];
  let span = 0;
  for (let i = 0; i < n - 1; i++) span += opens[i] ? L.stackGap : L.stackGapClosed;
  const room = L.H - L.tableauY - L.cardH - 4;
  const k = span > room ? Math.max(0.2, room / span) : 1;
  const ys = new Array<number>(n);
  let y = L.tableauY;
  for (let i = 0; i < n; i++) {
    ys[i] = Math.round(y);
    y += (opens[i] ? L.stackGap : L.stackGapClosed) * k;
  }
  return ys;
}
