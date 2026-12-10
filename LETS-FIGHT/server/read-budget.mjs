// Count actual outbound GETs (including redirects) after a cache miss. The
// fixed window and origin counts are local to one running Worker instance.
export function createReadBudget(now = Date.now, perOrigin = 64, total = 384) {
  let end = 0, used = 0;
  const origins = new Map();
  return {
    take(host) {
      const time = now();
      if (time >= end) {
        end = time + 60000;
        used = 0;
        origins.clear();
      }
      const count = origins.get(host) || 0;
      if (used >= total || count >= perOrigin) return Math.ceil((end - time) / 1000);
      used++;
      origins.set(host, count + 1);
      return 0;
    },
  };
}

export const publicReadBudget = createReadBudget();
