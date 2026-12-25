import { titled } from '../../title';
import { MyShift } from '../../ui/shift';

export const generateMetadata = titled('shift');

export default function Page() {
  return <MyShift />;
}
