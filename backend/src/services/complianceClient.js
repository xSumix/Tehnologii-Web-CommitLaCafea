import { AppError } from '../errors.js';

export function createComplianceClient({ url, apiKey, timeoutMs = 2000, fetchImpl = globalThis.fetch }) {
  const unavailable = (why) =>
    new AppError(502, 'COMPLIANCE_UNAVAILABLE', 'The compliance service is unavailable, please retry later', { reason: why });

  return {
    async verify({ registryCode, category }) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(`${url}/verify`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
          body: JSON.stringify({ registryCode, category }),
          signal: controller.signal,
        });
        if (!res.ok) throw unavailable(`upstream status ${res.status}`);
        const data = await res.json();
        if (typeof data?.valid !== 'boolean') throw unavailable('malformed response');
        return { valid: data.valid, checkedAt: data.checkedAt ?? null };
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw unavailable(err.name === 'AbortError' ? 'timeout' : 'network error');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}