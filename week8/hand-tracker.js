// Camera observations only. Gesture interpretation and scene interaction live elsewhere.
export const ML5_URL = 'https://unpkg.com/ml5@1.4.0/dist/ml5.min.js';
export const CENTER_SMOOTHING = 0.40;
export const FINGERTIP_SMOOTHING = 0.38;
const ASSOCIATION_HISTORY_MS = 1200;
const MAX_ASSOCIATION_DISTANCE = 0.48;
const CAMERA_TIMEOUT_MS = 45000;
const MODEL_TIMEOUT_MS = 90000;
const DETECTION_TIMEOUT_MS = 30000;
const NAMES = [
  'wrist', 'thumb_cmc', 'thumb_mcp', 'thumb_ip', 'thumb_tip',
  'index_finger_mcp', 'index_finger_pip', 'index_finger_dip', 'index_finger_tip',
  'middle_finger_mcp', 'middle_finger_pip', 'middle_finger_dip', 'middle_finger_tip',
  'ring_finger_mcp', 'ring_finger_pip', 'ring_finger_dip', 'ring_finger_tip',
  'pinky_finger_mcp', 'pinky_finger_pip', 'pinky_finger_dip', 'pinky_finger_tip',
];
const FIELDS = ['wrist', 'thumbCmc', 'thumbMcp', 'thumbIp', 'thumbTip',
  'indexMcp', 'indexPip', 'indexDip', 'indexTip', 'middleMcp', 'middlePip', 'middleDip', 'middleTip',
  'ringMcp', 'ringPip', 'ringDip', 'ringTip', 'pinkyMcp', 'pinkyPip', 'pinkyDip', 'pinkyTip'];
