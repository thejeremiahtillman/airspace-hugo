import { action, type KeyDownEvent, SingletonAction, type WillDisappearEvent } from "@elgato/streamdeck";

import { parseKeepList } from "../layout";
import { taskbar } from "../taskbar";

const CONFIRM_MS = 3000;

type CloseAllSettings = {
	confirm?: boolean;
	keep?: string;
};

/**
 * Closes every open app. By default it needs a second press within three seconds.
 */
@action({ UUID: "com.deckbar.taskbar.close-all" })
export class CloseAll extends SingletonAction<CloseAllSettings> {
	/** Keys waiting for their confirming press, by action id. */
	#armed = new Map<string, NodeJS.Timeout>();

	override onWillDisappear(ev: WillDisappearEvent<CloseAllSettings>): void {
		clearTimeout(this.#armed.get(ev.action.id));
		this.#armed.delete(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent<CloseAllSettings>): Promise<void> {
		const { confirm = true, keep = "StreamDeck.exe" } = ev.payload.settings;
		const id = ev.action.id;
		const armed = this.#armed.get(id);

		if (confirm && !armed) {
			await ev.action.setTitle("Sure?");
			this.#armed.set(
				id,
				setTimeout(() => {
					this.#armed.delete(id);
					// Clearing the plugin's title hands the key back to the title the user typed.
					void ev.action.setTitle(undefined);
				}, CONFIRM_MS),
			);
			return;
		}

		clearTimeout(armed);
		this.#armed.delete(id);
		taskbar.helper.closeAll(parseKeepList(keep));
		await ev.action.setTitle(undefined);
		await ev.action.showOk();
	}
}
