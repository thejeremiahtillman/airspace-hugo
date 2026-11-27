import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

import type { AppInfo } from "./layout";

type HelperMessage =
	| { type: "apps"; apps: AppInfo[] }
	| { type: "image"; key: string; data: string }
	| { type: "log"; message: string };

type Log = (message: string) => void;

/**
 * Compiles the helper from its C# source with the compiler that ships with Windows (.NET Framework 4.x),
 * so the plugin needs no native modules and no separate download. Recompiles only when the source changes.
 */
async function buildHelper(dir: string): Promise<string> {
	const source = path.join(dir, "DeckbarHelper.cs");
	const exe = path.join(dir, "DeckbarHelper.exe");
	const stamp = path.join(dir, "DeckbarHelper.hash");
	const hash = createHash("sha1").update(readFileSync(source)).digest("hex");
	if (existsSync(exe) && existsSync(stamp) && readFileSync(stamp, "utf8") === hash) {
		return exe;
	}

	const windir = process.env.WINDIR ?? "C:\\Windows";
	const compiler = ["Framework64", "Framework"]
		.map((flavor) => path.join(windir, "Microsoft.NET", flavor, "v4.0.30319", "csc.exe"))
		.find((candidate) => existsSync(candidate));
	if (!compiler) {
		throw new Error("The .NET Framework C# compiler (csc.exe) was not found.");
	}

	const args = ["/nologo", "/optimize+", "/target:exe", `/out:${exe}`, "/r:System.Drawing.dll", "/r:System.Xml.dll", source];
	await new Promise<void>((resolve, reject) => {
		execFile(compiler, args, { windowsHide: true }, (error, stdout, stderr) => {
			if (error) {
				reject(new Error(`Compiling the helper failed: ${stdout || stderr || error.message}`));
			} else {
				resolve();
			}
		});
	});
	writeFileSync(stamp, hash);
	return exe;
}

/**
 * Runs the Windows helper and turns its output into events:
 * `apps` (the open apps, in taskbar order) and `image` (a rendered key image).
 */
export class Helper extends EventEmitter<{ apps: [AppInfo[]]; image: [string, string] }> {
	#child?: ChildProcessWithoutNullStreams;
	#restarts: number[] = [];
	#stopped = false;

	constructor(
		private readonly dir: string,
		private readonly log: Log,
	) {
		super();
	}

	/** Starts the helper; it is restarted automatically if it exits. */
	async start(): Promise<void> {
		// DECKBAR_HELPER points at a script that speaks the helper protocol, used by the tests.
		const fake = process.env.DECKBAR_HELPER;
		if (!fake && process.platform !== "win32") {
			this.log("Deckbar only works on Windows; the helper was not started.");
			return;
		}

		try {
			const child = fake
				? spawn(process.execPath, [fake])
				: spawn(await buildHelper(this.dir), [], { windowsHide: true });
			this.#child = child;
			createInterface({ input: child.stdout }).on("line", (line) => this.#receive(line));
			child.stderr.on("data", (data) => this.log(`helper: ${String(data).trim()}`));
			child.on("error", (error) => this.log(`helper failed: ${error.message}`));
			child.on("exit", (code) => {
				this.#child = undefined;
				if (!this.#stopped) {
					this.log(`helper exited with code ${code}`);
					this.#restart();
				}
			});
		} catch (error) {
			this.log(String(error));
			this.#restart();
		}
	}

	/** Stops the helper for good. */
	stop(): void {
		this.#stopped = true;
		this.#child?.stdin.end("quit\n");
	}

	/** Brings an app to the front, or cycles / minimizes when it is already there. */
	activate(appId: string, whenFocused: "minimize" | "cycle"): void {
		this.#send(["activate", appId, whenFocused]);
	}

	/** Asks every window of an app to close. */
	close(appId: string): void {
		this.#send(["close", appId]);
	}

	/** Asks every app to close, except the executables in `keep`. */
	closeAll(keep: string[]): void {
		this.#send(["closeall", ...keep]);
	}

	#send(parts: string[]): void {
		this.#child?.stdin.write(`${parts.map((part) => part.replace(/[\t\r\n]/g, " ")).join("\t")}\n`);
	}

	#receive(line: string): void {
		let message: HelperMessage;
		try {
			message = JSON.parse(line);
		} catch {
			this.log(`helper sent something unreadable: ${line.slice(0, 200)}`);
			return;
		}
		if (message.type === "apps") {
			this.emit("apps", message.apps);
		} else if (message.type === "image") {
			this.emit("image", message.key, message.data);
		} else if (message.type === "log") {
			this.log(`helper: ${message.message}`);
		}
	}

	#restart(): void {
		// Give up after 5 restarts in a minute rather than spinning forever.
		const now = Date.now();
		this.#restarts = this.#restarts.filter((time) => now - time < 60_000);
		if (this.#restarts.length >= 5) {
			this.log("The helper keeps failing. Restart the plugin after fixing the problem above.");
			return;
		}
		this.#restarts.push(now);
		setTimeout(() => void this.start(), 2000);
	}
}
