import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, RefreshCw, Terminal, X, XCircle } from 'lucide-react';
import {
  clampEffortForModel,
  EFFORT_OPTIONS,
  getModelPreset,
  getModelsForProvider,
} from '../../shared/models';
import type { AppSettings, CliStatus, EffortLevel } from '../../shared/types';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  cliStatus: CliStatus | null;
  checkingCli: boolean;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefreshCliStatus: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  cliStatus,
  checkingCli,
  onClose,
  onUpdateSettings,
  onRefreshCliStatus,
}) => {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  if (!open) return null;

  const currentPreset = getModelPreset(settings.modelId);
  const effectiveEffort = clampEffortForModel(settings.effort, currentPreset.id);
  const resolvedPreview =
    settings.provider === 'agy-cli'
      ? `${currentPreset.cliModel}-${effectiveEffort}`
      : currentPreset.cliModel;

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd(null), 1800);
    } catch {
      // ignore
    }
  };

  const renderCommandChip = (cmd: string) => (
    <button
      onClick={() => copyCommand(cmd)}
      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-[11px] font-mono text-zinc-300 cursor-pointer text-left"
      title="클릭해서 터미널 명령어 복사"
    >
      <span className="truncate">{cmd}</span>
      {copiedCmd === cmd ? (
        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
      ) : (
        <Copy className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
      )}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-[#1c1a18] border border-[#efe9de]/[0.1] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[#efe9de]/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#efe9de]">AI 연결 및 학습 설정</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#262421] text-[#8a847a] hover:text-[#efe9de] cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Section 1: CLI Connection Status */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#efe9de]">
                <Terminal className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
                CLI 연결 상태 (구독 계정 연동)
              </div>
              <button
                onClick={onRefreshCliStatus}
                disabled={checkingCli}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#262421] hover:bg-[#2f2c28] text-[11px] text-[#efe9de] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${checkingCli ? 'animate-spin' : ''}`} strokeWidth={1.6} />
                다시 확인
              </button>
            </div>

            {/* AGY CLI Card */}
            <div className="rounded-xl bg-zinc-950/60 border border-zinc-800 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">
                  Antigravity CLI (`agy`) — Gemini 4 &amp; Claude 5.5
                </span>
                {cliStatus?.agy.installed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    연결됨 {cliStatus.agy.version ? `(v${cliStatus.agy.version})` : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                    <XCircle className="w-3.5 h-3.5" />
                    미설치
                  </span>
                )}
              </div>
              {cliStatus?.agy.installed ? (
                <div className="text-[11px] text-zinc-500 font-mono truncate">
                  {cliStatus.agy.path}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-zinc-400">
                    아래 명령어로 Antigravity CLI를 설치한 뒤 터미널에서{' '}
                    <code className="text-zinc-200">agy</code>를 실행해 로그인하세요.
                  </p>
                  {renderCommandChip(
                    window.pdfTeacher?.platform === 'win32'
                      ? 'irm https://antigravity.google/cli/install.ps1 | iex'
                      : 'curl -fsSL https://antigravity.google/cli/install.sh | bash'
                  )}
                </div>
              )}
            </div>

            {/* Claude CLI Card */}
            <div className="rounded-xl bg-zinc-950/60 border border-zinc-800 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Claude CLI (`claude`)</span>
                {cliStatus?.claude.installed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    연결됨 {cliStatus.claude.version ? `(${cliStatus.claude.version})` : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                    <XCircle className="w-3.5 h-3.5" />
                    미설치 (AGY CLI에서도 Claude 5.5 사용 가능)
                  </span>
                )}
              </div>
              {cliStatus?.claude.installed ? (
                <div className="text-[11px] text-zinc-500 font-mono truncate">
                  {cliStatus.claude.path}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-zinc-400">
                    Anthropic Claude 구독 계정을 연결하려면 아래 명령어로 설치한 뒤{' '}
                    <code className="text-zinc-200">claude</code>를 실행해 로그인하세요.
                  </p>
                  {renderCommandChip(
                    window.pdfTeacher?.platform === 'win32'
                      ? 'irm https://claude.ai/install.ps1 | iex'
                      : 'curl -fsSL https://claude.ai/install.sh | bash'
                  )}
                </div>
              )}
            </div>
            {/* Codex CLI (OpenAI / GPT) Card */}
            <div className="rounded-xl bg-zinc-950/60 border border-zinc-800 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">
                  OpenAI Codex CLI (`codex`) — GPT
                </span>
                {cliStatus?.codex.installed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    연결됨 {cliStatus.codex.version ? `(${cliStatus.codex.version})` : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-400">
                    <XCircle className="w-3.5 h-3.5" />
                    미설치
                  </span>
                )}
              </div>
              {cliStatus?.codex.installed ? (
                <div className="text-[11px] text-zinc-500 font-mono truncate">
                  {cliStatus.codex.path}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-zinc-400">
                    ChatGPT Plus/Pro 구독 계정으로 GPT 모델을 사용하려면 OpenAI 공식 Codex CLI를
                    설치하고 로그인하세요.
                  </p>
                  {renderCommandChip('npm install -g @openai/codex && codex')}
                </div>
              )}
            </div>
          </section>

          {/* Section 2: Study Behavior */}
          <section className="space-y-3 pt-2 border-t border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-200">학습 동작</h3>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs text-zinc-200">페이지 넘길 때 자동으로 AI 설명 생성</div>
                <div className="text-[11px] text-zinc-500">
                  끄면 &apos;이 페이지 설명해줘&apos; 버튼을 누를 때만 요약합니다.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoSummarizePage}
                onChange={(e) => onUpdateSettings({ autoSummarizePage: e.target.checked })}
                className="w-4 h-4 accent-indigo-500 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs text-zinc-200">다음 페이지 미리 요약 (백그라운드 프리페치)</div>
                <div className="text-[11px] text-zinc-500">
                  현재 페이지를 읽는 동안 다음 쪽 요약을 미리 준비합니다. (끄면 토큰 절약)
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.prefetchNextPage}
                onChange={(e) => onUpdateSettings({ prefetchNextPage: e.target.checked })}
                className="w-4 h-4 accent-indigo-500 cursor-pointer"
              />
            </label>
            <div className="rounded-xl bg-zinc-950/80 border border-zinc-800/90 p-3 space-y-2.5">
              <div>
                <div className="text-xs font-medium text-zinc-200">
                  핵심 설명(자동 요약·문서 개요) 전용 모델
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  기본 핵심 설명에 쓸 모델과 깊이를 따로 지정할 수 있습니다. 채팅 질문·자세히 설명·화면 보고 설명은 상단 메인 모델을 사용합니다.
                </div>
              </div>
              {(() => {
                const providerModels = getModelsForProvider(settings.provider);
                const summaryModelId = settings.summaryModelId ?? '';
                const matchedSummary = providerModels.find((m) => m.id === summaryModelId);
                const summaryEfforts = matchedSummary?.supportedEfforts ?? [];
                const currentSummaryEffort = matchedSummary
                  ? clampEffortForModel(settings.summaryEffort || 'low', matchedSummary.id)
                  : settings.summaryEffort || 'low';

                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={matchedSummary ? matchedSummary.id : ''}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        if (!nextId) {
                          onUpdateSettings({ summaryModelId: '' });
                        } else {
                          const nextEffort = clampEffortForModel(
                            settings.summaryEffort || 'low',
                            nextId
                          );
                          onUpdateSettings({
                            summaryModelId: nextId,
                            summaryEffort: nextEffort,
                          });
                        }
                      }}
                      className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      <option value="">상단 메인 모델과 동일 ({currentPreset.name})</option>
                      {providerModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>

                    {matchedSummary && (
                      <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                        {EFFORT_OPTIONS.filter((opt) => summaryEfforts.includes(opt.value)).map(
                          (opt) => {
                            const active = currentSummaryEffort === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({ summaryEffort: opt.value as EffortLevel })
                                }
                                title={opt.hint}
                                className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#efe9de] text-[#161513]'
                                    : 'text-[#8a847a] hover:text-[#efe9de]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          }
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </section>

          {/* Section 3: Custom Model ID Override */}
          <section className="space-y-2 pt-2 border-t border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-200">
              커스텀 모델 ID 지정 (선택 사항)
            </h3>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              현재 선택한 <strong className="text-zinc-200">{currentPreset.name}</strong>의 실제
              호출 모델은 <code className="text-indigo-300">{resolvedPreview}</code>입니다. 다른
              모델 ID를 직접 지정하고 싶을 때만 입력하세요.
            </p>
            <input
              type="text"
              value={settings.customModelOverride}
              onChange={(e) => onUpdateSettings({ customModelOverride: e.target.value })}
              placeholder="비워두면 상단에서 선택한 모델 + Effort 조합 자동 사용"
              className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
            />
          </section>

          {/* Section 4: Optional API Keys & Custom CLI Paths */}
          <section className="space-y-3 pt-2 border-t border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-200">
              API 키 및 사용자 지정 CLI 경로 (선택 사항)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">AGY CLI 직접 경로</label>
                <input
                  type="text"
                  value={settings.agyCliPath}
                  onChange={(e) => onUpdateSettings({ agyCliPath: e.target.value })}
                  placeholder="자동 탐색 (예: ~/.local/bin/agy)"
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Claude CLI 직접 경로</label>
                <input
                  type="text"
                  value={settings.claudeCliPath}
                  onChange={(e) => onUpdateSettings({ claudeCliPath: e.target.value })}
                  placeholder="자동 탐색 (예: ~/.local/bin/claude)"
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Codex CLI (GPT) 직접 경로</label>
                <input
                  type="text"
                  value={settings.codexCliPath}
                  onChange={(e) => onUpdateSettings({ codexCliPath: e.target.value })}
                  placeholder="자동 탐색 (예: /opt/homebrew/bin/codex)"
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Gemini API Key</label>
                <input
                  type="password"
                  value={settings.geminiApiKey}
                  onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
                  placeholder="AIza..."
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Anthropic API Key</label>
                <input
                  type="password"
                  value={settings.anthropicApiKey}
                  onChange={(e) => onUpdateSettings({ anthropicApiKey: e.target.value })}
                  placeholder="sk-ant-..."
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">OpenAI API Key</label>
                <input
                  type="password"
                  value={settings.openaiApiKey}
                  onChange={(e) => onUpdateSettings({ openaiApiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
          >
            완료
          </button>
        </div>
      </div>
    </div>
  );
};
