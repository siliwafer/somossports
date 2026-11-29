import { api, origin } from '#lib/server/api.ts';
import { createSupplyRequest, listSupplyRequests } from '#lib/server/supplies.ts';

/** Wristbands, badges, cards and lanyards asked for for this event (admins and ticketing staff). */
export const GET = api(({ user, params }) => listSupplyRequests(user, params.id!));
/**
 * Body: { kind: wristband | badge | card | lanyard, material, nfc, quantity, needBy (YYYY-MM-DD), design,
 * shipName, shipAddress, contactName, contactEmail, contactPhone, billing: payout | invoice, notes? }.
 * Somos Sports staff are emailed and take it from there.
 */
export const POST = api(({ user, params, body, url }) => createSupplyRequest(user, params.id!, body, origin(url)));
