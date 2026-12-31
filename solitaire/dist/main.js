import { SolitaireGame } from './solitaire.js';
import { Renderer } from './renderer.js';
import { InputHandler } from './input.js';
import { SoundManager } from './sound.js';
import { guardBack, leavePage } from './leave.js';
import { GameStorage, formatSavedAt } from './storage.js';
import { DeckIndex } from './deck.js';
import { CardNumber } from './card.js';
import { randomLfsrState } from './lfsr.js';
import { assetUrl, loadImage } from './assets.js';
import { buzzMs } from './feel.js';
import { loadSettings, saveSettings } from './settings.js';
import { backOf, backgroundOf, bgImage, frontOf } from './theme.js';
import { Ui, backPic, cardPic } from './ui.js';
import { DIFFICULTIES, DIFFICULTY_LABEL, pickSeedByLfsr, difficultyOfSeed, } from './difficulty.js';
const DIFFICULTY_KEY = 'solitaire.difficulty';
/** 자동완성에서 한 장이 뜨고 다음 장이 뜰 때까지 */
const AUTO_STEP_MS = 120;
/** 이겼을 때의 도장이 보이는 시간. 카드는 그 절반쯤에 쏟아진다. */
const WIN_STAMP_MS = 2000;
const $ = (id) => {
    const el = document.getElementById(id);
    if (!el)
        throw new Error(`Required DOM element not found: #${id} — try hard-reload (Ctrl+Shift+R)`);
    return el;
};
// ─── GameController ────────────────────────────────────────────────────────
class GameController {
    constructor() {
        this.game = new SolitaireGame();
        this.sound = new SoundManager();
        this.storage = new GameStorage();
        this.settings = loadSettings();
        this.ui = new Ui(() => { this.sound.init(); this.sound.play('click'); });
        this.canvas = $('game-canvas');
        this.renderer = new Renderer(this.canvas);
        this.level = 'easy';
        /** 난이도별 LFSR 상태 (IndexedDB에서 로드) */
        this.lfsrState = {};
        this.startTime = 0;
        this.elapsed = 0;
        this.timerInterval = 0;
        this._saveTimer = 0;
        this._frame = 0;
        /** 자동완성이 도는 중이면 다음 걸음의 타이머 */
        this._autoTimer = 0;
        this._autoCount = 0;
        /** 승리·포기·다시 하기의 연출이 도는 동안은 어떤 조작도 받지 않는다 */
        this._ending = false;
        /** 나갈지 묻는 창이 떠 있는가. 그동안 끝난 연출이 할 일은 _afterExit 에 미뤄 둔다. */
        this._exitOpen = false;
        this._afterExit = null;
        /** 결과 창이 떠 있으면 그것을 다시 띄우는 법 */
        this._showingResult = null;
        /** 연출이 끝난 뒤의 일을 새 판이 시작되면 버리기 위한 번호 */
        this._round = 0;
        this.elMoves = $('moves-value');
        this.elGameInfo = $('game-info');
        this.elTimer = $('timer-value');
        this.elUndo = $('btn-undo');
        this.elAuto = $('btn-auto-complete');
        this.elRestart = $('btn-restart');
        this.elPause = $('btn-pause');
        this.start$ = $('start-overlay');
        this.renderer.onLand = f => this._onLand(f);
        this.input = new InputHandler(this.canvas, this.game, this.renderer, {
            onNewGame: () => this._requestNewGame(),
            onUndo: () => this._undo(),
            onPause: () => this._pause(),
            onHelp: () => this._toggleHelp(),
            onFlipStock: () => this._flipStock(),
            onMoveCard: (from, to, count) => this._handleMove(from, to, count),
            onAutoMove: (from) => this._handleAutoMove(from),
            onDropBack: (drag) => this._dropBack(drag),
            onInvalid: () => this.sound.play('error', 1, 0.6),
            onChange: () => this._draw(),
            isBlocked: () => this.ui.isOpen || this._onStart() || this._ending,
            onEscapeModal: () => this.ui.escape(),
        });
    }
    // ── 초기화 ─────────────────────────────────────────────────────────────
    async start() {
        try {
            this.level = localStorage.getItem(DIFFICULTY_KEY) ?? 'easy';
        }
        catch { /* 무시 */ }
        if (this.level !== 'random' && !DIFFICULTIES.includes(this.level))
            this.level = 'easy';
        this._bindButtons();
        this._bindPage();
        this._applySettings();
        await Promise.all([this.renderer.art.use(this.settings.front, this.settings.back), this.storage.init()]);
        this.renderer.resize();
        for (const d of DIFFICULTIES) {
            const v = await this.storage.loadLevelState(d);
            if (v !== null)
                this.lfsrState[d] = v;
        }
        await this._checkSavedGame();
        this._updateUI();
        // 이펙트와 얼굴 그림은 처음 쓸 때 늦게 뜨지 않게 미리 읽어 둔다.
        for (const f of ['bohee_think', 'bohee_happy', 'bohee_tip', 'jihee_ask'])
            void loadImage(`asset/img/talk_${f}.webp`);
        void loadImage('asset/img/art_fx_star.webp');
        void loadImage('asset/img/art_fx_suits.webp');
    }
    _onStart() { return !this.start$.classList.contains('hidden'); }
    _bindButtons() {
        const on = (id, run) => {
            $(id).addEventListener('click', e => {
                this.sound.init();
                this.sound.play('click');
                e.currentTarget.blur(); // Space 와 Enter 가 단추를 다시 누르지 않게
                run();
            });
        };
        on('btn-new', () => this._requestNewGame());
        on('btn-restart', () => this._requestRestart());
        on('btn-undo', () => this._undo());
        on('btn-auto-complete', () => this._autoComplete());
        on('btn-pause', () => this._pause());
        on('btn-settings', () => this._openSettings());
        on('btn-exit', () => this._askExit());
        on('start-exit', () => this._askExit());
        on('overlay-start-btn', () => this._newGame());
        on('overlay-continue-btn', () => void this._continueGame());
        on('start-help', () => this._toggleHelp());
        on('start-settings', () => this._openSettings());
        this.ui.levels(document.querySelector('#start-overlay [data-levels]'), () => this.level, v => this._setLevel(v));
    }
    _bindPage() {
        guardBack(() => this._goBack());
        new ResizeObserver(() => { this.renderer.resize(); this._drawNow(); }).observe(this.canvas);
        const saveNow = () => {
            if (this.game.state === 'play' || this.game.state === 'pause')
                void this.storage.save(this.game.serialize(this.elapsed));
        };
        window.addEventListener('pagehide', saveNow);
        window.addEventListener('beforeunload', saveNow);
        document.addEventListener('visibilitychange', () => {
            const hidden = document.visibilityState === 'hidden';
            if (hidden)
                saveNow();
            this.sound.setVisible(!hidden);
            if (!hidden)
                this._draw();
        });
        this.canvas.addEventListener('pointerdown', () => this.sound.init());
    }
    // ── 설정 ────────────────────────────────────────────────────────────────
    /** 설정 값을 화면과 소리에 입힌다. */
    _applySettings() {
        const s = this.settings, bg = backgroundOf(s.bg), img = $('bg');
        const root = document.documentElement.style;
        root.setProperty('--base', bg.base);
        root.setProperty('--accent', bg.accent);
        document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg.base);
        img.classList.toggle('turn', bg.turn);
        const url = assetUrl(bgImage(bg.id));
        if (img.getAttribute('src') !== url)
            img.src = url;
        this.renderer.fx = s.fx;
        this.renderer.accent = bg.accent;
        this.sound.sfx = s.sfx;
        this.sound.setMusic(s.music);
        // 시작 화면의 부채꼴도 고른 카드로
        const front = frontOf(s.front);
        const fan = [backPic(backOf(s.back)), ...['ck', 'dq', 'sj', 'ha'].map(n => cardPic(front, n))];
        fan.forEach((el, i) => { el.style.transform = `rotate(${(i - 2) * 13}deg)`; });
        $('start-fan').replaceChildren(...fan);
    }
    _changeSettings(patch) {
        Object.assign(this.settings, patch);
        saveSettings(this.settings);
        this._applySettings();
        if (patch.front || patch.back)
            void this.renderer.art.use(this.settings.front, this.settings.back).then(() => this._draw());
    }
    _openSettings() {
        if (this._ending)
            return;
        this._hold();
        this.ui.settings(this.settings, this.game.state === 'pause', {
            change: p => this._changeSettings(p),
            close: () => this._resume(),
            help: () => this._openHelp(),
            giveUp: () => this._requestGiveUp(),
        });
    }
    _setLevel(v) {
        this.level = v;
        try {
            localStorage.setItem(DIFFICULTY_KEY, v);
        }
        catch { /* 무시 */ }
    }
    // ── 저장 / 불러오기 ────────────────────────────────────────────────────
    async _checkSavedGame() {
        const snap = await this.storage.load();
        $('overlay-continue-btn').classList.toggle('hidden', !snap);
        if (snap)
            $('saved-info').textContent = `${formatSavedAt(snap.savedAt)} · 이동 ${snap.moveCount}회 · ${this._formatTime(snap.elapsed)}`;
    }
    async _continueGame() {
        const snap = await this.storage.load();
        if (!snap) {
            this._newGame();
            return;
        }
        this._begin();
        const restoredElapsed = this.game.restore(snap);
        if (restoredElapsed === null) {
            await this.storage.clear();
            this._newGame();
            return;
        }
        this.elapsed = restoredElapsed;
        if (this.game.state === 'pause')
            this.game.resume();
        this._startTimer();
        this._updateUI();
    }
    _scheduleSave() {
        clearTimeout(this._saveTimer);
        this._saveTimer = window.setTimeout(() => {
            if (this.game.state === 'play' || this.game.state === 'pause')
                void this.storage.save(this.game.serialize(this.elapsed));
        }, 800);
    }
    /** 끝난 판은 이어하기에서 지운다. 기다리던 자동저장이 되살리지 않게 함께 멈춘다. */
    _forgetSave() {
        clearTimeout(this._saveTimer);
        void this.storage.clear();
    }
    // ── 게임 흐름 ───────────────────────────────────────────────────────────
    /** 판을 새로 여는 모든 길이 지나는 곳: 남은 연출, 창, 타이머를 치운다. */
    _begin() {
        this._round++;
        this._exitOpen = false;
        this._afterExit = this._showingResult = null;
        this._ending = false;
        this._stopAuto();
        this._stopTimer();
        this.sound.init();
        this.renderer.resetEffects();
        this.input.reset();
        this.ui.close();
        this.ui.clearStamp();
        this.start$.classList.add('hidden');
    }
    _newGame() {
        this._begin();
        this._forgetSave();
        this.game.deal(this._chooseSeed());
        this._dealt();
    }
    /** deal() 시 저장한 초기 배치로 되돌려 재시작 (새 셔플 없음) */
    _restartSameDeal() {
        this._begin();
        if (!this.game.restart()) {
            this._newGame();
            return;
        }
        this._dealt();
    }
    /** 카드를 한 장씩 나눠 준다. */
    _dealt() {
        this.elapsed = 0;
        this._startTimer();
        this.sound.play('shuffle', 1, 0.7);
        // 아래 일곱 줄로 가는 28장만 날린다. 스톡의 24장은 제자리다.
        this.renderer.fly(this.renderer.spotsAtStock(this.game), this.game, { style: 'deal', gap: 30, delay: 120 });
        this._updateUI();
        this._scheduleSave();
    }
    /** 창을 띄우는 동안 판을 멈춘다. */
    _hold() {
        this._stopAuto();
        if (this.game.state !== 'play')
            return;
        this.game.pause();
        this._stopTimer();
    }
    /** 창을 닫고 판을 잇는다. */
    _resume() {
        this.ui.close();
        if (this.game.state !== 'pause')
            return;
        this.game.resume();
        this._startTimer();
        this._updateUI();
    }
    _playing() { return this.game.state === 'play' || this.game.state === 'pause'; }
    /** 새 게임: 난이도를 고르는 물음을 띄운다. 하던 판이 있으면 그것이 사라진다고 말한다. */
    _requestNewGame() {
        if (this._ending)
            return;
        const playing = this._playing();
        this._hold();
        const box = document.createElement('div');
        box.className = 'levels';
        this.ui.levels(box, () => this.level, v => this._setLevel(v));
        this.ui.ask('bohee_think', playing ? '하던 판은 사라져요. 새 게임을 시작할까요?' : '어떤 난이도로 할까요?', [
            { label: playing ? '계속하기' : '닫기', kind: playing ? 'go' : 'plain', run: () => this._resume() },
            { label: '새 게임', kind: playing ? 'stop' : 'go', run: () => this._newGame() },
        ], () => this._resume(), box);
    }
    _requestRestart() {
        if (this._ending || !this._playing())
            return;
        this._hold();
        this.ui.ask('bohee_think', '같은 카드 배열로 처음부터 다시 할까요?', [
            { label: '계속하기', kind: 'go', run: () => this._resume() },
            { label: '다시 하기', kind: 'stop', run: () => this._doRestart() },
        ], () => this._resume());
    }
    _requestGiveUp() {
        this.ui.ask('jihee_ask', '이 판을 포기할까요? 하던 판은 저장되지 않아요.', [
            { label: '계속하기', kind: 'go', run: () => this._resume() },
            { label: '포기', kind: 'stop', run: () => this._onFail() },
        ], () => this._resume());
    }
    /** 다시 하기 실행: 전체 카드 불타는 이펙트 후 같은 배열로 재시작 */
    _doRestart() {
        this.ui.close();
        this._ending = true;
        this._forgetSave();
        this.sound.play('back');
        this.renderer.startRestartEffect(this.game, () => this._unlessExiting(() => this._restartSameDeal()));
        this._draw();
    }
    /**
     * 선택된 난이도에 맞는 시드를 고른다. 랜덤이면 undefined(완전 무작위 셔플).
     * 난이도별 LFSR 상태를 한 칸 전진시켜 고르므로, 한 바퀴(목록 길이) 동안 같은 판이 나오지 않는다.
     * 상태는 메모리에 두고 IndexedDB에 비동기로 저장한다. 저장값이 없으면 랜덤 위치에서 시작.
     */
    _chooseSeed() {
        if (!DIFFICULTIES.includes(this.level))
            return undefined;
        const level = this.level;
        const r = pickSeedByLfsr(level, this.lfsrState[level] ?? randomLfsrState());
        this.lfsrState[level] = r.state;
        void this.storage.saveLevelState(level, r.state);
        return r.seed;
    }
    /** 헤더 표시: "#시드 난이도" (시드 정보가 없는 옛 저장본은 "-") */
    _gameInfoText() {
        const seed = this.game.seed;
        if (!seed)
            return '-';
        const d = difficultyOfSeed(seed);
        return `#${seed} ${d ? DIFFICULTY_LABEL[d] : '랜덤'}`;
    }
    _pause() {
        if (this._ending || this.game.state !== 'play')
            return;
        this._hold();
        void this.storage.save(this.game.serialize(this.elapsed));
        this.ui.ask('bohee_happy', '잠깐 쉬어 가요. 하던 판은 저장해 두었어요.', [
            { label: '계속하기', kind: 'go', run: () => this._resume() },
        ], () => this._resume());
    }
    _toggleHelp() {
        if (this._ending)
            return;
        if (this.ui.isOpen)
            this._resume();
        else
            this._openHelp();
    }
    _openHelp() {
        this._hold();
        this.ui.help(frontOf(this.settings.front), () => this._resume());
    }
    // ── 뒤로가기와 나가기 ──────────────────────────────────────────────────
    /** 브라우저의 뒤로가기: 열린 창부터 한 단계씩 닫고, 닫을 것이 없으면 나갈지 묻는다. */
    _goBack() {
        if (!this.ui.isOpen)
            this._askExit();
        else if (this.ui.canGoBack)
            this.ui.escape(); // 묻는 창에서는 "계속하기"와 같다
        else
            this._askExit(this._showingResult ?? undefined); // 결과 창: 계속하면 결과로 돌아온다
    }
    /** @param back "계속하기"를 골랐을 때 돌아갈 곳. 없으면 하던 판이나 시작 화면이다. */
    _askExit(back) {
        const playing = this._playing() && !this._ending;
        if (playing) {
            this._hold();
            void this.storage.save(this.game.serialize(this.elapsed));
        }
        this._exitOpen = true;
        const stay = () => {
            this._exitOpen = false;
            const waiting = this._afterExit;
            this._afterExit = null;
            if (this._ending || waiting) {
                this.ui.close();
                waiting?.();
            }
            else if (back)
                back();
            else
                this._resume();
        };
        this.ui.ask('bohee_think', playing ? '게임을 닫을까요? 하던 판은 저장해 두었어요.' : '게임을 닫을까요?', [
            { label: '계속하기', kind: 'go', run: stay },
            { label: '닫기', kind: 'stop', run: () => leavePage(() => { stay(); this.ui.toast('뒤로가기를 한 번 더 누르면 닫힙니다.', 'bohee_tip', 3000); }) },
        ], stay);
    }
    /** 연출이 끝난 뒤의 일. 나갈지 묻는 중이면 답을 들은 다음에 한다: 묻는 창이 저절로 바뀌지 않는다. */
    _unlessExiting(run) {
        if (this._exitOpen)
            this._afterExit = run;
        else
            run();
    }
    // ── 한 수 ───────────────────────────────────────────────────────────────
    /** 수를 두고, 두기 전의 자리(before)에서 새 자리로 카드를 날린다. */
    _after(before, opts) {
        this.renderer.fly(before, this.game, opts);
        this._updateUI();
        this._scheduleSave();
        if (this.game.state === 'win')
            this._onWin();
    }
    /** 파운데이션에 놓이면 1, K 로 한 무늬가 끝나면 2. */
    _strengthOf(to) {
        if (to < DeckIndex.Found1 || to > DeckIndex.Found4)
            return 0;
        return this.game.getDeck(to).top()?.number === CardNumber.King ? 2 : 1;
    }
    _handleMove(from, to, count) {
        this._stopAuto();
        const before = this.renderer.spots(this.game, this.input.getDragState());
        const ok = from === DeckIndex.Waste ? this.game.moveFromWaste(to) : this.game.moveCard(from, to, count);
        if (!ok) {
            this.sound.play('error', 1, 0.6);
            return false;
        }
        this._after(before, { style: 'slam', strength: this._strengthOf(to), gap: 34 });
        return true;
    }
    _handleAutoMove(from) {
        if (this.game.state !== 'play')
            return;
        this._stopAuto();
        const before = this.renderer.spots(this.game);
        const top = this.game.getDeck(from).top();
        if (!this.game.autoMoveToFoundation(from) || !top)
            return;
        this._after(before, { style: 'slam', strength: top.number === CardNumber.King ? 2 : 1 });
    }
    /** 받아 줄 곳이 없으면 제자리로 미끄러져 돌아간다. */
    _dropBack(drag) {
        this.renderer.flyHome(drag, this.game);
        const L = this.renderer.getLayout();
        const r = this.renderer.getCardRect(drag.fromDeck, Math.max(0, this.game.getDeck(drag.fromDeck).size() - drag.cards.length), this.game);
        const far = Math.hypot(drag.x - drag.offsetX - r.x, drag.y - drag.offsetY - r.y) > L.cardW * 0.5;
        if (far)
            this.sound.play('back');
    }
    _undo() {
        if (this.game.state !== 'play' || this._ending || !this.game.canUndo)
            return;
        this._stopAuto();
        const before = this.renderer.spots(this.game);
        this.game.undo();
        this.sound.play('back');
        this._after(before, { style: 'glide' });
    }
    _flipStock() {
        if (this.game.state !== 'play')
            return;
        this._stopAuto();
        const before = this.renderer.spots(this.game);
        const refill = this.game.getDeck(DeckIndex.Stock).isEmpty();
        if (!this.game.flipStock())
            return;
        this.sound.play(refill ? 'shuffle' : 'flip');
        this._after(before, { style: refill ? 'glide' : 'flip' });
    }
    // ── 자동완성: 한 장씩 탁, 탁 ────────────────────────────────────────────
    _autoComplete() {
        if (this.game.state !== 'play' || this._ending || this._autoTimer)
            return;
        if (!this.game.canAutoMove()) {
            this.ui.toast('지금 올릴 수 있는 카드가 없어요.');
            return;
        }
        this._autoCount = 0;
        this._autoStep();
    }
    _autoStep() {
        this._autoTimer = 0;
        const before = this.renderer.spots(this.game);
        // 어느 파운데이션이 늘었는지로 세기를 정한다.
        const sizes = [0, 1, 2, 3].map(i => this.game.getDeck((DeckIndex.Found1 + i)).size());
        if (this.game.autoMoveOne() === null)
            return;
        const to = [0, 1, 2, 3].find(i => this.game.getDeck((DeckIndex.Found1 + i)).size() > sizes[i]) ?? 0;
        this._autoCount++;
        // 다음 걸음을 먼저 예약해 두어야 _after 의 단추 상태가 "도는 중"으로 맞는다.
        if (this.game.state === 'play' && this.game.canAutoMove()) {
            this._autoTimer = window.setTimeout(() => this._autoStep(), this.settings.fx ? AUTO_STEP_MS : 0);
        }
        this._after(before, { style: 'slam', strength: this._strengthOf((DeckIndex.Found1 + to)) });
    }
    _stopAuto() {
        clearTimeout(this._autoTimer);
        this._autoTimer = 0;
        this._autoCount = 0;
    }
    // ── 닿는 순간 ───────────────────────────────────────────────────────────
    _onLand(f) {
        if (f.style === 'deal') {
            this.sound.play('deal', 0.94 + Math.random() * 0.12, 0.6);
            return;
        }
        if (f.style === 'flip' && f.deck !== DeckIndex.Waste) {
            this.sound.play('flip', 1.1, 0.8);
            return;
        }
        if (f.style !== 'slam')
            return;
        const s = f.last ? f.strength : 0;
        // 자동완성이 이어지는 동안에는 멈칫하지 않고, 소리가 한 장마다 조금씩 높아진다.
        const run = this._autoCount > 1;
        this.renderer.impact({ ...f, strength: s }, !run);
        if (s === 0)
            this.sound.play(f.last ? 'place1' : 'place2');
        else if (s === 1)
            this.sound.play(run ? 'slap2' : 'slap', run ? Math.min(1.5, 0.95 + this._autoCount * 0.02) : 1);
        else {
            this.sound.play('slam');
            // 마지막 무늬면 곧 승리의 도장이 찍힌다: 그림은 한 번에 하나.
            if (this.game.state !== 'win')
                this._suitDone(f);
        }
        if (this.settings.vibrate && f.last)
            navigator.vibrate?.(buzzMs(s));
    }
    _suitDone(f) {
        this.sound.play('finish', 1, 0.8);
        if (!this.settings.fx)
            return;
        const L = this.renderer.getLayout(), size = Math.min(L.cardW * 3.4, 420);
        // 화면 밖으로 잘리지 않게 안쪽으로 민다.
        const x = Math.min(L.W - size / 2, Math.max(size / 2, f.x1 + L.cardW / 2));
        this.ui.stamp('star', x, Math.max(size / 2, f.y1 + L.cardH / 2), size, 1300);
    }
    // ── 끝 ──────────────────────────────────────────────────────────────────
    _onWin() {
        this._stopTimer();
        this._stopAuto();
        this._forgetSave();
        this._ending = true;
        const round = this._round;
        const later = (ms, run) => {
            window.setTimeout(() => { if (round === this._round)
                run(); }, ms);
        };
        this.renderer.whenLanded(() => {
            this.sound.play('win');
            const L = this.renderer.getLayout();
            if (this.settings.fx)
                this.ui.stamp('suits', L.W / 2, L.H * 0.55, Math.min(L.W, L.H) * 0.8, WIN_STAMP_MS);
            later(this.settings.fx ? WIN_STAMP_MS * 0.55 : 0, () => {
                this.renderer.startWinEffect(this.game, () => later(200, () => this._unlessExiting(() => this._showResult(true))));
                this._draw();
            });
        });
    }
    /** 패배(포기) 이펙트 */
    _onFail() {
        this.ui.close();
        this._stopTimer();
        this._forgetSave();
        this.game.giveUp();
        this._ending = true;
        this.sound.play('lose');
        this.renderer.startFailEffect(this.game, () => this._unlessExiting(() => this._showResult(false)));
        this._updateUI();
    }
    _showResult(won) {
        this._ending = false;
        this.ui.result(won, this.game.moveCount, this._formatTime(this.elapsed), () => this._newGame(), () => this._restartSameDeal(), () => this._askExit(() => this._showResult(won)));
        this._showingResult = () => this._showResult(won);
    }
    // ── UI 업데이트 ─────────────────────────────────────────────────────────
    _updateUI() {
        this.elMoves.textContent = String(this.game.moveCount);
        this.elGameInfo.textContent = this._gameInfoText();
        this.elTimer.textContent = this._formatTime(this.elapsed);
        const on = this._playing();
        this.elUndo.disabled = !on || !this.game.canUndo;
        this.elAuto.disabled = !this._autoTimer && !this.game.canAutoMove();
        this.elRestart.disabled = !on;
        this.elPause.disabled = !on;
        this._draw();
    }
    // ── 타이머 ─────────────────────────────────────────────────────────────
    _startTimer() {
        this._stopTimer();
        this.startTime = Date.now() - this.elapsed * 1000;
        this.timerInterval = window.setInterval(() => {
            this.elapsed = (Date.now() - this.startTime) / 1000;
            this.elTimer.textContent = this._formatTime(this.elapsed);
        }, 1000);
    }
    _stopTimer() {
        if (!this.timerInterval)
            return;
        clearInterval(this.timerInterval);
        this.timerInterval = 0;
        this.elapsed = (Date.now() - this.startTime) / 1000;
    }
    _formatTime(sec) {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${String(s).padStart(2, '0')}`;
    }
    // ── 그리기: 바뀐 것이 있을 때만 ────────────────────────────────────────
    _draw() {
        if (this._frame)
            return;
        this._frame = requestAnimationFrame(() => { this._frame = 0; this._drawNow(); });
    }
    _drawNow() {
        if (this.renderer.render(this.game, this.input.getDragState(), this.input.getKeyboardState()))
            this._draw();
    }
}
// ─── 진입점 ────────────────────────────────────────────────────────────────
const controller = new GameController();
controller.start().catch(console.error);
//# sourceMappingURL=main.js.map