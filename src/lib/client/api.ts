import type { KdfParams } from "#lib/crypto/index.ts";
import type { Kind, Rate } from "#lib/engine/model.ts";

export type Mode = "standard" | "encrypting" | "encrypted" | "decrypting";
export type State = "readable" | "sealed";

export type WireDoc = {
  id: string;
  kind: Kind;
  parentId: string | null;
  refId: string | null;
  ext: string | null;
  v: number;
  rev: number;
  body: State;
  data?: unknown;
  bin?: string;
  sealed?: string;
  createdAt: string;
  updatedAt: string;
};

export type WirePut = {
  id: string;
  kind: Kind;
  parentId: string | null;
  refId: string | null;
  ext: string | null;
  v: number;
  rev: number | null;
  data?: unknown;
  bin?: string;
  sealed?: string;
};

export type Batch = { puts?: WirePut[]; deletes?: { id: string; rev: number }[] };

export type PageQuery = { kind?: Kind; state?: State; ids?: string[]; after?: string; limit?: number };

export type VaultInfo = {
  mode: Mode;
  salt: string;
  kdf: KdfParams;
  epoch: number;
  wrappedPassword: string | null;
  wrappedRecovery: string | null;
  hasRecovery: boolean;
};

export type CliLoginStart = { code: string; poll: string; url: string; expiresIn: number; interval: number };
export type CliLoginPoll =
  | { status: "pending" | "expired" | "denied" }
  | { status: "approved"; token: string; email: string; epk: string | null; sealed: string | null };

export type Prelogin = { salt: string; kdf: KdfParams };
export type Auth = { authKey: string };
export type Proof = { vaultProof: string };
export type NewLogin = { newAuthKey: string; salt: string; kdf: KdfParams; wrappedPassword?: string | null };

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>,
  ) {
    super(typeof body.error === "string" ? body.error : `Request failed (${status})`);
  }
}

export const offline = (e: unknown) => e instanceof TypeError && /fetch|network|load failed/i.test(e.message);

export class Unauthorized extends ApiError {}
export class Forbidden extends ApiError {}
export class NotFound extends ApiError {}
export class BadRequest extends ApiError {}
export class TooLarge extends ApiError {}
export class TooMany extends ApiError {}
export class ReloadRequired extends ApiError {
  constructor(body: Record<string, unknown> = { error: "Okane was updated. Reload the page." }) {
    super(409, body);
  }
}
export class Conflict extends ApiError {
  ids: string[];
  constructor(status: number, body: Record<string, unknown>) {
    super(status, body);
    this.ids = Array.isArray(body.conflicts) ? (body.conflicts as string[]) : [];
    if (typeof body.error !== "string") this.message = "This was changed on another device. Try again.";
  }
}

export function toError(status: number, body: Record<string, unknown>): ApiError {
  if (status === 401) return new Unauthorized(status, body);
  if (status === 403) return new Forbidden(status, body);
  if (status === 404) return new NotFound(status, body);
  if (status === 413) return new TooLarge(status, body);
  if (status === 429) return new TooMany(status, body);
  if (status === 400) return new BadRequest(status, body);
  if (status === 409) {
    if (body.reload === true) return new ReloadRequired(body);
    if (Array.isArray(body.conflicts)) return new Conflict(status, body);
  }
  return new ApiError(status, body);
}

export type ApiOptions = { base?: string; fetch?: typeof fetch };

async function failed(res: Response): Promise<ApiError> {
  let body: Record<string, unknown> = {};
  try {
    const j = await res.json();
    if (j && typeof j === "object" && !Array.isArray(j)) body = j as Record<string, unknown>;
  } catch {
    body = {};
  }
  return toError(res.status, body);
}

export function createApi(opts: ApiOptions = {}) {
  const base = opts.base ?? "";
  const go = (path: string, init?: RequestInit) => (opts.fetch ?? fetch)(base + path, init);

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await go(path, {
      method,
      headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw await failed(res);
    return (await res.json()) as T;
  }

  const get = <T>(path: string) => call<T>("GET", path);
  const post = <T>(path: string, body: unknown = {}) => call<T>("POST", path, body);

  function query(q: PageQuery) {
    const p = new URLSearchParams();
    if (q.kind) p.set("kind", q.kind);
    if (q.state) p.set("state", q.state);
    if (q.ids) p.set("ids", q.ids.join(","));
    if (q.after) p.set("after", q.after);
    p.set("limit", String(q.limit ?? 500));
    return p.toString();
  }

  return {
    docs: {
      list: () => get<{ mode: Mode; docs: WireDoc[] }>("/api/docs"),
      page: (q: PageQuery) => get<{ mode: Mode; docs: WireDoc[]; next: string | null }>(`/api/docs?${query(q)}`),
      get: (id: string) => get<WireDoc>(`/api/docs/${encodeURIComponent(id)}`),
      async bin(id: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; body: State; rev: number }> {
        const res = await go(`/api/docs/${encodeURIComponent(id)}/bin`);
        if (!res.ok) throw await failed(res);
        return {
          bytes: new Uint8Array(await res.arrayBuffer()),
          body: res.headers.get("x-okane-body") === "sealed" ? "sealed" : "readable",
          rev: Number(res.headers.get("x-okane-rev")),
        };
      },
      write: (b: Batch) => post<{ revs: Record<string, number> }>("/api/docs", { puts: b.puts ?? [], deletes: b.deletes ?? [] }),
    },
    rates: {
      list: () => get<{ rates: Rate[] }>("/api/rates"),
      refresh: (_?: unknown) => call<{ added: number }>("POST", "/api/rates/refresh"),
    },
    cli: {
      start: (b: { publicKey: string; name: string }) => post<CliLoginStart>("/api/cli/login", b),
      poll: (poll: string) => post<CliLoginPoll>("/api/cli/login/poll", { poll }),
      approve: (b: { code: string; epk?: string; sealed?: string }) => post<{ ok: true }>("/api/cli/login/approve", b),
      deny: (code: string) => post<{ ok: true }>("/api/cli/login/deny", { code }),
    },
    vault: {
      get: () => get<VaultInfo>("/api/vault"),
      check: (authKey: string) => post<{ ok: true }>("/api/vault/check", { authKey }),
      prelogin: (email: string) => post<Prelogin>("/api/vault/prelogin", { email }),
      encrypt: (b: Auth & { wrappedPassword: string; wrappedRecovery: string; recoveryProofHash: string; vaultProofHash: string }) =>
        post<VaultInfo>("/api/vault/encrypt", b),
      decrypt: (b: Auth & Proof) => post<VaultInfo>("/api/vault/decrypt", b),
      finish: () => post<VaultInfo>("/api/vault/finish"),
      recoveryKey: (b: Auth & Proof & { wrappedRecovery: string; recoveryProofHash: string }) =>
        post<VaultInfo>("/api/vault/recovery-key", b),
      password: (b: Auth & NewLogin & Partial<Proof>) => post<VaultInfo>("/api/vault/password", b),
      recovery: (email: string) => post<{ salt: string; kdf: KdfParams; wrappedRecovery: string }>("/api/vault/recovery", { email }),
      recover: (b: { email: string; recoveryProof: string } & NewLogin & { wrappedPassword: string } & Partial<Proof>) =>
        post<{ ok: true }>("/api/vault/recover", b),
    },
  };
}

export type Api = ReturnType<typeof createApi>;

export const api = createApi();
