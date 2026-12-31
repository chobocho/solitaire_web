import { DeckIndex, TOTAL_DECKS } from './deck.js';
import { CardArt } from './cardart.js';
import { calcLayout, columnYs } from './layout.js';
import { Flights, cardKey, poseOf } from './flights.js';
import { BOUNCE_MS, FxClock, freezeMs, markMs, markScale, shakeAmp, shakeMs, sparkCount, squash, squashAmp, } from './feel.js';
const SPARK_COLORS = ['#ffffff', '#ffe9a8', '#ffd76a'];
const isTableau = (d) => d >= DeckIndex.Tab1 && d <= DeckIndex.Tab7;
const isFoundation = (d) => d >= DeckIndex.Found1 && d <= DeckIndex.Found4;
// ─── Renderer ─────────────────────────────────────────────────────────────
export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.art = new CardArt();
        this._winAnimCards = [];
        this._failAnimCards = [];
        this._animActive = false;
        /** 현재 이펙트로 날아가는 중인 덱들 — 보드에는 그리지 않아 이중 표시 방지 */
        this._animDecks = new Set();
        /** 프레임레이트 독립 애니메이션용 이전 프레임 타임스탬프(ms) */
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
        this._restartOnComplete = null;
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
        this.flights.clear();
        this.bounces.clear();
        this.marks = [];
        this.sparks = [];
        this._idleCallbacks = [];
        this._winAnimCards = [];
        this._failAnimCards = [];
        this._restartOnComplete = null;
        this._effectDone = null;
        this._endAnim();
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
        // 애니메이션 (프레임레이트 독립: 실제 경과 시간 dt 사용)
        if (this._animActive) {
            let dt = this._lastFrameTime ? (real - this._lastFrameTime) / 1000 : 1 / 60;
            this._lastFrameTime = real;
            // 탭 비활성화 등으로 프레임이 크게 벌어지면 클램프 (물리 폭주 방지)
            if (dt > 0.05)
                dt = 0.05;
            if (this._winAnimCards.length > 0)
                this._stepWinAnim(dt);
            if (this._failAnimCards.length > 0)
                this._stepFailAnim(dt);
        }
        else {
            this._lastFrameTime = 0;
        }
        return this._animActive || this.flights.size > 0 || this.bounces.size > 0 || this.marks.length > 0 || this.sparks.length > 0;
    }
    _drawBoard(game, drag, kbState, t) {
        const L = this.layout, { cardW, cardH } = L;
        const held = new Set(drag.isDragging ? drag.cards : []);
        const resting = (c) => !held.has(c) && !this.flights.has(c);
        // ── 스톡: 남은 장수만큼 조금 두꺼워 보인다 ─────────────────────────
        this._drawSlot(L.stockX, L.topRowY, 'turn');
        if (!this._isDeckAnimating(DeckIndex.Stock)) {
            const n = game.getDeck(DeckIndex.Stock).toArray().filter(resting).length;
            const depth = Math.min(3, Math.ceil(n / 8));
            for (let i = depth - 1; i >= 0; i--)
                this.art.draw(this.ctx, null, L.stockX - i * 1.5, L.topRowY - i * 1.5);
            if (n > 0)
                this._drawCount(L.stockX + cardW / 2, L.topRowY + cardH, n);
        }
        // ── 웨이스트: 맨 위 석 장 ──────────────────────────────────────────
        this._drawSlot(L.wasteX, L.topRowY, '');
        if (!this._isDeckAnimating(DeckIndex.Waste)) {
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
            if (this._isDeckAnimating(fi))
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
            if (this._isDeckAnimating(ti))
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
    _isDeckAnimating(di) {
        return this._animActive && this._animDecks.has(di);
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
    // ─── 승리 이펙트 ──────────────────────────────────────────────────────
    /** onComplete 는 마지막 카드가 사라진 뒤에 한 번 불린다. */
    startWinEffect(game, onComplete) {
        if (!this.fx) {
            onComplete();
            return;
        }
        this._effectDone = onComplete;
        this._winAnimCards = [];
        const { cardW, cardH } = this.layout;
        for (let di = DeckIndex.Found1; di <= DeckIndex.Found4; di++) {
            this._animDecks.add(di);
            const deck = game.getDeck(di);
            for (let ci = 0; ci < deck.size(); ci++) {
                const rect = this.getCardRect(di, ci, game);
                const delay = Math.random() * 0.8;
                this._winAnimCards.push({
                    card: deck.get(ci),
                    x: rect.x, y: rect.y,
                    vx: (Math.random() - 0.5) * 10,
                    vy: -(Math.random() * 12 + 4),
                    angle: 0,
                    vAngle: (Math.random() - 0.5) * 0.25,
                    alpha: 1,
                    delay, elapsed: 0,
                    w: cardW, h: cardH,
                });
            }
        }
        this._animActive = true;
    }
    _stepWinAnim(dt) {
        const { ctx } = this;
        const H = this.canvas.clientHeight;
        const G = 0.4;
        const k = dt * 60; // 60fps 기준 물리 스텝 스케일
        for (const c of this._winAnimCards) {
            c.elapsed += dt;
            if (c.elapsed < c.delay) {
                this._drawCard(c.card, c.x, c.y, true);
                continue;
            }
            c.vy += G * k;
            c.x += c.vx * k;
            c.y += c.vy * k;
            c.angle += c.vAngle * k;
            if (c.y > H + 50) {
                c.alpha = 0;
                continue;
            }
            if (c.y > H * 0.7)
                c.alpha = Math.max(0, 1 - (c.y - H * 0.7) / (H * 0.3));
            ctx.save();
            ctx.globalAlpha = c.alpha;
            ctx.translate(c.x + c.w / 2, c.y + c.h / 2);
            ctx.rotate(c.angle);
            this._drawCard(c.card, -c.w / 2, -c.h / 2, true);
            ctx.restore();
        }
        if (this._winAnimCards.every(c => c.alpha <= 0)) {
            this._winAnimCards = [];
            if (this._failAnimCards.length === 0)
                this._endAnim();
        }
    }
    // ─── 패배 이펙트 (바람에 흩날리며 불타기) ────────────────────────────────
    startFailEffect(game, onComplete) {
        if (!this.fx) {
            onComplete();
            return;
        }
        this._effectDone = onComplete;
        this._failAnimCards = [];
        const { cardW, cardH } = this.layout;
        for (let di = DeckIndex.Tab1; di <= DeckIndex.Tab7; di++) {
            this._animDecks.add(di);
            const deck = game.getDeck(di);
            for (let ci = 0; ci < deck.size(); ci++) {
                const rect = this.getCardRect(di, ci, game);
                this._failAnimCards.push({
                    card: deck.get(ci),
                    x: rect.x, y: rect.y,
                    vx: (Math.random() - 0.3) * 6 + 2,
                    vy: (Math.random() - 0.5) * 4,
                    angle: 0,
                    vAngle: (Math.random() - 0.5) * 0.15,
                    alpha: 1,
                    delay: Math.random() * 1.5,
                    elapsed: 0,
                    w: cardW, h: cardH,
                    scaleY: 1,
                    firePhase: Math.random() * Math.PI * 2,
                });
            }
        }
        this._animActive = true;
    }
    _stepFailAnim(dt) {
        const { ctx } = this;
        const W = this.canvas.clientWidth;
        const H = this.canvas.clientHeight;
        const k = dt * 60; // 60fps 기준 물리 스텝 스케일
        for (const c of this._failAnimCards) {
            c.elapsed += dt;
            if (c.elapsed < c.delay) {
                this._drawCard(c.card, c.x, c.y, c.card.isOpen);
                continue;
            }
            c.vx *= Math.pow(0.99, k);
            c.vy += 0.15 * k;
            c.x += c.vx * k;
            c.y += c.vy * k;
            c.angle += c.vAngle * k;
            c.firePhase += 0.1 * k;
            if (c.x > W + 100 || c.x < -100 || c.y > H + 100) {
                c.alpha = 0;
                continue;
            }
            c.alpha = Math.max(0, c.alpha - 0.008 * k);
            ctx.save();
            ctx.globalAlpha = c.alpha;
            ctx.translate(c.x + c.w / 2, c.y + c.h / 2);
            ctx.rotate(c.angle);
            const wobble = Math.sin(c.firePhase) * 2;
            this._drawCard(c.card, -c.w / 2 + wobble, -c.h / 2, c.card.isOpen);
            if (c.alpha > 0.3) {
                this._drawFire(0, -c.h / 2, c.w, c.firePhase);
            }
            ctx.restore();
        }
        if (this._failAnimCards.every(c => c.alpha <= 0)) {
            this._failAnimCards = [];
            if (this._winAnimCards.length === 0)
                this._endAnim();
            if (this._restartOnComplete) {
                const cb = this._restartOnComplete;
                this._restartOnComplete = null;
                cb();
            }
        }
    }
    /** 이펙트 종료: 상태·애니메이션 덱 목록 초기화 */
    _endAnim() {
        this._animActive = false;
        this._animDecks.clear();
        this._lastFrameTime = 0;
        const done = this._effectDone;
        this._effectDone = null;
        done?.();
    }
    _drawFire(cx, cy, w, _phase) {
        const { ctx } = this;
        const fireColors = ['#ff6f00', '#ff8f00', '#ffca28', '#fff176'];
        const count = 5;
        for (let i = 0; i < count; i++) {
            const px = cx + (Math.random() - 0.5) * w;
            const py = cy - Math.random() * 15;
            const r = Math.random() * 4 + 2;
            const col = fireColors[Math.floor(Math.random() * fireColors.length)];
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();
        }
    }
    // ─── 다시 하기 이펙트 (전체 카드 불타며 날아가기) ───────────────────────
    /**
     * 모든 덱의 카드를 강한 불꽃+바람으로 날려 보낸 뒤 onComplete 호출
     */
    startRestartEffect(game, onComplete) {
        if (!this.fx) {
            onComplete();
            return;
        }
        this._failAnimCards = [];
        const { cardW, cardH } = this.layout;
        // 모든 덱 수집 순서: Stock → Waste → Foundation → Tableau
        const deckOrder = [
            DeckIndex.Stock, DeckIndex.Waste,
            DeckIndex.Found1, DeckIndex.Found2, DeckIndex.Found3, DeckIndex.Found4,
            DeckIndex.Tab1, DeckIndex.Tab2, DeckIndex.Tab3, DeckIndex.Tab4,
            DeckIndex.Tab5, DeckIndex.Tab6, DeckIndex.Tab7,
        ];
        for (const di of deckOrder) {
            this._animDecks.add(di);
            const deck = game.getDeck(di);
            for (let ci = 0; ci < deck.size(); ci++) {
                const rect = this.getCardRect(di, ci, game);
                // 화면 중앙에서의 방향 벡터로 바깥쪽으로 날려 보냄
                const cx = this.canvas.clientWidth / 2;
                const cy = this.canvas.clientHeight / 2;
                const dx = rect.x + cardW / 2 - cx;
                const dy = rect.y + cardH / 2 - cy;
                const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                const speed = 5 + Math.random() * 8;
                this._failAnimCards.push({
                    card: deck.get(ci),
                    x: rect.x, y: rect.y,
                    vx: (dx / dist) * speed + (Math.random() - 0.5) * 3,
                    vy: (dy / dist) * speed - Math.random() * 4,
                    angle: 0,
                    vAngle: (Math.random() - 0.5) * 0.25,
                    alpha: 1,
                    delay: Math.random() * 0.8,
                    elapsed: 0,
                    w: cardW, h: cardH,
                    scaleY: 1,
                    firePhase: Math.random() * Math.PI * 2,
                });
            }
        }
        this._restartOnComplete = onComplete;
        this._animActive = true;
    }
    get isAnimating() { return this._animActive || this.flights.size > 0; }
    // ─── 유틸 ─────────────────────────────────────────────────────────────
    _roundRect(x, y, w, h, r) {
        this.ctx.roundRect(x, y, w, h, r);
    }
}
/** 무늬 하나를 (0, 0) 에 채운다. 글꼴의 ♠♥♦♣ 는 기기마다 크기와 색이 달라 도형으로 그린다. */
export function drawSuit(ctx, suit, size) {
    ctx.save();
    ctx.scale(size / 100, size / 100);
    ctx.fill(new Path2D(SUIT_PATHS[suit]));
    ctx.restore();
}
/** 가운데가 (0, 0) 이고 한 변이 100 인 무늬의 길. index.html 의 아이콘과 같은 꼴이다. */
export const SUIT_PATHS = {
    h: 'M0 46C-22 24-48 6-48-18C-48-36-36-46-23-46C-12-46-4-40 0-30C4-40 12-46 23-46C36-46 48-36 48-18C48 6 22 24 0 46Z',
    d: 'M0-50C10-30 22-14 38 0C22 14 10 30 0 50C-10 30-22 14-38 0C-22-14-10-30 0-50Z',
    s: 'M0-50C18-26 46-10 46 14C46 28 36 36 25 36C16 36 9 32 5 26C6 36 9 44 16 50H-16C-9 44-6 36-5 26C-9 32-16 36-25 36C-36 36-46 28-46 14C-46-10-18-26 0-50Z',
    c: 'M0-50A22 22 0 0 1 17-14A22 22 0 1 1 5 20C6 34 9 44 16 50H-16C-9 44-6 34-5 20A22 22 0 1 1-17-14A22 22 0 0 1 0-50Z',
};
//# sourceMappingURL=renderer.js.map