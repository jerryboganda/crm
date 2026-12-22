import { titled } from '../../../title';
import { Customer } from '../../../ui/customers';

export const generateMetadata = titled('customers');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Customer id={(await params).id} />;
}
