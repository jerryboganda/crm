import { origin } from '../../../../../src/db';
import { describePlatformApi } from '../../../../../src/platform/management/contract';

export const dynamic = 'force-dynamic';

/** Open to anyone. It names no business and holds no data. */
export const GET = () => Response.json(describePlatformApi(origin));
