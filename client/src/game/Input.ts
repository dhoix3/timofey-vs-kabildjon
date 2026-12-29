export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  pointerLocked: boolean;
}

export interface MoveAxes {
  dirX: number;
  dirZ: number;
  run: boolean;
}

export class KeyboardInput {
  readonly state: InputState = {
    up: false,
    down: false,
    left: false,
    right: false,
    run: false,
    pointerLocked: false,
  };

  private canvas: HTMLCanvasElement;
  private onPointerLockChange?: (locked: boolean) => void;
  private yaw = 0;
  private pitch = 0;
  private readonly pitchLimit = 1.1;

  constructor(canvas: HTMLCanvasElement, onPointerLockChange?: (locked: boolean) => void) {
    this.canvas = canvas;
    this.onPointerLockChange = onPointerLockChange;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    this.canvas.addEventListener('click', () => {
      // Only request pointer lock on non-touch desktop usage
      if (window.matchMedia('(pointer: coarse)').matches) return;
      if (document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock?.();
      }
    });
    window.addEventListener('blur', this.reset);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    window.removeEventListener('blur', this.reset);
  }

  private handlePointerLockChange = () => {
    this.state.pointerLocked = document.pointerLockElement === this.canvas;
    this.onPointerLockChange?.(this.state.pointerLocked);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.isFormTarget(e.target)) return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.state.up = true;
        e.preventDefault();
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.state.down = true;
        e.preventDefault();
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.state.left = true;
        e.preventDefault();
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.state.right = true;
        e.preventDefault();
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.state.run = true;
        break;
      default:
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.state.up = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.state.down = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.state.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.state.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.state.run = false;
        break;
      default:
        break;
    }
  };

  private isFormTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'button' || el.isContentEditable;
  }

  reset = () => {
    this.state.up = false;
    this.state.down = false;
    this.state.left = false;
    this.state.right = false;
    this.state.run = false;
  };

  getAxes(): MoveAxes {
    const x = (this.state.right ? 1 : 0) - (this.state.left ? 1 : 0);
    const z = (this.state.up ? 1 : 0) - (this.state.down ? 1 : 0);
    const len = Math.hypot(x, z);
    return {
      dirX: len > 0 ? x / len : 0,
      dirZ: len > 0 ? z / len : 0,
      run: this.state.run,
    };
  }

  getYaw(): number {
    return this.yaw;
  }

  getPitch(): number {
    return this.pitch;
  }

  setYaw(yaw: number): void {
    this.yaw = yaw;
  }

  addLookDelta(dx: number, dy: number): void {
    // Mouse/touch delta in pixels
    const sensitivity = 0.0032;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    this.pitch = Math.max(-this.pitchLimit, Math.min(this.pitchLimit, this.pitch));
  }

  attachMouseLook(): void {
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.addLookDelta(e.movementX, e.movementY);
    });
  }
}
