import { describe, expect, it } from "vitest";
import { readTelegramResult, telegramLoginUrl } from "~/lib/telegram-login";

const encode = (v: unknown) =>
	Buffer.from(JSON.stringify(v)).toString("base64").replaceAll("+", "-").replaceAll("/", "_");

describe("telegram redirect sign-in", () => {
	it("asks Telegram to come back to the same page with the destination kept", () => {
		const url = new URL(telegramLoginUrl("42", "https://zeroyoe.app", `/login?next=${encodeURIComponent("/saved?tab=a&b=1")}`));
		expect(url.origin).toBe("https://oauth.telegram.org");
		expect(url.searchParams.get("bot_id")).toBe("42");
		const back = new URL(url.searchParams.get("return_to") as string);
		expect(back.pathname).toBe("/login");
		expect(back.searchParams.get("next")).toBe("/saved?tab=a&b=1");
	});
	it("reads the signed result, including names in Indian scripts and without padding", () => {
		const user = { id: 42, first_name: "सार्थक ??>>", auth_date: 1, hash: "ab" };
		expect(readTelegramResult(`#tgAuthResult=${encode(user)}`)).toEqual(user);
		expect(readTelegramResult(`#tgAuthResult=${encode(user).replace(/=+$/, "")}`)).toEqual(user);
	});
	it("tells no result apart from a declined or broken one", () => {
		expect(readTelegramResult("")).toBeNull();
		expect(readTelegramResult("#filters")).toBeNull();
		expect(readTelegramResult(`#tgAuthResult=${encode(false)}`)).toBe(false);
		expect(readTelegramResult("#tgAuthResult=%%%")).toBeNull();
		expect(readTelegramResult("#tgAuthResult=abc")).toBe(false);
	});
});
