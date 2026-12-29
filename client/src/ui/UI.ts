import { ROLE_LABEL, WIN_REASON_TEXT, type Role } from '@shared/constants';
import type { GameOverPayload, RoomPlayerPayload, RoomSnapshot } from '@shared/protocol';

export type Screen = 'menu' | 'waiting' | 'playing' | 'gameover';

export interface UIHandlers {
  onCreate: (name: string) => void;
  onJoin: (name: string, roomCode: string) => void;
  onStart: () => void;
  onRematch: () => void;
  onBackToMenu: () => void;
  onCopyCode: () => void;
  onCopyLink: () => void;
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function formatTime(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class UI {
  private handlers: UIHandlers;

  private menu = byId<HTMLDivElement>('menu');
  private waiting = byId<HTMLDivElement>('waiting');
  private hud = byId<HTMLDivElement>('hud');
  private gameover = byId<HTMLDivElement>('gameover');
  private banner = byId<HTMLDivElement>('banner');

  private nameInput = byId<HTMLInputElement>('name-input');
  private roomCodeInput = byId<HTMLInputElement>('room-code-input');
  private menuError = byId<HTMLParagraphElement>('menu-error');

  private waitingRoomCode = byId<HTMLSpanElement>('waiting-room-code');
  private waitingMessage = byId<HTMLParagraphElement>('waiting-message');
  private waitingError = byId<HTMLParagraphElement>('waiting-error');
  private copyFeedback = byId<HTMLParagraphElement>('copy-feedback');

  private slotTimName = byId<HTMLDivElement>('slot-timofey-name');
  private slotKabName = byId<HTMLDivElement>('slot-kabiljon-name');
  private slotTimStatus = byId<HTMLDivElement>('slot-timofey-status');
  private slotKabStatus = byId<HTMLDivElement>('slot-kabiljon-status');

  private hudRole = byId<HTMLSpanElement>('hud-role');
  private hudTimer = byId<HTMLSpanElement>('hud-timer');
  private hudPhase = byId<HTMLSpanElement>('hud-phase');
  private hudConn = byId<HTMLSpanElement>('hud-connection');
  private hudTimName = byId<HTMLSpanElement>('hud-timofey-name');
  private hudKabName = byId<HTMLSpanElement>('hud-kabiljon-name');
  private hudTimStatus = byId<HTMLSpanElement>('hud-timofey-status');
  private hudKabStatus = byId<HTMLSpanElement>('hud-kabiljon-status');

  private winnerTitle = byId<HTMLHeadingElement>('winner-title');
  private winnerReason = byId<HTMLParagraphElement>('winner-reason');
  private winnerName = byId<HTMLDivElement>('winner-name');
  private gameoverError = byId<HTMLParagraphElement>('gameover-error');

  private touchControls = byId<HTMLDivElement>('touch-controls');

  currentScreen: Screen = 'menu';
  myRole: Role | null = null;

  constructor(handlers: UIHandlers) {
    this.handlers = handlers;
    this.bind();
    this.prefillFromUrl();
    this.loadName();
  }

  private bind(): void {
    byId<HTMLButtonElement>('btn-create').addEventListener('click', () => {
      this.clearErrors();
      this.handlers.onCreate(this.getName());
    });
    byId<HTMLButtonElement>('btn-join').addEventListener('click', () => {
      this.clearErrors();
      this.handlers.onJoin(this.getName(), this.getRoomCodeInput());
    });
    byId<HTMLButtonElement>('btn-start').addEventListener('click', () => {
      this.clearErrors();
      this.handlers.onStart();
    });
    byId<HTMLButtonElement>('btn-rematch').addEventListener('click', () => {
      this.clearErrors();
      this.handlers.onRematch();
    });
    byId<HTMLButtonElement>('btn-back-menu').addEventListener('click', () => this.handlers.onBackToMenu());
    byId<HTMLButtonElement>('btn-gameover-menu').addEventListener('click', () => this.handlers.onBackToMenu());
    byId<HTMLButtonElement>('btn-copy-code').addEventListener('click', () => this.handlers.onCopyCode());
    byId<HTMLButtonElement>('btn-copy-link').addEventListener('click', () => this.handlers.onCopyLink());

    this.roomCodeInput.addEventListener('input', () => {
      this.roomCodeInput.value = this.roomCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    });
    this.roomCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') byId<HTMLButtonElement>('btn-join').click();
    });
    this.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') byId<HTMLButtonElement>('btn-create').click();
    });
    this.nameInput.addEventListener('change', () => this.saveName());
  }

  private prefillFromUrl(): void {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room) {
      this.roomCodeInput.value = room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    }
  }

  private loadName(): void {
    try {
      const v = localStorage.getItem('tvk:name');
      if (v) this.nameInput.value = v;
    } catch {
      // ignore
    }
  }

  private saveName(): void {
    try {
      localStorage.setItem('tvk:name', this.getName());
    } catch {
      // ignore
    }
  }

  getName(): string {
    const v = this.nameInput.value.trim().slice(0, 16);
    return v || 'Игрок';
  }

  getRoomCodeInput(): string {
    return this.roomCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  setRoomCodeInput(code: string): void {
    this.roomCodeInput.value = code.toUpperCase();
  }

  showScreen(screen: Screen): void {
    this.currentScreen = screen;
    this.menu.classList.toggle('hidden', screen !== 'menu');
    this.waiting.classList.toggle('hidden', screen !== 'waiting');
    this.gameover.classList.toggle('hidden', screen !== 'gameover');
    this.hud.classList.toggle('hidden', screen !== 'playing');
    this.syncTouchVisibility();
  }

  setTouchMode(enabled: boolean): void {
    document.body.classList.toggle('touch-mode', enabled);
    this.syncTouchVisibility();
  }

  private syncTouchVisibility(): void {
    const show = document.body.classList.contains('touch-mode') && this.currentScreen === 'playing';
    this.touchControls.classList.toggle('hidden', !show);
  }

  showMenuError(message: string): void {
    this.menuError.textContent = message;
  }

  showWaitingError(message: string): void {
    this.waitingError.textContent = message;
  }

  showGameoverError(message: string): void {
    this.gameoverError.textContent = message;
  }

  clearErrors(): void {
    this.menuError.textContent = '';
    this.waitingError.textContent = '';
    this.gameoverError.textContent = '';
  }

  setBanner(message: string | null): void {
    if (!message) {
      this.banner.textContent = '';
      this.banner.classList.add('hidden');
      return;
    }
    this.banner.textContent = message;
    this.banner.classList.remove('hidden');
  }

  setConnection(connected: boolean): void {
    this.hudConn.classList.toggle('online', connected);
    this.hudConn.classList.toggle('offline', !connected);
    this.hudConn.title = connected ? 'Соединение активно' : 'Нет соединения';
  }

  setRoomCode(code: string): void {
    this.waitingRoomCode.textContent = code || '------';
  }

  setCopyFeedback(message: string): void {
    this.copyFeedback.textContent = message;
    if (message) {
      window.setTimeout(() => {
        if (this.copyFeedback.textContent === message) this.copyFeedback.textContent = '';
      }, 1800);
    }
  }

  setWaitingMessage(message: string): void {
    this.waitingMessage.textContent = message;
  }

  setMyRole(role: Role | null): void {
    this.myRole = role;
    this.hudRole.textContent = role ? ROLE_LABEL[role] : '—';
    this.hudRole.style.color = role === 'timofey' ? '#8dc8ff' : role === 'kabiljon' ? '#ffb088' : '';
  }

  updateFromSnapshot(snapshot: RoomSnapshot): void {
    this.setRoomCode(snapshot.code);
    const tim = snapshot.players.find((p) => p.role === 'timofey');
    const kab = snapshot.players.find((p) => p.role === 'kabiljon');

    this.slotTimName.textContent = tim?.name ?? 'Ожидание...';
    this.slotKabName.textContent = kab?.name ?? 'Ожидание...';
    this.slotTimStatus.textContent = tim ? (tim.connected ? 'Подключён' : 'Отключился') : 'Свободно';
    this.slotKabStatus.textContent = kab ? (kab.connected ? 'Подключён' : 'Отключился') : 'Свободно';
    this.slotTimStatus.className = `slot-status ${tim ? (tim.connected ? 'ready' : 'off') : ''}`;
    this.slotKabStatus.className = `slot-status ${kab ? (kab.connected ? 'ready' : 'off') : ''}`;

    this.hudTimName.textContent = tim?.name ?? '—';
    this.hudKabName.textContent = kab?.name ?? '—';
    this.hudTimStatus.textContent = tim ? (tim.connected ? '' : '(нет связи)') : '';
    this.hudKabStatus.textContent = kab ? (kab.connected ? '' : '(нет связи)') : '';

    this.hudTimer.textContent = formatTime(snapshot.timerMsRemaining);
    this.hudTimer.classList.toggle('danger', snapshot.timerMsRemaining <= 15000 && snapshot.phase === 'playing');

    const phaseText = this.phaseText(snapshot);
    this.hudPhase.textContent = phaseText;

    if (snapshot.phase === 'waiting') {
      const hasBoth = Boolean(tim && kab);
      this.setWaitingMessage(
        hasBoth
          ? 'Оба игрока на месте. Нажми «Начать матч» (или игра стартует автоматически).'
          : 'Поделись кодом или ссылкой с другом. Первый — Тимофей, второй — Кабилджон.',
      );
      this.setBanner(null);
    } else if (snapshot.phase === 'countdown') {
      const sec = Math.max(1, Math.ceil((snapshot.countdownMs ?? 0) / 1000));
      this.setBanner(`Старт через ${sec}...`);
    } else if (snapshot.phase === 'paused') {
      this.setBanner('Пауза: ждём переподключение игрока...');
    } else if (snapshot.phase === 'playing') {
      this.setBanner(null);
    }

    const canStart = snapshot.phase === 'waiting' && Boolean(tim && kab);
    const startBtn = byId<HTMLButtonElement>('btn-start');
    startBtn.disabled = !canStart;
    startBtn.textContent = canStart ? 'Начать матч' : 'Ждём второго игрока...';
  }

  updateFromRoomPlayer(payload: RoomPlayerPayload): void {
    const tim = payload.players.find((p) => p.role === 'timofey');
    const kab = payload.players.find((p) => p.role === 'kabiljon');
    this.slotTimName.textContent = tim?.name ?? 'Ожидание...';
    this.slotKabName.textContent = kab?.name ?? 'Ожидание...';
    this.slotTimStatus.textContent = tim ? (tim.connected ? 'Подключён' : 'Отключился') : 'Свободно';
    this.slotKabStatus.textContent = kab ? (kab.connected ? 'Подключён' : 'Отключился') : 'Свободно';
    this.slotTimStatus.className = `slot-status ${tim ? (tim.connected ? 'ready' : 'off') : ''}`;
    this.slotKabStatus.className = `slot-status ${kab ? (kab.connected ? 'ready' : 'off') : ''}`;
    this.hudTimName.textContent = tim?.name ?? '—';
    this.hudKabName.textContent = kab?.name ?? '—';
    this.hudTimStatus.textContent = tim ? (tim.connected ? '' : '(нет связи)') : '';
    this.hudKabStatus.textContent = kab ? (kab.connected ? '' : '(нет связи)') : '';

    const hasBoth = Boolean(tim && kab);
    const startBtn = byId<HTMLButtonElement>('btn-start');
    startBtn.disabled = !(hasBoth && payload.phase === 'waiting');
    startBtn.textContent = hasBoth ? 'Начать матч' : 'Ждём второго игрока...';
  }

  private phaseText(snapshot: RoomSnapshot): string {
    switch (snapshot.phase) {
      case 'waiting':
        return 'Ожидание';
      case 'countdown':
        return 'Старт...';
      case 'playing':
        return 'Игра идёт';
      case 'paused':
        return 'Пауза';
      case 'finished':
        return 'Финиш';
      default:
        return '—';
    }
  }

  showGameOver(payload: GameOverPayload): void {
    const role = payload.winner;
    const winnerTitle = role === 'timofey' ? 'Тимофей победил!' : 'Кабилджон победил!';
    this.winnerTitle.textContent = winnerTitle;
    this.winnerTitle.className = `winner-title ${role}`;
    this.winnerReason.textContent = WIN_REASON_TEXT[payload.reason] ?? '';
    this.winnerName.textContent = payload.winnerName || ROLE_LABEL[role];
    this.showScreen('gameover');
    this.setBanner(null);
  }

  setStartPending(pending: boolean): void {
    const btn = byId<HTMLButtonElement>('btn-start');
    if (pending) {
      btn.disabled = true;
      btn.textContent = 'Запуск...';
    }
  }

  focusName(): void {
    this.nameInput.focus();
  }
}
