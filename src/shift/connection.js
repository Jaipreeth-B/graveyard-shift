const CONNECTION_PATTERNS = [
  /fetch failed/i,
  /\bECONNRESET\b/i,
  /\bECONNREFUSED\b/i,
  /\bENOTFOUND\b/i,
  /\bEAI_AGAIN\b/i,
  /\bETIMEDOUT\b/i,
  /\bENETUNREACH\b/i,
  /socket hang up/i,
  /HTTP 50[234]\b/i,
];

export function isConnectionError(message) {
  return CONNECTION_PATTERNS.some((pattern) => pattern.test(String(message ?? '')));
}

export function createSonarProbe({ host, fetchImpl = fetch, timeoutMs = 10000 }) {
  return async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${String(host).replace(/\/$/, '')}/api/system/status`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (response?.status !== 200) return false;
      const body = await response.json();
      return body?.status === 'UP';
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitForConnection({ isUp, sleep = defaultSleep, now = () => new Date(), giveUpAt, pollMs = 30000, settleMs = 10000 }) {
  let firstGoodAt = null;
  const startedAt = now().getTime();
  const deadline = new Date(giveUpAt).getTime();
  for (;;) {
    const current = now();
    const remaining = deadline - current.getTime();
    if (remaining <= 0) return { back: false, seconds: Math.max(0, Math.round((current.getTime() - startedAt) / 1000)) };

    let good = false;
    try { good = await isUp(); } catch { good = false; }
    const checkedAt = now();
    if (good) {
      if (firstGoodAt === null) firstGoodAt = checkedAt.getTime();
      if (checkedAt.getTime() - firstGoodAt >= settleMs) {
        return { back: true, seconds: Math.max(0, Math.round((checkedAt.getTime() - startedAt) / 1000)) };
      }
      const waitMs = Math.min(settleMs - (checkedAt.getTime() - firstGoodAt), deadline - checkedAt.getTime());
      if (waitMs <= 0) return { back: false, seconds: Math.max(0, Math.round((checkedAt.getTime() - startedAt) / 1000)) };
      await sleep(waitMs);
    } else {
      firstGoodAt = null;
      const waitMs = Math.min(pollMs, deadline - checkedAt.getTime());
      if (waitMs <= 0) return { back: false, seconds: Math.max(0, Math.round((checkedAt.getTime() - startedAt) / 1000)) };
      await sleep(waitMs);
    }
  }
}
