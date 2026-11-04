export const GESTURES = Object.freeze({
  IDLE: 'IDLE', TWO_FIST_TRANSFORM: 'TWO_FIST_TRANSFORM', ONE_FIST_ROTATE: 'ONE_FIST_ROTATE',
});
export const GESTURE_CONFIRM_SAMPLES = 2;
export const DETECTED_HAND_LOSS_GRACE_MS = 180;
export const DETECTOR_STALE_MS = 500;
export const FINGER_OPEN_MARGIN = 0.07;
export const FINGER_CURLED_MARGIN = -0.035;

const fingers = ['index', 'middle', 'ring', 'pinky'];
const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const copy = p => point(p) ? { x: p.x, y: p.y } : null;
const distance = (a, b, aspect) => Math.hypot(a.x - b.x, (a.y - b.y) * aspect);
const keyFor = pose => `${pose.gesture}:${JSON.stringify(pose.handIds)}`;

/** One shared classification pass per fresh detector sample. No camera or inspection writes. */
export class GestureInterpreter {
  constructor() { this.reset(); }

  reset() {
    this.session = undefined; this.sequence = -Infinity; this.timestamp = null; this.lastNow = 0;
    this.active = null; this.candidate = null; this.suspendedAt = null; this.reason = null;
    this.hands = []; this.previousIds = new Set(); this.freshSample = false;
    return this.result([], 0);
  }

  event(type, pose, reason) {
    const event = { type, gesture: pose.gesture, handIds: [...pose.handIds] };
    if (pose.center) event.center = copy(pose.center);
    if (pose.midpoint) event.midpoint = copy(pose.midpoint);
    if (Number.isFinite(pose.distance)) event.distance = pose.distance;
    if (reason) event.reason = reason;
    return event;
  }

  end(events, reason) {
    if (this.active) events.push(this.event('end', this.active, reason));
    this.active = null; this.candidate = null; this.suspendedAt = null; this.reason = reason;
  }

  suspend(events, now, reason) {
    if (!this.active || this.suspendedAt !== null) return;
    this.suspendedAt = now; this.candidate = null; this.reason = reason;
    events.push(this.event('suspend', this.active, reason));
  }

  classify(hand, aspect) {
    const raw = hand.rawLandmarks || hand;
    const center = copy(hand.center);
    const rawCenter = copy(hand.rawCenter) || center;
    const validCenter = hand.present !== false && Boolean(center && rawCenter);
    const palmWidth = hand.palmWidth;
    let open = 0, curled = 0, indexCurled = false, validFingers = 0, otherOpenFingerCount = 0;
    if (point(rawCenter) && Number.isFinite(palmWidth) && palmWidth > 0) {
      for (const finger of fingers) {
        const tip = raw[`${finger}Tip`], pip = raw[`${finger}Pip`];
        if (!point(tip) || !point(pip)) continue;
        validFingers++;
        const extension = (distance(tip, rawCenter, aspect) - distance(pip, rawCenter, aspect)) / palmWidth;
        if (extension > FINGER_OPEN_MARGIN) { open++; if (finger !== 'index') otherOpenFingerCount++; }
        if (extension <= FINGER_CURLED_MARGIN) { curled++; if (finger === 'index') indexCurled = true; }
      }
    }
    const fistValid = validCenter && validFingers === 4;
    const fist = fistValid && indexCurled && curled >= 3 && open <= 1;
    return { id: hand.id, center, rawCenter, validCenter, fistValid, fist,
      indexTip: copy(hand.indexTip), openFingers: open, curledFingers: curled,
      otherOpenFingerCount, isClearFullFist: fist };
  }


  pose(hands, aspect) {
    if (hands.length === 2 && hands.every(hand => hand.validCenter && hand.isClearFullFist)) {
      const value = distance(hands[0].center, hands[1].center, aspect);
      if (!Number.isFinite(value) || value <= 1e-6) return null;
      return { gesture: GESTURES.TWO_FIST_TRANSFORM, handIds: hands.map(hand => hand.id).sort(), distance: value,
        midpoint: { x: (hands[0].center.x + hands[1].center.x) / 2, y: (hands[0].center.y + hands[1].center.y) / 2 } };
    }
    const fists = hands.filter(hand => hand.validCenter && hand.isClearFullFist);
    if (fists.length === 1) return { gesture: GESTURES.ONE_FIST_ROTATE, handIds: [fists[0].id], center: fists[0].center };
    return null;
  }

  result(events, now) {
    const mode = this.active?.gesture || GESTURES.IDLE;
    return { mode, events, diagnostics: {
      mode, hands: this.hands.map(hand => ({ ...hand, center: copy(hand.center), rawCenter: copy(hand.rawCenter),
        indexTip: copy(hand.indexTip) })),
      freshSample: this.freshSample, sequence: this.sequence, session: this.session,
      sampleAge: Number.isFinite(this.timestamp) ? Math.max(0, now - this.timestamp) : null,
      frozen: this.suspendedAt !== null, reason: this.reason,
      candidateSamples: this.candidate?.samples || 0,
      primaryHandId: this.active?.handIds[0] || this.candidate?.pose.handIds[0] || null,
      twoFistDistance: this.active?.gesture === GESTURES.TWO_FIST_TRANSFORM ? this.active.distance : null,
    } };
  }

