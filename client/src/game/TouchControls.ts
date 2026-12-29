import type { MoveAxes } from './Input';

interface StickState {
  active: boolean;
  pointerId: number | null;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
}

export class TouchControls {
  private zone: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;
  private lookZone: HTMLElement;
  private runButton: HTMLButtonElement;

  private stick: StickState = { active: false, pointerId: null, startX: 0, startY: 0, dx: 0, dy: 0 };
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private runActive = false;
  private runPointerId: number | null = null;

  private readonly maxRadius = 44;

  onLookDelta?: (dx: number, dy: number) => void;

  constructor(opts: {
    zone: HTMLElement;
    base: HTMLElement;
    knob: HTMLElement;
    lookZone: HTMLElement;
    runButton: HTMLButtonElement;
    onLookDelta?: (dx: number, dy: number) => void;
  }) {
    this.zone = opts.zone;
    this.base = opts.base;
    this.knob = opts.knob;
    this.lookZone = opts.lookZone;
    this.runButton = opts.runButton;
    this.onLookDelta = opts.onLookDelta;
    this.bind();
  }

  private bind(): void {
    this.zone.addEventListener('pointerdown', this.onStickDown);
    this.zone.addEventListener('pointermove', this.onStickMove);
    this.zone.addEventListener('pointerup', this.onStickUp);
    this.zone.addEventListener('pointercancel', this.onStickUp);
    this.zone.addEventListener('lostpointercapture', this.onStickUp);

    this.lookZone.addEventListener('pointerdown', this.onLookDown);
    this.lookZone.addEventListener('pointermove', this.onLookMove);
    this.lookZone.addEventListener('pointerup', this.onLookUp);
    this.lookZone.addEventListener('pointercancel', this.onLookUp);
    this.lookZone.addEventListener('lostpointercapture', this.onLookUp);

    this.runButton.addEventListener('pointerdown', this.onRunDown);
    this.runButton.addEventListener('pointerup', this.onRunUp);
    this.runButton.addEventListener('pointercancel', this.onRunUp);
    this.runButton.addEventListener('lostpointercapture', this.onRunUp);
    this.runButton.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onStickDown = (e: PointerEvent) => {
    e.preventDefault();
    this.zone.setPointerCapture(e.pointerId);
    this.stick.active = true;
    this.stick.pointerId = e.pointerId;
    const rect = this.base.getBoundingClientRect();
    this.stick.startX = rect.left + rect.width / 2;
    this.stick.startY = rect.top + rect.height / 2;
    this.updateStick(e.clientX, e.clientY);
  };

  private onStickMove = (e: PointerEvent) => {
    if (!this.stick.active || e.pointerId !== this.stick.pointerId) return;
    e.preventDefault();
    this.updateStick(e.clientX, e.clientY);
  };

  private onStickUp = (e: PointerEvent) => {
    if (e.pointerId !== this.stick.pointerId) return;
    e.preventDefault();
    this.stick.active = false;
    this.stick.pointerId = null;
    this.stick.dx = 0;
    this.stick.dy = 0;
    this.knob.style.transform = 'translate(-50%, -50%)';
  };

  private updateStick(clientX: number, clientY: number): void {
    const dx = clientX - this.stick.startX;
    const dy = clientY - this.stick.startY;
    const dist = Math.hypot(dx, dy);
    const clamped = dist > this.maxRadius ? this.maxRadius / dist : 1;
    const ndx = dx * clamped;
    const ndy = dy * clamped;
    this.stick.dx = ndx / this.maxRadius;
    this.stick.dy = ndy / this.maxRadius;
    this.knob.style.transform = `translate(calc(-50% + ${ndx}px), calc(-50% + ${ndy}px))`;
  }

  private onLookDown = (e: PointerEvent) => {
    e.preventDefault();
    this.lookZone.setPointerCapture(e.pointerId);
    this.lookPointerId = e.pointerId;
    this.lookLastX = e.clientX;
    this.lookLastY = e.clientY;
  };

  private onLookMove = (e: PointerEvent) => {
    if (this.lookPointerId !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - this.lookLastX;
    const dy = e.clientY - this.lookLastY;
    this.lookLastX = e.clientX;
    this.lookLastY = e.clientY;
    // touch look feels better with a bit higher gain
    this.onLookDelta?.(dx * 1.6, dy * 1.2);
  };

  private onLookUp = (e: PointerEvent) => {
    if (this.lookPointerId !== e.pointerId) return;
    e.preventDefault();
    this.lookPointerId = null;
  };

  private onRunDown = (e: PointerEvent) => {
    e.preventDefault();
    this.runButton.setPointerCapture(e.pointerId);
    this.runPointerId = e.pointerId;
    this.runActive = true;
    this.runButton.classList.add('active');
  };

  private onRunUp = (e: PointerEvent) => {
    if (this.runPointerId !== e.pointerId) return;
    e.preventDefault();
    this.runActive = false;
    this.runPointerId = null;
    this.runButton.classList.remove('active');
  };

  getAxes(): MoveAxes {
    // Stick: up is negative dy. Forward is +dirZ.
    const dirX = this.stick.dx;
    const dirZ = -this.stick.dy;
    const len = Math.hypot(dirX, dirZ);
    const dead = 0.12;
    if (len < dead) return { dirX: 0, dirZ: 0, run: this.runActive };
    return {
      dirX: dirX / (len || 1),
      dirZ: dirZ / (len || 1),
      run: this.runActive,
    };
  }

  isActive(): boolean {
    return this.stick.active || this.lookPointerId !== null || this.runActive;
  }
}

export function isTouchDevice(): boolean {
  return window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}
