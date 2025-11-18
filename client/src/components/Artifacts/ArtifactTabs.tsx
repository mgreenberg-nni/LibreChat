import { useRef, useEffect, useState, useCallback } from 'react';
import React from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import type { SandpackPreviewRef } from '@codesandbox/sandpack-react/unstyled';
import type { CodeEditorRef } from '@codesandbox/sandpack-react';
import type { Artifact } from '~/common';
import { useCodeState } from '~/Providers/EditorContext';
import { useArtifactsContext } from '~/Providers';
import useArtifactProps from '~/hooks/Artifacts/useArtifactProps';
import { useAutoScroll } from '~/hooks/Artifacts/useAutoScroll';
import { ArtifactCodeEditor } from './ArtifactCodeEditor';
import { useGetStartupConfig } from '~/data-provider';
import { ArtifactPreview } from './ArtifactPreview'

export default function ArtifactTabs({
  artifact,
  editorRef,
  previewRef,
  isSharedConvo,
}: {
  artifact: Artifact;
  editorRef: React.MutableRefObject<CodeEditorRef>;
  previewRef: React.MutableRefObject<SandpackPreviewRef>;
  isSharedConvo?: boolean;
}) {
  const { isSubmitting } = useArtifactsContext();
  const { currentCode, setCurrentCode } = useCodeState();
  const { data: startupConfig } = useGetStartupConfig();
  const { latestMessage: _latestMessage } = useChatContext();
  const [_artifacts, _setArtifacts] = useRecoilState(artifactsState);
  // const [artifact, setArtifact] = useState<Artifact | null>(null);

  // Get the artifact from state, or use the passed prop
  const stateArtifact = _artifacts?.[artifact.id] ?? artifact;

  // IMPORTANT: On refresh, reconstruct artifact by applying all updates to the base
  const mergedArtifact = React.useMemo(() => {
    console.log('🔄 [ArtifactTabs] Computing merged artifact:', {
      stateArtifact: stateArtifact?.id,
      isUpdate: stateArtifact?.isUpdate,
      artifactCount: Object.keys(_artifacts ?? {}).length,
    });

    if (!stateArtifact || !_artifacts) {
      return stateArtifact;
    }
    
    // CRITICAL: Check cache FIRST before recomputing
    const cachedContent = artifactCache.getContent(stateArtifact.id);
    if (cachedContent && cachedContent.content) {
      console.log('💾 [ArtifactTabs] Using cached content for:', stateArtifact.id);
      return {
        ...stateArtifact,
        content: cachedContent.content,
      };
    }
    
    //if (!latestMessage?.content || !latestMessage.messageId) return;
    // If this is an update artifact, we need to merge all updates up to this point
    if (stateArtifact.isUpdate) {
      // Extract the base identifier from the artifact's identifier
      // Format is usually: baseId_type_title_messageId
      const baseIdentifier = stateArtifact.identifier?.split('_')[0];

      // Find the original (base) artifact by matching the base identifier
      const originalArtifact = _artifacts
        ? Object.values(_artifacts).find((a) => a && a.identifier === baseIdentifier && !a.isUpdate)
        : undefined;
      console.log(
        'originalArtifact',
        originalArtifact,
        'baseIdentifier',
        baseIdentifier,
        'artifact',
        artifact,
      );
      if (originalArtifact && originalArtifact.content !== artifact?.content) {
        console.log('🔄 [ArtifactTabs] Merging updates up to artifact:', {
          targetId: stateArtifact.id,
          baseId: originalArtifact.id,
          targetTime: stateArtifact.lastUpdateTime,
          baseIdentifier,
        });

        // Merge all updates up to and including this artifact
    const mergedContent = applyAllPartialUpdates(
          originalArtifact.content ?? '',
      _artifacts,
          stateArtifact.id, // Pass the target artifact ID to merge only up to this point
        );
        console.log('mergedContent merged artifact', mergedContent);

        // const updatedArtifact = {
        //   ...artifact,
        //   content: mergedContent,
        //   lastUpdateTime: Date.now(),
        //   isUpdate: true,
        //   isUpdatedContent: true,
        // };

        //  setArtifacts((prevArtifacts) => ({
        //   ...prevArtifacts,
        //   [artifact.id]: updatedArtifact,
        // }));
        //setArtifact()
        //makes original code show updated content
        setCurrentCode(mergedContent);
        return {
          ...stateArtifact,
           content: mergedContent,
    };
      }
    }

    // If it's not an update or we couldn't find the base, return as-is
    return stateArtifact;
  }, [stateArtifact, _artifacts, artifact, setCurrentCode]);

  const lastIdRef = useRef<string | null>(null);
  const [cacheInitialized, setCacheInitialized] = useState(false);

  const initializeCache = useCallback(
    async (artifactId: string) => {
      if (artifactId && !cacheInitialized) {
        console.log('🔄 [ArtifactTabs] Initializing cache for artifact:', artifactId);

        try {
          // Load artifact-specific cache from database
          await artifactCache.initWithDatabase(artifactId);
          await artifactCache._loadFromDatabase(artifactId);
          setCacheInitialized(true);

          console.log('✅ [ArtifactTabs] Cache initialized successfully for:', artifactId);
        } catch (error) {
          console.error('❌ [ArtifactTabs] Failed to initialize cache:', error);
          setCacheInitialized(true); // Still mark as initialized to prevent retries
        }
      }
    },
    [cacheInitialized],
  );


  useEffect(() => {
    if (artifact.id !== lastIdRef.current) {
      setCurrentCode(undefined);
      initializeCache(artifact.id);
    }
    console.log('artifact.id', artifact.id, 'lastIdRef.current', lastIdRef.current);
    lastIdRef.current = artifact.id;
  }, [setCurrentCode, artifact.id, initializeCache]);

  useEffect(() => {
    async function hydrateCache() {
      console.log('hydrate cache called', artifact?.id);
      if (artifact?.id) {
        await ensureArtifactCacheHydrated(artifact.id);
        // Now you can safely use artifactCache.getSelection, getContent, etc.
      }
    }
    hydrateCache();
  }, [artifact?.id]);

  // useEffect(() => {
  //   if (artifact.id !== lastIdRef.current) {
  //     setCurrentCode(undefined);
  //     setCacheInitialized(false); // Reset cache initialization for new artifact
  //   }
  //   lastIdRef.current = artifact.id;
  // }, [setCurrentCode, artifact.id]);

  // Reload preview when artifact content changes
  const [previewKey, setPreviewKey] = useState(0);

  useEffect(() => {
    if (mergedArtifact && mergedArtifact.content) {
      setPreviewKey((prev) => prev + 1);
      setCurrentCode(mergedArtifact.content);
    }
  }, [mergedArtifact, setCurrentCode]);

  // useEffect(() => {
  //   if (artifact.content) {
  //     setPreviewKey((prev) => prev + 1);
  //   }
  // }, [artifact.content]);

  // useEffect(() => {
  //   if (!latestMessage?.content || !latestMessage.messageId) return;
  //   if (latestMessage.messageId === lastProcessedMessageRef.current) return;

  //   console.log('Processing latestMessage for artifact updates:', latestMessage);

  //   // Only process text content that contains artifactupdate
  //   const updateItem = Array.isArray(latestMessage.content)
  //     ? latestMessage.content.find(
  //         (item: any) =>
  //           (item.type === 'text' &&
  //           typeof item.text === 'string' &&
  //           item.text.includes(':::artifactupdate')),
  //       )
  //     : null;
  //   console.log('updateItem', updateItem);
  //   if (!updateItem) return;
  //   const identifierMatch = (updateItem as any).text.match(
  //     /:::artifactupdate[^{]*\{[^}]*identifier=(?:"([^"]+)"|([^"\s}]+))/,
  //   );
  //   const updateIdentifier = identifierMatch ? identifierMatch[1] || identifierMatch[2] : null;
  //   if (updateIdentifier !== artifact.identifier) return;

  //   const contentMatch = (updateItem as any).text.match(
  //     /:::artifactupdate[^{]*\{[^}]*\}[\s\S]*?```(?:\w+)?\s*([\s\S]*?)```[\s\S]*?:::/,
  //   );
  //   if (!contentMatch) return;

  //   let updatedContent = contentMatch[1].trim();
  //   const codeBlockMatch = updatedContent.match(/```(?:\w+)?\s*([\s\S]*?)```/);
  //   if (codeBlockMatch) {
  //     updatedContent = codeBlockMatch[1].trim();
  //   }

  //   // Mark this message as processed BEFORE updating state to prevent infinite loop
  //   lastProcessedMessageRef.current = latestMessage.messageId;

  //   if (updatedContent && cacheInitialized && contentMatch) {
  //     console.log('Processing artifact update for:', artifact.id, _artifacts);
  //     const mergedContent = applyAllPartialUpdates(
  //       updatedContent ?? (artifact?.content || ''),
  //       _artifacts,
  //       artifact.id,
  //     );
  //     console.log("merged content after applyAllPartialUpdates", mergedContent, _artifacts?.[artifact.id]?.content);
  //     // Only update if mergedContent is different
  //     if (artifact.content !== mergedContent) {
  //       const updatedArtifact = {
  //         ...artifact,
  //         content: mergedContent,
  //         lastUpdateTime: Date.now(),
  //         isUpdate: true,
  //         isUpdatedContent: true,
  //       };
  //       setArtifacts((prevArtifacts) => ({
  //         ...prevArtifacts,
  //         [artifact.id]: updatedArtifact,
  //       }));
  //       // setArtifact()
  //       //makes original code show updated content
  //       setCurrentCode(mergedContent);
  //     }
  //   }
  // }, [latestMessage, artifact, setArtifacts, setCurrentCode, _artifacts, cacheInitialized]);

  // Update currentCode when artifact content changes DO NOT TOUCH OTHERWISE IT BREAKS UPDATES
  useEffect(() => {
    if (currentCode === undefined) {
      const updateArtifact = artifact; // could be an update
      const baseIdentifier = updateArtifact.identifier?.split('_')[0];
      let originalArtifact: typeof artifact | undefined = undefined;
      if (baseIdentifier && _artifacts && typeof _artifacts === 'object') {
        originalArtifact = Object.values(_artifacts).find(
          (a) => a && a.identifier === baseIdentifier && !a.isUpdate,
        );
      }
      console.log('[ArtifactTabs] useEffect: artifact.content:', artifact.content);
      console.log('[ArtifactTabs] useEffect: currentCode:', currentCode);
      console.log('[ArtifactTabs] useEffect: baseIdentifier:', baseIdentifier);
      console.log('[ArtifactTabs] useEffect: originalArtifact:', originalArtifact);
      if (originalArtifact && originalArtifact.content) {
        const mergedContent = applyAllPartialUpdates(
          originalArtifact.content,
          _artifacts,
          artifact.id,
        );
        console.log('mergedContent in useEffect', mergedContent);
        setCurrentCode(mergedContent);
      } else {
        setCurrentCode(artifact.content);
      }
    }
  }, [mergedArtifact, currentCode, setCurrentCode, artifact, _artifacts]);

  useEffect(() => {
    if (currentCode === undefined && mergedArtifact && mergedArtifact.content) {
      setCurrentCode(mergedArtifact.content);
    }
  }, [mergedArtifact, currentCode, setCurrentCode]);

  // Always update currentCode when artifact changes
  useEffect(() => {
    if (mergedArtifact && mergedArtifact.content) {
      setCurrentCode(mergedArtifact.content);
    }
  }, [mergedArtifact, setCurrentCode, currentCode]);

  const { submitMessage } = useSubmitMessage();
  const displayArtifact = artifactCache.getDisplayArtifact(artifact.id, _artifacts) || artifact;
  const content = displayArtifact?.content ?? '';
  const props = useArtifactProps({ artifact: displayArtifact });
  const files = { ...props.files };
  const fileKey = props.fileKey;
  const template = props.template;
  const sharedProps = props.sharedProps;

  // Override the main file's content with the merged content for the code editor
  if (files && fileKey && content) {
    files[fileKey] = { ...files[fileKey], code: content };
  }
  const contentRef = useRef<HTMLDivElement>(null);
  useAutoScroll({ ref: contentRef, content, isSubmitting });


  // Helper function to get language from artifact type
  const getLanguageFromType = (type?: string): string => {
    if (type === 'code/javascript') return 'javascript';
    if (type === 'text/html') return 'html';
    return 'text';
  };

  // Handle selection submissions from the CodeEditor component
  const handleSelectionSubmit = useCallback(
    (messageData: any) => {
      const isUpdateRequest = messageData.isArtifactUpdate === true;

      const systemInstructions = isUpdateRequest
        ? `You are helping edit code in an artifact. 
When providing your updated code, use the artifactupdate directive format:

:::artifactupdate{identifier="${artifact.identifier}" type="${artifact.type || 'text/html'}" title="${artifact.title || 'Updated Artifact'}"}
\`\`\`${getLanguageFromType(artifact.type)}
[your updated code here]
\`\`\`
:::

CRITICAL RULES (follow in this order):
1. IDENTIFIER: Use ${artifact.identifier || artifact.id} exactly as-is
2. SCOPE: Return ONLY the code section being changed, NEVER the full artifact
3. CONTEXT: Read entire previous artifact to understand change location, then output only updates
4. NO EXPLANATIONS: Zero preamble text before ::artifactupdate marker
5. PRESERVE FORMATTING: Match original spacing, indentation, line breaks exactly
6. NO DUPLICATION: Only include code being modified; never repeat existing unchanged code
7. INSERTION READY: Format output so it's directly replaceable at the specified location
8. ASSUME YES: Make decisions without asking user confirmation
`
        : // General instructions for other types of requests
          `
You are helping with code. If you want to provide updated code that should replace the original section, use the artifactupdate directive format:

:::artifactupdate{identifier="${artifact.identifier}" type="${artifact.type || 'text/html'}" title="${artifact.title || 'Updated Artifact'}"}
\`\`\`${getLanguageFromType(artifact.type)}
[your updated code here]
\`\`\`
:::

CRITICAL RULES (follow in this order):
1. IDENTIFIER: Use ${artifact.identifier || artifact.id} exactly as-is
2. SCOPE: Return ONLY the code section being changed, NEVER the full artifact
3. CONTEXT: Read entire previous artifact to understand change location, then output only updates
4. NO EXPLANATIONS: Zero preamble text before ::artifactupdate marker
5. PRESERVE FORMATTING: Match original spacing, indentation, line breaks exactly
6. NO DUPLICATION: Only include code being modified; never repeat existing unchanged code
7. INSERTION READY: Format output so it's directly replaceable at the specified location
8. ASSUME YES: Make decisions without asking user confirmation
`;

      submitMessage({
        text: messageData.message,
        artifactInfo: {
          artifactId: artifact.id,
          artifactType: artifact.type ?? '',
        },
        systemInstructions,
      });
    },
    [artifact, submitMessage],
  );

  // --- Auto-select preview tab when artifact changes ---
  const [tabValue, setTabValue] = useState('preview');
  const hasInitialized = useRef(false);
  useEffect(() => {
    if (!hasInitialized.current && artifact.id) {
      setTabValue('preview');
      hasInitialized.current = true;
    }
  }, [artifact.id]);

  return (
    <div className="flex h-full w-full flex-col">
      <Tabs.Content
        ref={contentRef}
        value="code"
        id="artifacts-code"
        className="h-full w-full flex-grow overflow-auto"
        tabIndex={-1}
      >
        <ArtifactCodeEditor
          files={files}
          fileKey={fileKey}
          template={template}
          artifact={displayArtifact}
          editorRef={editorRef}
          sharedProps={sharedProps}
          readOnly={isSharedConvo}
          onSelectionSubmit={handleSelectionSubmit}
        />
      </Tabs.Content>

      <Tabs.Content value="preview" className="h-full w-full flex-grow overflow-auto" tabIndex={-1}>
        <ArtifactPreview
          files={files}
          fileKey={fileKey}
          template={template}
          previewRef={previewRef}
          sharedProps={sharedProps}
          currentCode={currentCode}
          startupConfig={startupConfig}
        />
      </Tabs.Content>
    </div>
  );
}
