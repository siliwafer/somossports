/**
 * RFC 3161 timestamps from a public timestamp authority (DigiCert, Sectigo,
 * FreeTSA). We send only a SHA-256 hash; the authority signs "this hash
 * existed at this time" with its own key, so the time doesn't rest on our
 * clock. The token is stored whole: anyone can check it later with
 * `openssl ts -verify`.
 *
 * TSA_URLS overrides the list (comma-separated); "off" disables it. Tests run
 * with it off unless TSA_URLS is set.
 */
import forge from 'node-forge';
import { createHash, randomBytes, verify as verifySig, X509Certificate, constants } from 'node:crypto';

const asn1 = forge.asn1;
const U = asn1.Class.UNIVERSAL;
const T = asn1.Type;

const DEFAULT_URLS = ['http://timestamp.digicert.com', 'http://timestamp.sectigo.com', 'https://freetsa.org/tsr'];

export function tsaUrls(): string[] {
	const env = process.env.TSA_URLS;
	if (env === 'off') return [];
	if (env) return env.split(',').map((s) => s.trim()).filter(Boolean);
	return process.env.NODE_ENV === 'test' ? [] : DEFAULT_URLS;
}

const DIGESTS: Record<string, string> = {
	'1.3.14.3.2.26': 'sha1',
	'2.16.840.1.101.3.4.2.1': 'sha256',
	'2.16.840.1.101.3.4.2.2': 'sha384',
	'2.16.840.1.101.3.4.2.3': 'sha512'
};
const SHA256 = '2.16.840.1.101.3.4.2.1';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_TST_INFO = '1.2.840.113549.1.9.16.1.4';
const OID_RSA_PSS = '1.2.840.113549.1.1.10';
const EKU_TIMESTAMPING = '1.3.6.1.5.5.7.3.8';

// Keep BIT STRINGs as raw bytes so re-encoding gives back the exact DER (forge's types predate the option).
const RAW = { decodeBitStrings: false } as unknown as boolean;
const bin = (b: Buffer) => b.toString('binary');
const buf = (s: string) => Buffer.from(s, 'binary');
const der = (node: forge.asn1.Asn1) => buf(asn1.toDer(node).getBytes());
const oidOf = (node: forge.asn1.Asn1) => asn1.derToOid(node.value as string);
const kids = (node: forge.asn1.Asn1) => node.value as forge.asn1.Asn1[];
/** An INTEGER's bytes as lowercase hex, without leading zero padding. */
const intHex = (node: forge.asn1.Asn1) => buf(node.value as string).toString('hex').replace(/^(00)+(?=.)/, '');

/** A TimeStampReq for a SHA-256 hash (hex), asking for the signer's certificate. */
export function timestampRequest(hashHex: string, nonce: Buffer) {
	const n = Buffer.from(nonce);
	n[0] &= 0x7f; // positive INTEGER
	return der(
		asn1.create(U, T.SEQUENCE, true, [
			asn1.create(U, T.INTEGER, false, asn1.integerToDer(1).getBytes()),
			asn1.create(U, T.SEQUENCE, true, [
				asn1.create(U, T.SEQUENCE, true, [asn1.create(U, T.OID, false, asn1.oidToDer(SHA256).getBytes()), asn1.create(U, T.NULL, false, '')]),
				asn1.create(U, T.OCTETSTRING, false, bin(Buffer.from(hashHex, 'hex')))
			]),
			asn1.create(U, T.INTEGER, false, bin(n)),
			asn1.create(U, T.BOOLEAN, false, String.fromCharCode(0xff))
		])
	);
}

export interface Timestamp {
	/** The TimeStampToken (CMS SignedData), base64. */
	token: string;
	/** When the authority says the hash existed (ISO). */
	time: string;
	/** Who signed it: the certificate's subject CN, e.g. "DigiCert SHA256 RSA4096 Timestamp Responder 2025 1". */
	authority: string;
}

