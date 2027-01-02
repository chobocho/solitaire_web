import { SolitaireGame, type DrawCount } from './solitaire.js';
import { Renderer, type DragState } from './renderer.js';
import { InputHandler } from './input.js';
import { SoundManager } from './sound.js';
import { guardBack, inApp, leavePage } from './leave.js';
import { runSplash, type Splash } from './splash.js';
import { GameStorage, formatSavedAt } from './storage.js';
import { DeckIndex } from './deck.js';
import { CardNumber } from './card.js';
import { randomLfsrState } from './lfsr.js';
import { assetUrl, loadImage } from './assets.js';
import { buzzMs, type Strength } from './feel.js';
import type { Beat } from './endings.js';
import type { Flight, LaunchOptions, Spots } from './flights.js';
import { loadSettings, saveSettings, type Settings } from './settings.js';
import { emptyStats, formatTime, loadStats, recordGame, saveStats } from './stats.js';
import { backOf, backgroundOf, bgImage, frontOf } from './theme.js';
import { Ui, backPic, cardPic } from './ui.js';
import {
  DIFFICULTIES, DIFFICULTY_LABEL, pickSeedByLfsr, difficultyOfSeed, type Difficulty,
} from './difficulty.js';

const DIFFICULTY_KEY = 'solitaire.difficulty';
/** 자동완성에서 한 장이 뜨고 다음 장이 뜰 때까지 */
const AUTO_STEP_MS = 120;
/** 이겼을 때의 도장(무늬의 폭발)이 보이는 시간 */
const WIN_STAMP_MS = 1300;
/** 끝의 연출을 기다리는 상한. 가려진 창처럼 화면이 갱신되지 않으면 연출은 영영 끝나지 않는다. */
const WIN_CAP_MS = 9000;
const FAIL_CAP_MS = 4000;
/** 이만큼은 지나야 눌러서 건너뛸 수 있다: 마지막 수를 둔 손가락이나 물음에 답한 누름이 연출을 끊지 않게. */
const SKIP_AFTER_MS = 350;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id) as T | null;
  if (!el) throw new Error(`Required DOM element not found: #${id} — try hard-reload (Ctrl+Shift+R)`);
  return el;
};

/** 한 장 뽑기의 이름은 세 장 뽑기가 없던 때 그대로다. */
const lfsrKey = (d: Difficulty, draw: DrawCount): string => draw === 3 ? `${d}3` : d;

// ─── GameController ────────────────────────────────────────────────────────

class GameController {
  private game     = new SolitaireGame();
  private sound    = new SoundManager();
  private splash: Splash | null = null;
  private storage  = new GameStorage();
  private settings: Settings = loadSettings();
  private ui       = new Ui(() => { this.sound.init(); this.sound.play('click'); });
  private canvas   = $<HTMLCanvasElement>('game-canvas');
  private renderer = new Renderer(this.canvas);
  private input: InputHandler;

  private level = 'easy';
  /** 난이도와 뽑는 장수마다의 LFSR 상태 (IndexedDB에서 로드). 이름은 lfsrKey 가 정한다. */
  private lfsrState: Record<string, number> = {};

  private startTime:     number = 0;
  private elapsed:       number = 0;
  private timerInterval: number = 0;
  private _saveTimer:    number = 0;
  private _frame:        number = 0;

  /** 자동완성이 도는 중이면 다음 걸음의 타이머 */
  private _autoTimer: number = 0;
  private _autoCount: number = 0;
  /** 승리·포기·다시 하기의 연출이 도는 동안은 어떤 조작도 받지 않는다 */
  private _ending = false;
  /** 나갈지 묻는 창이 떠 있는가. 그동안 끝난 연출이 할 일은 _afterExit 에 미뤄 둔다. */
  private _exitOpen = false;
  private _afterExit: (() => void) | null = null;
  /** 결과 창이 떠 있으면 그것을 다시 띄우는 법 */
  private _showingResult: (() => void) | null = null;
  /** 도는 연출을 건너뛰는 법. armed: 연출 도중에 눌렀고, 떼면 건너뛴다. */
  private _skip: { from: number; armed: boolean; run: () => void } | null = null;
  /** 이어하기에 남아 있지만 아직 열지 않은 판. 새 게임을 하면 버려진다. */
  private _saved: { seed: number; moves: number; draw: DrawCount } | null = null;
  /** 연출이 끝난 뒤의 일을 새 판이 시작되면 버리기 위한 번호 */
  private _round = 0;

