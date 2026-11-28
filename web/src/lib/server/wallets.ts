/**
 * Digital wallet passes for tickets.
 *
 * Apple Wallet: a signed .pkpass (a zip of pass.json, images, a manifest of
 * their SHA-1s, and a PKCS#7 signature of the manifest). Needs a Pass Type ID
 * certificate from the Apple Developer account:
 *   APPLE_PASS_TYPE_ID   e.g. pass.com.siliwafer.somossports.tickets
 *   APPLE_TEAM_ID        the developer team id
 *   APPLE_PASS_CERT      the pass certificate, PEM (or base64 of the PEM)
 *   APPLE_PASS_KEY       its private key, PEM (or base64 of the PEM)
 *   APPLE_PASS_KEY_PASSPHRASE  if the key is encrypted
 *   APPLE_WWDR_CERT      Apple's WWDR intermediate certificate (G4), PEM
 *
 * Google Wallet: a "Save to Google Wallet" link carrying a JWT signed with a
 * service account that has access to a Google Wallet issuer account:
 *   GOOGLE_WALLET_ISSUER_ID     the issuer id from the Google Pay & Wallet console
 *   GOOGLE_WALLET_CREDENTIALS   the service account's JSON key (or base64 of it)
 *
 * Without these, wallet buttons are hidden; email and in-app QR codes work anyway.
 */
import { createHash, createSign } from 'node:crypto';
import forge from 'node-forge';
import { zip } from './zip.ts';
import { Canvas } from './png.ts';

const env = (k: string) => process.env[k]?.trim() || '';
/** PEM from an env var that may hold the PEM itself (with real or \n line breaks) or base64 of it. */
function pem(k: string) {
	const v = env(k);
	if (!v) return '';
	if (v.includes('-----BEGIN')) return v.replace(/\\n/g, '\n');
	try {
		const d = Buffer.from(v, 'base64').toString('utf8');
		return d.includes('-----BEGIN') ? d : '';
	} catch {
		return '';
	}
}

export const appleWalletReady = () => !!(env('APPLE_PASS_TYPE_ID') && env('APPLE_TEAM_ID') && pem('APPLE_PASS_CERT') && pem('APPLE_PASS_KEY') && pem('APPLE_WWDR_CERT'));

function googleCredentials(): { client_email: string; private_key: string } | null {
	const v = env('GOOGLE_WALLET_CREDENTIALS');
	if (!v || !env('GOOGLE_WALLET_ISSUER_ID')) return null;
	for (const text of [v, (() => { try { return Buffer.from(v, 'base64').toString('utf8'); } catch { return ''; } })()]) {
		try {
			const j = JSON.parse(text);
			if (j.client_email && j.private_key) return j;
		} catch {
			/* try the next form */
		}
	}
	return null;
}
export const googleWalletReady = () => !!googleCredentials();

/** What a pass shows. */
export interface PassTicket {
	itemId: string;
	/** A ticket in, or a parking pass. */
	kind: 'admission' | 'parking';
	qr: string;
	eventId: string;
	title: string;
	orgName: string;
	venueName: string;
	venueAddress: string | null;
	startsAt: string;
	doorsAt: string | null;
	section: string;
	row: string | null;
	seat: string | null;
	tierName: string;
	holder: string;
	orderId: string;
	color: string;
	/** Labels in the buyer's language. */
	labels: { section: string; row: string; seat: string; admission: string; parking: string; lot: string; date: string; doors: string; venue: string; holder: string; order: string; terms: string; termsText: string };
}

// ---------- Apple Wallet ----------

/** The pass icon and logo: Somos Sports's flag on the brand blue. */
function passImages() {
	const icon = (size: number) => {
		const c = new Canvas(size, size, '#2546f0');
		c.rect(0.3, 0.2, 0.36, 0.8, '#ffffff');
		c.poly([[0.36, 0.22], [0.78, 0.36], [0.36, 0.5]], '#ffffff');
		return c.png();
	};
	return { 'icon.png': icon(29), 'icon@2x.png': icon(58), 'icon@3x.png': icon(87), 'logo.png': icon(50), 'logo@2x.png': icon(100) };
}

const hexToRgb = (h: string) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;

export function passJson(t: PassTicket) {
	const when = new Date(t.startsAt);
	return {
		formatVersion: 1,
		passTypeIdentifier: env('APPLE_PASS_TYPE_ID'),
		teamIdentifier: env('APPLE_TEAM_ID'),
		serialNumber: t.itemId,
		organizationName: t.orgName,
		description: `${t.title} · ${t.orgName}`,
		logoText: t.orgName,
		foregroundColor: 'rgb(255, 255, 255)',
		labelColor: 'rgb(220, 226, 255)',
		backgroundColor: hexToRgb(t.color),
		relevantDate: when.toISOString(),
		expirationDate: new Date(when.getTime() + 12 * 3600_000).toISOString(),
		barcodes: [{ format: 'PKBarcodeFormatQR', message: t.qr, messageEncoding: 'iso-8859-1', altText: t.itemId.slice(-8).toUpperCase() }],
		eventTicket: {
			headerFields: [{ key: 'date', label: t.labels.date, value: when.toISOString(), dateStyle: 'PKDateStyleMedium', timeStyle: 'PKDateStyleShort' }],
			primaryFields: [{ key: 'event', label: t.kind === 'parking' ? `${t.labels.parking} · ${t.venueName}` : t.venueName, value: t.title }],
			secondaryFields: t.kind === 'parking'
				? [{ key: 'lot', label: t.labels.lot, value: t.section }]
				: t.row && t.seat
				? [
						{ key: 'section', label: t.labels.section, value: t.section },
						{ key: 'row', label: t.labels.row, value: t.row },
						{ key: 'seat', label: t.labels.seat, value: t.seat }
					]
				: [
						{ key: 'section', label: t.labels.section, value: t.section },
						{ key: 'admission', label: t.tierName, value: t.labels.admission }
					],
			auxiliaryFields: [
				{ key: 'holder', label: t.labels.holder, value: t.holder },
				...(t.doorsAt ? [{ key: 'doors', label: t.labels.doors, value: new Date(t.doorsAt).toISOString(), timeStyle: 'PKDateStyleShort' }] : [])
			],
			backFields: [
				{ key: 'venue', label: t.labels.venue, value: [t.venueName, t.venueAddress].filter(Boolean).join('\n') },
				{ key: 'order', label: t.labels.order, value: t.orderId },
				{ key: 'terms', label: t.labels.terms, value: t.labels.termsText }
			]
		}
	};
}

