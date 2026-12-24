import { expect, it } from 'vitest';
import { projectRoute } from '../src/lib/client/route_polyline';

it('fits a wide route north-up, with the same scale on both axes', () => {
	// Coordinates (lat, lng): (0, 0), (.001, .001), (0, .003).
	expect(projectRoute('??gEgEfEoK')?.points).toBe('8.00,64.00 36.00,36.00 92.00,64.00');
});

it('aligns the street tile corner at the equator and prime meridian with the route start', () => {
	const route = projectRoute('??gEgEfEoK')!;
	expect(route.tiles).toHaveLength(4);
	const tile = route.tiles.find(({ url }) => url.endsWith('/14/8192/8192.mvt'))!;
	expect(tile.x).toBeCloseTo(8);
	expect(tile.y).toBeCloseTo(64);
});

it('omits an incomplete polyline and a route that never changes position', () => {
	expect(projectRoute('??gE')).toBeNull();
	expect(projectRoute('????')).toBeNull();
});