  private elMoves    = $('moves-value');
  private elGameInfo = $('game-info');
  private elTimer    = $('timer-value');
  private elUndo     = $<HTMLButtonElement>('btn-undo');
  private elAuto     = $<HTMLButtonElement>('btn-auto-complete');
  private elRestart  = $<HTMLButtonElement>('btn-restart');
  private elPause    = $<HTMLButtonElement>('btn-pause');
  private start$     = $('start-overlay');

  constructor() {
    this.renderer.onLand = f => this._onLand(f);
    this.renderer.onBeat = (beat, n) => this._onBeat(beat, n);
    this.input = new InputHandler(this.canvas, this.game, this.renderer, {
      onNewGame:   () => this._requestNewGame(),
      onUndo:      () => this._undo(),
      onPause:     () => this._pause(),
      onHelp:      () => this._toggleHelp(),
      onFlipStock: () => this._flipStock(),
      onMoveCard:  (from, to, count) => this._handleMove(from, to, count),
      onAutoMove:  (from) => this._handleAutoMove(from),
      onDropBack:  (drag) => this._dropBack(drag),
      onInvalid:   () => this.sound.play('error', 1, 0.6),
      onChange:    () => this._draw(),
      isBlocked:   () => this.ui.isOpen || this._onStart() || this._ending,
      onEscapeModal: () => this.ui.escape(),
    });
  }

  // ── 초기화 ─────────────────────────────────────────────────────────────

  start(): Promise<void> {
    const ready = this._load();
    this.splash = runSplash(ready);
    return ready;
  }

  private async _load(): Promise<void> {
    try { this.level = localStorage.getItem(DIFFICULTY_KEY) ?? 'easy'; } catch { /* 무시 */ }
    if (this.level !== 'random' && !(DIFFICULTIES as readonly string[]).includes(this.level)) this.level = 'easy';
    this._bindButtons();
    this._bindPage();
    this._applySettings();
    await Promise.all([this.renderer.art.use(this.settings.front, this.settings.back), this.storage.init()]);
    this.renderer.resize();
    for (const key of DIFFICULTIES.flatMap(d => [lfsrKey(d, 1), lfsrKey(d, 3)])) {
      const v = await this.storage.loadLevelState(key);
      if (v !== null) this.lfsrState[key] = v;
    }
    await this._checkSavedGame();
    this._updateUI();
    // 이펙트와 얼굴 그림은 처음 쓸 때 늦게 뜨지 않게 미리 읽어 둔다.
    for (const f of ['bohee_think', 'bohee_happy', 'bohee_tip', 'jihee_ask']) void loadImage(`asset/img/talk_${f}.webp`);
    void loadImage('asset/img/art_fx_star.webp'); void loadImage('asset/img/art_fx_suits.webp');
  }

  private _onStart(): boolean { return !this.start$.classList.contains('hidden'); }

  private _bindButtons(): void {
    const on = (id: string, run: () => void): void => {
      $(id).addEventListener('click', e => {
        this.sound.init(); this.sound.play('click');
        (e.currentTarget as HTMLElement).blur();         // Space 와 Enter 가 단추를 다시 누르지 않게
        run();
      });
    };
    on('btn-new',      () => this._requestNewGame());
    on('btn-restart',  () => this._requestRestart());
    on('btn-undo',     () => this._undo());
    on('btn-auto-complete', () => this._autoComplete());
    on('btn-pause',    () => this._pause());
    on('btn-settings', () => this._openSettings());
    on('btn-exit',   () => this._askExit());
    on('start-exit', () => this._askExit());
    on('overlay-start-btn',    () => this._newGame());
    on('overlay-continue-btn', () => void this._continueGame());
    on('start-help',     () => this._toggleHelp());
    on('start-stats',    () => this._openStats(() => this._resume()));
    on('start-settings', () => this._openSettings());
    this.ui.levels(document.querySelector('#start-overlay [data-levels]')!, () => this.level, v => this._setLevel(v));
  }