const PALM_NAMES = ['wrist', 'index_finger_mcp', 'middle_finger_mcp', 'ring_finger_mcp', 'pinky_finger_mcp'];
const validPoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);
const clamp = value => Math.max(0, Math.min(1, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const copyPoint = point => point ? { ...point } : null;
const canonicalName = name => typeof name === 'string' ? name.replace(/^pinky_(?!finger_)/, 'pinky_finger_') : '';
const smoothPoint = (previous, point, alpha) => !point ? null : !previous ? copyPoint(point) :
  { ...point, x: previous.x + (point.x - previous.x) * alpha, y: previous.y + (point.y - previous.y) * alpha };
const confidenceOf = value => Number.isFinite(value?.confidence) ? value.confidence : Number.isFinite(value?.score) ? value.score : null;

function handednessOf(hand) {
  let value = hand?.handedness;
  if (Array.isArray(value)) value = value[0];
  if (value && typeof value === 'object') value = value.label || value.categoryName || value.displayName;
  return typeof value === 'string' ? value : null;
}

function parseHand(hand, width, height) {
  if (!hand || !Array.isArray(hand.keypoints)) return null;
  const pixels = new Map();
  hand.keypoints.forEach((point, index) => {
    if (!validPoint(point)) return;
    const name = canonicalName(point.name) || NAMES[index];
    if (NAMES.includes(name)) pixels.set(name, point);
  });
  const palm = PALM_NAMES.map(name => pixels.get(name)).filter(Boolean);
  if (palm.length < 2 || !palm.some(point => distance(point, palm[0]) > 0.000001)) return null;
  const mirror = point => {
    const normalized = { x: clamp(1 - point.x / width), y: clamp(point.y / height) };
    const confidence = confidenceOf(point);
    if (confidence !== null) normalized.confidence = confidence;
    return normalized;
  };
  const center = mirror({ x: palm.reduce((sum, point) => sum + point.x, 0) / palm.length,
    y: palm.reduce((sum, point) => sum + point.y, 0) / palm.length });
  const widthPixels = pixels.has('index_finger_mcp') && pixels.has('pinky_finger_mcp') ?
    distance(pixels.get('index_finger_mcp'), pixels.get('pinky_finger_mcp')) : null;
  const lengthPixels = pixels.has('wrist') && pixels.has('middle_finger_mcp') ?
    distance(pixels.get('wrist'), pixels.get('middle_finger_mcp')) : null;
  const scalePixels = Math.max(widthPixels || 0, lengthPixels || 0);
  const points = new Map([...pixels].map(([name, point]) => [name, mirror(point)]));
  return { center, points, handedness: handednessOf(hand), confidence: confidenceOf(hand),
    palmWidth: widthPixels > 0 ? widthPixels / width : null,
    palmScale: scalePixels > 0 ? scalePixels / width : null };
}

function observationOf(track) {
  const hand = { id: track.id, handedness: track.handedness, present: true,
    center: copyPoint(track.center), rawCenter: copyPoint(track.raw.center),
    palmWidth: track.raw.palmWidth, palmScale: track.raw.palmScale, keypoints: [], rawLandmarks: {} };
  if (track.raw.confidence !== null) hand.confidence = track.raw.confidence;
  for (let index = 0; index < NAMES.length; index++) {
    const name = NAMES[index], field = FIELDS[index], raw = track.raw.points.get(name);
    const point = name === 'thumb_tip' ? track.thumbTip : name === 'index_finger_tip' ? track.indexTip : raw;
    hand[field] = copyPoint(point); hand.rawLandmarks[field] = copyPoint(raw);
    if (point) hand.keypoints.push({ name, ...point });
  }
  return hand;
}

/** Numeric observations only. Absent detections never produce synthetic hands. */
export class HandObservationTracker {
  constructor() { this.reset(); }

  reset() {
    this.tracks = new Map(); this.nextId = 1; this.sequence = 0; this.lastNow = 0;
    this.state = { timestamp: null, sequence: 0, width: 0, height: 0, hands: [] };
    return this.state;
  }

  associationCost(track, raw) {
    const centerDistance = distance(track.raw.center, raw.center);
    if (centerDistance > MAX_ASSOCIATION_DISTANCE) return Infinity;
    const oldTip = track.raw.points.get('index_finger_tip'), newTip = raw.points.get('index_finger_tip');
    const tipDifference = oldTip && newTip ? Math.hypot((oldTip.x - track.raw.center.x) - (newTip.x - raw.center.x),
      (oldTip.y - track.raw.center.y) - (newTip.y - raw.center.y)) : 0;
    const scaleDifference = raw.palmWidth > 0 && track.raw.palmWidth > 0 ?
      Math.min(1, Math.abs(Math.log(raw.palmWidth / track.raw.palmWidth))) : 0;
    const labelPenalty = track.handedness && raw.handedness && track.handedness !== raw.handedness ? 0.14 : 0;
    return centerDistance + tipDifference * 0.12 + scaleDifference * 0.04 + labelPenalty;
  }

  associate(rawHands) {
    const tracks = [...this.tracks.values()];
    let best = [], bestCost = Infinity;
    const visit = (index, selected, used, cost) => {
      if (index === rawHands.length) {
        if (cost < bestCost) { bestCost = cost; best = [...selected]; }
        return;
      }
      for (const track of tracks) {
        if (used.has(track.id)) continue;
        const score = this.associationCost(track, rawHands[index]);
        if (!Number.isFinite(score)) continue;
        used.add(track.id); selected.push(track);
        visit(index + 1, selected, used, cost + score);
        selected.pop(); used.delete(track.id);
      }
      selected.push(null); visit(index + 1, selected, used, cost + 0.55); selected.pop();
    };
    visit(0, [], new Set(), 0);
    return best;
  }

  update(results, { width, height, now = this.lastNow } = {}) {
    now = Math.max(this.lastNow, Number.isFinite(now) ? now : this.lastNow); this.lastNow = now;
    for (const [id, track] of this.tracks) if (now - track.lastSeen > ASSOCIATION_HISTORY_MS) this.tracks.delete(id);
    const validDimensions = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0;
    const list = Array.isArray(results) ? results : Array.isArray(results?.hands) ? results.hands : [];
    const rawHands = validDimensions ? list.map(hand => parseHand(hand, width, height)).filter(Boolean).slice(0, 2) : [];
    const assignments = this.associate(rawHands);
    const previouslyPresent = new Set([...this.tracks.values()].filter(track => track.present).map(track => track.id));
    for (const track of this.tracks.values()) track.present = false;
    const detected = [];
    rawHands.forEach((raw, index) => {
      let track = assignments[index];
      if (!track) {
        const order = this.nextId++; track = { id: `hand-${order}`, order, handedness: null };
        this.tracks.set(track.id, track);
      }
      const previous = previouslyPresent.has(track.id) ? track : null;
      track.center = smoothPoint(previous?.center, raw.center, CENTER_SMOOTHING);
      track.thumbTip = smoothPoint(previous?.thumbTip, raw.points.get('thumb_tip'), FINGERTIP_SMOOTHING);
      track.indexTip = smoothPoint(previous?.indexTip, raw.points.get('index_finger_tip'), FINGERTIP_SMOOTHING);
      track.handedness = raw.handedness || track.handedness || null;
      track.raw = raw; track.lastSeen = now; track.present = true;
      detected.push(track);
    });
    const retired = [...this.tracks.values()].filter(track => !track.present).sort((a, b) => b.lastSeen - a.lastSeen);
    for (const track of retired.slice(2)) this.tracks.delete(track.id);
    this.state = { timestamp: now, sequence: ++this.sequence,
      width: validDimensions ? width : 0, height: validDimensions ? height : 0,
      hands: detected.sort((a, b) => a.order - b.order).map(observationOf) };
    return this.state;
  }
}

let libraryPromise;
function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })])
    .finally(() => clearTimeout(timer));
}

