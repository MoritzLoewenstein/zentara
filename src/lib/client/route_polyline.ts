/** Fit the route and the street tiles into the same 100 × 100 Web Mercator viewport. */
export function projectRoute(encoded: string) {
	let offset = 0;
	function readDelta() {
		let value = 0;
		for (let shift = 0; shift <= 25 && offset < encoded.length; shift += 5) {
			const chunk = encoded.charCodeAt(offset++) - 63;
			if (chunk < 0 || chunk > 63) return null;
			value |= (chunk & 31) << shift;
			if (chunk < 32) return value & 1 ? ~(value >>> 1) : value >>> 1;
		}
		return null;
	}

	const coordinates: [number, number][] = [];
	let lat = 0;
	let lng = 0;
	let west = Infinity;
	let east = -Infinity;
	let north = Infinity;
	let south = -Infinity;
	while (offset < encoded.length) {
		const latDelta = readDelta();
		const lngDelta = readDelta();
		if (latDelta === null || lngDelta === null) return null;
		lat += latDelta;
		lng += lngDelta;
		if (Math.abs(lat) > 9_000_000 || Math.abs(lng) > 18_000_000) return null;
		const x = lng / 36_000_000 + 0.5;
		const y = 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 18_000_000)) / (2 * Math.PI);
		coordinates.push([x, y]);
		west = Math.min(west, x);
		east = Math.max(east, x);
		north = Math.min(north, y);
		south = Math.max(south, y);
	}
	if (coordinates.length < 2 || (west === east && south === north)) return null;

	const scale = 84 / Math.max(east - west, south - north);
	const left = (west + east) / 2 - 50 / scale;
	const top = (north + south) / 2 - 50 / scale;
	const points = coordinates
		.map(([x, y]) => `${((x - left) * scale).toFixed(2)},${((y - top) * scale).toFixed(2)}`)
		.join(' ');

	// A tile spans at least the viewport, so each preview needs at most four requests.
	const z = Math.max(0, Math.min(14, Math.floor(Math.log2(scale / 100))));
	const count = 2 ** z;
	const size = scale / count;
	const tiles = [];
	const right = Math.min(count, left * count + 100 / size);
	const bottom = Math.min(count, top * count + 100 / size);
	for (let x = Math.max(0, Math.floor(left * count)); x < right; x++) {
		for (let y = Math.max(0, Math.floor(top * count)); y < bottom; y++) {
			tiles.push({
				url: `https://tiles.ynv.rs/latest/${z}/${x}/${y}.mvt`,
				x: (x / count - left) * scale,
				y: (y / count - top) * scale,
				size
			});
		}
	}
	return { points, tiles };
}
