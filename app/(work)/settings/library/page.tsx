import { titled } from '../../../title';
import { PictureLibrary } from '../../../ui/picture-library';

export const generateMetadata = titled('libraryTitle');

export default function Page() {
  return <PictureLibrary />;
}