function loadLibrary() {
  if (typeof globalThis.ml5?.handPose === 'function' && globalThis.ml5.version === '1.4.0') return Promise.resolve(globalThis.ml5);
  if (!libraryPromise) {
    libraryPromise = new Promise((resolve, reject) => {
      // The library script is the only element this module creates. All UI and
      // the native video belong to the facade.
      const script = document.createElement('script'); script.src = ML5_URL; script.async = true;
      const timer = setTimeout(() => fail(new Error('Hand tracking library download timed out.')), 30000);
      const fail = error => { clearTimeout(timer); script.remove(); reject(error); };
      script.onload = () => {
        clearTimeout(timer);
        if (typeof globalThis.ml5?.handPose === 'function' && globalThis.ml5.version === '1.4.0') resolve(globalThis.ml5);
        else fail(new Error('Expected ml5 1.4.0 could not be loaded.'));
      };
      script.onerror = () => fail(new Error('Could not download the hand tracking library.'));
      document.head.append(script);
    }).catch(error => { libraryPromise = null; throw error; });
  }
  return libraryPromise;
}

function stopTracks(stream) { stream?.getTracks().forEach(track => track.stop()); }
function readableError(error) {
  if (['NotAllowedError', 'PermissionDeniedError'].includes(error?.name)) return 'Camera permission was denied. Mouse controls still work.';
  if (error?.name === 'NotFoundError') return 'No camera was found. Mouse controls still work.';
  if (error?.name === 'NotReadableError') return 'Camera is unavailable or in use. Close other camera apps and retry.';
  return error?.message || 'Hand control could not start. Mouse controls still work.';
}

/** Native capture/model lifecycle. No gesture, rendering, storage, or backend logic. */
export class HandTracker {
  constructor({ video, onObservation = () => {}, onStatus = () => {}, onError = () => {} }) {
    if (!video) throw new Error('HandTracker requires a native video element.');
    this.video = video; this.onObservation = onObservation; this.onStatus = onStatus; this.onError = onError;
    this.numeric = new HandObservationTracker(); this.enabled = false; this.disposed = false; this.generation = 0;
    this.phase = 'disabled'; this.webcamStatus = 'Off'; this.modelStatus = 'Not loaded'; this.ml5Version = null;
    this.error = null; this.message = 'Hand control disabled.'; this.fps = 0; this.lastFrame = null;
    this.stream = null; this.modelSession = null; this.retirement = Promise.resolve(); this.watchdog = null;
    this.latest = this.wrapObservation(this.numeric.state);
  }

  current(token) { return this.enabled && !this.disposed && token === this.generation; }
  wrapObservation(observation) { return { ...observation, session: this.generation, enabled: this.enabled, phase: this.phase }; }
  getObservation() { return this.latest; }
  getStatus() { return { enabled: this.enabled, phase: this.phase, webcamStatus: this.webcamStatus,
    modelStatus: this.modelStatus, ml5Version: this.ml5Version, fps: this.fps, error: this.error,
    session: this.generation, message: this.message }; }
  publishStatus() { this.latest = this.wrapObservation(this.numeric.state); this.onStatus(this.getStatus()); }

