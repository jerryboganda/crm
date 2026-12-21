import { auth } from '../../../../src/auth';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return (await auth()).handler(request);
}
export const POST = GET;
