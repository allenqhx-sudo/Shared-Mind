import { GESTURES, GestureInterpreter } from './gesture-interpreter.js';

export const ROTATE_DELTA_DEAD_ZONE = 0.0018;
export const TWO_FIST_ROTATE_DEAD_ZONE = 0.0018;
export const MAX_TWO_FIST_MIDPOINT_JUMP = 0.16;
export const TWO_FIST_ZOOM_DEAD_ZONE = 0.006;
export const TWO_FIST_ZOOM_MAX_SAMPLE = 0.20;
const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const copy = p => point(p) ? { x: p.x, y: p.y } : null;

/** Camera event consumer for one-fist rotation and two-fist transform only. */
export class GestureInteractionController {
  constructor({ interpreter = new GestureInterpreter() } = {}) {
    this.interpreter = interpreter;
    this.previousCenter = null; this.previousDistance = null; this.previousTwoFistMidpoint = null;
    this.activeHandPairIds = []; this.cameraMode = null;
    this.lastObservation = null; this.lastNow = 0;
    this.debug = { mode: GESTURES.IDLE, hands: [], freshSample: false, rotationDx: 0, rotationDy: 0, zoomDelta: 0 };
  }

  stop(scene) {
    if (this.cameraMode) scene?.endHandCameraInteraction?.();
    this.cameraMode = null;
    this.previousCenter = null; this.previousDistance = null; this.previousTwoFistMidpoint = null;
    this.activeHandPairIds = [];
  }

  cancel(scene, reason = 'interaction cancelled') {
    this.stop(scene);
    const result = this.interpreter.update(this.lastObservation, this.lastNow, { enabled: false });
    this.debug = { ...result.diagnostics, frozen: true, reason,
      rotationDx: 0, rotationDy: 0, zoomDelta: 0,
      activeHandPairIds: [], twoFistRotationDx: 0, twoFistRotationDy: 0,
      mouseControlsEnabled: scene?.controls?.enabled ?? true, blockedReason: reason };
    return this.debug;
  }

  reset(scene) { return this.cancel(scene, 'reset'); }

  beginCamera(event, scene) {
    const kind = event.gesture === GESTURES.ONE_FIST_ROTATE ? 'rotate' : 'transform';
    this.previousCenter = copy(event.center);
    this.previousDistance = Number.isFinite(event.distance) && event.distance > 0 ? event.distance : null;
    if (kind === 'transform') {
      this.previousTwoFistMidpoint = copy(event.midpoint);
      this.activeHandPairIds = [...event.handIds].sort();
    }
    this.cameraMode = scene?.beginHandCameraInteraction?.(kind) === true ? kind : null;
  }

  update(observation, now, scene, { enabled = true, blockedReason = null } = {}) {
    this.lastObservation = observation || null;
    this.lastNow = Number.isFinite(now) ? now : this.lastNow;
    const allowed = enabled && !blockedReason;
    const result = this.interpreter.update(observation, now, { enabled: allowed });
    let rotationDx = 0, rotationDy = 0, zoomDelta = 0, twoFistRotationDx = 0, twoFistRotationDy = 0;
    if (!allowed) this.stop(scene);
    else for (const event of result.events) {
      if (event.type === 'end' || event.type === 'suspend') { this.stop(scene); continue; }
      const start = event.type === 'start', resume = event.type === 'resume';
      if (start || resume || !this.cameraMode) {
        this.stop(scene); this.beginCamera(event, scene); continue;
      }
      if (event.gesture === GESTURES.ONE_FIST_ROTATE && this.cameraMode === 'rotate' && point(event.center)) {
        const previous = this.previousCenter;
        this.previousCenter = copy(event.center);
        if (!previous) continue;
        const dx = event.center.x - previous.x, dy = event.center.y - previous.y;
        rotationDx = Math.abs(dx) > ROTATE_DELTA_DEAD_ZONE ? dx : 0;
        rotationDy = Math.abs(dy) > ROTATE_DELTA_DEAD_ZONE ? dy : 0;
        if (rotationDx || rotationDy) scene.rotateByHandDelta(rotationDx, rotationDy);
      } else if (event.gesture === GESTURES.TWO_FIST_TRANSFORM && this.cameraMode === 'transform') {
        const pair = [...event.handIds].sort(), midpoint = copy(event.midpoint);
        if (pair.length !== this.activeHandPairIds.length || pair.some((id, index) => id !== this.activeHandPairIds[index])) {
          this.activeHandPairIds = pair; this.previousTwoFistMidpoint = midpoint;
          this.previousDistance = Number.isFinite(event.distance) && event.distance > 0 ? event.distance : null;
          continue;
        }
        const previous = this.previousDistance;
        this.previousDistance = Number.isFinite(event.distance) && event.distance > 0 ? event.distance : null;
        if (previous > 0 && this.previousDistance !== null) {
          const delta = Math.log(this.previousDistance / previous);
          if (Number.isFinite(delta) && Math.abs(delta) <= TWO_FIST_ZOOM_MAX_SAMPLE && Math.abs(delta) > TWO_FIST_ZOOM_DEAD_ZONE) zoomDelta = delta;
        }
        const previousMidpoint = this.previousTwoFistMidpoint;
        this.previousTwoFistMidpoint = midpoint;
        if (midpoint && previousMidpoint) {
          const dx = midpoint.x - previousMidpoint.x, dy = midpoint.y - previousMidpoint.y;
          if (Math.hypot(dx, dy) <= MAX_TWO_FIST_MIDPOINT_JUMP) {
            twoFistRotationDx = Math.abs(dx) > TWO_FIST_ROTATE_DEAD_ZONE ? dx : 0;
            twoFistRotationDy = Math.abs(dy) > TWO_FIST_ROTATE_DEAD_ZONE ? dy : 0;
          }
        }
        if (twoFistRotationDx || twoFistRotationDy || zoomDelta) scene.transformByTwoFists({ rotationDx: twoFistRotationDx, rotationDy: twoFistRotationDy, zoomDelta });
      }
    }
    this.debug = { ...result.diagnostics,
      frozen: !allowed || result.diagnostics.frozen,
      reason: blockedReason || (!enabled ? 'hand interaction disabled' : result.diagnostics.reason),
      rotationDx, rotationDy, zoomDelta, twoFistRotationDx, twoFistRotationDy,
      activeHandPairIds: [...this.activeHandPairIds],
      mouseControlsEnabled: scene?.controls?.enabled ?? !this.cameraMode,
      blockedReason: blockedReason || (!enabled ? 'hand interaction disabled' : null) };
    return this.debug;
  }
}
