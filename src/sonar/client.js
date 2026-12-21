const MAX_PAGES = 20;
const PAGE_SIZE = 500;
const DONE_STATUSES = new Set(['SUCCESS', 'FAILED', 'CANCELED']);

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toCsv(value) {
  return Array.isArray(value) ? value.join(',') : value;
}

function buildQuery(params, keepEmpty) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const v = toCsv(value);
    if (v !== undefined && v !== null && (keepEmpty || v !== '')) {
      qs.set(key, String(v));
    }
  }
  return qs;
}

/**
 * Creates a minimal SonarQube Web API client.
 * @param {{host: string, token: string, fetchImpl?: typeof fetch}} options
 */
export function createSonarClient({ host, token, fetchImpl = fetch }) {
  let base = host;
  while (base.endsWith('/')) base = base.slice(0, -1);

  async function request(method, path, params = {}) {
    const qs = buildQuery(params, method !== 'GET');
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    let url = `${base}${path}`;
    let body;
    if (method === 'GET') {
      const q = qs.toString();
      if (q) url += `?${q}`;
    } else {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = qs;
    }
    const res = await fetchImpl(url, { method, headers, body });
    const text = await res.text();
    if (!res.ok) {
      const snippet = text.slice(0, 200).split(token).join('***');
      throw new Error(`SonarQube ${method} ${path} failed: HTTP ${res.status}: ${snippet}`);
    }
    return text ? JSON.parse(text) : {};
  }

  return {
    async searchIssues({ projectKey, branch, pullRequest, rules, files, issues, statuses } = {}) {
      const out = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const data = await request('GET', '/api/issues/search', {
          componentKeys: projectKey,
          branch,
          pullRequest,
          rules,
          files,
          issues,
          statuses,
          resolved: 'false',
          ps: PAGE_SIZE,
          p: page,
        });
        const batch = data.issues ?? [];
        for (const i of batch) {
          const component = i.component ?? '';
          const idx = component.indexOf(':');
          out.push({
            key: i.key,
            rule: i.rule,
            file: idx === -1 ? component : component.slice(idx + 1),
            line: i.line,
            message: i.message,
            hash: i.hash,
            status: i.status,
            tags: i.tags ?? [],
          });
        }
        const total = data.paging?.total ?? data.total ?? out.length;
        if (batch.length === 0 || out.length >= total) break;
      }
      return out;
    },

    /**
     * One issue (any status, resolved or not) with its tags, or null. Looks on `branch` first, then without a branch.
     * @returns {Promise<{key: string, status: string, resolution?: string, tags: string[]}|null>}
     */
    async getIssue(issueKey, branch) {
      const attempts = branch ? [{ issues: issueKey, branch }, { issues: issueKey }] : [{ issues: issueKey }];
      for (const params of attempts) {
        const data = await request('GET', '/api/issues/search', params);
        const found = (data.issues ?? []).find((i) => i.key === issueKey);
        if (found) {
          return { key: found.key, status: found.status, resolution: found.resolution, tags: found.tags ?? [] };
        }
      }
      return null;
    },

    async addComment(issueKey, text) {
      return request('POST', '/api/issues/add_comment', { issue: issueKey, text });
    },

    async setTags(issueKey, tags) {
      return request('POST', '/api/issues/set_tags', { issue: issueKey, tags: tags.join(',') });
    },

    async getCeTask(id) {
      const data = await request('GET', '/api/ce/task', { id });
      return data.task;
    },

    async waitForCeTask(id, { intervalMs = 5000, timeoutMs = 600000, sleep = defaultSleep } = {}) {
      let waited = 0;
      let lastTask = null;
      for (;;) {
        lastTask = await this.getCeTask(id);
        if (lastTask && DONE_STATUSES.has(lastTask.status)) return lastTask;
        if (waited >= timeoutMs) {
          throw new Error(`SonarQube CE task ${id} did not finish within ${timeoutMs} ms (last status: ${lastTask?.status ?? 'missing'})`);
        }
        const pause = Math.min(intervalMs, timeoutMs - waited);
        await sleep(pause);
        waited += pause;
      }
    },

    async qualityGate({ projectKey, branch, pullRequest, analysisId }) {
      const params = analysisId != null ? { analysisId } : { projectKey, branch, pullRequest };
      const data = await request('GET', '/api/qualitygates/project_status', params);
      const ps = data.projectStatus ?? {};
      return {
        status: ps.status,
        ...(ps.analysisId != null ? { analysisId: ps.analysisId } : {}),
        failedConditions: (ps.conditions ?? [])
          .filter((c) => c.status === 'ERROR')
          .map((c) => `${c.metricKey}=${c.actualValue}`),
      };
    },

    async deleteBranch({ projectKey, branch }) {
      return request('POST', '/api/project_branches/delete', { project: projectKey, branch });
    },
  };
}
