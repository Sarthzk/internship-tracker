const MAX_AGE_SECONDS = 300;

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
	if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2) return null;
	const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
	for (let i = 0; i < bytes.length; i++)
		bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return bytes;
}

async function hmacKey(secret: string, usage: "sign" | "verify") {
	return crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		[usage],
	);
}

export async function sign(secret: string, timestamp: number, body: string): Promise<string> {
	const mac = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(secret, "sign"),
		new TextEncoder().encode(`${timestamp}.${body}`),
	);
	return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** HMAC-SHA256 over `<timestamp>.<body>` (matches tracker/publish.py), compared in constant time,
 *  and rejected when the timestamp is more than five minutes off. */
export async function verifySignature(
	secret: string,
	timestampHeader: string | null,
	signatureHeader: string | null,
	body: string,
	nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
	if (!secret || !timestampHeader || !signatureHeader || !/^\d{1,12}$/.test(timestampHeader)) {
		return false;
	}
	const timestamp = Number(timestampHeader);
	if (Math.abs(nowSeconds - timestamp) > MAX_AGE_SECONDS) return false;
	const signature = fromHex(signatureHeader);
	if (!signature) return false;
	return crypto.subtle.verify(
		"HMAC",
		await hmacKey(secret, "verify"),
		signature,
		new TextEncoder().encode(`${timestamp}.${body}`),
	);
}
