import { Permissions, PermissionBits, PermissionTypes } from 'librechat-data-provider';
import { useHasAccess } from '~/hooks/Roles';
import { useGetStartupConfig } from '~/data-provider';

/**
 * Hook to determine the appropriate permission level for agent queries based on marketplace configuration
 */
const useAgentDefaultPermissionLevel = () => {
  const { data: startupConfig } = useGetStartupConfig();
  const hasMarketplaceAccess = useHasAccess({
    permissionType: PermissionTypes.MARKETPLACE,
    permission: Permissions.USE,
  });
  const isMarketplaceEnabled = startupConfig?.interface?.marketplace?.use === true;
  //console.log('Marketplace access:', hasMarketplaceAccess, isMarketplaceEnabled);
  // Always return VIEW permissions to show all agents in the dropdown
  return PermissionBits.VIEW;
};

export default useAgentDefaultPermissionLevel;
