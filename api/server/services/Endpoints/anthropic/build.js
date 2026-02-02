const { removeNullishValues, anthropicSettings } = require('librechat-data-provider');
const generateArtifactsPrompt = require('~/app/clients/prompts/artifacts');

const buildOptions = (endpoint, parsedBody) => {
  const {
    modelLabel,
    promptPrefix,
    maxContextTokens,
    fileTokenLimit,
    resendFiles = anthropicSettings.resendFiles.default,
    promptCache = anthropicSettings.promptCache.default,
    thinking = anthropicSettings.thinking.default,
    thinkingBudget = anthropicSettings.thinkingBudget.default,
    iconURL,
    greeting,
    spec,
    artifacts,
    ...modelOptions
  } = parsedBody;

  const endpointOption = removeNullishValues({
    endpoint,
    modelLabel,
    promptPrefix,
    resendFiles,
    promptCache,
    thinking,
    thinkingBudget,
    iconURL,
    greeting,
    spec,
    maxContextTokens,
    fileTokenLimit,
    modelOptions,
  });

  if (typeof artifacts === 'string') {
    console.log('anthropic artifacts string', artifacts);
    endpointOption.artifactsPrompt = generateArtifactsPrompt({ endpoint, artifacts });
  }

  // Claude 4.5+: Remove top_p if temperature OR thinking is set (mutually exclusive in Anthropic API)
  const model = modelOptions?.model;
  console.log("model 4.5", model, modelOptions);
  const isClaude45Plus =
    /sonnet-4[-.]5/.test(model) || /opus-4[-.]5/.test(model) || /haiku-4[-.]5/.test(model);

  if (isClaude45Plus) {
    const hasTemperature = modelOptions?.temperature != null;
    const hasThinking = thinking === true;

    if (hasTemperature || hasThinking) {
      console.log('🔧 [Anthropic buildOptions] Removing top_p for Claude 4.5+:', {
        hasTemperature,
        hasThinking,
        model,
      });
      delete endpointOption.modelOptions.top_p;
      delete endpointOption.modelOptions.topP;
    }
  }

  return endpointOption;
};

module.exports = buildOptions;
