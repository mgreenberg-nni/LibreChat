import {
  parseConvo,
  EModelEndpoint,
  isAssistantsEndpoint,
  isAgentsEndpoint,
  LocalStorageKeys,
} from 'librechat-data-provider';
import type { TConversation, EndpointSchemaKey } from 'librechat-data-provider';
import { getLocalStorageItems } from './localStorage';

const buildDefaultConvo = ({
  models,
  conversation,
  endpoint = null,
  lastConversationSetup,
  index = 0,
}: {
  models: string[];
  conversation: TConversation;
  endpoint?: EModelEndpoint | null;
  lastConversationSetup: TConversation | null;
  index?: number;
}): TConversation => {
  console.log('🔍 [buildDefaultConvo] Entry:', {
    endpoint,
    lastConversationSetup,
    conversation,
  });
  const { lastSelectedModel, lastSelectedTools } = getLocalStorageItems();
  console.log('🔍 [buildDefaultConvo] localStorage:', {
    lastSelectedModel,
    lastSelectedTools,
  });
  const endpointType = lastConversationSetup?.endpointType ?? conversation.endpointType;

  if (!endpoint) {
    return {
      ...conversation,
      endpointType,
      endpoint,
    };
  }

  const availableModels = models;
  const model = lastConversationSetup?.model ?? lastSelectedModel?.[endpoint] ?? '';
  console.log('🔍 [buildDefaultConvo] Model selection:', {
    fromLastConvo: lastConversationSetup?.model,
    fromLocalStorage: lastSelectedModel?.[endpoint],
    finalModel: model,
    availableModels,
  });
  const secondaryModel: string | null =
    endpoint === EModelEndpoint.gptPlugins
      ? (lastConversationSetup?.agentOptions?.model ?? lastSelectedModel?.secondaryModel ?? null)
      : null;

  let possibleModels: string[], secondaryModels: string[];

  if (availableModels.includes(model)) {
    possibleModels = [model, ...availableModels];
    console.log('🔍 [buildDefaultConvo] Model found in available models, prioritizing it');
  } else {
    possibleModels = [...availableModels];
    console.log('🔍 [buildDefaultConvo] Model NOT in available models, using first available');
  }

  if (secondaryModel != null && secondaryModel !== '' && availableModels.includes(secondaryModel)) {
    secondaryModels = [secondaryModel, ...availableModels];
  } else {
    secondaryModels = [...availableModels];
  }

  const convo = parseConvo({
    endpoint: endpoint as EndpointSchemaKey,
    endpointType: endpointType as EndpointSchemaKey,
    conversation: lastConversationSetup,
    possibleValues: {
      models: possibleModels,
      secondaryModels,
    },
  });

  const defaultConvo = {
    ...conversation,
    ...convo,
    endpointType,
    endpoint,
  };

  // For agents endpoint: if we have a model from lastConversationSetup, use it directly
  // This handles the case where user selected a direct model (ephemeral agent)
  if (isAgentsEndpoint(endpoint) && lastConversationSetup?.model) {
    console.log(
      '🔍 [buildDefaultConvo] Overriding model with lastConversationSetup.model:',
      lastConversationSetup.model,
    );
    defaultConvo.model = lastConversationSetup.model;
  }

  // Ensures assistant_id is always defined
  const assistantId = convo?.assistant_id ?? conversation?.assistant_id ?? '';
  const defaultAssistantId = lastConversationSetup?.assistant_id ?? '';
  if (isAssistantsEndpoint(endpoint) && !defaultAssistantId && assistantId) {
    defaultConvo.assistant_id = assistantId;
  }

  // Ensures agent_id is always defined
  const lastSelectedAgentId =
    localStorage.getItem(`${LocalStorageKeys.AGENT_ID_PREFIX}${index}`) ?? '';
  const setupAgentId = lastConversationSetup?.agent_id ?? '';

  if (isAgentsEndpoint(endpoint)) {
    // Priority order for agent selection:
    // 1. Agent from lastConversationSetup (this is what user JUST selected via UI)
    // 2. Explicit agent_id from localStorage (user's last explicit selection from previous session)
    // 3. Empty string (ephemeral agent with direct model selection)
    
    // If lastConversationSetup has an explicit agent_id (either a saved agent or explicitly empty),
    // it means the user just selected it via the UI - use it
    if (lastConversationSetup != null && 'agent_id' in lastConversationSetup) {
      console.log(
        '🔍 [buildDefaultConvo] Using agent from lastConversationSetup (user selection):',
        setupAgentId || '(ephemeral)',
      );
      defaultConvo.agent_id = setupAgentId;
    } else if (lastSelectedAgentId) {
      // No fresh selection, but we have one from localStorage (previous session)
      console.log(
        '🔍 [buildDefaultConvo] Restoring saved agent from localStorage:',
        lastSelectedAgentId,
      );
      defaultConvo.agent_id = lastSelectedAgentId;
    } else {
      // No saved agent from any source - use ephemeral
      console.log('🔍 [buildDefaultConvo] No saved agent - using ephemeral agent');
      defaultConvo.agent_id = '';
    }
  }

  defaultConvo.tools = lastConversationSetup?.tools ?? lastSelectedTools ?? defaultConvo.tools;

  // IMPORTANT: Only use spec from lastConversationSetup if LAST_SPEC exists in localStorage
  // If user manually selected a model, LAST_SPEC would have been cleared
  const lastSelectedSpec = localStorage.getItem(LocalStorageKeys.LAST_SPEC);
  if (!lastSelectedSpec) {
    // LAST_SPEC was cleared - user manually selected a model
    // Clear the spec to prevent it from being reused
    console.log('🔍 [buildDefaultConvo] LAST_SPEC not found, clearing spec from conversation');
    defaultConvo.spec = '';
  }

  console.log('🔍 [buildDefaultConvo] Final conversation:', {
    endpoint: defaultConvo.endpoint,
    model: defaultConvo.model,
    agent_id: defaultConvo.agent_id,
    spec: defaultConvo.spec,
  });

  return defaultConvo;
};

export default buildDefaultConvo;
