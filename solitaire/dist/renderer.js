import { DeckIndex, TOTAL_DECKS } from './deck.js';
import { CardArt } from './cardart.js';
import { Burn, Fountain, Sweep } from './endings.js';
import { drawSuit } from './suits.js';
import { calcLayout, columnYs } from './layout.js';
import { Flights, cardKey, poseOf } from './flights.js';
import { BOUNCE_MS, FxClock, freezeMs, markMs, markScale, shakeAmp, shakeMs, sparkCount, squash, squashAmp, } from './feel.js';
const SPARK_COLORS = ['#ffffff', '#ffe9a8', '#ffd76a'];
/** 한 프레임에 이펙트를 진행시키는 최대 시간 (초) */
const MAX_FRAME_DT = 1;
const isTableau = (d) => d >= DeckIndex.Tab1 && d <= DeckIndex.Tab7;
const isFoundation = (d) => d >= DeckIndex.Found1 && d <= DeckIndex.Found4;
// ─── Renderer ─────────────────────────────────────────────────────────────
export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.art = new CardArt();
        /** 끝의 연출(이김, 포기, 다시 하기) */
        this._ending = null;
        /** 연출을 시작한 뒤로 흐른 초와, 다음에 낼 소리의 번호 */
        this._endingTime = 0;
        this._endingBeat = 0;
        /** 연출이 맡은 카드는 새 판까지 판에 그리지 않는다: 타 버린 카드가 결과 창 뒤에서 되살아나 보이지 않게. */
        this._gone = 'none';
        /** 끝의 연출이 쓰는 직전 프레임의 시각(ms). 0 이면 다음 프레임에서 기준만 잡는다. */
        this._lastFrameTime = 0;
        this.clock = new FxClock();
        this.flights = new Flights();
        this.bounces = new Map();
        this.marks = [];
        this.sparks = [];
        this.glow = null;
        this._idleCallbacks = [];
        this._effectDone = null;
        /** 연출을 쓸지. 끄면 카드는 바로 놓이고 소리만 난다. */
        this.fx = true;
        this.accent = '#e6c46a';
        /** 카드가 판에 닿은 순간 (소리와 진동은 부르는 쪽이 낸다) */
        this.onLand = () => { };
        /** 끝의 연출에서 소리를 낼 순간. n 은 같은 것의 몇 번째인지 */
        this.onBeat = () => { };
        this.ctx = canvas.getContext('2d');
        this.layout = calcLayout(canvas.clientWidth, canvas.clientHeight);
    }
    resize() {
        const dpr = window.devicePixelRatio || 1;
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.layout = calcLayout(w, h);
        this.art.resize(this.layout.cardW, this.layout.cardH, dpr);
        // 날던 카드의 자리는 옛 배치의 것이다: 바로 내려놓는다.
        this._flushFlights();
    }
    getLayout() { return this.layout; }
    // ─── 자리 ─────────────────────────────────────────────────────────────
    /** 태블로 줄의 카드마다 y 좌표 */
    columnYs(deckIdx, game) {
        return columnYs(game.getDeck(deckIdx).toArray().map(c => c.isOpen), this.layout);
    }
    /** 웨이스트의 cardIdx 번째 카드가 옆으로 밀린 정도. 맨 위 석 장만 벌어진다. */
    _wasteOffset(cardIdx, size) {
        return Math.max(0, cardIdx - (size - Math.min(3, size))) * this.layout.wasteGap;
    }
    /** 덱의 특정 카드 인덱스에 대한 화면 좌표 반환 */
    getCardRect(deckIdx, cardIdx, game) {
        const L = this.layout, w = L.cardW, h = L.cardH;
        if (deckIdx === DeckIndex.Stock)
            return { x: L.stockX, y: L.topRowY, w, h };
        if (deckIdx === DeckIndex.Waste) {
            return { x: L.wasteX + this._wasteOffset(cardIdx, game.getDeck(deckIdx).size()), y: L.topRowY, w, h };
        }
        if (isFoundation(deckIdx))
            return { x: L.foundX[deckIdx - DeckIndex.Found1], y: L.topRowY, w, h };
        return { x: L.tabX[deckIdx - DeckIndex.Tab1], y: this.columnYs(deckIdx, game)[cardIdx] ?? L.tableauY, w, h };
    }
    /** 태블로 덱의 맨 아래 Y 좌표 */
    getDeckBottomY(deckIdx, game) {
        const L = this.layout;
        if (!isTableau(deckIdx))
            return L.tableauY + L.cardH;
        const ys = this.columnYs(deckIdx, game);
        return (ys.length ? ys[ys.length - 1] : L.tableauY) + L.cardH;
    }
    /** 지금 모든 카드가 보이는 자리. 끌고 있는 카드는 손가락의 자리, 날고 있는 카드는 나는 자리다. O(52) */
    spots(game, drag) {
        const out = new Map(), L = this.layout;
        for (let d = 0; d < TOTAL_DECKS; d++) {
            const cards = game.getDeck(d).toArray();
            const ys = isTableau(d) ? columnYs(cards.map(c => c.isOpen), L) : null;
            cards.forEach((card, i) => {
                const x = d === DeckIndex.Stock ? L.stockX
                    : d === DeckIndex.Waste ? L.wasteX + this._wasteOffset(i, cards.length)
                        : ys ? L.tabX[d - DeckIndex.Tab1] : L.foundX[d - DeckIndex.Found1];
                out.set(cardKey(card), { card, x, y: ys ? ys[i] : L.topRowY, open: card.isOpen, deck: d });
            });
        }
        this.flights.current(out, this.clock.now(performance.now()));
        if (drag?.isDragging) {
            drag.cards.forEach((card, i) => {
                const s = out.get(cardKey(card));
                if (s) {
                    s.x = drag.x - drag.offsetX;
                    s.y = drag.y - drag.offsetY + i * L.stackGap;
                }
            });
        }
        return out;
    }
    /** 나눠 주기 전: 모두 스톡 자리에 뒤집혀 있다. */
    spotsAtStock(game) {
        const all = this.spots(game), L = this.layout;
        for (const s of all.values()) {
            s.x = L.stockX;
            s.y = L.topRowY;
            s.open = false;
            s.deck = DeckIndex.Stock;
        }
        return all;
    }
    /** before 에서 지금 판의 자리로 카드를 날린다. */
    fly(before, game, opts) {
        // 새 판의 자리를 볼 때는 날고 있던 것의 자리가 아니라 앉을 자리를 본다.
        const t = this.clock.now(performance.now()), keep = this.flights;
        this.flights = new Flights();
        const after = this.spots(game);
        this.flights = keep;
        this.flights.launch(before, after, t, opts);
        if (!this.fx)
            this._flushFlights();
    }
    /** 끌던 카드를 놓지 못했을 때 제자리로 돌려보낸다. */
    flyHome(drag, game) {
        this.fly(this.spots(game, drag), game, { style: 'glide' });
    }
    isFlying(card) { return this.flights.has(card); }
    /** 나는 카드가 모두 앉은 뒤에 부른다. 이미 앉아 있으면 바로. */
    whenLanded(cb) {
        if (this.flights.size === 0)
            cb();
        else
            this._idleCallbacks.push(cb);
    }
    _flushFlights() {
        const done = this.flights.landed(Infinity);
        for (const f of done)
            this.onLand(f);
        this._settled();
    }
    _settled() {
        if (this.flights.size > 0)
            return;
        for (const cb of this._idleCallbacks.splice(0))
            cb();
    }
    /** 새 판을 시작할 때: 남아 있는 연출을 모두 버린다(알림도 부르지 않는다). */
    resetEffects() {
        this.cutEnding();
        this._gone = 'none';
    }
    /** 도는 연출을 버린다. 연출이 맡은 카드는 다 날아간(탄) 것으로 친다. */
    cutEnding() {
        this.flights.clear();
        this.bounces.clear();
        this.marks = [];
        this.sparks = [];
        this._idleCallbacks = [];
        this._ending = null;
        this._effectDone = null;
    }
    /** 닿은 순간의 손맛: 눌림, 자국, 불티, 멈칫, 흔들림. */
    impact(f, stop = true) {
        if (!this.fx)
            return;
        const s = f.strength, L = this.layout, real = performance.now(), t = this.clock.now(real);
        const x = f.x1 + L.cardW / 2, y = f.y1 + L.cardH / 2;
        this.bounces.set(f.key, { t0: t, amp: squashAmp(s) });
        this.marks.push({ x, y, t0: t, s });
        for (let i = sparkCount(s); i > 0; i--) {
            const a = Math.random() * Math.PI * 2, v = 70 + Math.random() * (170 + 60 * s);
            this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, r: 1.5 + Math.random() * 2.5, t0: t, ms: 460, hue: SPARK_COLORS[i % 3] });
        }
        if (stop)
            this.clock.hitStop(freezeMs(s), real);
        // 흔들림은 합성기에 맡긴다: 캔버스를 다시 그리지 않는다.
        const a = shakeAmp(s), zoom = s === 2 ? ' scale(1.014)' : '';
        this.canvas.animate([`translate(0,0)${zoom}`, `translate(${a}px,${-a * 0.6}px)${zoom}`, `translate(${-a * 0.7}px,${a * 0.5}px)`, `translate(${a * 0.35}px,${a * 0.2}px)`, 'translate(0,0)']
            .map(transform => ({ transform })), { duration: shakeMs(s), easing: 'ease-out' });
    }
    // ─── 메인 렌더 ────────────────────────────────────────────────────────
    /** 한 장을 그린다. 다음 프레임이 더 필요하면 true. */
    render(game, drag, kbState) {
        const { ctx } = this, L = this.layout, real = performance.now();
        let t = this.clock.now(real);
        for (const f of this.flights.landed(t))
            this.onLand(f);
        this._settled();
        t = this.clock.now(real);
        // 끝난 눌림은 시간으로 지운다. 그릴 때 지우면 바로 다른 카드에 덮인 것이 남아 화면을 끝없이 다시 그린다.
        for (const [key, b] of this.bounces)
            if (t - b.t0 >= BOUNCE_MS)
                this.bounces.delete(key);
        ctx.clearRect(0, 0, L.W, L.H);
        this._drawBoard(game, drag, kbState, t);
        for (const f of this.flights.all())
            this._drawFlight(f, t);
        this._drawImpacts(t);
        if (drag.isDragging)
            this._drawDragCards(drag);
        if (kbState.ctrlHeld)
            this._drawKeyOverlay(game);
        // 끝의 연출은 실제로 흐른 시간만큼 진행한다: 화면 갱신이 느려도 슬로모션이 되지 않는다.
        // 탭이 가려졌다 돌아온 것처럼 간격이 아주 길면 한 번에 MAX_FRAME_DT 까지만.
        if (this._ending) {
            const dt = this._lastFrameTime > 0 ? Math.min((real - this._lastFrameTime) / 1000, MAX_FRAME_DT) : 1 / 60;
            this._lastFrameTime = real;
            this._stepEnding(dt);
        }
        return this.isAnimating || this.bounces.size > 0 || this.marks.length > 0 || this.sparks.length > 0;
    }
    _drawBoard(game, drag, kbState, t) {
        const L = this.layout, { cardW, cardH } = L;
        const held = new Set(drag.isDragging ? drag.cards : []);
        const resting = (c) => !held.has(c) && !this.flights.has(c);
        // ── 스톡: 남은 장수만큼 조금 두꺼워 보인다 ─────────────────────────
        this._drawSlot(L.stockX, L.topRowY, 'turn');
        if (!this._isGone(DeckIndex.Stock)) {
            const n = game.getDeck(DeckIndex.Stock).toArray().filter(resting).length;
            const depth = Math.min(3, Math.ceil(n / 8));
            for (let i = depth - 1; i >= 0; i--)
                this.art.draw(this.ctx, null, L.stockX - i * 1.5, L.topRowY - i * 1.5);
            if (n > 0)
                this._drawCount(L.stockX + cardW / 2, L.topRowY + cardH, n);
        }
        // ── 웨이스트: 맨 위 석 장 ──────────────────────────────────────────
        this._drawSlot(L.wasteX, L.topRowY, '');
        if (!this._isGone(DeckIndex.Waste)) {
            const waste = game.getDeck(DeckIndex.Waste).toArray();
            for (let i = Math.max(0, waste.length - 4); i < waste.length; i++) {
                if (resting(waste[i]))
                    this._drawCard(waste[i], L.wasteX + this._wasteOffset(i, waste.length), L.topRowY, true, t);
            }
        }
        // ── 파운데이션 ────────────────────────────────────────────────────
        for (let i = 0; i < 4; i++) {
            const fi = (DeckIndex.Found1 + i);
            this._drawSlot(L.foundX[i], L.topRowY, 'cdhs'[i]);
            if (this._isGone(fi))
                continue;
            const cards = game.getDeck(fi).toArray();
            for (let k = cards.length - 1; k >= 0; k--) {
                if (resting(cards[k])) {
                    this._drawCard(cards[k], L.foundX[i], L.topRowY, true, t);
                    break;
                }
            }
        }
        // ── 태블로 ────────────────────────────────────────────────────────
        for (let col = 0; col < 7; col++) {
            const ti = (DeckIndex.Tab1 + col);
            this._drawSlot(L.tabX[col], L.tableauY, '');
            if (this._isGone(ti))
                continue;
            const cards = game.getDeck(ti).toArray();
            const ys = columnYs(cards.map(c => c.isOpen), L);
            cards.forEach((card, i) => { if (resting(card))
                this._drawCard(card, L.tabX[col], ys[i], card.isOpen, t); });
        }
        // 고른 덱과, 지금 놓으면 받아 줄 덱
        if (kbState.selectedDeck !== null)
            this._drawSelectHighlight(this._deckBox(kbState.selectedDeck, game));
        if (drag.isDragging && drag.target !== null)
            this._drawSelectHighlight(this._deckBox(drag.target, game));
    }
    /** 덱에서 강조할 자리: 태블로는 줄 전체, 나머지는 맨 위 카드. */
    _deckBox(di, game) {
        const L = this.layout;
        if (isTableau(di)) {
            return { x: L.tabX[di - DeckIndex.Tab1], y: L.tableauY, w: L.cardW, h: this.getDeckBottomY(di, game) - L.tableauY };
        }
        return this.getCardRect(di, Math.max(0, game.getDeck(di).size() - 1), game);
    }
    _isGone(di) {
        return this._gone === 'all' || (this._gone === 'found' && isFoundation(di));
    }
    _drawDragCards(drag) {
        const { ctx, layout: L } = this;
        const x = drag.x - drag.offsetX, y = drag.y - drag.offsetY;
        // 들어 올린 느낌: 조금 크게, 밑에 넓은 그림자.
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.roundRect(x + L.cardW * 0.05, y + L.cardH * 0.07, L.cardW, L.cardH + (drag.cards.length - 1) * L.stackGap, L.cardW * 0.08);
        ctx.fill();
        ctx.translate(x + drag.offsetX, y + drag.offsetY);
        ctx.scale(1.04, 1.04);
        ctx.translate(-x - drag.offsetX, -y - drag.offsetY);
        drag.cards.forEach((card, i) => this.art.draw(ctx, card.imageName, x, y + i * L.stackGap));
        ctx.restore();
    }
    // ─── 카드 그리기 ──────────────────────────────────────────────────────
    /** 놓여 있는 카드. 방금 닿았으면 눌렸다가 돌아온다. */
    _drawCard(card, x, y, open, t = -1) {
        const name = open ? card.imageName : null;
        const b = t >= 0 ? this.bounces.get(cardKey(card)) : undefined; // 끝난 것은 render() 가 미리 지웠다
        if (!b) {
            this.art.draw(this.ctx, name, x, y);
            return;
        }
        this._drawScaled(name, x, y, 1 - squash((t - b.t0) / BOUNCE_MS, b.amp), 1);
    }
    _drawScaled(name, x, y, k, turn) {
        const { ctx } = this, { cardW, cardH } = this.layout;
        ctx.save();
        ctx.translate(x + cardW / 2, y + cardH / 2);
        ctx.scale(k * turn, k);
        this.art.draw(ctx, name, -cardW / 2, -cardH / 2);
        ctx.restore();
    }
    _drawFlight(f, t) {
        const { ctx } = this, { cardW, cardH } = this.layout, p = poseOf(f, t);
        if (p.lift > 0.02) {
            ctx.fillStyle = `rgba(0,0,0,${0.28 * p.lift})`;
            ctx.beginPath();
            ctx.roundRect(p.x + cardW * 0.1 * p.lift, p.y + cardH * 0.12 * p.lift, cardW * p.turn, cardH, cardW * 0.08);
            ctx.fill();
        }
        this._drawScaled(p.open ? f.card.imageName : null, p.x, p.y - cardH * 0.06 * p.lift, 1 + 0.12 * p.lift, p.turn);
    }
    /** 자국과 불티. 빛을 더해 그린다. */
    _drawImpacts(t) {
        if (!this.marks.length && !this.sparks.length)
            return;
        const { ctx } = this, { cardW, cardH } = this.layout;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        this.marks = this.marks.filter(m => t < m.t0 + markMs(m.s));
        for (const m of this.marks) {
            const p = (t - m.t0) / markMs(m.s), w = cardW * markScale(m.s) * (0.7 + 0.3 * p);
            ctx.globalAlpha = (m.s === 0 ? 0.22 : 0.45) * (1 - p);
            ctx.drawImage(this._glowSprite(), m.x - w / 2, m.y - w / 2, w, w);
        }
        this.sparks = this.sparks.filter(s => t < s.t0 + s.ms);
        for (const s of this.sparks) {
            const e = (t - s.t0) / 1000, p = (t - s.t0) / s.ms;
            ctx.globalAlpha = 1 - p;
            ctx.fillStyle = s.hue;
            ctx.beginPath();
            // 카드 한가운데가 아니라 가장자리에서 튀어나오게, 처음 거리를 카드 반쪽만큼 준다.
            const d = Math.hypot(s.vx, s.vy) || 1;
            ctx.arc(s.x + s.vx * e + s.vx / d * cardW * 0.45, s.y + s.vy * e + 210 * e * e + s.vy / d * cardH * 0.45, s.r * (1 - p * 0.5), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
    _glowSprite() {
        if (this.glow)
            return this.glow;
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
        r.addColorStop(0, 'rgba(255,240,190,1)');
        r.addColorStop(0.35, 'rgba(255,220,130,0.55)');
        r.addColorStop(1, 'rgba(255,200,90,0)');
        g.fillStyle = r;
        g.fillRect(0, 0, 128, 128);
        return this.glow = c;
    }
    /** 빈 자리. mark: 무늬 글자(c d h s), 'turn'(다시 뒤집기), ''(없음) */
    _drawSlot(x, y, mark) {
        const { ctx } = this, { cardW: w, cardH: h } = this.layout;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, w - 2, h - 2, w * 0.075);
        ctx.fillStyle = 'rgba(0,0,0,0.26)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.32)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.translate(x + w / 2, y + h / 2);
        ctx.fillStyle = ctx.strokeStyle = 'rgba(255,255,255,0.42)';
        if (mark === 'turn') {
            const r = w * 0.2;
            ctx.lineWidth = Math.max(2, w * 0.05);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(0, 0, r, -0.4, Math.PI * 1.45);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(r * 0.15, -r * 1.65);
            ctx.lineTo(r * 0.95, -r * 0.95);
            ctx.lineTo(-r * 0.05, -r * 0.35);
            ctx.fill();
        }
        else if (mark) {
            drawSuit(ctx, mark, w * 0.5);
        }
        ctx.restore();
    }
    /** 스톡에 남은 장수. 카드 아래쪽 끝에 걸친 작은 알약. */
    _drawCount(cx, bottom, n) {
        const { ctx } = this, px = Math.max(12, Math.min(18, this.layout.cardW * 0.17)), w = px * 2, h = px * 1.4;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, bottom - h * 0.9, w, h, h / 2);
        ctx.fillStyle = 'rgba(12,14,22,0.86)';
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${px}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(n), cx, bottom - h * 0.36);
        ctx.restore();
    }
    _drawSelectHighlight(b) {
        const { ctx } = this;
        ctx.save();
        ctx.strokeStyle = this.accent;
        ctx.beginPath();
        ctx.roundRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6, b.w * 0.09);
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    }
    // ─── Ctrl 키 오버레이 ──────────────────────────────────────────────────
    _drawKeyOverlay(game) {
        const { ctx } = this;
        const { cardW, cardH } = this.layout;
        const L = this.layout;
        // 전체 반투명 다크 오버레이
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
        ctx.restore();
        const badgeSize = Math.max(18, Math.floor(cardW * 0.32));
        const fontSize = Math.max(11, Math.floor(badgeSize * 0.6));
        const drawBadge = (key, x, y, w, h) => {
            const cx = x + w / 2;
            const cy = y + h / 2;
            const bw = badgeSize * 1.8;
            const bh = badgeSize * 1.4;
            const bx = cx - bw / 2;
            const by = cy - bh / 2;
            ctx.save();
            ctx.beginPath();
            this._roundRect(bx, by, bw, bh, 6);
            ctx.fillStyle = 'rgba(20,20,20,0.85)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,220,80,0.9)';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = '#ffd740';
            ctx.font = `bold ${fontSize}px monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(key, cx, cy);
            ctx.restore();
        };
        // 스톡
        drawBadge('S', L.stockX, L.topRowY, cardW, cardH);
        // 웨이스트
        drawBadge('D', L.wasteX, L.topRowY, cardW, cardH);
        // 파운데이션
        const fKeys = ['Q', 'W', 'E', 'R'];
        for (let i = 0; i < 4; i++) {
            drawBadge(fKeys[i], L.foundX[i], L.topRowY, cardW, cardH);
        }
        // 태블로
        for (let i = 0; i < 7; i++) {
            const h = Math.max(cardH, this.getDeckBottomY((DeckIndex.Tab1 + i), game) - L.tableauY);
            drawBadge(String(i + 1), L.tabX[i], L.tableauY, cardW, h);
        }
        this._drawKeyLegend();
    }
    _drawKeyLegend() {
        const { ctx } = this;
        const W = this.canvas.clientWidth;
        const H = this.canvas.clientHeight;
        const text = 'S=스톡  D=웨이스트  Q W E R=파운데이션  1~7=태블로  Enter=자동이동';
        const pad = 10;
        const fh = Math.max(11, Math.min(14, Math.floor(W / 55)));
        ctx.save();
        ctx.font = `${fh}px monospace`;
        const tw = ctx.measureText(text).width;
        const bx = (W - tw) / 2 - pad;
        const by = H - fh - pad * 2 - 8;
        const bw = tw + pad * 2;
        const bh = fh + pad * 2;
        ctx.fillStyle = 'rgba(10,10,10,0.82)';
        ctx.beginPath();
        this._roundRect(bx, by, bw, bh, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,80,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ffd740';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, W / 2, by + bh / 2);
        ctx.restore();
    }
    // ─── 끝의 연출 (endings.ts) ───────────────────────────────────────────
    /** 판에 보이는 카드를 아래에 깔린 것부터 모은다. 더미에 가린 카드는 뺀다: 그림자가 겹겹이 쌓여 검어진다. */
    _cardsOf(game) {
        const out = [];
        for (let d = 0; d < TOTAL_DECKS; d++) {
            const cards = game.getDeck(d).toArray(), n = cards.length;
            const from = isTableau(d) ? 0 : Math.max(0, n - (d === DeckIndex.Waste ? 4 : 1));
            for (let i = from; i < n; i++) {
                const { x, y } = this.getCardRect(d, i, game);
                out.push({ card: cards[i], x, y });
            }
        }
        return out;
    }
    _stage() {
        const { W, H, cardW, cardH } = this.layout;
        return { W, H, cardW, cardH, dpr: window.devicePixelRatio || 1 };
    }
    _startEnding(gone, make, onComplete) {
        if (!this.fx) {
            onComplete();
            return;
        }
        this._ending = make();
        this._gone = gone;
        this._endingTime = 0;
        this._endingBeat = 0;
        this._lastFrameTime = 0;
        this._effectDone = onComplete;
    }
    /** 이겼을 때. onComplete 는 결과를 보여도 되는 때에 한 번 불린다. */
    startWinEffect(game, onComplete) {
        this._startEnding('found', () => {
            const L = this.layout, cards = [];
            L.foundX.forEach((x, i) => {
                for (const card of game.getDeck((DeckIndex.Found1 + i)).toArray())
                    cards.push({ card, x, y: L.topRowY });
            });
            return new Fountain(cards, this._stage());
        }, onComplete);
    }
    /** 포기: 판 위의 모든 카드가 탄다. */
    startFailEffect(game, onComplete) {
        this._startEnding('all', () => new Burn(this._cardsOf(game), this._stage()), onComplete);
    }
    /** 불타는 연출에 쓸 그림을 미리 굽는다. */
    prepareBurn() { if (this.fx)
        Burn.prepare(); }
    /** 다시 하기: 모든 카드를 스톡으로 걷는다. */
    startSweepEffect(game, onComplete) {
        this._startEnding('all', () => new Sweep(this._cardsOf(game), this._stage(), { x: this.layout.stockX, y: this.layout.topRowY }), onComplete);
    }
    /** 연출을 dt 초만큼 진행하고 그린다. */
    _stepEnding(dt) {
        const e = this._ending;
        const t = this._endingTime += dt;
        while (this._endingBeat < e.beats.length && e.beats[this._endingBeat].at <= t) {
            const { beat, n } = e.beats[this._endingBeat++];
            this.onBeat(beat, n);
        }
        if (t < e.end)
            e.draw(this.ctx, this.art, t);
        if (t >= e.ready && this._effectDone) {
            const done = this._effectDone;
            this._effectDone = null;
            done();
        }
        // done() 이 새 판을 시작했으면 이 연출은 이미 버려졌다.
        if (t >= e.end && this._ending === e)
            this._ending = null;
    }
    get ending() { return this._ending; }
    get isAnimating() { return this._ending !== null || this.flights.size > 0; }
    // ─── 유틸 ─────────────────────────────────────────────────────────────
    _roundRect(x, y, w, h, r) {
        this.ctx.roundRect(x, y, w, h, r);
    }
}
//# sourceMappingURL=renderer.js.map