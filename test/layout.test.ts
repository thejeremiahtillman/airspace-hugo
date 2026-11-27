import { describe, expect, it } from "vitest";

import { type AppInfo, assign, fitTitle, pageCount, parseKeepList, wrapPage } from "../src/layout";

const app = (id: string): AppInfo => ({ id, name: id, title: id, exe: `${id}.exe`, count: 1, active: false, image: id });
const apps = ["a", "b", "c", "d", "e"].map(app);

describe("assign", () => {
	it("fills keys in reading order regardless of the order they were added", () => {
		const slots = [
			{ id: "k3", row: 1, column: 0 },
			{ id: "k1", row: 0, column: 0 },
			{ id: "k2", row: 0, column: 1 },
		];
		const result = assign(slots, apps, 0);
		expect([result.get("k1")?.id, result.get("k2")?.id, result.get("k3")?.id]).toEqual(["a", "b", "c"]);
	});

	it("leaves spare keys empty", () => {
		const slots = [0, 1, 2].map((column) => ({ id: `k${column}`, row: 0, column }));
		const result = assign(slots, apps.slice(0, 2), 0);
		expect(result.get("k2")).toBeUndefined();
		expect(result.size).toBe(3);
	});

	it("shows the remaining apps on the second page", () => {
		const slots = [0, 1, 2].map((column) => ({ id: `k${column}`, row: 0, column }));
		const result = assign(slots, apps, 1);
		expect([result.get("k0")?.id, result.get("k1")?.id, result.get("k2")?.id]).toEqual(["d", "e", undefined]);
	});

	it("falls back to a valid page when apps were closed", () => {
		const slots = [0, 1, 2].map((column) => ({ id: `k${column}`, row: 0, column }));
		expect(assign(slots, apps.slice(0, 2), 4).get("k0")?.id).toBe("a");
	});
});

describe("paging", () => {
	it("counts pages", () => {
		expect(pageCount(0, 5)).toBe(1);
		expect(pageCount(5, 5)).toBe(1);
		expect(pageCount(6, 5)).toBe(2);
		expect(pageCount(6, 0)).toBe(1);
	});

	it("wraps in both directions", () => {
		expect(wrapPage(2, 2)).toBe(0);
		expect(wrapPage(-1, 3)).toBe(2);
	});
});

describe("labels and settings", () => {
	it("shortens long names", () => {
		expect(fitTitle("Notepad")).toBe("Notepad");
		expect(fitTitle("Visual Studio Code")).toBe("Visual St…");
	});

	it("parses the keep list", () => {
		expect(parseKeepList(" StreamDeck.exe, Spotify.exe ;obs64 ")).toEqual(["StreamDeck.exe", "Spotify.exe", "obs64"]);
		expect(parseKeepList(undefined)).toEqual([]);
	});
});
