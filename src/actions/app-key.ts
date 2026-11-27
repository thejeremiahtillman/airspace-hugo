import {
	action,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type KeyUpEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { APP_ACTION, type AppSettings, taskbar } from "../taskbar";

const HOLD_MS = 700;

/**
 * One slot of the taskbar. Press to jump to the app, hold to close it.
 */
@action({ UUID: APP_ACTION })
export class AppKey extends SingletonAction<AppSettings> {
	/** Hold timers by action id. A missing entry on key up means the hold already fired. */
	#holds = new Map<string, NodeJS.Timeout>();

	override onWillAppear(ev: WillAppearEvent<AppSettings>): void {
		taskbar.setLabel(ev.action.id, ev.payload.settings.label);
		taskbar.invalidate(ev.action.id);
		taskbar.render();
	}

	override onWillDisappear(ev: WillDisappearEvent<AppSettings>): void {
		taskbar.invalidate(ev.action.id);
		// Render once Stream Deck has dropped the key, so the remaining keys close the gap.
		setTimeout(() => taskbar.render(), 50);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<AppSettings>): void {
		taskbar.setLabel(ev.action.id, ev.payload.settings.label);
		taskbar.render();
	}

	override onKeyDown(ev: KeyDownEvent<AppSettings>): void {
		const id = ev.action.id;
		const fire = (): void => {
			this.#holds.delete(id);
			const app = taskbar.appFor(id);
			if (app) {
				taskbar.helper.close(app.id);
				void ev.action.showOk();
			}
		};
		// With hold-to-close off, the timer never fires and key up always activates.
		const delay = ev.payload.settings.holdToClose === false ? 2 ** 31 - 1 : HOLD_MS;
		this.#holds.set(id, setTimeout(fire, delay));
	}

	override onKeyUp(ev: KeyUpEvent<AppSettings>): void {
		const timer = this.#holds.get(ev.action.id);
		if (!timer) {
			return;
		}
		clearTimeout(timer);
		this.#holds.delete(ev.action.id);

		const app = taskbar.appFor(ev.action.id);
		if (app) {
			taskbar.helper.activate(app.id, ev.payload.settings.whenFocused ?? "minimize");
		}
	}
}
