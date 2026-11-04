import { HandTracker } from './hand-tracker.js';
import { GestureInterpreter, GESTURES } from './gesture-interpreter.js';
import { GestureInteractionController } from './gesture-interaction-controller.js';

export const DEBUG_HAND_CONTROL = true;
export const SHOW_WEBCAM_PREVIEW_DEFAULT = true;
const DEBUG_INTERVAL_MS = 100;
const BONES = [
  ['wrist', 'thumb_cmc', 'thumb_mcp', 'thumb_ip', 'thumb_tip'],
  ['wrist', 'index_finger_mcp', 'index_finger_pip', 'index_finger_dip', 'index_finger_tip'],
  ['index_finger_mcp', 'middle_finger_mcp', 'middle_finger_pip', 'middle_finger_dip', 'middle_finger_tip'],
  ['middle_finger_mcp', 'ring_finger_mcp', 'ring_finger_pip', 'ring_finger_dip', 'ring_finger_tip'],
  ['ring_finger_mcp', 'pinky_finger_mcp', 'pinky_finger_pip', 'pinky_finger_dip', 'pinky_finger_tip'],
  ['wrist', 'pinky_finger_mcp'],
];
const emptyDebug = reason => ({ mode: GESTURES.IDLE, hands: [], rotationDx: 0, rotationDy: 0,
  zoomDelta: 0, primaryHandId: null, blockedReason: reason || null });
const finitePoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);
const number = (value, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : '—';

// One shared classification feeds the existing fist camera controls.
export class HandController {
  constructor(root) {
    this.root = root;
    this.scene = null;
    this.disposed = false;
    this.listeners = [];
    this.showDebug = SHOW_WEBCAM_PREVIEW_DEFAULT;
    this.lastDebugRender = -Infinity;
    this.debugState = emptyDebug();
    this.statusState = { enabled: false, phase: 'disabled', webcamStatus: 'Stopped', modelStatus: 'Not loaded', fps: 0, session: 0 };
    this.observation = { timestamp: null, sequence: 0, hands: [] };
    this.interpreter = new GestureInterpreter();
    this.interaction = new GestureInteractionController({ interpreter: this.interpreter });
    this.panel = document.createElement('aside');
    this.panel.className = 'hand-control-panel';
    this.panel.setAttribute('aria-label', 'Hand controls');
    this.panel.innerHTML = `
      <button id="enable-hand-control" type="button">Enable Hand Control</button>
      <button id="disable-hand-control" type="button" hidden>Disable Hand Control</button>
      <p class="hand-control-copy">Make one fist and move it to rotate.<br>Open your hand to release the view.</p>
      <p class="hand-control-copy">Make two fists.<br>Move them together to rotate, and change their distance to zoom.</p>
      <p class="hand-control-copy">Click a Thought Goo with the mouse to view its information.</p>
      <p class="hand-control-copy">Camera processing stays on this device.<br>No recording or uploads.</p>
      <p id="hand-model-status" class="hand-control-copy" role="status" aria-live="polite">Mouse controls remain available.</p>
      <button id="toggle-hand-debug" type="button" hidden aria-controls="hand-debug" aria-expanded="true">Hide Camera Debug</button>
      <div id="hand-debug" class="hand-debug" hidden>
        <div class="hand-preview">
          <video id="hand-video" muted playsinline width="640" height="480" aria-label="Mirrored local camera preview"></video>
          <canvas id="hand-landmarks" width="480" height="360" aria-hidden="true"></canvas>
        </div>
        <pre id="hand-metrics" class="hand-metrics"></pre>
      </div>`;
    root.append(this.panel);
    const find = id => this.panel.querySelector(`#${id}`);
    this.enableButton = find('enable-hand-control');
    this.disableButton = find('disable-hand-control');
    this.debugButton = find('toggle-hand-debug');
    this.statusElement = find('hand-model-status');
    this.debugElement = find('hand-debug');
    this.video = find('hand-video');
    this.video.muted = true;
    this.overlay = find('hand-landmarks');
    this.metrics = find('hand-metrics');
    this.debugElement.style.overflowY = 'auto';
    this.debugElement.style.pointerEvents = 'auto';
    for (const element of [this.enableButton, this.disableButton, this.debugButton, this.debugElement]) {
      this.listen(element, 'pointerdown', event => event.stopPropagation());
    }
    this.tracker = new HandTracker({ video: this.video,
      onObservation: observation => {
        if (this.disposed) return;
        this.observation = observation;
        this.observationNeedsRender = true;
        if (!this.scene) this.render();
      },
      onStatus: status => {
        if (this.disposed) return;
        const changed = ['enabled', 'phase', 'error', 'modelStatus', 'webcamStatus'].some(key => status[key] !== this.statusState[key]);
        this.statusState = status;
        if (!status.enabled || status.phase === 'error') this.cancel('Hand control inactive');
        if (changed) this.render();
      },
      onError: () => {
        // The tracker already logs the technical error and publishes the readable status.
        this.cancel('Hand tracking failed');
        this.render();
      },
    });
    this.statusState = this.tracker.getStatus();
    this.observation = this.tracker.getObservation();
    this.listen(this.enableButton, 'click', () => { void this.enable(); });
    this.listen(this.disableButton, 'click', () => this.disable());
    this.listen(this.debugButton, 'click', () => { this.showDebug = !this.showDebug; this.render(); });
    this.listen(window, 'resize', () => this.render());
    this.listen(window, 'blur', () => this.cancel('Window unfocused'));
    this.listen(window, 'pagehide', () => this.disable());
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.disable('Hand control paused while this page was hidden.');
    });
    this.authObserver = new MutationObserver(() => {
      if (this.root.hidden) this.disable();
    });
    this.authObserver.observe(root, { attributes: true, attributeFilter: ['hidden'] });
    this.render();
  }

  listen(target, event, listener, options) {
    target.addEventListener(event, listener, options);
    this.listeners.push(() => target.removeEventListener(event, listener, options));
  }

  async enable() {
    if (this.disposed || this.root.hidden || this.tracker.getStatus().enabled) return;
    this.showDebug = SHOW_WEBCAM_PREVIEW_DEFAULT;
    this.interactionError = null;
    try {
      this.cancel('Starting hand tracking');
      await this.tracker.enable();
    } catch (error) { this.failInteraction(error); }
  }

  cancel(reason = 'Hand interaction canceled') {
    const debug = this.scene ? this.interaction.cancel(this.scene, reason) : null;
    if (!this.scene) this.interpreter.reset();
    this.debugState = debug || emptyDebug(reason);
  }

  disable(message) {
    if (this.disposed) return;
    this.cancel('Hand control disabled');
    this.tracker.disable(message);
    this.statusState = this.tracker.getStatus();
    this.observation = this.tracker.getObservation();
    this.render();
  }

  update(scene, now) {
    if (this.disposed) return;
    this.scene = scene;
    try {
      this.statusState = this.tracker.getStatus();
      this.observation = this.tracker.getObservation();
      const availability = scene.getHandInteractionAvailability(now);
      const ready = this.statusState.enabled && this.statusState.phase === 'ready';
      this.debugState = this.interaction.update(this.observation, now, scene, {
        enabled: ready && availability.enabled,
        blockedReason: availability.blockedReason || (!ready ? 'Hand tracking is not ready' : null),
      });
      if (this.statusState.enabled && (this.observationNeedsRender || now - this.lastDebugRender >= DEBUG_INTERVAL_MS)) {
        this.lastDebugRender = now;
        this.observationNeedsRender = false;
        this.render();
      }
      return this.debugState;
    } catch (error) {
      this.failInteraction(error);
      return this.debugState;
    }
  }

  failInteraction(error) {
    console.error('Hand interaction failed', error);
    this.interactionError = 'Hand interaction stopped. Mouse controls remain available. Disable and enable to retry.';
    try { this.cancel('Hand interaction failed'); }
    catch (cleanupError) { console.warn('Could not clear the hand interaction', cleanupError); }
    this.tracker.disable(this.interactionError);
    this.statusState = this.tracker.getStatus();
    this.observation = this.tracker.getObservation();
    this.render();
  }

  getState() {
    const tracker = this.tracker?.getStatus() || this.statusState;
    const observation = this.tracker?.getObservation() || this.observation;
    return { tracker, observation, interaction: this.debugState,
      enabled: tracker.enabled, phase: tracker.phase, fps: tracker.fps, session: tracker.session,
      ml5Version: tracker.ml5Version, hands: observation.hands, mode: this.debugState.mode };
  }

  render() {
    if (this.disposed || !this.video) return;
    const state = this.getState(), status = state.tracker, debug = state.interaction;
    this.enableButton.hidden = status.enabled;
    this.disableButton.hidden = !status.enabled;
    this.debugButton.hidden = !status.enabled || !DEBUG_HAND_CONTROL;
    this.debugElement.hidden = !status.enabled || !DEBUG_HAND_CONTROL || !this.showDebug;
    this.debugButton.textContent = this.showDebug ? 'Hide Camera Debug' : 'Show Camera Debug';
    this.debugButton.setAttribute('aria-expanded', String(this.showDebug));
    this.statusElement.textContent = status.error || this.interactionError || ({ requesting: 'Requesting camera...', loading: 'Loading hand model...',
      ready: 'Hand control ready', error: 'Hand control could not start. Mouse controls remain available.',
      disabled: 'Mouse controls remain available.' }[status.phase] || 'Mouse controls remain available.');
    const diagnosticHands = new Map((debug.hands || []).map(hand => [hand.id, hand]));
    if (this.debugElement.hidden) {
      this.overlay.getContext('2d')?.clearRect(0, 0, this.overlay.width, this.overlay.height);
      return;
    }
    this.debugElement.style.maxHeight = `${Math.max(90, window.innerHeight - this.debugElement.getBoundingClientRect().top - 16)}px`;
    this.metrics.textContent = [
      `ml5 version: ${status.ml5Version || '—'}`,
      `Webcam status: ${status.webcamStatus || '—'}`,
      `HandPose FPS: ${number(status.fps, 1)}`,
      `Detected hands: ${state.hands.length}`,
      ...(debug.hands || []).map(hand => `${hand.id}: fist ${Boolean(hand.isClearFullFist)}`),
      `Current gesture: ${debug.mode || GESTURES.IDLE}`,
      `One-fist dx / dy: ${number(debug.rotationDx)} / ${number(debug.rotationDy)}`,
      `Two-fist midpoint dx / dy: ${number(debug.twoFistRotationDx)} / ${number(debug.twoFistRotationDy)}`,
      `Two-fist distance: ${number(debug.twoFistDistance)}`,
      `Zoom delta: ${number(debug.zoomDelta)}`,
      `OrbitControls: ${(this.scene?.controls.enabled ?? debug.mouseControlsEnabled ?? true) ? 'enabled' : 'disabled'}`,
    ].join('\n');
    this.drawLandmarks(state.hands, diagnosticHands);
  }

  drawLandmarks(hands, diagnostics) {
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return;
    const width = this.overlay.width, height = this.overlay.height;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = 2; ctx.font = '12px sans-serif';
    const circle = (point, radius) => {
      if (!finitePoint(point)) return;
      ctx.beginPath(); ctx.arc(point.x * width, point.y * height, radius, 0, Math.PI * 2); ctx.stroke();
    };
    for (const hand of hands) {
      const points = new Map((hand.keypoints || []).map(point => [point.name, point]));
      for (const chain of BONES) {
        ctx.beginPath(); let previous = false;
        for (const name of chain) {
          const point = points.get(name);
          if (finitePoint(point)) ctx[previous ? 'lineTo' : 'moveTo'](point.x * width, point.y * height);
          previous = finitePoint(point);
        }
        ctx.stroke();
      }
      for (const point of points.values()) circle(point, 2);
      const info = diagnostics.get(hand.id);
      circle(hand.center, 8); circle(hand.indexTip, 5);
      if (finitePoint(hand.center)) ctx.fillText(`${hand.id}${info?.fist ? ' FIST' : ''}`,
        hand.center.x * width + 10, hand.center.y * height);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.cancel('Hand controls disposed');
    this.tracker.dispose();
    this.disposed = true;
    this.authObserver.disconnect();
    this.listeners.forEach(remove => remove());
    this.panel.remove();
  }
}

const root = document.querySelector('#space');
let sharedController = root ? new HandController(root) : null;

export function updateHandInteractions(scene, now) { return sharedController?.update(scene, now); }
export function cancelHandInteraction(scene, reason) {
  if (!sharedController) return;
  if (scene) sharedController.scene = scene;
  sharedController.cancel(reason);
}
export function disposeHandController(scene) {
  if (!sharedController || (scene && sharedController.scene && sharedController.scene !== scene)) return;
  sharedController.dispose(); sharedController = null;
}
if (DEBUG_HAND_CONTROL) {
  window.getHandControlState = () => sharedController ? structuredClone(sharedController.getState()) : null;
}
