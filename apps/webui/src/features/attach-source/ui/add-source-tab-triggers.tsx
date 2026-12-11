import { TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { tabLabel } from '../model/add-source-fields';

export function SourceTabTriggers({
  sshSelected,
  cloudCount,
  gitCount,
}: {
  sshSelected: boolean;
  cloudCount: number;
  gitCount: number;
}) {
  return (
    <TabsList className="w-full">
      <TabsTrigger value="folder" className="flex-1">
        {tabLabel('folder')}
      </TabsTrigger>
      {sshSelected ? null : (
        <TabsTrigger value="git" className="flex-1">
          {tabLabel('git')}
        </TabsTrigger>
      )}
      {sshSelected || cloudCount === 0 ? null : (
        <TabsTrigger value="addon-cloud" className="flex-1">
          {tabLabel('addon-cloud')}
        </TabsTrigger>
      )}
      {sshSelected || gitCount === 0 ? null : (
        <TabsTrigger value="addon-git" className="flex-1">
          {tabLabel('addon-git')}
        </TabsTrigger>
      )}
    </TabsList>
  );
}
