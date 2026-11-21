import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** Teams moved to the Me page. */
export const load: PageLoad = () => redirect(307, '/me');