  async enable() {
    if (this.enabled || this.disposed) return;
    const token = ++this.generation;
    this.enabled = true; this.phase = 'requesting'; this.webcamStatus = 'Requesting'; this.modelStatus = 'Not loaded';
    this.error = null; this.message = 'Requesting camera...'; this.fps = 0; this.lastFrame = null;
    this.numeric.reset(); this.publishStatus();
    try {
      if (!globalThis.isSecureContext || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
        throw new Error('Camera access requires localhost or HTTPS.');
      }
      await withTimeout(this.retirement, DETECTION_TIMEOUT_MS, 'The previous hand session is still stopping. Wait a moment and retry.');
      if (!this.current(token)) return;
      const capture = navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 },
      } }).then(stream => { if (!this.current(token)) stopTracks(stream); return stream; });
      const stream = await withTimeout(capture, CAMERA_TIMEOUT_MS, 'Camera request timed out. You can retry when ready.');
      if (!this.current(token)) return;
      this.stream = stream;
      for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => {
        if (this.current(token)) this.fail(new Error('Camera stopped. Enable Hand Control to try again.'), token);
      }, { once: true });
      this.video.srcObject = stream; this.video.muted = true; this.video.playsInline = true;
      await withTimeout(this.video.play(), 15000, 'Camera preview could not start. Please retry.');
      if (!this.current(token)) return;
      if (this.video.readyState < 2 || !this.video.videoWidth || !this.video.videoHeight) throw new Error('Camera frames are not available. Please retry.');
      this.video.width = this.video.videoWidth; this.video.height = this.video.videoHeight;
      this.webcamStatus = 'Ready'; this.phase = 'loading'; this.modelStatus = 'Loading'; this.message = 'Loading hand model...'; this.publishStatus();
      const ml5 = await loadLibrary();
      if (!this.current(token)) return;
      this.ml5Version = ml5.version;
      const session = { model: null, stopped: false, loop: null, loading: null };
      this.modelSession = session;
      session.loading = Promise.resolve(ml5.handPose({ maxHands: 2, flipped: false })).then(model => { session.model = model; return model; });
      await withTimeout(session.loading, MODEL_TIMEOUT_MS, 'Hand model download timed out. Check your connection and retry.');
      if (!this.current(token)) return;
      this.modelStatus = 'Ready'; this.message = 'Starting hand tracking...'; this.publishStatus();
      this.armWatchdog(token, 'Hand tracking did not start. Please disable and retry.');
      this.startDetection(session, token);
    } catch (error) { this.fail(error, token); }
  }

  startDetection(session, token) {
    const model = session.model;
    if (typeof model?.detectLoop !== 'function' || typeof model.detectStart !== 'function' ||
        typeof model.detectStop !== 'function' || typeof model.model?.estimateHands !== 'function') {
      throw new Error('This hand model does not support the pinned detection lifecycle. Mouse controls still work.');
    }
    const originalLoop = model.detectLoop.bind(model);
    model.detectLoop = () => {
      if (session.stopped || !this.current(token)) {
        model.detecting = false; model.signalStop = false; session.loop = Promise.resolve(); return session.loop;
      }
      session.loop = originalLoop().catch(error => this.fail(error, token))
        .finally(() => { model.detecting = false; model.signalStop = false; });
      return session.loop;
    };
    model.detectStart(this.video, results => {
      if (!this.current(token) || session.stopped) return;
      try { this.gotHands(results, token); } catch (error) { this.fail(error, token); }
    });
  }

  gotHands(results, token) {
    if (!Array.isArray(results) && !Array.isArray(results?.hands)) throw new Error('Hand tracking returned an invalid observation.');
    const now = performance.now();
    if (this.lastFrame !== null) {
      const fps = 1000 / Math.max(1, now - this.lastFrame);
      this.fps = this.fps ? this.fps + (fps - this.fps) * 0.2 : fps;
    }
    this.lastFrame = now;
    this.armWatchdog(token, 'Hand tracking stopped responding. Please enable it again.');
    const observation = this.numeric.update(results, { width: this.video.videoWidth, height: this.video.videoHeight, now });
    this.phase = 'ready'; this.message = 'Hand tracking ready.';
    this.latest = this.wrapObservation(observation); this.onObservation(this.latest); this.onStatus(this.getStatus());
  }

  armWatchdog(token, message) {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.fail(new Error(message), token), DETECTION_TIMEOUT_MS);
  }

  retire(session) {
    if (!session || session.stopped) return;
    session.stopped = true;
    const stop = () => { try { session.model?.detectStop?.(); } catch (error) { console.warn('[HandTracker] Could not stop detection', error); } };
    stop();
    const retiring = Promise.resolve(session.loading).catch(() => null).then(async () => {
      stop(); await session.loop;
      try { session.model?.model?.dispose?.(); } catch (error) { console.warn('[HandTracker] Could not release model', error); }
    });
    this.retirement = Promise.all([this.retirement, retiring]).then(() => {});
  }

  clearCapture() {
    clearTimeout(this.watchdog); this.watchdog = null;
    this.retire(this.modelSession); this.modelSession = null;
    stopTracks(this.stream); this.stream = null;
    this.video.pause(); this.video.srcObject = null;
    this.numeric.reset(); this.fps = 0; this.lastFrame = null;
  }

  disable(message = 'Hand control disabled. Mouse controls remain available.') {
    ++this.generation; this.enabled = false;
    this.clearCapture(); this.phase = 'disabled'; this.webcamStatus = 'Off'; this.modelStatus = 'Not loaded';
    this.error = null; this.message = message; this.publishStatus();
  }

  fail(error, token) {
    if (!this.current(token)) return;
    console.error('[HandTracker] Hand tracking failed', error);
    ++this.generation; this.enabled = false;
    this.clearCapture(); this.phase = 'error'; this.webcamStatus = 'Stopped'; this.modelStatus = 'Stopped';
    this.error = readableError(error); this.message = this.error; this.publishStatus(); this.onError(error);
  }

  dispose() {
    if (this.disposed) return;
    this.disable(); this.disposed = true;
  }
}
