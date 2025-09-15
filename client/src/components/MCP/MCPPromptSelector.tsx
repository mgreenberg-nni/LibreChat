import React, { useMemo } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { Input, Label, Button } from '~/components/ui';
import { useMCPPromptQuery } from '~/data-provider/Tools/queries';
import { useLocalize } from '~/hooks';

export interface MCPPromptDetails {
  title: string;
  description: string;
  arguments?: any;
}

interface MCPPromptProps {
  serverName: string;
  fields: Record<string, MCPPromptDetails>;
  onSave: (authData: Record<string, string>) => void;
  onRevoke: () => void;
  isSubmitting?: boolean;
}

export default function MCPPromptDialog({
  serverName,
  fields,
  onSave,
  onRevoke,
  isSubmitting = false,
}: MCPPromptProps) {
  const localize = useLocalize();

  // Fetch auth value flags for the server
  // const { data: promptData } = useMCPPromptQuery(serverName, {
  //   enabled: !!serverName,
  // });

  //console.log("prompt data", promptData);

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Record<string, string>>({
    defaultValues: useMemo(() => {
      const initial: Record<string, string> = {};
      Object.keys(fields).forEach((key) => {
        initial[key] = '';
      });
      return initial;
    }, [fields]),
  });

  const onFormSubmit = (data: Record<string, string>) => {
    onSave(data);
  };

  const handleRevokeClick = () => {
    onRevoke();
    // Reset form after revoke
    reset();
  };

  // Don't render if no fields to configure
  if (!fields || Object.keys(fields).length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
        {Object.entries(fields).map(([key, config]) => {
            return promptData;
        //   const hasValue = promptData?.authValueFlags?.[key] || false;

        //   return (
           
        //   );
        })}
      </form> */}

      {/* <div className="flex justify-end gap-2 pt-2">
        <Button
          onClick={handleRevokeClick}
          className="bg-red-600 text-white hover:bg-red-700 dark:hover:bg-red-800"
          disabled={isSubmitting}
          size="sm"
        >
          {localize('com_ui_revoke')}
        </Button>
        <Button
          onClick={handleSubmit(onFormSubmit)}
          className="bg-green-500 text-white hover:bg-green-600"
          disabled={isSubmitting}
          size="sm"
        >
          {isSubmitting ? localize('com_ui_saving') : localize('com_ui_save')}
        </Button>
      </div> */}
    </div>
  );
}
