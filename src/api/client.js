import { traderConfig } from './config.js';
import { readWorkspaceEventStream } from './workspaceEventStream.js';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'REQUEST_FAILED', details = null, requestId = null, cause = null } = {}) {
    super(message, { cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

function buildUrl(path, query) {
  const url = new URL(path.startsWith('/') ? `${traderConfig.apiBase}${path}` : `${traderConfig.apiBase}/${path}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      if (Array.isArray(value)) url.searchParams.set(key, value.join(','));
      else url.searchParams.set(key, String(value));
    }
  }
  return url;
}

function combineAbortSignals(signal, timeoutMs) {
  const controller = new AbortController();
  let timeoutId = null;

  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener?.('abort', abort, { once: true });

  timeoutId = window.setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);

  return {
    signal: controller.signal,
    cleanup() {
      if (timeoutId) window.clearTimeout(timeoutId);
      signal?.removeEventListener?.('abort', abort);
    },
  };
}

async function parseBody(response) {
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) return response.json();
  const text = await response.text();
  return text ? { message: text } : null;
}

export async function apiRequest(path, {
  method = 'GET',
  token = null,
  query = null,
  body = undefined,
  headers = {},
  signal = null,
  timeoutMs = traderConfig.requestTimeoutMs,
  workspaceProgress = null,
  workspaceDelta = null,
  credentials = 'include',
} = {}) {
  const abort = combineAbortSignals(signal, timeoutMs);
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Accept', typeof workspaceProgress === 'function' && path === '/v1/ai/pilot/generate' ? 'text/event-stream, application/json;q=0.9' : 'application/json');
  if (body !== undefined) requestHeaders.set('Content-Type', 'application/json');
  if (token) requestHeaders.set('Authorization', `Bearer ${token}`);

  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abort.signal,
      credentials,
    });
  } catch (error) {
    abort.cleanup();
    const timedOut = error?.name === 'AbortError' || error?.name === 'TimeoutError';
    throw new ApiError(timedOut ? 'Request timed out' : 'Unable to reach ACG Trader backend', {
      code: timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      cause: error,
    });
  }

  let payload;
  try {
    const contentType = response.headers.get('content-type') || '';
    payload = response.ok && typeof workspaceProgress === 'function' && path === '/v1/ai/pilot/generate' && contentType.split(';')[0].trim().toLowerCase() === 'text/event-stream'
      ? await readWorkspaceEventStream(response, workspaceProgress, workspaceDelta) : await parseBody(response);
  } catch (error) {
    abort.cleanup();
    throw new ApiError('Backend returned an unreadable response', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      requestId: response.headers.get('x-request-id'),
      cause: error,
    });
  }
  abort.cleanup();

  if (!response.ok) {
    const backendError = payload?.error && typeof payload.error === 'object' ? payload.error : payload;
    throw new ApiError(backendError?.message || `Request failed (${response.status})`, {
      status: response.status,
      code: backendError?.code || 'REQUEST_FAILED',
      details: backendError?.details ?? null,
      requestId: backendError?.requestId || response.headers.get('x-request-id'),
    });
  }

  return payload;
}
