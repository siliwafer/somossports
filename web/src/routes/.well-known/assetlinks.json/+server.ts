import { json } from '@sveltejs/kit';
import { assetLinks } from '#lib/server/applinks.ts';

// Android checks this to verify the app's somossports.com app links.
export const GET = () => json(assetLinks(), { headers: { 'cache-control': 'public, max-age=3600' } });
