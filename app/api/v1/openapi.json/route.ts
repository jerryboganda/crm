import { describeApi } from '../../../../src/client-api-doc';
import { platformLook } from '../../../../src/platform-look';
import { origin } from '../../../../src/db';

export const dynamic = 'force-dynamic';

/** Open to anyone. It names no business and holds no data. */
export const GET = async () => Response.json(describeApi(origin, (await platformLook()).names.en));
