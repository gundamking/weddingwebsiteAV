// Two-finger heading. The first 12° are a dead zone so a pinch does not yaw.
// After that, each returned step equals the finger angle. Nothing multiplies it.

export const TWIST_DEAD = 12 * Math.PI / 180;

export function unwrap(delta) {
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function createTwist() {
  let prev = null;
  let total = 0;
  let locked = false;
  return {
    start(angle) {
      prev = angle;
      total = 0;
      locked = false;
    },
    sample(angle) {
      if (prev == null) {
        prev = angle;
        return 0;
      }
      let delta = unwrap(angle - prev);
      prev = angle;
      if (!locked) {
        total += delta;
        if (Math.abs(total) < TWIST_DEAD) return 0;
        locked = true;
        // The dead zone is discarded. Only the motion past it is applied,
        // and the next sample is already measured from this angle.
        delta = total - Math.sign(total) * TWIST_DEAD;
      }
      return delta;
    },
    get locked() { return locked; },
  };
}

// Two fingers stay in identifier order. The event that happens to fire must
// not swap the ends of the pair: that reverses the angle by half a turn.
export function createHeadingGesture() {
  const twist = createTwist();
  let key = '';
  return {
    pointer(contacts) {
      if (!contacts || contacts.length < 2) {
        key = '';
        twist.start(null);
        return 0;
      }
      const pair = [...contacts].sort((a, b) => a.id - b.id).slice(0, 2);
      const next = pair[0].id + ',' + pair[1].id;
      const angle = Math.atan2(pair[1].y - pair[0].y, pair[1].x - pair[0].x);
      if (next !== key) {
        key = next;
        twist.start(angle);
        return 0;
      }
      return twist.sample(angle);
    },
    get locked() { return twist.locked; },
  };
}
