import { describeApi } from '../../../../src/client-api-doc';
import { origin } from '../../../../src/db';

export const dynamic = 'force-dynamic';

/** Open to anyone. It names no business and holds no data. */
export const GET = () => Response.json(describeApi(origin));
