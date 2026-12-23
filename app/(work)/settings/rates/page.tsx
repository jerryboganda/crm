import { titled } from '../../../title';
import { ExchangeRates } from '../../../ui/rates';

export const generateMetadata = titled('ratesTitle');

export default function Page() {
  return <ExchangeRates />;
}
