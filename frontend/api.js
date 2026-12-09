// Thin wrapper around fetch for the QzAgent API.
// Locally the API lives at /api on the same server. On AWS, set
// window.QZ_API_BASE to the API Gateway URL (and the JWT will be added here).
const BASE = window.QZ_API_BASE ?? "/api";

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      "x-timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message ?? `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data;
}
