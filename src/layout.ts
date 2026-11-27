/** An app reported by the Windows helper. */
export type AppInfo = {
	id: string;
	name: string;
	title: string;
	exe: string;
	count: number;
	active: boolean;
	image: string;
};

/** A key on a device that shows one app. */
export type Slot = {
	id: string;
	row: number;
	column: number;
};

/** Number of pages needed to show every app on the given number of keys. */
export function pageCount(appCount: number, slotCount: number): number {
	if (slotCount <= 0) {
		return 1;
	}
	return Math.max(1, Math.ceil(appCount / slotCount));
}

/** Keeps a page index inside the valid range, wrapping around at both ends. */
export function wrapPage(page: number, pages: number): number {
	return ((page % pages) + pages) % pages;
}

/**
 * Hands out apps to keys in reading order (left to right, top to bottom).
 * Keys with no app left over map to `undefined`.
 */
export function assign(slots: Slot[], apps: AppInfo[], page: number): Map<string, AppInfo | undefined> {
	const ordered = [...slots].sort((a, b) => a.row - b.row || a.column - b.column);
	const offset = wrapPage(page, pageCount(apps.length, ordered.length)) * ordered.length;
	return new Map(ordered.map((slot, index) => [slot.id, apps[offset + index]]));
}

/** Shortens a label so it fits on one line of a key. */
export function fitTitle(text: string, max = 10): string {
	const clean = text.trim();
	return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Splits the "apps to keep open" setting into executable names. */
export function parseKeepList(text: string | undefined): string[] {
	return (text ?? "")
		.split(/[,;\n\t]/)
		.map((name) => name.trim())
		.filter((name) => name.length > 0);
}
