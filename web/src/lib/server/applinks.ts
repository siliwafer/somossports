/**
 * Universal links (iOS) and app links (Android) for somossports.com: the files each OS fetches
 * from /.well-known to let the apps open links to the site. Only these paths open in the app;
 * everything else stays in the browser. Keep the list in step with AppLink (iOS) and
 * routeForPath (Android).
 *
 *   APPLE_TEAM_ID         Apple developer team (default the project's, 383VYQFVTT)
 *   IOS_BUNDLE_ID         default com.siliwafer.somossports
 *   ANDROID_PACKAGE       default com.siliwafer.somossports
 *   ANDROID_CERT_SHA256   signing certificate fingerprints, comma-separated ("AB:CD:…"),
 *                         from Play Console → App integrity → App signing (and upload key)
 */
export const APP_PATHS = ['/join/', '/events/', '/teams/', '/link/', '/forms/', '/chat/', '/import/', '/payments', '/discover', '/today', '/me', '/orgs/'];

const bundleId = () => process.env.IOS_BUNDLE_ID || 'com.siliwafer.somossports';
const appId = () => `${process.env.APPLE_TEAM_ID || '383VYQFVTT'}.${bundleId()}`;

export function appleAppSiteAssociation() {
	const components = APP_PATHS.map((p) => ({ '/': p.endsWith('/') ? `${p}*` : p }));
	return {
		applinks: { details: [{ appIDs: [appId()], components }] },
		webcredentials: { apps: [appId()] }
	};
}

export function assetLinks() {
	const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? '').split(',').map((f) => f.trim().toUpperCase()).filter(Boolean);
	return [
		{
			relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
			target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE || 'com.siliwafer.somossports', sha256_cert_fingerprints: fingerprints }
		}
	];
}
