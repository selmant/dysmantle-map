const ICON_LABELS = {
	iconCampfire: "Campfire",
	iconQuest: "Quest",
	iconRadio: "Radio",
	iconBoss: "Boss",
	iconBuriedTreasure: "Buried Treasure",
	iconBuriedTeleporter: "Buried Teleporter",
	iconChest: "Timed Chest",
	iconFishingSpot: "Fishing Spot",
	iconArenaObelisk: "Arena Obelisk",
	iconLinkTower: "Link Tower",
	iconLinkRelay: "Link Relay",
	iconFuelCell: "Fuel Cell",
	iconTomb: "Tomb",
	iconWishingWell: "Wishing Well",
	iconTerminal: "Terminal",
	iconEntryway: "Entryway",
	iconHatch: "Shelter",
	iconShelterLoudspeaker: "Shelter Loudspeaker",
	iconAudioLog: "Audio Log",
	iconMythTablet: "Myth Tablet",
	iconFarmable: "Farmable",
	iconFixable: "Fixable",
	iconFabricator: "Fabricator",
	iconRift: "Rift",
	iconManaChamber: "Mana Chamber",
	iconEnergyRelay: "Energy Relay",
	iconStash: "Stash",
	iconUnknown: "Dog House",
	iconLock: "Locked Door",
	iconLock1: "Locked Door",
	iconLock2: "Locked Door",
	iconLock3: "Locked Door",
};

const COLLECTED_XML_NODES = new Set([
	"CAMPFIRES",
	"RADIOS",
	"TIMED_CHESTS",
	"WISHING_WELLS",
	"UW_CAMPFIRES_FOUND",
	"COMBAT_ALTARS",
	"BOSS",
]);

function indexOfBytes(haystack, needle, from) {
	outer: for (let i = from; i <= haystack.length - needle.length; i++) {
		for (let j = 0; j < needle.length; j++) {
			if (haystack[i + j] !== needle[j]) continue outer;
		}
		return i;
	}
	return -1;
}

function decodeLatin1(bytes) {
	let out = "";
	for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
	return out;
}

