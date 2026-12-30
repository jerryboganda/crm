import { serverMetadata } from '../../../src/platform/management/oauth';

export const dynamic = 'force-dynamic';

export const GET = () => Response.json(serverMetadata());
