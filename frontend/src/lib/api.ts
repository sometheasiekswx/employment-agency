import { HostedAuth } from "./auth";
import type { RequestData, StateResponse } from "./models";
import { PublicPreviewTransport, publicPreviewEnabled } from "./public-preview";

export class WorkspaceChangedError extends Error {
  constructor() {
    super("Workspace changed. Reload before continuing.");
  }
}

export class ApiResponseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly jobId?: string,
  ) {
    super(message);
  }
}

/** One same-origin transport. Python remains the authority for every operation. */
export class ApiClient {
  private token = "";
  private workspace = "";
  private generation = 0;
  constructor(
    readonly hosted: boolean,
    readonly auth?: HostedAuth,
    private readonly previewTransport?: PublicPreviewTransport,
  ) {}

  get preview() {
    return Boolean(this.previewTransport);
  }
  get demoDrafts() {
    return this.previewTransport?.drafts;
  }
  previewFileUrl(id: string, name: string, history = false) {
    return this.previewTransport?.fileUrl(id, name, history);
  }

  private async request(action: string, data?: RequestData, known?: string) {
    const headers = new Headers();
    if (!this.hosted && !this.preview && (action === "state" || action === "rank")) {
      headers.set("X-Workspace-View", "overview");
      if (known) headers.set("X-Workspace-Version", known);
    }
    if (this.auth)
      headers.set("Authorization", `Bearer ${await this.auth.access()}`);
    if (data !== undefined) {
      headers.set("Content-Type", "application/json");
      headers.set("X-Workspace-Token", this.token);
    }
    const response = this.previewTransport
      ? await this.previewTransport.request(action, data)
      : await fetch(`/api/${action}`, {
          method: data === undefined ? "GET" : "POST",
          headers,
          ...(data === undefined ? {} : { body: JSON.stringify(data) }),
          cache: "no-store",
        });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new ApiResponseError(
        body.error || `Request failed (${response.status}). Please try again.`,
        response.status,
        typeof body.code === "string" ? body.code : undefined,
        typeof body.job_id === "string" ? body.job_id : undefined,
      );
    }
    return response;
  }

  state(): Promise<StateResponse>;
  state(known: string | undefined): Promise<StateResponse | undefined>;
  async state(known?: string) {
    const generation = this.generation;
    const response = await this.request("state", undefined, known);
    if (generation !== this.generation) throw new WorkspaceChangedError();
    if (known && response.status === 204) return;
    const result = (await response.json()) as StateResponse;
    const version = response.headers.get("X-Workspace-Version");
    if (version) {
      result.version = version;
      result.token = response.headers.get("X-Workspace-Token") || result.token;
    }
    if (!result.state?._workspace || !Array.isArray(result.state.applications))
      throw new Error("Invalid workspace response. Please reload.");
    if (generation !== this.generation) throw new WorkspaceChangedError();
    if (this.workspace && this.workspace !== result.state._workspace.path)
      this.generation++;
    this.workspace = result.state._workspace.path;
    this.token = result.token;
    return result;
  }

  async checkCompanyCooldowns() {
    const generation = this.generation;
    const { result } = await (await this.request("company-avoid")).json();
    if (generation !== this.generation || result?.workspace !== this.workspace)
      throw new WorkspaceChangedError();
    if (!Array.isArray(result.companies))
      throw new Error("Company cooldowns could not be checked. Please retry.");
  }

  async action<T = unknown>(
    action: string,
    data: RequestData = {},
  ): Promise<T> {
    const generation = this.generation;
    const body = await (await this.request(action, data)).json();
    if (generation !== this.generation) throw new WorkspaceChangedError();
    if (body.result?.reload) this.generation++;
    return body.result as T;
  }

  async readDocument(id: string, name: "resume.pdf" | "cover-letter.pdf") {
    const generation = this.generation;
    const previewUrl = this.previewFileUrl(id, name);
    if (this.preview && !previewUrl)
      throw new Error("The example PDF is unavailable.");
    const response = previewUrl
      ? await fetch(previewUrl, { cache: "no-store" })
      : await this.request("file", { id, name });
    if (!response.ok) throw new Error("The PDF could not be opened.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (generation !== this.generation) throw new WorkspaceChangedError();
    return bytes;
  }

  async binary(action: string, data: RequestData = {}) {
    const generation = this.generation;
    const response = await this.request(action, data);
    const blob = await response.blob();
    if (generation !== this.generation) throw new WorkspaceChangedError();
    const filename = decodeURIComponent(
      (response.headers.get("Content-Disposition") || "").split("UTF-8''")[1] ||
        "download",
    );
    downloadBlob(blob, filename);
  }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export const downloadJson = (name: string, value: unknown) =>
  downloadBlob(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
    name,
  );

export async function connect(): Promise<{
  client: ApiClient;
  signedIn: boolean;
}> {
  if (publicPreviewEnabled())
    return {
      client: new ApiClient(false, undefined, new PublicPreviewTransport()),
      signedIn: true,
    };
  const runtime = await fetch("/api/runtime", { cache: "no-store" });
  if (!runtime.ok)
    throw new Error("Cannot connect to the application. Please retry.");
  const { mode } = await runtime.json();
  if (mode === "local") return { client: new ApiClient(false), signedIn: true };
  if (mode !== "hosted") throw new Error("Unknown application mode.");
  const response = await fetch("/api/config", { cache: "no-store" });
  const config = await response.json();
  if (!response.ok)
    throw new Error(config.error || "Hosted configuration unavailable.");
  const auth = new HostedAuth(config);
  const signedIn = await auth.initialize();
  return { client: new ApiClient(true, auth), signedIn };
}
