import React, { useState } from 'react';
import { Clock, Cpu, Gauge, PanelLeft, RefreshCw, Settings } from 'lucide-react';
import {
  clampEffortForModel,
  EFFORT_OPTIONS,
  getDefaultSummaryModelForProvider,
  getModelPreset,
  getModelsForProvider,
  getProviderGroup,
} from '../../shared/models';
import type {
  AgyUsageResult,
  AppSettings,
  CliStatus,
  EffortLevel,
  ProviderId,
} from '../../shared/types';

interface ModelSelectorBarProps {
  settings: AppSettings;
  cliStatus: CliStatus | null;
  agyUsage: AgyUsageResult | null;
  agyUsageLoading: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshUsage: () => void;
  onOpenSettings: () => void;
}

const PROVIDERS: { id: ProviderId; label: string }[] = [
  { id: 'agy-cli', label: 'AGY CLI' },
  { id: 'claude-cli', label: 'Claude CLI' },
  { id: 'codex-cli', label: 'Codex CLI (GPT)' },
  { id: 'gemini-api', label: 'Gemini API' },
  { id: 'anthropic-api', label: 'Claude API' },
  { id: 'openai-api', label: 'OpenAI API' },
];

function formatTimeUntilReset(resetTime?: string, nowMs: number = Date.now()): string | null {
  if (!resetTime) return null;
  const targetMs = new Date(resetTime).getTime();
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return '곧 초기화';

  const totalMinutes = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}일`);
  if (hours > 0) parts.push(`${hours}시간`);
  if (minutes > 0 && days === 0) parts.push(`${minutes}분`);
  if (parts.length === 0) return '1분 미만 후 초기화';
  return `${parts.join(' ')} 후 초기화`;
}

function formatExactResetTime(resetTime?: string): string | null {
  if (!resetTime) return null;
  const d = new Date(resetTime);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ModelSelectorBar: React.FC<ModelSelectorBarProps> = ({
  settings,
  cliStatus,
  agyUsage,
  agyUsageLoading,
  sidebarOpen,
  onToggleSidebar,
  onUpdateSettings,
  onRefreshUsage,
  onOpenSettings,
}) => {
  const [quotaHovered, setQuotaHovered] = useState(false);
  const [hoverNow, setHoverNow] = useState(() => Date.now());
  const models = getModelsForProvider(settings.provider);
  const currentPreset = getModelPreset(settings.modelId);
  const supportedEfforts = currentPreset.supportedEfforts;

  const isProviderReady = (providerId: ProviderId) => {
    if (providerId === 'agy-cli') return cliStatus?.agy.installed ?? false;
    if (providerId === 'claude-cli') return cliStatus?.claude.installed ?? false;
    if (providerId === 'codex-cli') return cliStatus?.codex.installed ?? false;
    if (providerId === 'anthropic-api') return Boolean(settings.anthropicApiKey.trim());
    if (providerId === 'gemini-api') return Boolean(settings.geminiApiKey.trim());
    if (providerId === 'openai-api') return Boolean(settings.openaiApiKey.trim());
    return false;
  };

  const isCurrentReady = isProviderReady(settings.provider);

  // Only show connected CLI / configured API providers (while cliStatus is loading, keep current)
  const availableProviders = cliStatus
    ? PROVIDERS.filter((p) => isProviderReady(p.id))
    : PROVIDERS.filter((p) => p.id === settings.provider);

  const handleProviderChange = (nextProvider: ProviderId) => {
    const prevGroup = getProviderGroup(settings.provider);
    const nextGroup = getProviderGroup(nextProvider);
    if (prevGroup !== nextGroup) {
      const nextModels = getModelsForProvider(nextProvider);
      const defaultModel = nextModels[0].id;
      const nextEffort = clampEffortForModel(settings.effort, defaultModel);
      const nextSummaryModelId = settings.summaryModelId
        ? getDefaultSummaryModelForProvider(nextProvider)
        : '';
      const nextSummaryEffort = nextSummaryModelId
        ? clampEffortForModel(settings.summaryEffort || 'low', nextSummaryModelId)
        : settings.summaryEffort || 'low';
      onUpdateSettings({
        provider: nextProvider,
        modelId: defaultModel,
        effort: nextEffort,
        summaryModelId: nextSummaryModelId,
        summaryEffort: nextSummaryEffort,
      });
    } else {
      onUpdateSettings({ provider: nextProvider });
    }
  };

  const handleModelChange = (nextModelId: string) => {
    const nextEffort = clampEffortForModel(settings.effort, nextModelId);
    onUpdateSettings({ modelId: nextModelId, effort: nextEffort });
  };

  const isMac =
    typeof window !== 'undefined' &&
    (window.pdfTeacher?.platform === 'darwin' ||
      (!window.pdfTeacher?.platform && /Mac/i.test(navigator.platform)));

  return (
    <header
      className={`relative z-30 h-12 shrink-0 ${
        isMac ? 'pl-20' : 'pl-3.5'
      } pr-4 border-b border-[#efe9de]/[0.08] bg-[#12110f] flex items-center justify-between gap-4 titlebar-drag select-none`}
    >
      {/* App Title + Sidebar Toggle */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onToggleSidebar}
          className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer titlebar-no-drag ${
            sidebarOpen
              ? 'bg-[#262421] border-[#efe9de]/[0.1] text-[#efe9de]'
              : 'bg-transparent border-transparent text-[#8a847a] hover:text-[#efe9de] hover:bg-[#1c1a18]'
          }`}
          title="과목/파일 사이드바 열기/닫기 (⌘B)"
        >
          <PanelLeft className="w-4 h-4" strokeWidth={1.6} />
        </button>
        <span className="text-[14px] font-semibold text-[#efe9de] tracking-[-0.01em]">
          PDF Teacher
        </span>
      </div>

      {/* Right Controls: Provider + Model + Effort + Quota + Settings */}
      <div className="flex items-center gap-2 titlebar-no-drag">
        {/* Provider Selector — only shows connected CLIs / configured APIs */}
        {availableProviders.length > 0 ? (
          <div className="h-8 flex items-center bg-[#1c1a18] border border-[#efe9de]/[0.08] rounded-lg px-2.5 gap-2">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isCurrentReady ? 'bg-[#4cc38a]' : 'bg-[#d49b54]'
              }`}
              title={isCurrentReady ? '연결 준비됨' : '확인 중'}
            />
            <select
              value={
                availableProviders.some((p) => p.id === settings.provider)
                  ? settings.provider
                  : availableProviders[0].id
              }
              onChange={(e) => handleProviderChange(e.target.value as ProviderId)}
              className="bg-transparent text-xs text-[#efe9de] focus:outline-none cursor-pointer pr-1"
              title="연결된 AI 엔진 선택"
            >
              {availableProviders.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#1c1a18] text-[#efe9de]">
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenSettings}
            className="h-8 flex items-center bg-[#1c1a18] hover:bg-[#262421] border border-[#d49b54]/40 rounded-lg px-2.5 gap-2 text-xs text-[#d49b54] cursor-pointer transition-colors"
            title="설치된 CLI가 없습니다. 클릭해서 CLI를 연결하세요."
          >
            <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#d49b54]" />
            CLI 연결 필요
          </button>
        )}

        {/* Model Selector — disabled when no CLI/API is connected */}
        <div
          className={`h-8 flex items-center bg-[#1c1a18] border border-[#efe9de]/[0.08] rounded-lg px-2.5 gap-2 ${
            cliStatus && !isCurrentReady ? 'opacity-50' : ''
          }`}
        >
          <Cpu className="w-3.5 h-3.5 text-[#8a847a] shrink-0" strokeWidth={1.6} />
          <select
            value={settings.modelId}
            disabled={Boolean(cliStatus && !isCurrentReady)}
            onChange={(e) => handleModelChange(e.target.value)}
            className="bg-transparent text-xs font-medium text-[#efe9de] focus:outline-none cursor-pointer disabled:cursor-not-allowed pr-1"
            title={
              cliStatus && !isCurrentReady
                ? '연결된 CLI가 없어 모델을 선택할 수 없습니다'
                : '모델 선택'
            }
          >
            {cliStatus && !isCurrentReady ? (
              <option value="" className="bg-[#1c1a18] text-[#8a847a]">
                연결된 모델 없음
              </option>
            ) : (
              models.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#1c1a18] text-[#efe9de]">
                  {m.name}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Effort Segmented Control */}
        <div
          className="h-8 flex items-center bg-[#1c1a18] border border-[#efe9de]/[0.08] rounded-lg p-1 gap-0.5"
          title="추론/설명 깊이"
        >
          <span className="px-1.5 text-[#8a847a] hidden md:inline-flex items-center">
            <Gauge className="w-3.5 h-3.5" strokeWidth={1.6} />
          </span>
          {EFFORT_OPTIONS.filter((opt) => supportedEfforts.includes(opt.value)).map((opt) => {
            const active = settings.effort === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => onUpdateSettings({ effort: opt.value as EffortLevel })}
                title={opt.hint}
                className={`h-6 px-2 rounded-[5px] text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#efe9de] text-[#161513] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                    : 'text-[#8a847a] hover:text-[#efe9de]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Model Quota Rings (5h / 1w) — AGY CLI uses agy usage, Claude CLI uses Anthropic OAuth usage */}
        {(settings.provider === 'agy-cli' || settings.provider === 'claude-cli') && (() => {
          const isClaudeProvider = settings.provider === 'claude-cli';
          const matchesProvider =
            agyUsage && (!agyUsage.source || agyUsage.source === settings.provider);
          const activeUsage = matchesProvider ? agyUsage : null;

          const isClaudeModel =
            isClaudeProvider || /claude|opus|sonnet|haiku/i.test(settings.modelId);
          const group = activeUsage?.ok
            ? activeUsage.groups.find((g) =>
                isClaudeModel ? /claude/i.test(g.name) : /gemini/i.test(g.name)
              ) ?? activeUsage.groups[0]
            : undefined;
          const bucket5h = group?.buckets.find((b) => b.window === '5h');
          const bucket1w = group?.buckets.find((b) => b.window === 'weekly');

          const fetchedLabel = activeUsage?.fetchedAt
            ? new Date(activeUsage.fetchedAt).toLocaleTimeString('ko-KR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : null;

          const getQuotaColor = (pct: number | null) =>
            pct === null
              ? '#524e47'
              : pct >= 50
                ? '#4cc38a'
                : pct >= 20
                  ? '#d49b54'
                  : '#e5484d';

          const renderRing = (label: string, fraction?: number) => {
            const pct = typeof fraction === 'number' ? Math.round(fraction * 100) : null;
            const r = 7;
            const circ = 2 * Math.PI * r;
            const offset = pct !== null ? circ * (1 - pct / 100) : circ;
            const strokeColor = getQuotaColor(pct);

            return (
              <div className="flex items-center gap-1.5">
                <svg className="w-[18px] h-[18px] -rotate-90 shrink-0" viewBox="0 0 18 18">
                  <circle
                    cx="9"
                    cy="9"
                    r={r}
                    fill="none"
                    stroke="rgba(239,233,222,0.1)"
                    strokeWidth="2.2"
                  />
                  <circle
                    cx="9"
                    cy="9"
                    r={r}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    className="transition-[stroke-dashoffset,stroke] duration-300"
                  />
                </svg>
                <span className="text-[11px] font-mono text-[#aaa398] tabular-nums">
                  {label}
                  {pct !== null && (
                    <span className="text-[#efe9de] ml-1">{pct}%</span>
                  )}
                </span>
              </div>
            );
          };

          const renderPopoverRow = (
            title: string,
            bucket?: { remainingFraction: number; resetTime?: string }
          ) => {
            const pct =
              typeof bucket?.remainingFraction === 'number'
                ? Math.round(bucket.remainingFraction * 100)
                : null;
            const usedPct = pct !== null ? 100 - pct : null;
            const color = getQuotaColor(pct);
            const untilReset = formatTimeUntilReset(bucket?.resetTime, hoverNow);
            const exactReset = formatExactResetTime(bucket?.resetTime);

            return (
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#efe9de]">{title}</span>
                  {pct !== null ? (
                    <span className="text-[11px] font-mono tabular-nums text-[#efe9de]">
                      {pct}% 남음
                      <span className="text-[#8a847a] ml-1.5">({usedPct}% 사용)</span>
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#8a847a]">정보 없음</span>
                  )}
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#efe9de]/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: pct !== null ? `${pct}%` : '0%',
                      backgroundColor: color,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="inline-flex items-center gap-1 text-[#d49b54] font-medium">
                    <Clock className="w-3 h-3 shrink-0" strokeWidth={1.7} />
                    {untilReset ?? (pct === 100 ? '사용 시작 시 카운트' : '초기화 시간 정보 없음')}
                  </span>
                  {exactReset && (
                    <span className="text-[#8a847a] tabular-nums shrink-0">{exactReset}</span>
                  )}
                </div>
              </div>
            );
          };

          return (
            <div
              className="relative"
              onMouseEnter={() => {
                setHoverNow(Date.now());
                setQuotaHovered(true);
              }}
              onMouseLeave={() => setQuotaHovered(false)}
            >
              <button
                type="button"
                onClick={onRefreshUsage}
                disabled={agyUsageLoading}
                className={`h-8 flex items-center gap-2 px-2.5 rounded-lg bg-[#1c1a18] hover:bg-[#262421] border border-[#efe9de]/[0.08] transition-colors cursor-pointer ${
                  agyUsageLoading ? 'opacity-70' : ''
                }`}
              >
                {renderRing('5h', bucket5h?.remainingFraction)}
                <span className="w-px h-3.5 bg-[#efe9de]/[0.08]" />
                {renderRing('1w', bucket1w?.remainingFraction)}
                <RefreshCw
                  className={`w-3 h-3 text-[#7c766d] ml-0.5 shrink-0 ${
                    agyUsageLoading ? 'animate-spin text-[#d49b54]' : ''
                  }`}
                  strokeWidth={1.6}
                />
              </button>

              {quotaHovered && (
                <div className="absolute right-0 top-full pt-2 z-50 w-72 pointer-events-none">
                  <div className="rounded-xl bg-[#181614] border border-[#efe9de]/[0.12] shadow-2xl p-3.5 space-y-3 text-left">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#efe9de]/[0.08]">
                      <span className="text-[11.5px] font-semibold text-[#efe9de]">
                        {group?.name ?? (isClaudeProvider ? 'Claude CLI' : 'AGY CLI')} 할당량
                      </span>
                      {fetchedLabel && (
                        <span className="text-[10px] text-[#8a847a] tabular-nums">
                          {fetchedLabel} 갱신
                        </span>
                      )}
                    </div>

                    {activeUsage && !activeUsage.ok ? (
                      <div className="text-[11px] text-[#e5a85c] leading-relaxed">
                        {activeUsage.error || '사용량을 불러오지 못했습니다.'}
                      </div>
                    ) : !activeUsage && agyUsageLoading ? (
                      <div className="text-[11px] text-[#8a847a]">사용량 불러오는 중...</div>
                    ) : (
                      <div className="space-y-3">
                        {renderPopoverRow('5시간 세션 (5h)', bucket5h)}
                        <div className="h-px bg-[#efe9de]/[0.06]" />
                        {renderPopoverRow('주간 전체 (1w)', bucket1w)}
                      </div>
                    )}

                    <div className="pt-1 border-t border-[#efe9de]/[0.06] text-[10px] text-[#7c766d]">
                      클릭하여 최신 사용량 새로고침
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Settings Button */}
        <button
          onClick={onOpenSettings}
          className="relative h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#1c1a18] hover:bg-[#262421] border border-[#efe9de]/[0.08] text-[#aaa398] hover:text-[#efe9de] transition-colors cursor-pointer"
          title="AI 연결 및 앱 설정"
        >
          <Settings className="w-4 h-4" strokeWidth={1.6} />
          {!isCurrentReady && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#d49b54]" />
          )}
        </button>
      </div>
    </header>
  );
};
