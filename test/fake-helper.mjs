// Stands in for DeckbarHelper.exe: reports a fixed set of apps and records the commands it receives.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const png = "data:image/png;base64,iVBORw0KGgo=";
const app = (id, count, active) => ({ id, name: id, title: `${id} window`, exe: `${id}.exe`, count, active, image: `${id}|${count}` });
let apps = [app("notepad", 1, true), app("chrome", 3, false), app("explorer", 1, false), app("Visual Studio Code", 1, false)];

function report() {
	for (const item of apps) {
		console.log(JSON.stringify({ type: "image", key: item.image, data: `${png}#${item.image}` }));
	}
	console.log(JSON.stringify({ type: "apps", apps }));
}

report();
createInterface({ input: process.stdin }).on("line", (line) => {
	appendFileSync(process.env.DECKBAR_COMMAND_LOG, `${line}\n`);
	const [command, id] = line.split("\t");
	if (command === "close") {
		apps = apps.filter((item) => item.id !== id);
		report();
	}
});
