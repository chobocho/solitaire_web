import { Card, Figure, CardNumber } from './card.js';
import {
  Deck, DeckIndex, TOTAL_DECKS,
  InitDeck, FoundationDeck, TableauDeck, StockDeck, WasteDeck,
} from './deck.js';
import type { GameSnapshot, SavedDeck } from './storage.js';

// ─── 게임 상태 ──────────────────────────────────────────────────────────────

export type GameState = 'idle' | 'play' | 'pause' | 'win';
/** 스톡을 한 번 누를 때 넘기는 장수 */
export type DrawCount = 1 | 3;

// ─── 이동 이력 ──────────────────────────────────────────────────────────────

interface MoveCommand {
  type: 'move' | 'flip' | 'refill';
  from?: DeckIndex;
  to?:   DeckIndex;
  count?: number;
  /** undo 시 태블로 아래 카드를 다시 닫아야 하는지 */
  didOpenCard?: boolean;
  wasteSnapshot?: Array<{ figure: number; number: number }>;
}

// ─── Foundation 무늬 순서 ────────────────────────────────────────────────────

const FOUNDATION_FIGURES: Figure[] = [
  Figure.Club, Figure.Diamond, Figure.Heart, Figure.Spade,
];

const AUTO_TABLEAU: DeckIndex[] = [
  DeckIndex.Tab1, DeckIndex.Tab2, DeckIndex.Tab3, DeckIndex.Tab4, DeckIndex.Tab5, DeckIndex.Tab6, DeckIndex.Tab7,
];

// ─── SolitaireGame ───────────────────────────────────────────────────────────

export class SolitaireGame {
  private _decks: Deck[] = [];
  private _history: MoveCommand[] = [];
  private _state: GameState = 'idle';
  private _moveCount: number = 0;
  /** deal() 직후 초기 배치 스냅샷 ("다시 하기"로 같은 배열 재시작용) */
  private _initialDeal: SavedDeck[] | null = null;
  /** 현재 판의 셔플 시드 (deal() 시 기록) */
  private _seed: number = 0;
  private _draw: DrawCount = 1;

  constructor() {
    this._buildDecks();
  }

  // ── Getter ──────────────────────────────────────────────────────────────

  get state(): GameState  { return this._state; }
  get moveCount(): number { return this._moveCount; }
  get canUndo(): boolean  { return this._history.length > 0; }
  get seed(): number      { return this._seed; }
  get draw(): DrawCount   { return this._draw; }

  getDeck(index: DeckIndex): Deck { return this._decks[index]; }

  // ── 초기화 ─────────────────────────────────────────────────────────────

  private _buildDecks(): void {
    this._decks = new Array(TOTAL_DECKS);
    this._decks[DeckIndex.Stock] = new StockDeck();
    this._decks[DeckIndex.Waste] = new WasteDeck();
    for (let i = 0; i < 4; i++) {
      this._decks[DeckIndex.Found1 + i] = new FoundationDeck(FOUNDATION_FIGURES[i]);
    }
    for (let i = 0; i < 7; i++) {
      this._decks[DeckIndex.Tab1 + i] = new TableauDeck();
    }
  }

  /**
   * 새 게임 시작: 솔리테어 초기 배치
   * - 태블로 1열: 1장, 2열: 2장, ..., 7열: 7장 (28장 총)
   * - 각 열 맨 위 카드만 앞면
   * - 나머지 24장 → 스톡(뒤집어서)
   * @param seed 지정하면 같은 시드로 항상 같은 배치. 생략 시 랜덤.
   * @param draw 이 판에서 한 번에 넘기는 장수. 판이 끝날 때까지 바뀌지 않는다.
   */
  deal(seed?: number, draw: DrawCount = 1): void {
    this._buildDecks();
    this._draw = draw;
    this._history = [];
    this._moveCount = 0;

    const init = new InitDeck(seed);
    this._seed = init.seed;

    // 태블로에 배분 (Android PlayState.runInitBoardCmd 참조)
    // 1열: 1장, 2열: 2장, ..., 7열: 7장
    for (let col = 0; col < 7; col++) {
      for (let row = 0; row <= col; row++) {
        const card = init.pop()!;
        card.close();
        this._decks[DeckIndex.Tab1 + col].push(card);
      }
      // 맨 위 카드 앞면 공개
      const deck = this._decks[DeckIndex.Tab1 + col];
      deck.top()!.open();
    }

    // 나머지 24장 → 스톡 (뒤집어서)
    let card = init.pop();
    while (card !== null) {
      card.close();
      this._decks[DeckIndex.Stock].push(card);
      card = init.pop();
    }

    this._initialDeal = this._snapshotDecks();
    this._state = 'play';
  }

