import * as THREE from 'three';

export class CameraFollow {
  private camera: THREE.PerspectiveCamera;
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private initialized = false;

  // tuning
  distance = 5.2;
  height = 2.6;
  lookHeight = 1.2;
  shoulder = 0.0;
  posLerp = 0.12;
  lookLerp = 0.18;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  resetBehind(target: THREE.Vector3, yaw: number): void {
    const desired = this.computeDesiredPosition(target, yaw, 0);
    const look = this.computeLookTarget(target);
    this.currentPos.copy(desired);
    this.currentLook.copy(look);
    this.camera.position.copy(desired);
    this.camera.lookAt(look);
    this.initialized = true;
  }

  update(target: THREE.Vector3, yaw: number, pitch: number, dt: number): void {
    if (!this.initialized) {
      this.resetBehind(target, yaw);
      return;
    }
    // Frame-rate independent smoothing
    const posAlpha = 1 - Math.pow(1 - this.posLerp, dt * 60);
    const lookAlpha = 1 - Math.pow(1 - this.lookLerp, dt * 60);

    const desired = this.computeDesiredPosition(target, yaw, pitch);
    const look = this.computeLookTarget(target);

    this.currentPos.lerp(desired, clamp01(posAlpha));
    this.currentLook.lerp(look, clamp01(lookAlpha));

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  private computeDesiredPosition(target: THREE.Vector3, yaw: number, pitch: number): THREE.Vector3 {
    // Camera behind player based on yaw. yaw=0 faces +Z, so behind is -Z.
    const behindX = -Math.sin(yaw) * this.distance;
    const behindZ = -Math.cos(yaw) * this.distance;
    const pitchLift = pitch * 1.2;
    return new THREE.Vector3(
      target.x + behindX + this.shoulder * Math.cos(yaw),
      target.y + this.height + pitchLift,
      target.z + behindZ - this.shoulder * Math.sin(yaw),
    );
  }

  private computeLookTarget(target: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3(target.x, target.y + this.lookHeight, target.z);
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
