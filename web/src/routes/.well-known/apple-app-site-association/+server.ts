import { json } from '@sveltejs/kit';
import { appleAppSiteAssociation } from '#lib/server/applinks.ts';

// iOS fetches this (through Apple's CDN) to let the app open somossports.com links. No extension, JSON body.
export const GET = () => json(appleAppSiteAssociation(), { headers: { 'cache-control': 'public, max-age=3600' } });
