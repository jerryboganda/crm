import { requireUser } from '../../../../src/auth';
import { sheetBytes } from '../../../../src/charges/costs';
import { actInvoices, invoiceAction, invoiceFilters, readInvoices } from '../../../../src/charges/invoices';
import { jsonRoute, rawBody } from '../../../../src/http';
import { requested } from '../../../../src/places';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request);
    const { id } = await requireUser(request);
    const filters = invoiceFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    return readInvoices(id, workspace, filters);
  });
}

export function POST(request: Request) {
  return jsonRoute(async () => {
    const { workspace } = await requested(request, true);
    const { id } = await requireUser(request);
    return actInvoices(
      id,
      workspace,
      invoiceAction.parse(JSON.parse(await rawBody(request, 2 * sheetBytes + 4096))),
    );
  });
}
