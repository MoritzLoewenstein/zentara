import { error, json } from '@sveltejs/kit';
import { saveDashboard } from '#lib/server/dashboard.ts';
import { getCurrentUser } from '#lib/server/session.ts';
import { formatDataUrl, parseDataUrl } from '#lib/server/util/dataurl.ts';
import { JSDOM } from 'jsdom';
import DomPurify from 'dompurify';
import { optimize } from 'svgo';
import type { RequestHandler } from './$types';
import { dashboardSchema } from '#lib/shared/dashboard.ts';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';

const window = new JSDOM().window;
const purify = DomPurify(window);

export const POST: RequestHandler = async ({ request, cookies }) => {
	const user = await getCurrentUser(cookies);
	if (!user) {
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', code: 'unauthorized' });
	}
	const result = dashboardSchema.safeParse(await request.json().catch(() => null));
	if (!result.success) error(HttpStatusCode.BAD_REQUEST, 'Invalid dashboard');
	const dashboard = result.data;
	for (const group of dashboard.applicationGroups) {
		for (const item of group.items) {
			try {
				item.icon = item.icon ? processIcon(item.icon) : null;
			} catch {
				error(HttpStatusCode.BAD_REQUEST, 'Invalid application icon');
			}
		}
	}
	await saveDashboard(user.id, dashboard);
	return json(dashboard);
};

const MIME_TYPES_ALLOWED = ['image/png', 'image/jpeg', 'image/svg+xml'];

function processIcon(dataUri: string): string | null {
	const result = parseDataUrl(dataUri);
	if (result === null) {
		return null;
	}

	if (!MIME_TYPES_ALLOWED.includes(result.mimeType || '')) {
		return null;
	}

	if (result.mimeType !== 'image/svg+xml') {
		return dataUri;
	}

	const sanitizedSvg = sanitizeSvg(result.body as string);
	const optimizedSvg = optimizeSvg(sanitizedSvg);
	const processedDataUri = formatDataUrl('image/svg+xml', optimizedSvg);
	return processedDataUri;
}

function sanitizeSvg(evilSvgString: string): string {
	const svgString = purify.sanitize(evilSvgString);
	return svgString;
}

function optimizeSvg(svgString: string): string {
	const svgMin = optimize(svgString);
	return svgMin.data;
}