  /**
   * "다시 하기": deal() 로 저장해 둔 초기 배치로 되돌린다.
   * 새로 셔플하지 않고 동일한 카드 배열로 재시작.
   * @returns 초기 스냅샷이 없으면 false
   */
  restart(): boolean {
    if (!this._initialDeal) return false;
    this._buildDecks();
    for (let i = 0; i < TOTAL_DECKS; i++) {
      const deckSnap = this._initialDeal[i];
      if (!deckSnap) continue;
      for (const cs of deckSnap.cards) {
        const card = new Card(cs.figure as Figure, cs.number as CardNumber);
        if (cs.isOpen) card.open(); else card.close();
        this._decks[i].push(card);
      }
    }
    this._history   = [];
    this._moveCount = 0;
    this._state     = 'play';
    return true;
  }

  /** 현재 덱 상태를 SavedDeck[] 형태로 스냅샷 */
  private _snapshotDecks(): SavedDeck[] {
    return this._decks.map(deck => ({
      cards: deck.toArray().map(c => ({
        figure: c.figure,
        number: c.number,
        isOpen: c.isOpen,
      })),
    }));
  }

  // ── 스톡 뒤집기 ─────────────────────────────────────────────────────────

  /**
   * 스톡 클릭: 스톡 맨 위부터 draw 장(모자라면 남은 만큼)을 웨이스트로 이동. 한 수로 센다.
   * 스톡이 비면 웨이스트를 다시 스톡으로 복원 (무한 재시도 가능)
   */
  flipStock(): boolean {
    if (this._state !== 'play') return false;

    const stock = this._decks[DeckIndex.Stock] as StockDeck;
    const waste = this._decks[DeckIndex.Waste] as WasteDeck;

    if (stock.isEmpty()) {
      if (waste.isEmpty()) return false;
      // 웨이스트 스냅샷 저장 (undo용)
      const wasteSnapshot = waste.toArray().map(c => ({ figure: c.figure, number: c.number }));
      // 재충전
      stock.refillFrom(waste);
      this._history.push({ type: 'refill', wasteSnapshot });
      this._moveCount++;
      return true;
    }

    // 스톡 → 웨이스트 이동
    const count = Math.min(this._draw, stock.size());
    for (let i = 0; i < count; i++) waste.addCard(stock.drawCard()!);
    this._history.push({ type: 'flip', count });
    this._moveCount++;
    return true;
  }

  // ── 카드 이동 ────────────────────────────────────────────────────────────

  /**
   * 카드 이동 시도
   * @param from 출발 덱
   * @param to   목적 덱
   * @param count 이동할 카드 수 (태블로→태블로 멀티카드)
   * @returns 성공 여부
   */
  moveCard(from: DeckIndex, to: DeckIndex, count: number = 1): boolean {
    if (this._state !== 'play') return false;

    // 스톡/웨이스트는 moveCard 대상이 아님 (flipStock 사용)
    if (to === DeckIndex.Stock || to === DeckIndex.Waste) return false;
    if (from === DeckIndex.Stock) return false;

    // Foundation에서 꺼낼 때는 1장만
    if (this._isFoundation(from) && count !== 1) return false;

    // Foundation 이동: 1장만
    if (this._isFoundation(to) && count !== 1) return false;

    const fromDeck = this._decks[from];
    const toDeck   = this._decks[to];

    if (fromDeck.isEmpty()) return false;
    if (count > fromDeck.size()) return false;

    // 이동할 카드들 확인
    const cards = fromDeck.peekTop(count);
    if (!cards[0].isOpen) return false;

    // 시퀀스 유효성 (멀티카드)
    if (count > 1 && !this._isValidSequence(cards)) return false;

    // 목적지 첫 카드(맨 아래) 수락 가능 여부
    if (!toDeck.canAccept(cards[0])) return false;

    // undo용: 아래 카드가 닫혀있었는지 기록
    const belowCard = fromDeck.size() > count ? fromDeck.get(fromDeck.size() - count - 1) : null;
    const didOpenCard = belowCard !== null && !belowCard.isOpen;

    // 실제 이동
    const moved = fromDeck.popMany(count);
    toDeck.pushMany(moved);

    this._history.push({ type: 'move', from, to, count, didOpenCard });
    this._moveCount++;

    if (this._checkWin()) {
      this._state = 'win';
    }

    return true;
  }

