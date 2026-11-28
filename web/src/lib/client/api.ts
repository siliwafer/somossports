/** Tiny JSON client for the Somos Sports API (the web app signs in with a cookie). */
export class ApiFailure extends Error {
	status: number;
	code: string;
	constructor(status: number, code: string, message: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

type Fetch = typeof fetch;

async function request<T>(method: string, path: string, body?: unknown, f: Fetch = fetch): Promise<T> {
	const res = await f(`/api/v1${path}`, {
		method,
		headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
		body: body !== undefined ? JSON.stringify(body) : undefined
	});
	if (res.status === 204) return undefined as T;
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new ApiFailure(res.status, data?.error?.code ?? 'error', data?.error?.message ?? res.statusText);
	return data as T;
}

export const api = {
	get: <T>(path: string, f?: Fetch) => request<T>('GET', path, undefined, f),
	post: <T>(path: string, body: unknown = {}, f?: Fetch) => request<T>('POST', path, body, f),
	put: <T>(path: string, body: unknown = {}, f?: Fetch) => request<T>('PUT', path, body, f),
	patch: <T>(path: string, body: unknown = {}, f?: Fetch) => request<T>('PATCH', path, body, f),
	del: <T>(path: string, f?: Fetch) => request<T>('DELETE', path, undefined, f)
};

export function errorText(err: unknown) {
	return err instanceof Error ? err.message : 'Something went wrong';
}
