// Runs the built plugin against a stand-in for the Stream Deck app (a WebSocket server)
// and a stand-in for the Windows helper, then checks what ends up on the keys.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type WebSocket, WebSocketServer } from "ws";

const root = path.resolve(import.meta.dirname, "..");
const pluginDir = path.join(root, "com.deckbar.taskbar.sdPlugin");
const commandLog = path.join(mkdtempSync(path.join(tmpdir(), "deckbar-")), "commands.log");

type Message = { event: string; context?: string; payload?: { image?: string; title?: string } };

let server: WebSocketServer;
let socket: WebSocket;
let plugin: ChildProcess;
const received: Message[] = [];

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const commands = (): string[] => (existsSync(commandLog) ? readFileSync(commandLog, "utf8").trim().split("\n") : []);

/** The most recent value of a command for a key, e.g. the title currently shown. */
function last(event: string, context: string): Message | undefined {
	return received.filter((message) => message.event === event && message.context === context).at(-1);
}

function send(event: string, action: string, context: string, payload: object = {}): void {
	socket.send(JSON.stringify({ event, action, context, device: "dev1", payload }));
}

function appear(action: string, context: string, row: number, column: number, settings: object = {}): void {
	send("willAppear", action, context, { controller: "Keypad", coordinates: { row, column }, isInMultiAction: false, settings });
}

beforeAll(async () => {
	server = new WebSocketServer({ port: 0 });
	const port = (server.address() as { port: number }).port;
	const connected = new Promise<void>((resolve) => {
		server.on("connection", (client) => {
			socket = client;
			client.on("message", (data) => {
				const message = JSON.parse(String(data)) as Message;
				received.push(message);
				if (message.event === "registerPlugin") {
					resolve();
				}
			});
		});
	});

	const info = {
		application: { font: "Segoe UI", language: "en", platform: "windows", platformVersion: "10.0", version: "7.1.0" },
		colors: {},
		devicePixelRatio: 1,
		devices: [{ id: "dev1", name: "Stream Deck", size: { columns: 5, rows: 3 }, type: 0 }],
		plugin: { uuid: "com.deckbar.taskbar", version: "1.0.0.0" },
	};
	plugin = spawn(
		process.execPath,
		["bin/plugin.js", "-port", String(port), "-pluginUUID", "com.deckbar.taskbar", "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)],
		{
			cwd: pluginDir,
			env: { ...process.env, DECKBAR_HELPER: path.join(root, "test", "fake-helper.mjs"), DECKBAR_COMMAND_LOG: commandLog },
			stdio: "inherit",
		},
	);
	await connected;

	// Three app keys, added out of order, plus a page key.
	appear("com.deckbar.taskbar.app", "key-c", 0, 2);
	appear("com.deckbar.taskbar.app", "key-a", 0, 0);
	appear("com.deckbar.taskbar.app", "key-b", 0, 1, { label: "title", whenFocused: "cycle" });
	appear("com.deckbar.taskbar.page", "key-page", 0, 4);
	await wait(1500);
}, 20_000);

afterAll(() => {
	plugin?.kill();
	server?.close();
});

describe("plugin", () => {
	it("puts apps on keys in reading order with their icon and label", () => {
		expect(last("setTitle", "key-a")?.payload?.title).toBe("notepad");
		expect(last("setTitle", "key-b")?.payload?.title).toBe("chrome wi…");
		expect(last("setTitle", "key-c")?.payload?.title).toBe("explorer");
		expect(last("setImage", "key-b")?.payload?.image).toMatch(/^data:image\/png;base64,.+#chrome\|3$/);
	});

	it("shows the page position when apps overflow the keys", () => {
		expect(last("setTitle", "key-page")?.payload?.title).toBe("1/2");
	});

	it("activates the app on a short press, using the key's settings", async () => {
		send("keyDown", "com.deckbar.taskbar.app", "key-b", { settings: { label: "title", whenFocused: "cycle" } });
		send("keyUp", "com.deckbar.taskbar.app", "key-b", { settings: { label: "title", whenFocused: "cycle" } });
		await wait(300);
		expect(commands()).toContain("activate\tchrome\tcycle");
	});

	it("flips to the next page", async () => {
		send("keyDown", "com.deckbar.taskbar.page", "key-page", { settings: {} });
		await wait(300);
		expect(last("setTitle", "key-a")?.payload?.title).toBe("Visual St…");
		expect(last("setTitle", "key-b")?.payload?.title).toBe("");
		expect(last("setTitle", "key-page")?.payload?.title).toBe("2/2");
		send("keyDown", "com.deckbar.taskbar.page", "key-page", { settings: {} });
		await wait(300);
		expect(last("setTitle", "key-a")?.payload?.title).toBe("notepad");
	});

	it("closes the app on a long press and shifts the others up", async () => {
		send("keyDown", "com.deckbar.taskbar.app", "key-a", { settings: {} });
		await wait(1000);
		send("keyUp", "com.deckbar.taskbar.app", "key-a", { settings: {} });
		await wait(300);
		expect(commands()).toContain("close\tnotepad");
		expect(commands()).not.toContain("activate\tnotepad\tminimize");
		expect(received.some((message) => message.event === "showOk" && message.context === "key-a")).toBe(true);
		expect(last("setTitle", "key-a")?.payload?.title).toBe("chrome");
	});

	it("needs two presses to close everything, and passes the keep list", async () => {
		appear("com.deckbar.taskbar.close-all", "key-x", 2, 4, { keep: "StreamDeck.exe, Spotify.exe" });
		const settings = { settings: { keep: "StreamDeck.exe, Spotify.exe" } };
		send("keyDown", "com.deckbar.taskbar.close-all", "key-x", settings);
		await wait(300);
		expect(last("setTitle", "key-x")?.payload?.title).toBe("Sure?");
		expect(commands().some((line) => line.startsWith("closeall"))).toBe(false);
		send("keyDown", "com.deckbar.taskbar.close-all", "key-x", settings);
		await wait(300);
		expect(commands()).toContain("closeall\tStreamDeck.exe\tSpotify.exe");
	});
});
