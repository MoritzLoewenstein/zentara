import { expect, it } from 'vitest';
import { routeSvgPoints } from '../src/lib/client/route_polyline';

it('fits a wide route north-up, with the same scale on both axes', () => {
	// Coordinates (lat, lng): (0, 0), (.001, .001), (0, .003).
	expect(routeSvgPoints('??gEgEfEoK')).toBe('8.00,64.00 36.00,36.00 92.00,64.00');
});

it('omits an incomplete polyline and a route that never changes position', () => {
	expect(routeSvgPoints('??gE')).toBeNull();
	expect(routeSvgPoints('????')).toBeNull();
});