function genTime(s: string) {
	const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\.\d+)?Z$/.exec(s);
	if (!m) throw new Error(`bad genTime ${s}`);
	return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] ? m[7].slice(0, 4) : ''}Z`).toISOString();
}

/**
 * Check a TimeStampToken against the hash it should cover: the imprint matches, the
 * signed attributes carry the TSTInfo's digest, and the signature verifies with the
 * signing certificate in the token (which is for timestamping). Doesn't build a chain
 * to a root: that's what `openssl ts -verify -CAfile` is for.
 */
export function readToken(token: Buffer, hashHex: string, nonceHex?: string): Timestamp {
	const ci = asn1.fromDer(bin(token), RAW);
	if (oidOf(kids(ci)[0]) !== '1.2.840.113549.1.7.2') throw new Error('not SignedData');
	const sd = kids(kids(ci)[1])[0];
	const parts = kids(sd);
	const encap = parts[2];
	if (oidOf(kids(encap)[0]) !== OID_TST_INFO) throw new Error('not a TSTInfo');
	const octets = kids(kids(encap)[1])[0];
	const tstDer = buf(octets.constructed ? kids(octets).map((x) => x.value as string).join('') : (octets.value as string));
	const tst = kids(asn1.fromDer(bin(tstDer), RAW));
	const imprint = kids(tst[2]);
	if (oidOf(kids(imprint[0])[0]) !== SHA256) throw new Error('imprint is not SHA-256');
	if (buf(imprint[1].value as string).toString('hex') !== hashHex.toLowerCase()) throw new Error('timestamp covers a different hash');
	const time = genTime(tst[4].value as string);
	if (nonceHex) {
		const nonce = tst.slice(5).find((x) => x.tagClass === U && x.type === T.INTEGER);
		if (!nonce || intHex(nonce) !== nonceHex.replace(/^(00)+(?=.)/, '')) throw new Error('nonce mismatch');
	}

	const certsNode = parts.find((x, i) => i > 2 && x.tagClass === asn1.Class.CONTEXT_SPECIFIC && x.type === 0);
	const certs = certsNode ? kids(certsNode).map((c) => new X509Certificate(der(c))) : [];
	const signer = kids(kids(parts[parts.length - 1])[0]);
	const sid = signer[1];
	const digestName = DIGESTS[oidOf(kids(signer[2])[0])];
	if (!digestName) throw new Error('unknown digest');
	const attrs = signer[3];
	if (attrs.tagClass !== asn1.Class.CONTEXT_SPECIFIC) throw new Error('no signed attributes');
	const md = kids(attrs).find((a) => oidOf(kids(a)[0]) === OID_MESSAGE_DIGEST);
	if (!md || buf(kids(kids(md)[1])[0].value as string).toString('hex') !== createHash(digestName).update(tstDer).digest('hex')) throw new Error('signed attributes don’t match');
	// The signature is over the attributes re-tagged as a SET.
	const signedAttrs = der(asn1.create(U, T.SET, true, kids(attrs)));
	const sigAlg = oidOf(kids(signer[4])[0]);
	const signature = buf(signer[5].value as string);
	const serial = sid.tagClass === U ? intHex(kids(sid)[1]).replace(/^0+(?=.)/, '') : null;
	const candidates = serial ? certs.filter((c) => c.serialNumber.toLowerCase().replace(/^0+(?=.)/, '') === serial) : certs;
	const cert = candidates.find((c) =>
		verifySig(digestName, signedAttrs, sigAlg === OID_RSA_PSS ? { key: c.publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_AUTO } : c.publicKey, signature)
	);
	if (!cert) throw new Error('signature doesn’t verify');
	if (cert.keyUsage && !cert.keyUsage.includes(EKU_TIMESTAMPING)) throw new Error('certificate is not for timestamping');
	const authority = /(?:^|\n)CN=([^\n]+)/.exec(cert.subject)?.[1] ?? cert.subject.split('\n')[0];
	return { token: token.toString('base64'), time, authority };
}

/** Pull the token out of a TimeStampResp, if granted. */
export function readResponse(resp: Buffer, hashHex: string, nonceHex: string): Timestamp {
	const top = kids(asn1.fromDer(bin(resp), RAW));
	const status = parseInt(intHex(kids(top[0])[0]) || '0', 16);
	if (status !== 0 && status !== 1) throw new Error(`timestamp refused (status ${status})`);
	if (!top[1]) throw new Error('no token');
	return readToken(der(top[1]), hashHex, nonceHex);
}

/** Ask each authority in turn; null if none answered. */
export async function timestamp(hashHex: string): Promise<(Timestamp & { url: string }) | null> {
	for (const url of tsaUrls()) {
		try {
			const nonce = randomBytes(8);
			nonce[0] &= 0x7f;
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'content-type': 'application/timestamp-query' },
				body: new Uint8Array(timestampRequest(hashHex, nonce)),
				signal: AbortSignal.timeout(8000)
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return { ...readResponse(Buffer.from(await res.arrayBuffer()), hashHex, nonce.toString('hex')), url };
		} catch (err) {
			console.error(`[tsa] ${url}: ${(err as Error).message}`);
		}
	}
	return null;
}
