import type { SessionUser } from '#lib/server/auth.ts';

declare global {
	namespace App {
		interface Locals {
			user: SessionUser | null;
			token: string | null;
			locale: import('#lib/i18n/core.ts').Locale;
		}
		interface Error {
			message: string;
			code?: string;
		}
	}
}

export {};
