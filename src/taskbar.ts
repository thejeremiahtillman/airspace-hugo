import path from "node:path";

import streamDeck, { type KeyAction } from "@elgato/streamdeck";

import { Helper } from "./helper";
import { type AppInfo, assign, fitTitle, pageCount, type Slot, wrapPage } from "./layout";

export const APP_ACTION = "com.deckbar.taskbar.app";
export const PAGE_ACTION = "com.deckbar.taskbar.page";

/** What an app key prints under the icon. */
export type LabelMode = "name" | "title" | "none";

export type AppSettings = {
	label?: LabelMode;
	whenFocused?: "minimize" | "cycle";
	holdToClose?: boolean;
};

/**
 * Owns the list of open apps and decides which app each key shows.
 */
class Taskbar {
	readonly helper = new Helper(path.join(process.cwd(), "helper"), (message) => streamDeck.logger.info(message));

	#apps: AppInfo[] = [];
	#images = new Map<string, string>();
	/** Current page per device. */
	#pages = new Map<string, number>();
	/** App shown on each key, by action id. */
	#bound = new Map<string, AppInfo>();
	/** What was last drawn on each key, to avoid redundant updates. */
	#drawn = new Map<string, string>();
	#labels = new Map<string, LabelMode>();

	/** Starts watching windows. */
	start(): void {
		this.helper.on("image", (key, data) => this.#images.set(key, data));
		this.helper.on("apps", (apps) => {
			this.#apps = apps;
			this.render();
		});
		void this.helper.start();
	}

	/** The app currently shown on a key. */
	appFor(actionId: string): AppInfo | undefined {
		return this.#bound.get(actionId);
	}

	/** Remembers how a key wants to be labelled. */
	setLabel(actionId: string, label: LabelMode | undefined): void {
		this.#labels.set(actionId, label ?? "name");
	}

	/** Forgets what was drawn on a key, so the next render repaints it. */
	invalidate(actionId: string): void {
		this.#drawn.delete(actionId);
	}

	/** Moves a device's keys to the next (+1) or previous (-1) page of apps. */
	turnPage(deviceId: string, step: number): void {
		const slots = this.#slots().get(deviceId)?.length ?? 0;
		const pages = pageCount(this.#apps.length, slots);
		this.#pages.set(deviceId, wrapPage((this.#pages.get(deviceId) ?? 0) + step, pages));
		this.render();
	}

	/** Repaints every key whose content changed. */
	render(): void {
		const slotsByDevice = this.#slots();
		this.#bound.clear();

		for (const [deviceId, keys] of slotsByDevice) {
			const pages = pageCount(this.#apps.length, keys.length);
			const page = wrapPage(Math.min(this.#pages.get(deviceId) ?? 0, pages - 1), pages);
			this.#pages.set(deviceId, page);

			const slots: Slot[] = keys.map((key) => ({
				id: key.id,
				row: key.coordinates?.row ?? 0,
				column: key.coordinates?.column ?? 0,
			}));
			const assigned = assign(slots, this.#apps, page);
			for (const key of keys) {
				const app = assigned.get(key.id);
				if (app) {
					this.#bound.set(key.id, app);
				}
				this.#draw(key, app);
			}
		}

		for (const action of streamDeck.actions) {
			if (action.manifestId === PAGE_ACTION && action.isKey()) {
				const keys = slotsByDevice.get(action.device.id)?.length ?? 0;
				const pages = pageCount(this.#apps.length, keys);
				const title = pages > 1 ? `${(this.#pages.get(action.device.id) ?? 0) + 1}/${pages}` : "";
				if (this.#drawn.get(action.id) !== title) {
					this.#drawn.set(action.id, title);
					void action.setTitle(title);
				}
			}
		}
	}

	#draw(key: KeyAction<AppSettings>, app: AppInfo | undefined): void {
		const mode = this.#labels.get(key.id) ?? "name";
		const title = !app || mode === "none" ? "" : fitTitle(mode === "title" ? app.title : app.name);
		const image = app ? this.#images.get(app.image) : undefined;
		const signature = `${app?.image ?? ""}\n${title}`;
		if (this.#drawn.get(key.id) === signature) {
			return;
		}
		this.#drawn.set(key.id, signature);
		// An undefined image falls back to the empty-slot image from the manifest.
		void key.setImage(image);
		void key.setTitle(title);
	}

	/** Visible app keys, grouped by device. Keys inside multi-actions have no position and are skipped. */
	#slots(): Map<string, KeyAction<AppSettings>[]> {
		const byDevice = new Map<string, KeyAction<AppSettings>[]>();
		for (const action of streamDeck.actions) {
			if (action.manifestId === APP_ACTION && action.isKey() && action.coordinates) {
				const keys = byDevice.get(action.device.id) ?? [];
				keys.push(action as KeyAction<AppSettings>);
				byDevice.set(action.device.id, keys);
			}
		}
		return byDevice;
	}
}

export const taskbar = new Taskbar();
