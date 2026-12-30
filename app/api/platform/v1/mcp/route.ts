import { sharedHostOnly } from '../../../../../src/platform/management/api';
import { serveMcp } from '../../../../../src/platform/management/mcp';

export const dynamic = 'force-dynamic';

const handle = async (request: Request) =>
  (await sharedHostOnly(request)) ? serveMcp(request) : new Response(null, { status: 404 });

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
