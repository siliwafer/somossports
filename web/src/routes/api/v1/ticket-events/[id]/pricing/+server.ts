import { api } from '#lib/server/api.ts';
import { setPricing } from '#lib/server/tickets.ts';

/**
 * PUT { tiers: [{ key, name, priceCents, color? }], sections: { sectionId: tierKey }, seats?: { seatId: tierKey | null } }.
 * key is an existing tier id or a new name; prices are what the organization receives.
 */
export const PUT = api(({ user, params, body }) => setPricing(user, params.id!, body), { maxBody: 2 * 1024 * 1024 });
