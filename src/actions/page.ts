import { action, type KeyDownEvent, SingletonAction, type WillAppearEvent } from "@elgato/streamdeck";

import { PAGE_ACTION, taskbar } from "../taskbar";

type PageSettings = {
	direction?: "next" | "previous";
};

/**
 * Flips through pages of apps when there are more apps than keys.
 */
@action({ UUID: PAGE_ACTION })
export class Page extends SingletonAction<PageSettings> {
	override onWillAppear(ev: WillAppearEvent<PageSettings>): void {
		taskbar.invalidate(ev.action.id);
		taskbar.render();
	}

	override onKeyDown(ev: KeyDownEvent<PageSettings>): void {
		taskbar.turnPage(ev.action.device.id, ev.payload.settings.direction === "previous" ? -1 : 1);
	}
}
