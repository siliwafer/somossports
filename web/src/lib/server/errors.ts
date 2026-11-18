/** Thrown by domain code; turned into a JSON error response by the API layer. */
export class ApiError extends Error {
	status: number;
	code: string;
	retryAfter?: number;
	constructor(status: number, code: string, message: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

export const notFound = (what = 'Not found') => new ApiError(404, 'not_found', what);
export const forbidden = (why = 'You do not have permission to do that') =>
	new ApiError(403, 'forbidden', why);
export const badRequest = (why: string) => new ApiError(400, 'bad_request', why);
export const unauthorized = () => new ApiError(401, 'unauthorized', 'Sign in required');
export const tooManyRequests = (retryAfterSeconds: number) => {
	const err = new ApiError(429, 'rate_limited', 'Too many attempts. Please wait a few minutes and try again.');
	err.retryAfter = retryAfterSeconds;
	return err;
};