  private _bindPage(): void {
    guardBack(() => this._goBack());
    new ResizeObserver(() => { this.renderer.resize(); this._drawNow(); }).observe(this.canvas);
    const saveNow = (): void => {
      if (this.game.state === 'play' || this.game.state === 'pause') void this.storage.save(this.game.serialize(this.elapsed));
    };
    window.addEventListener('pagehide',     saveNow);
    window.addEventListener('beforeunload', saveNow);
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      // 다른 앱이나 탭으로 가거나 화면을 끄면 저절로 일시정지한다. 시계는 시각의 차이로 재므로, 멈추지 않으면
      // 타이머가 쉬어도 돌아왔을 때 가려진 시간이 한꺼번에 더해진다. 멈출 판이 없으면 _pause 는 아무것도 하지 않는다.
      if (hidden) { this.input.clearSelection(); this._pause(); saveNow(); }
      this.sound.setVisible(!hidden);
      if (!hidden) this._draw();
    });
    this.canvas.addEventListener('pointerdown', () => { this.sound.init(); this._armSkip(); });
    this.canvas.addEventListener('pointerup',   () => this._doSkip());
    window.addEventListener('keydown', e => { if (!['Control', 'Alt', 'Meta', 'Shift', 'Tab'].includes(e.key)) this._armSkip(); });
    window.addEventListener('keyup',   () => this._doSkip());
  }

  // ── 설정 ────────────────────────────────────────────────────────────────

  /** 설정 값을 화면과 소리에 입힌다. */
  private _applySettings(): void {
    const s = this.settings, bg = backgroundOf(s.bg);
    const root = document.documentElement.style;
    root.setProperty('--base', bg.base);
    root.setProperty('--accent', bg.accent);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg.base);
    $('bg').style.backgroundImage = `url(${assetUrl(bgImage(bg.id))})`;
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

  private _changeSettings(patch: Partial<Settings>): void {
    Object.assign(this.settings, patch);
    saveSettings(this.settings);
    this._applySettings();
    if (patch.front || patch.back) void this.renderer.art.use(this.settings.front, this.settings.back).then(() => this._draw());
  }

  private _openSettings(): void {
    if (this._ending) return;
    this._hold();
    this.ui.settings(this.settings, this.game.state === 'pause' ? this.game.draw : null, {
      change: p => this._changeSettings(p),
      close:  () => this._resume(),
      help:   () => this._openHelp(),
      stats:  () => this._openStats(() => this._openSettings()),
      giveUp: () => this._requestGiveUp(),
    });
  }

  // ── 통계 ────────────────────────────────────────────────────────────────

  private _openStats(back: () => void, draw: DrawCount = this.settings.draw): void {
    const again = (d: DrawCount = draw): void => this._openStats(back, d);
    this.ui.stats(loadStats(draw), draw, back, again, () => {
      this.ui.ask('bohee_think', `${draw === 3 ? '세' : '한'} 장 뽑기의 통계를 모두 지울까요? 지우면 되돌릴 수 없어요.`, [
        { label: '그대로 두기', kind: 'go', run: again },
        { label: '지우기', kind: 'stop', run: () => { saveStats(draw, emptyStats()); again(); } },
      ], again);
    });
  }

  /** 끝난 판을 통계에 더한다. 한 수도 두지 않은 판은 세지 않는다. */
  private _record(g: { seed: number; moves: number; draw: DrawCount }, won: boolean): void {
    if (g.moves === 0) return;
    const level = difficultyOfSeed(g.seed, g.draw) ?? 'random';
    saveStats(g.draw, recordGame(loadStats(g.draw), level, won ? { seconds: this.elapsed, moves: g.moves } : null));
  }

  private _setLevel(v: string): void {
    this.level = v;
    try { localStorage.setItem(DIFFICULTY_KEY, v); } catch { /* 무시 */ }
  }

  // ── 저장 / 불러오기 ────────────────────────────────────────────────────

  private async _checkSavedGame(): Promise<void> {
    const snap = await this.storage.load();
    $('overlay-continue-btn').classList.toggle('hidden', !snap);
    this._saved = snap && { seed: snap.seed ?? 0, moves: snap.moveCount, draw: snap.draw === 3 ? 3 : 1 };
    if (snap) $('saved-info').textContent = `${formatSavedAt(snap.savedAt)} · 이동 ${snap.moveCount}회 · ${formatTime(snap.elapsed)}`;
  }

  private async _continueGame(): Promise<void> {
    const snap = await this.storage.load();
    this._saved = null;                       // 이제 버려지는 판이 아니라 두는 판이다
    if (!snap) { this._newGame(); return; }
    this._begin();
    const restoredElapsed = this.game.restore(snap);
    if (restoredElapsed === null) {
      await this.storage.clear();
      this._newGame();
      return;
    }
    this.elapsed = restoredElapsed;
    if (this.game.state === 'pause') this.game.resume();
    this._startTimer();
    this._updateUI();
  }

  private _scheduleSave(): void {
    clearTimeout(this._saveTimer);
    this._saveTimer = window.setTimeout(() => {
      if (this.game.state === 'play' || this.game.state === 'pause') void this.storage.save(this.game.serialize(this.elapsed));
    }, 800);
  }

  /** 끝난 판은 이어하기에서 지운다. 기다리던 자동저장이 되살리지 않게 함께 멈춘다. */
  private _forgetSave(): void {
    clearTimeout(this._saveTimer);
    void this.storage.clear();
  }

  // ── 게임 흐름 ───────────────────────────────────────────────────────────

  /** 판을 새로 여는 모든 길이 지나는 곳: 남은 연출, 창, 타이머를 치운다. */
  private _begin(): void {
    this._round++;
    this._exitOpen = false;
    this._afterExit = this._showingResult = null;
    this._ending = false;
    this._skip = null;
    this._stopAuto();
    this._stopTimer();
    this.sound.init();
    this.renderer.resetEffects();
    this.input.reset();
    this.ui.close();
    this.ui.clearStamp();
    this.start$.classList.add('hidden');
  }

  private _newGame(): void {
    // 두던 판이나, 이어하지 않은 저장된 판을 버리는 것은 진 것으로 센다.
    const left = this._playing() ? this._current() : this._saved;
    if (left) this._record(left, false);
    this._saved = null;
    this._begin();
    this._forgetSave();
    this.game.deal(this._chooseSeed(), this.settings.draw);
    this._dealt();
  }

  /** deal() 시 저장한 초기 배치로 되돌려 재시작 (새 셔플 없음) */
  private _restartSameDeal(): void {
    this._begin();
    if (!this.game.restart()) { this._newGame(); return; }
    this._dealt();
  }

  /** 카드를 한 장씩 나눠 준다. */
  private _dealt(): void {
    this.elapsed = 0;
    this._startTimer();
    this.sound.play('shuffle', 1, 0.7);
    // 아래 일곱 줄로 가는 28장만 날린다. 스톡의 24장은 제자리다.
    this.renderer.fly(this.renderer.spotsAtStock(this.game), this.game, { style: 'deal', gap: 30, delay: 120 });
    this._updateUI();
    this._scheduleSave();
  }

  /** 창을 띄우는 동안 판을 멈춘다. */
  private _hold(): void {
    this._stopAuto();
    if (this.game.state !== 'play') return;
    this.game.pause();
    this._stopTimer();
    this._veil();
  }

  /** 시계가 멈춘 동안에는 판을 흐린다: 멈춰 두고 수를 궁리할 수 없게. 끝의 연출은 그대로 보인다. */
  private _veil(): void {
    this.canvas.classList.toggle('veiled', this.game.state === 'pause' && !this._ending);
  }

  /** 창을 닫고 판을 잇는다. */
  private _resume(): void {
    this.ui.close();
    if (this.game.state !== 'pause') return;
    this.game.resume();
    this._startTimer();
    this._updateUI();
  }

  /** 통계에 적을 지금 판 */
  private _current(): { seed: number; moves: number; draw: DrawCount } {
    return { seed: this.game.seed, moves: this.game.moveCount, draw: this.game.draw };
  }

  private _playing(): boolean { return this.game.state === 'play' || this.game.state === 'pause'; }

  /** 새 게임: 난이도를 고르는 물음을 띄운다. 하던 판이 있으면 그것이 사라진다고 말한다. */
  private _requestNewGame(): void {
    if (this._ending) return;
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

  private _requestRestart(): void {
    if (this._ending || !this._playing()) return;
    this._hold();
    this.ui.ask('bohee_think', '같은 카드 배열로 처음부터 다시 할까요?', [
      { label: '계속하기', kind: 'go', run: () => this._resume() },
      { label: '다시 하기', kind: 'stop', run: () => this._doRestart() },
    ], () => this._resume());
  }

  private _requestGiveUp(): void {
    this.renderer.prepareBurn();
    this.ui.ask('jihee_ask', '이 판을 포기할까요? 하던 판은 저장되지 않아요.', [
      { label: '계속하기', kind: 'go', run: () => this._resume() },
      { label: '포기', kind: 'stop', run: () => this._onFail() },
    ], () => this._resume());
  }

  /** 다시 하기 실행: 카드를 스톡으로 걷은 다음 같은 배열로 다시 시작한다. */
  private _doRestart(): void {
    this.ui.close();
    this._ending = true;
    this._forgetSave();
    this._finish(FAIL_CAP_MS, done => this.renderer.startSweepEffect(this.game, done),
      () => this._unlessExiting(() => this._restartSameDeal()));
    this._updateUI();
  }

  /**
   * 끝의 연출을 돌리고, 끝나면 then 을 한 번 한다. capMs 가 지나도 끝나지 않으면 연출을 버리고 넘어간다:
   * 그동안은 입력을 받지 않으므로, 상한이 없으면 화면이 갱신되지 않을 때 판이 멈춘 것처럼 된다.
   */
  private _finish(capMs: number, start: (done: () => void) => void, then: () => void): void {
    const round = this._round;
    let over = false;
    const once = (): void => {
      if (over || round !== this._round) return;
      over = true;
      this._skip = null;
      then();
    };
    /** 연출을 버리고 바로 넘어간다. */
    const cut = (): void => {
      if (over || round !== this._round) return;
      this.renderer.cutEnding();
      this._draw();
      this.sound.stopBurn();
      this.ui.clearStamp();
      once();
    };
    window.setTimeout(cut, capMs);
    this._skip = { from: performance.now() + SKIP_AFTER_MS, armed: false, run: cut };
    start(once);
  }

  /**
   * 연출 도중에 판이나 글쇠를 누르면 건너뛴다. 누를 때가 아니라 뗄 때 넘어간다:
   * 누르는 순간에 결과 창이 뜨면, 이어지는 뗌이나 글쇠의 되풀이가 그 창의 단추를 누를 수 있다.
   */
  private _armSkip(): void {
    if (this._skip && !this.ui.isOpen && performance.now() >= this._skip.from) this._skip.armed = true;
  }
  private _doSkip(): void {
    if (this._skip?.armed && !this.ui.isOpen) this._skip.run();
  }

  /**
   * 선택된 난이도에 맞는 시드를 고른다. 랜덤이면 undefined(완전 무작위 셔플).
   * 난이도별 LFSR 상태를 한 칸 전진시켜 고르므로, 한 바퀴(목록 길이) 동안 같은 판이 나오지 않는다.
   * 상태는 메모리에 두고 IndexedDB에 비동기로 저장한다. 저장값이 없으면 랜덤 위치에서 시작.
   */
  private _chooseSeed(): number | undefined {
    if (!(DIFFICULTIES as readonly string[]).includes(this.level)) return undefined;
    const level = this.level as Difficulty, draw = this.settings.draw, key = lfsrKey(level, draw);
    const r = pickSeedByLfsr(level, this.lfsrState[key] ?? randomLfsrState(), draw);
    this.lfsrState[key] = r.state;
    void this.storage.saveLevelState(key, r.state);
    return r.seed;
  }

  /** 헤더 표시: "#시드 난이도", 세 장 뽑기면 뒤에 "·3장" (시드 정보가 없는 옛 저장본은 "-"). 자리가 모자라면 앞의 번호만 줄어든다. */
  private _gameInfo(): string[] {
    const seed = this.game.seed;
    if (!seed) return ['-'];
    const d = difficultyOfSeed(seed, this.game.draw);
    return [`#${seed}`, ` ${d ? DIFFICULTY_LABEL[d] : '랜덤'}${this.game.draw === 3 ? '·3장' : ''}`];
  }

  private _pause(): void {
    if (this._ending || this.game.state !== 'play') return;
    this._hold();
    void this.storage.save(this.game.serialize(this.elapsed));
    this.ui.ask('bohee_happy', '잠깐 쉬어 가요. 하던 판은 저장해 두었어요.', [
      { label: '계속하기', kind: 'go', run: () => this._resume() },
    ], () => this._resume());
  }

  private _toggleHelp(): void {
    if (this._ending) return;
    if (this.ui.isOpen) this._resume(); else this._openHelp();
  }
  private _openHelp(): void {
    this._hold();
    this.ui.help(frontOf(this.settings.front), () => this._resume());
  }

  // ── 뒤로가기와 나가기 ──────────────────────────────────────────────────

  /** 뒤로가기: 열린 창부터 한 단계씩 닫고, 닫을 것이 없으면 나갈지 묻는다. 앱에서는 묻는 중에 한 번 더 누르면 나간다. */
  private _goBack(): void {
    if (this.splash?.up) { this.splash.skip(); return; }
    if (this._exitOpen && inApp()) { leavePage(() => {}); return; }
    if (!this.ui.isOpen) this._askExit();
    else if (this.ui.canGoBack) this.ui.escape();          // 묻는 창에서는 "계속하기"와 같다
    else this._askExit(this._showingResult ?? undefined);  // 결과 창: 계속하면 결과로 돌아온다
  }

  /** @param back "계속하기"를 골랐을 때 돌아갈 곳. 없으면 하던 판이나 시작 화면이다. */
  private _askExit(back?: () => void): void {
    const playing = this._playing() && !this._ending;
    if (playing) {
      this._hold();
      void this.storage.save(this.game.serialize(this.elapsed));
    }
    this._exitOpen = true;
    const stay = (): void => {
      this._exitOpen = false;
      const waiting = this._afterExit;
      this._afterExit = null;
      if (this._ending || waiting) { this.ui.close(); waiting?.(); }
      else if (back) back();
      else this._resume();
    };
    this.ui.ask('bohee_think', playing ? '게임을 종료할까요? 하던 판은 저장해 두었어요.' : '게임을 종료할까요?', [
      { label: '계속하기', kind: 'go', run: stay },
      { label: '종료', kind: 'stop', run: () => leavePage(() => { stay(); this.ui.toast('뒤로가기를 한 번 더 누르면 종료됩니다.', 'bohee_tip', 3000); }) },
    ], stay);
  }

  /** 연출이 끝난 뒤의 일. 나갈지 묻는 중이면 답을 들은 다음에 한다: 묻는 창이 저절로 바뀌지 않는다. */
  private _unlessExiting(run: () => void): void {
    if (this._exitOpen) this._afterExit = run; else run();
  }

  // ── 한 수 ───────────────────────────────────────────────────────────────

  /** 수를 두고, 두기 전의 자리(before)에서 새 자리로 카드를 날린다. */
  private _after(before: Spots, opts: LaunchOptions): void {
    this.renderer.fly(before, this.game, opts);
    this._updateUI();
    this._scheduleSave();
    if (this.game.state === 'win') this._onWin();
  }

  /** 파운데이션에 놓이면 1, K 로 한 무늬가 끝나면 2. */
  private _strengthOf(to: DeckIndex): Strength {
    if (to < DeckIndex.Found1 || to > DeckIndex.Found4) return 0;
    return this.game.getDeck(to).top()?.number === CardNumber.King ? 2 : 1;
  }

  private _handleMove(from: DeckIndex, to: DeckIndex, count: number): boolean {
    this._stopAuto();
    const before = this.renderer.spots(this.game, this.input.getDragState());
    const ok = from === DeckIndex.Waste ? this.game.moveFromWaste(to) : this.game.moveCard(from, to, count);
    if (!ok) { this.sound.play('error', 1, 0.6); return false; }
    this._after(before, { style: 'slam', strength: this._strengthOf(to), gap: 34 });
    return true;
  }

  private _handleAutoMove(from: DeckIndex): void {
    if (this.game.state !== 'play') return;
    this._stopAuto();
    const before = this.renderer.spots(this.game);
    const top = this.game.getDeck(from).top();
    if (!this.game.autoMoveToFoundation(from) || !top) return;
    this._after(before, { style: 'slam', strength: top.number === CardNumber.King ? 2 : 1 });
  }

  /** 받아 줄 곳이 없으면 제자리로 미끄러져 돌아간다. */
  private _dropBack(drag: DragState): void {
    this.renderer.flyHome(drag, this.game);
    const L = this.renderer.getLayout();
    const r = this.renderer.getCardRect(drag.fromDeck, Math.max(0, this.game.getDeck(drag.fromDeck).size() - drag.cards.length), this.game);
    const far = Math.hypot(drag.x - drag.offsetX - r.x, drag.y - drag.offsetY - r.y) > L.cardW * 0.5;
    if (far) this.sound.play('back');
  }

  private _undo(): void {
    if (this.game.state !== 'play' || this._ending || !this.game.canUndo) return;
    this._stopAuto();
    const before = this.renderer.spots(this.game);
    this.game.undo();
    this.sound.play('back');
    this._after(before, { style: 'glide' });
  }

  private _flipStock(): void {
    if (this.game.state !== 'play') return;
    this._stopAuto();
    const before = this.renderer.spots(this.game);
    const refill = this.game.getDeck(DeckIndex.Stock).isEmpty();
    if (!this.game.flipStock()) return;
    this.sound.play(refill ? 'shuffle' : 'flip');
    this._after(before, { style: refill ? 'glide' : 'flip', gap: refill ? 0 : 70 });      // 세 장이면 차례로 넘어온다
  }

  // ── 자동완성: 한 장씩 탁, 탁 ────────────────────────────────────────────

  private _autoComplete(): void {
    if (this.game.state !== 'play' || this._ending || this._autoTimer) return;
    if (!this.game.canAutoMove()) { this.ui.toast('지금 올릴 수 있는 카드가 없어요.'); return; }
    this._autoCount = 0;
    this._autoStep();
  }

  private _autoStep(): void {
    this._autoTimer = 0;
    const before = this.renderer.spots(this.game);
    // 어느 파운데이션이 늘었는지로 세기를 정한다.
    const sizes = [0, 1, 2, 3].map(i => this.game.getDeck((DeckIndex.Found1 + i) as DeckIndex).size());
    if (this.game.autoMoveOne() === null) return;
    const to = [0, 1, 2, 3].find(i => this.game.getDeck((DeckIndex.Found1 + i) as DeckIndex).size() > sizes[i]) ?? 0;
    this._autoCount++;
    // 다음 걸음을 먼저 예약해 두어야 _after 의 단추 상태가 "도는 중"으로 맞는다.
    if (this.game.state === 'play' && this.game.canAutoMove()) {
      this._autoTimer = window.setTimeout(() => this._autoStep(), this.settings.fx ? AUTO_STEP_MS : 0);
    }
    this._after(before, { style: 'slam', strength: this._strengthOf((DeckIndex.Found1 + to) as DeckIndex) });
  }

  private _stopAuto(): void {
    clearTimeout(this._autoTimer);
    this._autoTimer = 0;
    this._autoCount = 0;
  }

  // ── 닿는 순간 ───────────────────────────────────────────────────────────

  private _onLand(f: Flight): void {
    if (f.style === 'deal') { this.sound.play('deal', 0.94 + Math.random() * 0.12, 0.6); return; }
    if (f.style === 'flip' && f.deck !== DeckIndex.Waste) { this.sound.play('flip', 1.1, 0.8); return; }
    if (f.style !== 'slam') return;
    const s = f.last ? f.strength : 0;
    // 자동완성이 이어지는 동안에는 멈칫하지 않고, 소리가 한 장마다 조금씩 높아진다.
    const run = this._autoCount > 1;
    this.renderer.impact({ ...f, strength: s }, !run);
    if (s === 0) this.sound.play(f.last ? 'place1' : 'place2');
    else if (s === 1) this.sound.play(run ? 'slap2' : 'slap', run ? Math.min(1.5, 0.95 + this._autoCount * 0.02) : 1);
    else {
      this.sound.play('slam');
      // 마지막 무늬면 곧 승리의 도장이 찍힌다: 그림은 한 번에 하나.
      if (this.game.state !== 'win') this._suitDone(f);
    }
    if (f.last) this._buzz(s);
  }

  private _suitDone(f: Flight): void {
    this.sound.play('finish', 1, 0.8);
    if (!this.settings.fx) return;
    const L = this.renderer.getLayout(), size = Math.min(L.cardW * 3.4, 420);
    // 화면 밖으로 잘리지 않게 안쪽으로 민다.
    const x = Math.min(L.W - size / 2, Math.max(size / 2, f.x1 + L.cardW / 2));
    this.ui.stamp('star', x, Math.max(size / 2, f.y1 + L.cardH / 2), size, 1300);
  }

  // ── 끝 ──────────────────────────────────────────────────────────────────

  private _onWin(): void {
    this._stopTimer();
    this._record(this._current(), true);
    this._stopAuto();
    this._forgetSave();
    this._ending = true;
    const show = (done: () => void): void => this.renderer.whenLanded(() => {
      if (!this.settings.fx) this.sound.play('win');       // 연출이 있으면 터지는 순간에 난다
      this.renderer.startWinEffect(this.game, done);
      this._draw();
    });
    this._finish(WIN_CAP_MS, show, () => this._unlessExiting(() => this._showResult(true)));
  }

  private _buzz(s: Strength): void { if (this.settings.vibrate) navigator.vibrate?.(buzzMs(s)); }

  /** 끝의 연출이 알려 주는 순간에 소리와 진동, 도장을 맞춘다. */
  private _onBeat(beat: Beat, n: number): void {
    if (beat === 'bounce') this.sound.play(n % 2 ? 'place1' : 'place2', 0.9 + n * 0.03, 0.55);   // 튕길수록 음이 오른다
    else if (beat === 'gather') this.sound.play('shuffle', 1.1, 0.8);
    else if (beat === 'sweep') this.sound.play('back');
    else if (beat === 'burn') { this.sound.burn(); this._buzz(1); }
    else {
      const L = this.renderer.getLayout();
      this.sound.play('win'); this.sound.play('slam', 0.8);
      this._buzz(2);
      this.ui.stamp('suits', L.W / 2, L.H / 2, Math.min(L.W, L.H) * 0.92, WIN_STAMP_MS);
    }
  }

  /** 패배(포기) 이펙트 */
  private _onFail(): void {
    this.ui.close();
    this._stopTimer();
    this._forgetSave();
    this._record(this._current(), false);
    this.game.giveUp();
    this._ending = true;
    this._finish(FAIL_CAP_MS, done => this.renderer.startFailEffect(this.game, done),
      () => { this.sound.play('lose'); this._unlessExiting(() => this._showResult(false)); });
    this._updateUI();
  }

  private _showResult(won: boolean): void {
    this._ending = false;
    this.ui.result(won, this.game.moveCount, formatTime(this.elapsed),
      () => this._newGame(), () => this._restartSameDeal(), () => this._askExit(() => this._showResult(won)));
    this._showingResult = () => this._showResult(won);
  }

  // ── UI 업데이트 ─────────────────────────────────────────────────────────

  private _updateUI(): void {
    this.elMoves.textContent = String(this.game.moveCount);
    this.elGameInfo.replaceChildren(...this._gameInfo().map(t => Object.assign(document.createElement('span'), { textContent: t })));
    this.elTimer.textContent = formatTime(this.elapsed);
    const on = this._playing();
    this.elUndo.disabled    = !on || !this.game.canUndo;
    this.elAuto.disabled    = !this._autoTimer && !this.game.canAutoMove();
    this.elRestart.disabled = !on;
    this.elPause.disabled   = !on;
    this._veil();
    this._draw();
  }

  // ── 타이머 ─────────────────────────────────────────────────────────────

  private _startTimer(): void {
    this._stopTimer();
    this.startTime = Date.now() - this.elapsed * 1000;
    this.timerInterval = window.setInterval(() => {
      this.elapsed = (Date.now() - this.startTime) / 1000;
      this.elTimer.textContent = formatTime(this.elapsed);
    }, 1000);
  }

  private _stopTimer(): void {
    if (!this.timerInterval) return;
    clearInterval(this.timerInterval);
    this.timerInterval = 0;
    this.elapsed = (Date.now() - this.startTime) / 1000;
  }

  // ── 그리기: 바뀐 것이 있을 때만 ────────────────────────────────────────

  private _draw(): void {
    if (this._frame) return;
    this._frame = requestAnimationFrame(() => { this._frame = 0; this._drawNow(); });
  }

  private _drawNow(): void {
    if (this.renderer.render(this.game, this.input.getDragState(), this.input.getKeyboardState())) this._draw();
  }
}

// ─── 진입점 ────────────────────────────────────────────────────────────────

const controller = new GameController();
controller.start().catch(console.error);