/** PKCS#7 detached signature of the manifest, with the pass certificate and Apple's WWDR certificate. */
function signManifest(manifest: Buffer) {
	const cert = forge.pki.certificateFromPem(pem('APPLE_PASS_CERT'));
	const wwdr = forge.pki.certificateFromPem(pem('APPLE_WWDR_CERT'));
	const keyPem = pem('APPLE_PASS_KEY');
	const key = env('APPLE_PASS_KEY_PASSPHRASE') ? forge.pki.decryptRsaPrivateKey(keyPem, env('APPLE_PASS_KEY_PASSPHRASE')) : forge.pki.privateKeyFromPem(keyPem);
	if (!key) throw new Error('APPLE_PASS_KEY could not be read');
	const p7 = forge.pkcs7.createSignedData();
	p7.content = forge.util.createBuffer(manifest.toString('binary'));
	p7.addCertificate(cert);
	p7.addCertificate(wwdr);
	p7.addSigner({
		key: key as forge.pki.rsa.PrivateKey,
		certificate: cert,
		digestAlgorithm: forge.pki.oids.sha256,
		authenticatedAttributes: [
			{ type: forge.pki.oids.contentType, value: forge.pki.oids.data },
			{ type: forge.pki.oids.messageDigest },
			{ type: forge.pki.oids.signingTime, value: new Date() as unknown as string }
		]
	});
	p7.sign({ detached: true });
	return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary');
}

/** A signed Apple Wallet pass for one ticket. */
export function applePass(t: PassTicket): Buffer {
	if (!appleWalletReady()) throw new Error('Apple Wallet isn’t set up');
	const files: Record<string, Buffer> = { 'pass.json': Buffer.from(JSON.stringify(passJson(t))), ...passImages() };
	const manifest = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, createHash('sha1').update(data).digest('hex')]))));
	return zip([...Object.entries(files).map(([name, data]) => ({ name, data })), { name: 'manifest.json', data: manifest }, { name: 'signature', data: signManifest(manifest) }]);
}

// ---------- Google Wallet ----------

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');
const gid = (s: string) => s.replace(/[^\w.-]/g, '_');
const localized = (value: string) => ({ defaultValue: { language: 'en-US', value } });

/** The payload of a "Save to Google Wallet" JWT for these tickets (all from one event). */
export function googlePayload(tickets: PassTicket[], origin: string) {
	const issuer = env('GOOGLE_WALLET_ISSUER_ID');
	const t0 = tickets[0];
	const classId = `${issuer}.${gid(`tl-event-${t0.eventId}`)}`;
	return {
		eventTicketClasses: [
			{
				id: classId,
				issuerName: t0.orgName,
				reviewStatus: 'UNDER_REVIEW',
				eventName: localized(t0.title),
				venue: { name: localized(t0.venueName), address: localized(t0.venueAddress ?? t0.venueName) },
				dateTime: { start: t0.startsAt, ...(t0.doorsAt ? { doorsOpen: t0.doorsAt } : {}) },
				hexBackgroundColor: t0.color
			}
		],
		eventTicketObjects: tickets.map((t) => ({
			id: `${issuer}.${gid(`tl-ticket-${t.itemId}`)}`,
			classId,
			state: 'ACTIVE',
			ticketHolderName: t.holder,
			ticketNumber: t.itemId.slice(-8).toUpperCase(),
			ticketType: localized(t.kind === 'parking' ? `${t.labels.parking} · ${t.tierName}` : t.tierName),
			...(t.kind === 'parking' ? {} : { seatInfo: { section: localized(t.section), ...(t.row ? { row: localized(t.row) } : {}), ...(t.seat ? { seat: localized(t.seat) } : {}) } }),
			barcode: { type: 'QR_CODE', value: t.qr, alternateText: t.itemId.slice(-8).toUpperCase() },
			linksModuleData: { uris: [{ uri: origin, description: 'Somos Sports' }] }
		}))
	};
}

/** A "Save to Google Wallet" link for these tickets, or null when Google Wallet isn't set up. */
export function googleWalletUrl(tickets: PassTicket[], origin: string) {
	const creds = googleCredentials();
	if (!creds || !tickets.length) return null;
	const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
	const claims = b64url(JSON.stringify({ iss: creds.client_email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000), origins: [origin], payload: googlePayload(tickets, origin) }));
	const sig = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(creds.private_key).toString('base64url');
	return `https://pay.google.com/gp/v/save/${header}.${claims}.${sig}`;
}
