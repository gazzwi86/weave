/** Shared helpers for BFF route tests (kept out of coverage — src/ui only). */

export const req = (path: string, init?: RequestInit): Request =>
  new Request(`https://test.local${path}`, init);

export const jsonReq = (
  path: string,
  method: string,
  body: unknown,
  headers?: Record<string, string>,
): Request =>
  new Request(`https://test.local${path}`, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });

export const jsonOf = async <T>(res: Response): Promise<T> => (await res.json()) as T;

export const ctx = <P extends object>(params: P): { params: Promise<P> } => ({
  params: Promise.resolve(params),
});

export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  detail?: string;
  errors?: { path: string; message: string }[];
  chaos?: boolean;
}

export const expectProblem = async (
  res: Response,
  status: number,
  type: string,
): Promise<ProblemBody> => {
  if (res.status !== status)
    throw new Error(`expected ${String(status)}, got ${String(res.status)}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/problem+json"))
    throw new Error(`not problem+json: ${ct}`);
  const body = await jsonOf<ProblemBody>(res);
  if (body.type !== type)
    throw new Error(`expected problem type ${type}, got ${body.type}`);
  return body;
};
