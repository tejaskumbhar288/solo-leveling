// The typed API client, generated from the contracts registry so the app and the API
// cannot drift (Stage 5 section 4). Every write carries an Idempotency-Key.
import {
  BASE_PATH, COMMANDS, Problem, QUERIES, buildPath,
  type CommandBody, type CommandName, type CommandResult,
  type QueryName, type QueryParams, type QueryResult,
} from '@slr/contracts';
import { env } from './env';

export class ApiProblem extends Error {
  constructor(readonly problem: Problem, readonly httpStatus: number) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiProblem';
  }
  get code() { return this.problem.code; }
  /** NOT_ELIGIBLE lists the checks that failed, shown unchanged on the Scaling board. */
  get failed() { return this.problem.failed ?? []; }
}

/** Thrown when the device is offline. Commands are queued instead; queries fall back to cache. */
export class OfflineError extends Error {
  constructor() { super('offline'); this.name = 'OfflineError'; }
}

export interface AuthTokenSource { (): Promise<string | null> }

let getToken: AuthTokenSource = async () => null;
export const setAuthTokenSource = (f: AuthTokenSource) => { getToken = f; };

async function request(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<unknown> {
  const token = await getToken();
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;

  let res: Response;
  try {
    res = await fetch(`${env.apiBase}${BASE_PATH}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new OfflineError();
  }

  const text = await res.text();
  const json: unknown = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const parsed = Problem.safeParse(json);
    throw new ApiProblem(
      parsed.success ? parsed.data
        : { type: 'about:blank', title: 'The System hit an error', status: res.status, code: 'INTERNAL' },
      res.status,
    );
  }
  return json;
}

/**
 * A file the Hunter saves, rather than data the app renders: the export (FR-30).
 * It skips the schema validation on purpose — the bundle's shape is the database's,
 * and the browser only has to hand the bytes to the Hunter.
 */
export async function download(path: string): Promise<{ blob: Blob; filename: string }> {
  const token = await getToken();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${env.apiBase}${BASE_PATH}${path}`, { headers });
  } catch {
    throw new OfflineError();
  }
  if (!res.ok) {
    throw new ApiProblem(
      { type: 'about:blank', title: 'The export failed', status: res.status, code: 'INTERNAL' },
      res.status,
    );
  }
  const match = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '');
  return { blob: await res.blob(), filename: match?.[1] ?? 'slr-export' };
}

/** A query. The response is validated, so a drifted server is caught in development. */
export async function get<N extends QueryName>(
  name: N,
  opts: { params?: Record<string, string>; query?: QueryParams<N> } = {},
): Promise<QueryResult<N>> {
  const def = QUERIES[name];
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries((opts.query ?? {}) as Record<string, unknown>)) {
    if (v !== undefined && v !== null) search.set(k, String(v));
  }
  const qs = search.size ? `?${search}` : '';
  const raw = await request('GET', `${buildPath(def.path, opts.params)}${qs}`);
  return parseResponse(def.returns, raw, `GET ${name}`) as QueryResult<N>;
}

/** A command. `idempotencyKey` is the client UUID the outbox stored it under (ADR-004). */
export async function send<N extends CommandName>(
  name: N,
  args: { body: CommandBody<N>; params?: Record<string, string>; idempotencyKey: string },
): Promise<CommandResult<N>> {
  const def = COMMANDS[name];
  const body = def.body.parse(args.body);
  const raw = await request(def.method, buildPath(def.path, args.params), body, args.idempotencyKey);
  return parseResponse(def.returns, raw, `${def.method} ${name}`) as CommandResult<N>;
}

function parseResponse(schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: unknown } }, raw: unknown, label: string): unknown {
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  // In production, show the screen rather than a blank page: the server is the
  // authority on credited values, and a new optional field must not break the app.
  if (import.meta.env.DEV) throw new Error(`${label} response did not match its contract: ${JSON.stringify(r.error)}`);
  console.warn(`${label} response did not match its contract`, r.error);
  return raw;
}
