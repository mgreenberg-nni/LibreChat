import debounce from 'lodash/debounce';
import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import {
  useSandpack,
  SandpackCodeEditor,
  SandpackProvider as StyledProvider,
} from '@codesandbox/sandpack-react';
import type { SandpackProviderProps } from '@codesandbox/sandpack-react/unstyled';
import type { SandpackBundlerFile } from '@codesandbox/sandpack-client';
import type { CodeEditorRef } from '@codesandbox/sandpack-react';
import type { ArtifactFiles, Artifact } from '~/common';
import { useEditArtifact, useGetStartupConfig } from '~/data-provider';
import { useEditorContext, useArtifactsContext } from '~/Providers';
import { sharedFiles, sharedOptions } from '~/utils/artifacts';
import { logger } from '~/utils';
import { useLocalize } from '~/hooks';

const createDebouncedMutation = (
  callback: (params: {
    index: number;
    messageId: string;
    original: string;
    updated: string;
  }) => void,
) => debounce(callback, 500);

export type selectionContext = {
  fileKey: string;
  originalText: string;
  startLine: number;
  endLine: number;
  startColumn: number;
  endColumn: number;
};

const CodeEditor = ({
  fileKey,
  readOnly,
  artifact,
  editorRef,
  onSelectionSubmit,
}: {
  fileKey: string;
  readOnly?: boolean;
  artifact: Artifact;
  editorRef: React.MutableRefObject<CodeEditorRef>;
  onSelectionSubmit?: (message: any) => void;
}) => {
  const { sandpack } = useSandpack();
  const [currentUpdate, setCurrentUpdate] = useState<string | null>(null);
  const { isMutating, setIsMutating, setCurrentCode } = useEditorContext();
  const [showSelectionTooltip, setShowSelectionTooltip] = useState(false);
  const [currentSelection, setCurrentSelection] = useState<string>('');
  const [tooltipPosition, setTooltipPosition] = useState({ top: 0, left: 0 });
  const [customPromptOpen, setCustomPromptOpen] = useState(false);
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const localize = useLocalize();

  const [selectionInfo, setSelectionInfo] = useState<{
    text: string;
    startLine: number;
    endLine: number;
    startColumn: number;
    endColumn: number;
  } | null>(null);

  const editArtifact = useEditArtifact({
    onMutate: (vars) => {
      setIsMutating(true);
      setCurrentUpdate(vars.updated);
    },
    onSuccess: () => {
      setIsMutating(false);
      setCurrentUpdate(null);
    },
    onError: () => {
      setIsMutating(false);
    },
  });

  const mutationCallback = useCallback(
    (params: { index: number; messageId: string; original: string; updated: string }) => {
      editArtifact.mutate(params);
    },
    [editArtifact],
  );

  const debouncedMutation = useMemo(
    () => createDebouncedMutation(mutationCallback),
    [mutationCallback],
  );

  // Get prompt templates based on artifact type
  const getPromptTemplates = useCallback(() => {
    const isCode = /code|py|js|ts|jsx|tsx|java|c|cpp|cs|html|rb|go|rs|php/i.test(
      artifact.type || '',
    );

    const commonPrompts = [
      { label: 'Explain this', value: 'Please explain this code section:' },
      { label: 'Find issues', value: 'Are there any bugs or issues in this code?' },
      { label: 'Optimize', value: 'How could this code be optimized?' },
    ];

    if (!isCode) {
      // Add text-specific prompts
      commonPrompts.push({ label: 'Summarize', value: 'Please summarize this text:' });
    }

    return commonPrompts;
  }, [artifact.type]);

  // Handle selection changes
  useEffect(() => {
    const handleSelectionChange = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;

      const selectedText = selection.toString().trim();

      if (selectedText.length > 0) {
        const editorElement = editorContainerRef.current;

        if (
          editorElement &&
          editorElement.contains(selection.getRangeAt(0).commonAncestorContainer)
        ) {
          // Get selection coordinates to position the tooltip
          const range = selection.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          const editorRect = editorElement.getBoundingClientRect();

          // Get tooltip dimensions (estimated if not yet rendered)
          const tooltipWidth = tooltipRef.current
            ? tooltipRef.current.offsetWidth
            : Math.min(500, rect.width * 2); // Estimate based on selection width
          const tooltipHeight = tooltipRef.current ? tooltipRef.current.offsetHeight : 150; // Estimated default height

          // Calculate initial position
          let tooltipTop = rect.top - editorRect.top - 10;
          let tooltipLeft = rect.left - editorRect.left + rect.width / 2;

          // Check if tooltip would go off the top of the editor
          if (tooltipTop - tooltipHeight < 0) {
            // Position below the selection instead
            tooltipTop = rect.bottom - editorRect.top + 10;
          }

          // Check if tooltip would go off the left side of the editor
          if (tooltipLeft - tooltipWidth / 2 < 0) {
            tooltipLeft = tooltipWidth / 2;
          }

          // Check if tooltip would go off the right side of the editor
          const rightEdgeOfTooltip = tooltipLeft + tooltipWidth / 2;
          if (rightEdgeOfTooltip > editorRect.width) {
            tooltipLeft = editorRect.width - tooltipWidth / 2;
          }

          // Set the adjusted position
          setTooltipPosition({
            top: tooltipTop,
            left: tooltipLeft,
          });

          // Get current code to find line/column positions
          const currentCode =
            (sandpack.files['/' + fileKey] as SandpackBundlerFile | undefined)?.code || '';
          const lines = currentCode.split('\n');

          // Find the position of the selected text in the code
          let startLine = -1,
            endLine = -1,
            startColumn = -1,
            endColumn = -1;

          for (let i = 0; i < lines.length; i++) {
            const lineIndex = lines[i].indexOf(selectedText.split('\n')[0]);
            if (lineIndex !== -1) {
              startLine = i;
              startColumn = lineIndex;
              const selectionLines = selectedText.split('\n');
              endLine = startLine + selectionLines.length - 1;
              endColumn =
                selectionLines.length === 1
                  ? startColumn + selectedText.length
                  : selectionLines[selectionLines.length - 1].length;
              break;
            }
          }

          setSelectionInfo({
            text: selectedText,
            startLine,
            endLine,
            startColumn,
            endColumn,
          });

          setCurrentSelection(selectedText);
          setShowSelectionTooltip(true);
        }
      } else {
        if (tooltipRef.current && !tooltipRef.current.contains(document.activeElement)) {
          setShowSelectionTooltip(false);
          setCustomPromptOpen(false);
          setSelectionInfo(null);
        }
      }
    };

    // Handle clicks outside of the tooltip
    const handleClickOutside = (event: MouseEvent) => {
      if (tooltipRef.current && !tooltipRef.current.contains(event.target as Node)) {
        setShowSelectionTooltip(false);
        setCustomPromptOpen(false);
      }
    };

    document.addEventListener('mouseup', handleSelectionChange);
    document.addEventListener('keyup', handleSelectionChange);
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      document.removeEventListener('mouseup', handleSelectionChange);
      document.removeEventListener('keyup', handleSelectionChange);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [fileKey, sandpack.files]);

  // Function to submit selected text to the LLM with a prompt
  const submitToLLM = useCallback(
    (promptTemplate: string) => {
      if (!currentSelection || !onSelectionSubmit || !selectionInfo) return;

      console.log('promptTemplate', promptTemplate);

      const message = `${promptTemplate}

\`\`\`${artifact.type || 'text'}
${currentSelection}
\`\`\``;

      const messageObject = {
        message,
        selectionContext: {
          fileKey,
          originalText: currentSelection,
          startLine: selectionInfo.startLine,
          endLine: selectionInfo.endLine,
          startColumn: selectionInfo.startColumn,
          endColumn: selectionInfo.endColumn,
          artifactId: artifact.id,
          artifactIndex: artifact.index,
          artifactMessageId: artifact.messageId,
        },
      };

      // Send the selection data for processing
      onSelectionSubmit(messageObject);

      setShowSelectionTooltip(false);
      setCustomPromptOpen(false);
      setCustomPrompt('');
      setSelectionInfo(null);

      // Clear the selection
      window.getSelection()?.removeAllRanges();

      logger.log('artifacts', 'Submitted selection to LLM for editing');
    },
    [currentSelection, artifact, onSelectionSubmit, selectionInfo, fileKey],
  );

  // Function to handle custom prompt submission
  const handleCustomPromptSubmit = useCallback(() => {
    if (!customPrompt.trim()) return;
    submitToLLM(customPrompt);
  }, [customPrompt, submitToLLM]);

  // Function to copy selection to clipboard
  const copySelectionToClipboard = useCallback(async () => {
    if (!currentSelection) return;

    try {
      await navigator.clipboard.writeText(currentSelection);
      logger.log('artifacts', 'Selection copied to clipboard');
      // Show brief visual feedback
      setShowSelectionTooltip(false);
    } catch (error) {
      logger.error('artifacts', 'Failed to copy selection:', error);
    }
  }, [currentSelection]);

  useEffect(() => {
    if (readOnly) {
      return;
    }
    if (isMutating) {
      return;
    }
    if (artifact.index == null) {
      return;
    }

    const currentCode = (sandpack.files['/' + fileKey] as SandpackBundlerFile | undefined)?.code;
    const isNotOriginal =
      currentCode && artifact.content != null && currentCode.trim() !== artifact.content.trim();
    const isNotRepeated =
      currentUpdate == null
        ? true
        : currentCode != null && currentCode.trim() !== currentUpdate.trim();

    if (artifact.content && isNotOriginal && isNotRepeated) {
      // setCurrentCode(currentCode);
      debouncedMutation({
        index: artifact.index,
        messageId: artifact.messageId ?? '',
        original: artifact.content,
        updated: currentCode,
      });
    }

    return () => {
      debouncedMutation.cancel();
    };
  }, [
    fileKey,
    artifact.index,
    artifact.content,
    artifact.messageId,
    readOnly,
    isMutating,
    currentUpdate,
    setIsMutating,
    sandpack.files,
    setCurrentCode,
    debouncedMutation,
  ]);

  return (
    <div ref={editorContainerRef} className="relative">
      <SandpackCodeEditor
        ref={editorRef}
        showTabs={false}
        showRunButton={false}
        showLineNumbers={true}
        showInlineErrors={true}
        readOnly={readOnly === true}
        className="hljs language-javascript bg-black"
      />

      {/* Floating selection tooltip */}
      {showSelectionTooltip && (
        <div
          ref={tooltipRef}
          className="absolute z-10 rounded-md border border-gray-700 bg-gray-800 p-2 shadow-lg"
          style={{
            top: `${tooltipPosition.top}px`,
            left: `${tooltipPosition.left}px`,
            transform: 'translateX(-50%)',
            maxWidth: '1250px',
            minWidth: '50%',
            width: 'auto',
          }}
        >
          {!customPromptOpen ? (
            <>
              <div className="mb-1 flex flex-wrap gap-1 whitespace-nowrap">
                {getPromptTemplates().map((prompt) => (
                  <button
                    key={prompt.value}
                    onClick={() => submitToLLM(prompt.value)}
                    className="m-1 rounded bg-blue-600 px-2 py-2 text-xs text-white hover:bg-blue-700"
                  >
                    {prompt.label}
                  </button>
                ))}
              </div>
              <div className="mt-1 flex gap-1 border-t border-gray-700 pt-1">
                <button
                  onClick={() => setCustomPromptOpen(true)}
                  className="m-1 rounded bg-gray-700 px-2 py-2 text-xs text-gray-300 hover:bg-gray-600"
                >
                  {localize('com_ui_artifacts_custom')}
                </button>
                <button
                  onClick={copySelectionToClipboard}
                  className="m-1 rounded bg-gray-700 px-2 py-2 text-xs text-gray-300 hover:bg-gray-600"
                >
                  {localize('com_ui_copy_code')}
                </button>
                <button
                  onClick={() => setShowSelectionTooltip(false)}
                  className="ml-auto rounded bg-red-700 px-2 py-1 text-xs text-red-300 hover:bg-red-600"
                  // eslint-disable-next-line i18next/no-literal-string
                >
                  ✕
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <textarea
                value={customPrompt}
                name="customField"
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Enter your custom prompt..."
                className="w-full resize-y rounded border border-gray-600 bg-gray-800 p-2 text-xs text-gray-300"
                rows={3}
                style={{ width: '20vw' }}
              />
              <div className="flex gap-1">
                <button
                  onClick={handleCustomPromptSubmit}
                  disabled={!customPrompt.trim()}
                  className="m-1 rounded bg-blue-600 px-2 py-2 text-xs text-white hover:bg-blue-700 disabled:opacity-50"
                  // eslint-disable-next-line i18next/no-literal-string
                >
                  Submit
                </button>
                <button
                  onClick={() => setCustomPromptOpen(false)}
                  className="rounded bg-gray-700 px-2 py-2 text-xs text-gray-300 hover:bg-gray-600"
                  // eslint-disable-next-line i18next/no-literal-string
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ArtifactCodeEditor = function ({
  files,
  fileKey,
  template,
  artifact,
  editorRef,
  sharedProps,
  onSelectionSubmit,
}: {
  fileKey: string;
  artifact: Artifact;
  files: ArtifactFiles;
  template: SandpackProviderProps['template'];
  sharedProps: Partial<SandpackProviderProps>;
  editorRef: React.MutableRefObject<CodeEditorRef>;
  onSelectionSubmit?: (message: any) => void;
}) {
  const { data: config } = useGetStartupConfig();
  const { isSubmitting } = useArtifactsContext();
  const options: typeof sharedOptions = useMemo(() => {
    if (!config) {
      return sharedOptions;
    }
    return {
      ...sharedOptions,
      bundlerURL: template === 'static' ? config.staticBundlerURL : config.bundlerURL,
    };
  }, [config, template]);
  const [readOnly, setReadOnly] = useState(isSubmitting ?? false);
  useEffect(() => {
    setReadOnly(isSubmitting ?? false);
  }, [isSubmitting]);

  if (Object.keys(files).length === 0) {
    return null;
  }

  return (
    <StyledProvider
      theme="dark"
      files={{
        ...files,
        ...sharedFiles,
      }}
      options={options}
      {...sharedProps}
      template={template}
    >
      <CodeEditor
        fileKey={fileKey}
        artifact={artifact}
        editorRef={editorRef}
        readOnly={readOnly}
        onSelectionSubmit={onSelectionSubmit}
      />
    </StyledProvider>
  );
};
