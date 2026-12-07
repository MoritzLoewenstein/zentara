/** Decode a Strava polyline and fit it inside a 100 × 100 SVG without stretching the route. */
export function routeSvgPoints(encoded: string): string | null {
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

	const coordinates: [longitude: number, latitude: number][] = [];
	let lat = 0;
	let lng = 0;
	let west = Infinity;
	let east = -Infinity;
	let south = Infinity;
	let north = -Infinity;
	while (offset < encoded.length) {
		const latDelta = readDelta();
		const lngDelta = readDelta();
		if (latDelta === null || lngDelta === null) return null;
		lat += latDelta;
		lng += lngDelta;
		coordinates.push([lng, lat]);
		west = Math.min(west, lng);
		east = Math.max(east, lng);
		south = Math.min(south, lat);
		north = Math.max(north, lat);
	}
	if (coordinates.length < 2 || (west === east && south === north)) return null;

	// An east-west degree covers less distance than a north-south degree away from the equator.
	const longitudeScale = Math.cos((((north + south) / 2 / 100_000) * Math.PI) / 180);
	const width = (east - west) * longitudeScale;
	const height = north - south;
	const scale = 84 / Math.max(width, height);
	return coordinates
		.map(([lng, lat]) => {
			const x = 50 + (lng - (west + east) / 2) * longitudeScale * scale;
			const y = 50 - (lat - (south + north) / 2) * scale;
			return `${x.toFixed(2)},${y.toFixed(2)}`;
		})
		.join(' ');
}