  /**
   * 웨이스트 맨 위 카드를 목적지로 이동
   */
  moveFromWaste(to: DeckIndex): boolean {
    if (this._state !== 'play') return false;
    if (to === DeckIndex.Stock || to === DeckIndex.Waste) return false;

    const waste = this._decks[DeckIndex.Waste];
    if (waste.isEmpty()) return false;

    const card = waste.top()!;
    const toDeck = this._decks[to];
    if (!toDeck.canAccept(card)) return false;

    waste.pop();
    toDeck.push(card);

    this._history.push({ type: 'move', from: DeckIndex.Waste, to, count: 1, didOpenCard: false });
    this._moveCount++;

    if (this._checkWin()) this._state = 'win';
    return true;
  }

  // ── Foundation 자동 이동 ─────────────────────────────────────────────────

  /**
   * 지정 덱의 맨 위 카드를 가장 적합한 Foundation으로 자동 이동
   */
  autoMoveToFoundation(from: DeckIndex): boolean {
    if (this._state !== 'play') return false;
    if (this._isFoundation(from)) return false;

    const fromDeck = this._decks[from];
    if (fromDeck.isEmpty()) return false;

    const card = fromDeck.top()!;
    if (!card.isOpen) return false;

    for (let i = DeckIndex.Found1; i <= DeckIndex.Found4; i++) {
      const foundation = this._decks[i];
      if (foundation.canAccept(card)) {
        return this.moveCard(from, i as DeckIndex, 1);
      }
    }
    return false;
  }

  /**
   * 가능한 모든 카드를 Foundation으로 자동 이동 (연쇄)
   * @returns 이동한 카드 수
   */
  autoMoveAll(): number {
    if (this._state !== 'play') return 0;
    let moved = 0;
    let changed = true;
    while (changed) {
      changed = false;
      // 웨이스트
      if (this.autoMoveToFoundation(DeckIndex.Waste)) { moved++; changed = true; continue; }
      // 태블로
      for (let i = DeckIndex.Tab1; i <= DeckIndex.Tab7; i++) {
        if (this.autoMoveToFoundation(i as DeckIndex)) { moved++; changed = true; break; }
      }
    }
    return moved;
  }

  /** 파운데이션으로 올릴 수 있는 카드가 하나라도 있는가 (자동완성 단추를 켤지). O(8 × 4) */
  canAutoMove(): boolean {
    if (this._state !== 'play') return false;
    for (const di of [DeckIndex.Waste, ...AUTO_TABLEAU]) {
      const card = this._decks[di].top();
      if (!card || !card.isOpen) continue;
      for (let f = DeckIndex.Found1; f <= DeckIndex.Found4; f++) if (this._decks[f].canAccept(card)) return true;
    }
    return false;
  }

  /** 자동완성의 한 걸음: autoMoveAll 과 같은 순서로 한 장만 올린다. 올린 덱을 돌려주고, 없으면 null. */
  autoMoveOne(): DeckIndex | null {
    for (const di of [DeckIndex.Waste, ...AUTO_TABLEAU]) if (this.autoMoveToFoundation(di)) return di;
    return null;
  }

  // ── Undo ─────────────────────────────────────────────────────────────────

  undo(): boolean {
    if (this._history.length === 0) return false;

    const cmd = this._history.pop()!;

    if (cmd.type === 'flip') {
      // 넘긴 카드를 스톡으로 돌려보내기 (세 장 뽑기가 없던 때의 저장본에는 count 가 0 이다)
      const waste = this._decks[DeckIndex.Waste] as WasteDeck;
      const stock = this._decks[DeckIndex.Stock] as StockDeck;
      for (let i = cmd.count || 1; i > 0; i--) {
        const card = waste.pop();
        if (card) { card.close(); stock.push(card); }
      }
    } else if (cmd.type === 'refill') {
      // 스톡 → 웨이스트 역순 복원
      const stock = this._decks[DeckIndex.Stock] as StockDeck;
      const waste = this._decks[DeckIndex.Waste] as WasteDeck;
      waste.clear();
      stock.clear();
      if (cmd.wasteSnapshot) {
        for (const s of cmd.wasteSnapshot) {
          const card = new Card(s.figure as Figure, s.number as CardNumber);
          card.open();
          waste.push(card);
        }
      }
    } else if (cmd.type === 'move' && cmd.from !== undefined && cmd.to !== undefined && cmd.count !== undefined) {
      const fromDeck = this._decks[cmd.from];
      const toDeck   = this._decks[cmd.to];
      const count    = cmd.count;

      // 이동 역순
      const cards = toDeck.popMany(count);

      // 태블로에서 꺼낼 때 열린 카드를 다시 닫기
      if (cmd.didOpenCard && this._isTableau(cmd.from)) {
        const deck = this._decks[cmd.from] as TableauDeck;
        if (!deck.isEmpty()) deck.top()!.close();
      }

      fromDeck.pushMany(cards);
    }

    this._moveCount = Math.max(0, this._moveCount - 1);
    if (this._state === 'win') this._state = 'play';
    return true;
  }

