import { api } from '#lib/server/api.ts';
import { importSeatCsv } from '#lib/server/venues.ts';

/** Seats from a spreadsheet. Body: { csv: "row,seat,x,y[,accessible]" lines, mode: add|replace } */
export const POST = api(({ user, params, body }) => importSeatCsv(user, params.id!, body), { maxBody: 2 * 1024 * 1024 });
