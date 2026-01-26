import React, { memo, useMemo, type MutableRefObject } from 'react';
import { SandpackPreview, SandpackProvider } from '@codesandbox/sandpack-react/unstyled';
import type {
  SandpackProviderProps,
  SandpackPreviewRef,
} from '@codesandbox/sandpack-react/unstyled';
import type { TStartupConfig } from 'librechat-data-provider';
import type { ArtifactFiles } from '~/common';
import { sharedFiles, sharedOptions } from '~/utils/artifacts';

// Custom comparison function for React.memo to ensure re-renders when currentCode changes
function arePropsEqual(
  prevProps: {
    files: ArtifactFiles;
    fileKey: string;
    template: SandpackProviderProps['template'];
    sharedProps: Partial<SandpackProviderProps>;
    previewRef: MutableRefObject<SandpackPreviewRef>;
    currentCode?: string;
    startupConfig?: TStartupConfig;
  },
  nextProps: {
    files: ArtifactFiles;
    fileKey: string;
    template: SandpackProviderProps['template'];
    sharedProps: Partial<SandpackProviderProps>;
    previewRef: MutableRefObject<SandpackPreviewRef>;
    currentCode?: string;
    startupConfig?: TStartupConfig;
  },
) {
  // CRITICAL: Always re-render when currentCode changes (by value, not reference)
  if (prevProps.currentCode !== nextProps.currentCode) {
    return false;
  }
  // For other props, use shallow comparison
  return (
    prevProps.fileKey === nextProps.fileKey &&
    prevProps.template === nextProps.template &&
    prevProps.files === nextProps.files &&
    prevProps.sharedProps === nextProps.sharedProps &&
    prevProps.startupConfig === nextProps.startupConfig
  );
}

export const ArtifactPreview = memo(function ({
  files,
  fileKey,
  template,
  sharedProps,
  previewRef,
  currentCode,
  startupConfig,
}: {
  files: ArtifactFiles;
  fileKey: string;
  template: SandpackProviderProps['template'];
  sharedProps: Partial<SandpackProviderProps>;
  previewRef: MutableRefObject<SandpackPreviewRef>;
  currentCode?: string;
  startupConfig?: TStartupConfig;
}) {
  const artifactFiles = useMemo(() => {
    if (Object.keys(files).length === 0) {
      return files;
    }
    const code = currentCode ?? '';
    if (!code) {
      return files;
    }
    // CRITICAL: Always return a NEW object reference when currentCode changes
    // This ensures React detects the change and re-renders the preview
    return {
      ...files,
      [fileKey]: { code },
    };
  }, [currentCode, files, fileKey]);

  const options: typeof sharedOptions = useMemo(() => {
    if (!startupConfig) {
      return sharedOptions;
    }
    return {
      ...sharedOptions,
      bundlerURL: template === 'static' ? startupConfig.staticBundlerURL : startupConfig.bundlerURL,
    };
  }, [startupConfig, template]);

  if (Object.keys(artifactFiles).length === 0) {
    return null;
  }

  return (
    <SandpackProvider
      files={{ ...artifactFiles, ...sharedFiles }}
      options={options}
      {...sharedProps}
      template={template}
    >
      <SandpackPreview
        showOpenInCodeSandbox={false}
        showRefreshButton={false}
        tabIndex={0}
        ref={previewRef}
      />
    </SandpackProvider>
  );
}, arePropsEqual);