  // ── 일시정지 / 재개 ──────────────────────────────────────────────────────

  pause():  void { if (this._state === 'play')  this._state = 'pause'; }
  resume(): void { if (this._state === 'pause') this._state = 'play';  }

  /** 포기: 판을 끝낸다. 카드는 그대로 두어 연출에 쓰지만, 더 두거나 저장할 수 없다. */
  giveUp(): void { this._state = 'idle'; }

  // ── 승리 판정 ────────────────────────────────────────────────────────────

  private _checkWin(): boolean {
    for (let i = DeckIndex.Found1; i <= DeckIndex.Found4; i++) {
      const f = this._decks[i] as FoundationDeck;
      if (!f.isComplete()) return false;
    }
    return true;
  }

  // ── 직렬화 / 복원 ────────────────────────────────────────────────────────

  serialize(elapsed: number): GameSnapshot {
    const decks = this._snapshotDecks();
    const history = this._history.map(cmd => ({
      type:          cmd.type,
      from:          cmd.from ?? -1,
      to:            cmd.to ?? -1,
      count:         cmd.count ?? 0,
      didOpenCard:   cmd.didOpenCard ?? false,
      wasteSnapshot: cmd.wasteSnapshot ?? [],
    }));
    return {
      version:   2,
      savedAt:   Date.now(),
      gameState: this._state,
      moveCount: this._moveCount,
      elapsed,
      decks,
      history,
      initialDeal: this._initialDeal ?? undefined,
      seed: this._seed,
      draw: this._draw,
    };
  }

  restore(snap: GameSnapshot): number | null {
    if (snap.version !== 2) return null;
    try {
      this._buildDecks();
      for (let i = 0; i < TOTAL_DECKS; i++) {
        const deckSnap = snap.decks[i];
        if (!deckSnap) continue;
        for (const cs of deckSnap.cards) {
          const card = new Card(cs.figure as Figure, cs.number as CardNumber);
          if (cs.isOpen) card.open(); else card.close();
          this._decks[i].push(card);
        }
      }
      // 무결성 검증: 카드 52장 + 중복 없음
      if (!this._validateDecks()) return null;
      this._history = snap.history.map(h => ({
        type:          h.type as 'move' | 'flip' | 'refill',
        from:          h.from >= 0 ? h.from as DeckIndex : undefined,
        to:            h.to   >= 0 ? h.to   as DeckIndex : undefined,
        count:         h.count,
        didOpenCard:   h.didOpenCard,
        wasteSnapshot: h.wasteSnapshot,
      }));
      this._moveCount   = snap.moveCount;
      this._state       = snap.gameState as GameState;
      this._initialDeal = snap.initialDeal ?? null;
      this._seed        = snap.seed ?? 0;
      this._draw        = snap.draw === 3 ? 3 : 1;
      return snap.elapsed;
    } catch {
      return null;
    }
  }

  /** 전체 덱에 52장의 카드가 중복 없이 존재하는지 검증 */
  private _validateDecks(): boolean {
    const seen = new Set<number>();
    for (const deck of this._decks) {
      for (const c of deck.toArray()) {
        const key = c.figure * 100 + c.number;
        if (seen.has(key)) return false;
        seen.add(key);
      }
    }
    return seen.size === 52;
  }

  // ── 내부 헬퍼 ────────────────────────────────────────────────────────────

  private _isFoundation(idx: DeckIndex): boolean {
    return idx >= DeckIndex.Found1 && idx <= DeckIndex.Found4;
  }

  private _isTableau(idx: DeckIndex): boolean {
    return idx >= DeckIndex.Tab1 && idx <= DeckIndex.Tab7;
  }

  /** 카드 배열이 올바른 시퀀스인지 (교대 색상 + 내림차순) */
  private _isValidSequence(cards: Card[]): boolean {
    for (let i = 1; i < cards.length; i++) {
      const upper = cards[i];
      const lower = cards[i - 1];
      if (upper.color === lower.color) return false;
      if (upper.number !== lower.number - 1) return false;
    }
    return true;
  }
}