  update(observation, now, { enabled = true } = {}) {
    now = Math.max(this.lastNow, Number.isFinite(now) ? now : this.lastNow);
    this.lastNow = now; this.freshSample = false;
    const events = [];
    if (observation?.session !== this.session) {
      this.end(events, 'session changed'); this.session = observation?.session;
      this.sequence = -Infinity; this.timestamp = null;
      this.previousIds.clear(); this.hands = [];
    }
    if (observation?.enabled === false) {
      this.end(events, 'disabled');
      if (Number.isFinite(observation?.sequence)) this.sequence = observation.sequence;
      this.timestamp = Number.isFinite(observation?.timestamp) ? observation.timestamp : null;
      this.hands = []; this.previousIds.clear();
      return this.result(events, now);
    }
    if (!enabled) this.end(events, 'interaction blocked');
    if (this.suspendedAt !== null && now - this.suspendedAt >= DETECTED_HAND_LOSS_GRACE_MS) this.end(events, 'hand loss timeout');
    const fresh = Number.isFinite(observation?.sequence) && observation.sequence > this.sequence && Number.isFinite(observation?.timestamp);
    if (fresh && Number.isFinite(this.timestamp) && observation.timestamp - this.timestamp >= DETECTOR_STALE_MS) {
      this.suspend(events, this.timestamp + DETECTOR_STALE_MS, 'detector stale'); this.candidate = null;
      if (this.suspendedAt !== null && now - this.suspendedAt >= DETECTED_HAND_LOSS_GRACE_MS) this.end(events, 'detector stale timeout');
    }
    if (!fresh) {
      if (Number.isFinite(this.timestamp) && now - this.timestamp >= DETECTOR_STALE_MS) {
        this.suspend(events, this.timestamp + DETECTOR_STALE_MS, 'detector stale'); this.candidate = null;
        if (this.suspendedAt !== null && now - this.suspendedAt >= DETECTED_HAND_LOSS_GRACE_MS) this.end(events, 'detector stale timeout');
      }
      return this.result(events, now);
    }
    this.sequence = observation.sequence; this.timestamp = observation.timestamp;
    if (now - this.timestamp >= DETECTOR_STALE_MS) {
      this.suspend(events, this.timestamp + DETECTOR_STALE_MS, 'detector stale'); this.candidate = null;
      if (this.suspendedAt !== null && now - this.suspendedAt >= DETECTED_HAND_LOSS_GRACE_MS) this.end(events, 'detector stale timeout');
      return this.result(events, now);
    }
    const aspect = Number.isFinite(observation.width) && observation.width > 0 && Number.isFinite(observation.height) && observation.height > 0
      ? observation.height / observation.width : 1;
    const observations = Array.isArray(observation.hands) ? observation.hands.filter(hand => typeof hand?.id === 'string' && hand.present !== false).slice(0, 2) : [];
    this.hands = observations.map(hand => this.classify(hand, aspect)).sort((a, b) => a.id.localeCompare(b.id));
    this.freshSample = true;
    const ids = new Set(this.hands.map(hand => hand.id));
    if (!enabled) { this.previousIds = ids; return this.result(events, now); }
    if (this.active) {
      // A present open/invalid owner ends immediately. Only an actually absent
      // owner receives the established short tracking-loss grace.
      const invalid = this.active.handIds.some(id => {
        const hand = this.hands.find(hand => hand.id === id);
        return hand && (!hand.fistValid || !hand.isClearFullFist);
      });
      if (invalid) this.end(events, 'hand opened or invalid');
    }
    if (this.active && this.active.handIds.some(id => !ids.has(id))) {
      const replacement = this.hands.some(hand => !this.previousIds.has(hand.id) && !this.active.handIds.includes(hand.id));
      this.previousIds = ids;
      if (replacement) this.end(events, 'hand identity changed');
      else { this.suspend(events, now, 'hand missing'); return this.result(events, now); }
    }
    this.previousIds = ids;
    const next = this.pose(this.hands, aspect);
    if (this.active && next && keyFor(this.active) === keyFor(next)) {
      const type = this.suspendedAt !== null ? 'resume' : 'update';
      this.active = next; this.suspendedAt = null; this.candidate = null; this.reason = null;
      events.push(this.event(type, next)); return this.result(events, now);
    }
    if (this.active) this.end(events, 'gesture changed');
    if (!next) { this.candidate = null; this.reason = this.hands.length ? 'no gesture' : 'no hands'; return this.result(events, now); }
    if (this.candidate && keyFor(this.candidate.pose) === keyFor(next)) {
      this.candidate.pose = next; this.candidate.samples++;
    } else this.candidate = { pose: next, samples: 1 };
    this.reason = 'confirming gesture';
    if (this.candidate.samples >= GESTURE_CONFIRM_SAMPLES) {
      this.active = next; this.candidate = null; this.suspendedAt = null; this.reason = null;
      events.push(this.event('start', next));
    }
    return this.result(events, now);
  }
}
