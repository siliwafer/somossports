import { api } from '#lib/server/api.ts';
import { setPhoto } from '#lib/server/profiles.ts';

/** PUT { photo: base64 JPEG/PNG, resized on the device to about 512px }. DELETE removes it. */
export const PUT = api(({ user, params, body }) => setPhoto(user, params.id!, body.photo), { maxBody: 450 * 1024 });
export const DELETE = api(({ user, params }) => setPhoto(user, params.id!, null));