async function decompressProfileSave(arrayBuffer) {
	const bytes = new Uint8Array(arrayBuffer);
	const magic = decodeLatin1(bytes.subarray(0, 4));
	if (magic !== "10tc") {
		throw new Error("Not a DYSMANTLE profile.save (expected 10tc header)");
	}
	const compressed = bytes.subarray(12);
	if (typeof DecompressionStream === "undefined") {
		throw new Error("This browser cannot inflate zlib saves. Use a current Chrome, Firefox, or Edge.");
	}
	const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

function parseContainerSegments(data) {
	const segments = [];
	const needle = [0x53, 0x45, 0x47, 0x4d, 0x45, 0x4e, 0x54, 0x00]; // SEGMENT\0
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	let idx = 0;
	while (idx < data.length) {
		const i = indexOfBytes(data, needle, idx);
		if (i < 0) break;
		const nameStart = i + 12;
		let nameEnd = nameStart;
		while (nameEnd < data.length && data[nameEnd] !== 0) nameEnd++;
		const name = decodeLatin1(data.subarray(nameStart, nameEnd));
		const payloadSize = view.getUint32(nameEnd + 1, true);
		const payloadStart = nameEnd + 5;
		segments.push({
			name,
			payload: data.subarray(payloadStart, payloadStart + payloadSize),
		});
		idx = i + 8;
	}
	return segments;
}

function uint32List(payload) {
	const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
	const n = Math.floor(payload.byteLength / 4);
	const ids = [];
	for (let i = 0; i < n; i++) ids.push(view.getUint32(i * 4, true));
	return ids;
}

function collectXmlPuids(xmlText) {
	const ids = new Set();
	const doc = new DOMParser().parseFromString(xmlText, "text/xml");
	if (doc.querySelector("parsererror")) {
		throw new Error("Failed to parse save XML");
	}

	const addFromAttribs = (node) => {
		if (!node || !node.attributes) return;
		for (const attr of node.attributes) {
			const match = attr.name.match(/(?:puid_?|looted_|PUID_)(\d+)/i);
			if (match) ids.add(Number(match[1]));
		}
	};

	for (const nodeId of COLLECTED_XML_NODES) {
		const node = doc.querySelector(`array[id="WORLD_STATES"] > node[id="${nodeId}"]`);
		addFromAttribs(node);
	}

	const fishing = doc.querySelector(`array[id="FISHING"] > node[id="times_fished_at_spot"]`);
	addFromAttribs(fishing);

	return ids;
}

async function collectedIdsFromSave(arrayBuffer) {
	const inflated = await decompressProfileSave(arrayBuffer);
	const segments = parseContainerSegments(inflated);
	const collected = new Set();

	let xmlText = null;
	for (const segment of segments) {
		if (segment.name === "xml") {
			xmlText = decodeLatin1(segment.payload);
		}
		if (segment.name.startsWith("COMPLETED_OBJECTS&")) {
			for (const id of uint32List(segment.payload)) collected.add(id);
		}
	}

	if (!xmlText) {
		const start = indexOfBytes(inflated, [0x3c, 0x3f, 0x78, 0x6d, 0x6c], 0); // <?xml
		if (start >= 0) {
			const endNeedle = "</root>";
			const endBytes = [];
			for (let i = 0; i < endNeedle.length; i++) endBytes.push(endNeedle.charCodeAt(i));
			const end = indexOfBytes(inflated, endBytes, start);
			if (end >= 0) xmlText = decodeLatin1(inflated.subarray(start, end + endNeedle.length));
		}
	}
	if (xmlText) {
		for (const id of collectXmlPuids(xmlText)) collected.add(id);
	}

	return collected;
}

function poiLabel(marker) {
	return (marker.description || "")
		.replace(/<br\s*\/?>/gi, " · ")
		.replace(/<[^>]+>/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function summarizeCollected(collectedIds) {
	const pois = (markersData || []).filter((m) => m.type === "poi");
	const byIcon = {};
	const missing = [];
	let matched = 0;

	for (const poi of pois) {
		const icon = poi.icon || "unknown";
		if (!byIcon[icon]) byIcon[icon] = { total: 0, collected: 0 };
		byIcon[icon].total += 1;
		if (collectedIds.has(poi.id)) {
			byIcon[icon].collected += 1;
			matched += 1;
		} else {
			missing.push(poi);
		}
	}

	return { matched, total: pois.length, byIcon, missing };
}

function renderMissingList(missing) {
	const groups = {};
	for (const poi of missing) {
		const label = ICON_LABELS[poi.icon] || poi.icon;
		if (!groups[label]) groups[label] = [];
		groups[label].push(poi);
	}

	const names = Object.keys(groups).sort();
	let html = `<div class="title">Missing (${missing.length})</div><hr>`;
	if (!missing.length) {
		html += `<div>Nothing left that the save can prove is uncollected.</div>`;
		document.getElementById("missing-list").innerHTML = html;
		return;
	}

	for (const name of names) {
		const items = groups[name];
		html += `<div class="title">${name} — ${items.length}</div>`;
		for (const poi of items) {
			const area = poi.t ? getAreaName(poi.t) : "";
			html += `<div class="missing-row" data-id="${poi.id}">${poiLabel(poi)}${area ? ` · ${area}` : ""}</div>`;
		}
	}
	document.getElementById("missing-list").innerHTML = html;
	$("#missing-list .missing-row").click(function () {
		flyToPoi(Number($(this).data("id")));
		$("#missing-dialog").fadeOut(400);
	});
}

function renderSaveSummary(stats) {
	const lines = Object.entries(stats.byIcon)
		.sort((a, b) => b[1].total - a[1].total)
		.map(([icon, s]) => {
			const name = ICON_LABELS[icon] || icon;
			return `<div class="save-stat">${name}: ${s.collected}/${s.total}</div>`;
		});
	document.getElementById("save-summary").innerHTML = `
		<div class="title">Save import</div>
		<hr>
		<div>Marked <b>${stats.matched}</b> / ${stats.total} map POIs as collected.</div>
		<div class="save-status">Uncollected stay visible. Toggle Collected shows everything.</div>
		<hr>
		${lines.join("")}
	`;
}

function flyToPoi(id) {
	const poi = (markersData || []).find((marker) => marker.id == id);
	if (!poi) return;
	const loc = poi.map ?? "island";
	const pos = map.unproject([poi.x, poi.y], mapNativeMaxZoom);
	showIsland(loc, pos);
}

async function applySaveCollection(collectedIds) {
	const stats = summarizeCollected(collectedIds);
	const matchedIds = (markersData || [])
		.filter((m) => m.type === "poi" && collectedIds.has(m.id))
		.map((m) => m.id);
	await localforage.setItem("poi-statuses", matchedIds);
	renderSaveSummary(stats);
	renderMissingList(stats.missing);
	updateData();
	setupPOIScreen();
	return stats;
}

async function importSaveArrayBuffer(arrayBuffer) {
	const collected = await collectedIdsFromSave(arrayBuffer);
	return applySaveCollection(collected);
}

async function tryAutoloadLocalSave() {
	try {
		const response = await fetch("profile.save", { cache: "no-store" });
		if (!response.ok) return;
		const buffer = await response.arrayBuffer();
		const stats = await importSaveArrayBuffer(buffer);
		console.info(`Auto-imported profile.save: ${stats.matched}/${stats.total} collected`);
	} catch (err) {
		console.info("No local profile.save to auto-import", err);
	}
}

$(function () {
	$("#btnImportSave").click(function () {
		$("#save-file").trigger("click");
	});
	$(".missing-btn").click(function () {
		$("#missing-dialog").fadeToggle(400);
	});
	$(".save-summary-btn").click(function () {
		$("#save-summary-dialog").fadeToggle(400);
	});
	$("#save-file").on("change", async function (e) {
		const file = e.target.files && e.target.files[0];
		e.target.value = "";
		if (!file) return;
		try {
			const buffer = await file.arrayBuffer();
			const stats = await importSaveArrayBuffer(buffer);
			$("#save-summary-dialog").fadeIn(400);
			alert(`Marked ${stats.matched} / ${stats.total} POIs as collected.\n${stats.missing.length} still missing.`);
		} catch (err) {
			console.error(err);
			alert(err.message || String(err));
		}
	});

	const waitForMarkers = setInterval(function () {
		if (!markersData) return;
		clearInterval(waitForMarkers);
		tryAutoloadLocalSave();
	}, 100);
});
