import { api } from '#lib/server/api.ts';
import { getProfile, updateProfile } from '#lib/server/profiles.ts';

/** A player's private details. PATCH { email, phone, school, gradDate, gpa, sharedTeamIds }. */
export const GET = api(({ user, params }) => getProfile(user, params.id!));
export const PATCH = api(({ user, params, body }) => updateProfile(user, params.id!, body));
