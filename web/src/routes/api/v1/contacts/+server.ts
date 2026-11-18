import { api } from '#lib/server/api.ts';
import { contacts } from '#lib/server/chat.ts';

export const GET = api(({ user }) => contacts(user));
