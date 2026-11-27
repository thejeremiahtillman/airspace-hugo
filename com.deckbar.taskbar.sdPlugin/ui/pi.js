// Minimal property inspector: binds every [data-setting] control to the action's settings.
let socket;
let inspectorId;
let settings = {};

function save() {
	socket.send(JSON.stringify({ event: "setSettings", context: inspectorId, payload: settings }));
}

function bind() {
	for (const control of document.querySelectorAll("[data-setting]")) {
		const name = control.dataset.setting;
		const isCheckbox = control.type === "checkbox";
		if (name in settings) {
			if (isCheckbox) {
				control.checked = settings[name] === true;
			} else {
				control.value = settings[name];
			}
		}
		control.addEventListener(isCheckbox || control.tagName === "SELECT" ? "change" : "input", () => {
			settings[name] = isCheckbox ? control.checked : control.value;
			save();
		});
	}
}

// Called by Stream Deck when the inspector opens.
// eslint-disable-next-line no-unused-vars
function connectElgatoStreamDeckSocket(port, uuid, registerEvent, info, actionInfo) {
	inspectorId = uuid;
	settings = JSON.parse(actionInfo).payload.settings ?? {};
	socket = new WebSocket(`ws://127.0.0.1:${port}`);
	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		bind();
	});
}
