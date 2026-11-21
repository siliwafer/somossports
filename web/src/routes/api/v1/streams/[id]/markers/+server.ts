import { api } from '#lib/server/api.ts';
import { addMarker } from '#lib/server/streams.ts';

/** Body: { atSeconds, kind, label?, playerId? }. Coaches: score|penalty|save|foul|substitution|highlight|note. Families: moment. */
export const POST = api(({ user, params, body }) => addMarker(user, params.id!, body));
