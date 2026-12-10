import type { AppSettings, EffortLevel, ModelPreset, ProviderId } from './types';

export const MODEL_PRESETS: ModelPreset[] = [
  // Antigravity CLI (agy) models — Gemini 4 + Claude 5.5
  {
    id: 'agy-gemini-neon',
    providerGroup: 'agy',
    name: 'Gemini 4 Neon',
    badge: 'Neon',
    description: '최고 성능 추론 및 심층 해설 (Low ~ XHigh)',
    cliModel: 'gemini-4-neon',
    apiModel: 'gemini-2.5-pro',
    supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'agy-gemini-hydrogen',
    providerGroup: 'agy',
    name: 'Gemini 4 Hydrogen',
    badge: 'Hydrogen',
    description: '빠르고 균형 잡힌 설명과 Q&A (Low ~ XHigh)',
    cliModel: 'gemini-4-hydrogen',
    apiModel: 'gemini-2.5-flash',
    supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'agy-gemini-carbon',
    providerGroup: 'agy',
    name: 'Gemini 4 Carbon',
    badge: 'Carbon',
    description: '초고속 요약과 가벼운 질의응답 (Low ~ High)',
    cliModel: 'gemini-4-carbon',
    apiModel: 'gemini-2.5-flash-lite',
    supportedEfforts: ['low', 'medium', 'high'],
  },
  {
    id: 'agy-claude-opus',
    providerGroup: 'agy',
    name: 'Claude Opus 5.5 (AGY)',
    badge: 'Opus',
    description: 'AGY 경유 Claude Opus 심층 해설 (Low ~ High)',
    cliModel: 'claude-opus-5-5',
    apiModel: 'claude-opus-4-6',
    supportedEfforts: ['low', 'medium', 'high'],
  },
  {
    id: 'agy-claude-sonnet',
    providerGroup: 'agy',
    name: 'Claude Sonnet 5.5 (AGY)',
    badge: 'Sonnet',
    description: 'AGY 경유 Claude Sonnet 균형 해설 (Low ~ High)',
    cliModel: 'claude-sonnet-5-5',
    apiModel: 'claude-sonnet-4-6',
    supportedEfforts: ['low', 'medium', 'high'],
  },

  // Direct Claude CLI / Anthropic API models
  {
    id: 'claude-opus',
    providerGroup: 'claude',
    name: 'Claude Opus',
    badge: 'Opus',
    description: '깊은 추론, 복잡한 수식·논문 정밀 해설',
    cliModel: 'opus',
    apiModel: 'claude-opus-4-6',
    supportedEfforts: ['low', 'medium', 'high'],
  },
  {
    id: 'claude-sonnet',
    providerGroup: 'claude',
    name: 'Claude Sonnet',
    badge: 'Sonnet',
    description: '속도와 이해력의 균형, 일상 공부·요약에 추천',
    cliModel: 'sonnet',
    apiModel: 'claude-sonnet-4-6',
    supportedEfforts: ['low', 'medium', 'high'],
  },
  {
    id: 'claude-haiku',
    providerGroup: 'claude',
    name: 'Claude Haiku',
    badge: 'Haiku',
    description: '가장 빠른 응답, 가벼운 페이지 요약',
    cliModel: 'haiku',
    apiModel: 'claude-haiku-4-5',
    supportedEfforts: ['low', 'medium', 'high'],
  },

  // OpenAI Codex CLI (codex) models
  {
    id: 'codex-gpt-5-4',
    providerGroup: 'codex',
    name: 'GPT-5.4',
    badge: '5.4',
    description: 'OpenAI 최신 추론 및 심층 해설 (Low ~ XHigh)',
    cliModel: 'gpt-5.4',
    apiModel: 'gpt-5.4',
    supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'codex-gpt-5-3-codex',
    providerGroup: 'codex',
    name: 'GPT-5.3 Codex',
    badge: 'Codex',
    description: '수식·코드·구조화 해설에 특화 (Low ~ XHigh)',
    cliModel: 'gpt-5.3-codex',
    apiModel: 'gpt-5.3-codex',
    supportedEfforts: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'codex-gpt-5-mini',
    providerGroup: 'codex',
    name: 'GPT-5 Mini',
    badge: 'Mini',
    description: '빠르고 가벼운 페이지 요약과 질의응답 (Low ~ High)',
    cliModel: 'gpt-5-mini',
    apiModel: 'gpt-5-mini',
    supportedEfforts: ['low', 'medium', 'high'],
  },

  // Direct Gemini API models
  {
    id: 'gemini-api-pro',
    providerGroup: 'gemini-api',
    name: 'Gemini 2.5 Pro',
    badge: 'Pro',
    description: 'Gemini API Pro 모델',
    cliModel: 'gemini-2.5-pro',
    apiModel: 'gemini-2.5-pro',
    supportedEfforts: ['low', 'medium', 'high'],
  },
  {
    id: 'gemini-api-flash',
    providerGroup: 'gemini-api',
    name: 'Gemini 2.5 Flash',
    badge: 'Flash',
    description: 'Gemini API Flash 모델',
    cliModel: 'gemini-2.5-flash',
    apiModel: 'gemini-2.5-flash',
    supportedEfforts: ['low', 'medium', 'high'],
  },
];

export const EFFORT_OPTIONS: { value: EffortLevel; label: string; hint: string }[] = [
  { value: 'low', label: 'Low', hint: '핵심만 빠르고 간결하게' },
  { value: 'medium', label: 'Medium', hint: '균형 잡힌 설명과 예시' },
  { value: 'high', label: 'High', hint: '깊은 추론과 꼼꼼한 해설' },
  { value: 'xhigh', label: 'XHigh', hint: '최대 추론 깊이 (Neon / Hydrogen 전용)' },
];

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'agy-cli',
  modelId: 'agy-gemini-neon',
  customModelOverride: '',
  effort: 'medium',
  autoSummarizePage: true,
  prefetchNextPage: false,
  summaryModelId: 'agy-gemini-hydrogen',
  summaryEffort: 'low',
  anthropicApiKey: '',
  geminiApiKey: '',
  openaiApiKey: '',
  agyCliPath: '',
  claudeCliPath: '',
  codexCliPath: '',
};

export function getDefaultSummaryModelForProvider(provider: ProviderId): string {
  const group = getProviderGroup(provider);
  if (group === 'agy') return 'agy-gemini-hydrogen';
  if (group === 'codex') return 'codex-gpt-5-mini';
  if (group === 'gemini-api') return 'gemini-api-flash';
  return 'claude-haiku';
}

export function getProviderGroup(provider: ProviderId): 'agy' | 'claude' | 'codex' | 'gemini-api' {
  if (provider === 'agy-cli') return 'agy';
  if (provider === 'codex-cli' || provider === 'openai-api') return 'codex';
  if (provider === 'gemini-api') return 'gemini-api';
  return 'claude';
}

export function getModelsForProvider(provider: ProviderId): ModelPreset[] {
  const group = getProviderGroup(provider);
  return MODEL_PRESETS.filter((m) => m.providerGroup === group);
}

export function getModelPreset(modelId: string): ModelPreset {
  return MODEL_PRESETS.find((m) => m.id === modelId) ?? MODEL_PRESETS[0];
}

export function clampEffortForModel(effort: EffortLevel, modelId: string): EffortLevel {
  const preset = getModelPreset(modelId);
  if (preset.supportedEfforts.includes(effort)) return effort;
  return preset.supportedEfforts[preset.supportedEfforts.length - 1] ?? 'medium';
}
