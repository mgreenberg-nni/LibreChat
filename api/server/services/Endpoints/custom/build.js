const { removeNullishValues } = require('librechat-data-provider');
const generateArtifactsPrompt = require('~/app/clients/prompts/artifacts');

const buildOptions = (endpoint, parsedBody, endpointType) => {
  const {
    modelLabel,
    chatGptLabel,
    promptPrefix,
    maxContextTokens,
    fileTokenLimit,
    resendFiles = true,
    imageDetail,
    iconURL,
    greeting,
    spec,
    artifacts,
    ...modelOptions
  } = parsedBody;
  const endpointOption = removeNullishValues({
    endpoint,
    endpointType,
    modelLabel,
    chatGptLabel,
    promptPrefix,
    resendFiles,
    imageDetail,
    iconURL,
    greeting,
    spec,
    maxContextTokens,
    fileTokenLimit,
    modelOptions,
  });

  if (typeof artifacts === 'string') {
    endpointOption.artifactsPrompt = generateArtifactsPrompt({ endpoint, artifacts });
  }

  // Claude 4.5+: Remove top_p if temperature is set (mutually exclusive in Anthropic API)
  // This applies to custom endpoints that may proxy to Anthropic (e.g., via LiteLLM)
  const model = modelOptions?.model;
  const isClaude45Plus =
    /sonnet-4[-.]5/.test(model) ||
    /opus-4[-.]5/.test(model) ||
    /haiku-4[-.]5/.test(model) ||
    /claude-4\.5/.test(model);

  if (isClaude45Plus && modelOptions?.temperature != null) {
    console.log('🔧 [Custom buildOptions] Removing top_p for Claude 4.5+ with temperature set');
    delete endpointOption.modelOptions.top_p;
    delete endpointOption.modelOptions.topP;
  }

  return endpointOption;
};

module.exports = buildOptions;
