import { titled } from '../../../title';
import { CampaignReport } from '../../../ui/reports/campaigns';

export const generateMetadata = titled('repCampaigns');

export default function Page() {
  return <CampaignReport />;
}
