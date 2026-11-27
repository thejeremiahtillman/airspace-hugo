import streamDeck from "@elgato/streamdeck";

import { AppKey } from "./actions/app-key";
import { CloseAll } from "./actions/close-all";
import { Page } from "./actions/page";
import { taskbar } from "./taskbar";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new AppKey());
streamDeck.actions.registerAction(new CloseAll());
streamDeck.actions.registerAction(new Page());

await streamDeck.connect();
taskbar.start();
