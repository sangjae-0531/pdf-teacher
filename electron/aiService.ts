import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clampEffortForModel, getModelPreset, getModelsForProvider } from '../shared/models';
import type {
  AgyQuotaGroup,
  AgyUsageResult,
  AiResponse,
  AppSettings,
  AskPageQuestionRequest,
  ChatImageAttachment,
  CliStatus,
  EffortLevel,
  GenerateOverviewRequest,
  GenerateQuizRequest,
  SummarizePageRequest,
} from '../shared/types';
import { getAttachmentsDir } from './storage';

export type StreamDeltaCallback = (delta: string, accumulated: string) => void;

function needsWinShell(execPath: string): boolean {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(execPath);
}

function quoteWinCmdToken(token: string): string {
  if (!/[\s"&|<>^%()]/.test(token)) return token;
  return `"${token.replace(/%/g, '%%').replace(/"/g, '""')}"`;
}

function prepareCliSpawn(execPath: string, args: string[]): {
  command: string;
  spawnArgs: string[];
  shell: boolean;
} {
  if (!needsWinShell(execPath)) {
    return { command: execPath, spawnArgs: args, shell: false };
  }
  return {
    command: quoteWinCmdToken(execPath),
    spawnArgs: args.map(quoteWinCmdToken),
    shell: true,
  };
}

function getAugmentedEnv(): NodeJS.ProcessEnv {
  const home = os.homedir();
  const isWin = process.platform === 'win32';
  const extraPaths = isWin
    ? [
        process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs') : '',
        path.join(home, '.local', 'bin'),
        path.join(home, '.volta', 'bin'),
        path.join(home, '.bun', 'bin'),
      ].filter(Boolean)
    : [
        path.join(home, '.local/bin'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        path.join(home, '.npm-global/bin'),
        path.join(home, '.volta/bin'),
        path.join(home, '.asdf/shims'),
        path.join(home, '.bun/bin'),
      ];

  if (!isWin) {
    const nvmDir = path.join(home, '.nvm/versions/node');
    if (fs.existsSync(nvmDir)) {
      try {
        const versions = fs.readdirSync(nvmDir).sort().reverse();
        for (const v of versions.slice(0, 3)) {
          extraPaths.push(path.join(nvmDir, v, 'bin'));
        }
      } catch {
        // ignore
      }
    }
  }

  const sep = path.delimiter;
  const currentPath = process.env.PATH || process.env.Path || '';
  const mergedPath = [...new Set([...extraPaths, ...currentPath.split(sep)])].filter(Boolean).join(sep);
  return {
    ...process.env,
    PATH: mergedPath,
  };
}

function findExecutable(binaryName: string, customPath?: string): string | null {
  if (customPath && customPath.trim()) {
    const trimmed = customPath.trim();
    if (fs.existsSync(trimmed)) return trimmed;
  }

  const isWin = process.platform === 'win32';
  const env = getAugmentedEnv();
  const dirs = (env.PATH || '').split(path.delimiter);
  const candidateNames = isWin
    ? [`${binaryName}.exe`, `${binaryName}.cmd`, `${binaryName}.bat`, binaryName]
    : [binaryName];

  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of candidateNames) {
      const candidate = path.join(dir, name);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (!isWin) {
            fs.accessSync(candidate, fs.constants.X_OK);
          }
          return candidate;
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

function getCliVersion(execPath: string): Promise<string | null> {
  return new Promise((resolve) => {
    const spec = prepareCliSpawn(execPath, ['--version']);
    execFile(
      spec.command,
      spec.spawnArgs,
      {
        env: getAugmentedEnv(),
        timeout: 5000,
        shell: spec.shell,
        windowsHide: true,
      },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        resolve(stdout.trim().split('\n')[0] || null);
      }
    );
  });
}

export async function checkCliStatus(settings: AppSettings): Promise<CliStatus> {
  const agyPath = findExecutable('agy', settings.agyCliPath);
  const claudePath = findExecutable('claude', settings.claudeCliPath);
  const codexPath = findExecutable('codex', settings.codexCliPath);

  const [agyVersion, claudeVersion, codexVersion] = await Promise.all([
    agyPath ? getCliVersion(agyPath) : Promise.resolve(null),
    claudePath ? getCliVersion(claudePath) : Promise.resolve(null),
    codexPath ? getCliVersion(codexPath) : Promise.resolve(null),
  ]);

  return {
    agy: {
      installed: Boolean(agyPath),
      path: agyPath,
      version: agyVersion,
    },
    claude: {
      installed: Boolean(claudePath),
      path: claudePath,
      version: claudeVersion,
    },
    codex: {
      installed: Boolean(codexPath),
      path: codexPath,
      version: codexVersion,
    },
  };
}

interface ClaudeTokenCandidate {
  token: string;
  expiresAt: number;
  source: string;
}

function extractTokenCandidate(raw: string, source: string): ClaudeTokenCandidate | null {
  const cleaned = raw.replace(/\0+$/g, '').trim();
  if (!cleaned) return null;

  const parseText = (text: string): ClaudeTokenCandidate | null => {
    const t = text.replace(/\0+$/g, '').trim();
    if (!t) return null;

    if (t.startsWith('{')) {
      try {
        const parsed = JSON.parse(t) as {
          claudeAiOauth?: { accessToken?: string; expiresAt?: number };
          accessToken?: string;
          expiresAt?: number;
        };
        const token = parsed?.claudeAiOauth?.accessToken || parsed?.accessToken;
        const expiresAt = parsed?.claudeAiOauth?.expiresAt ?? parsed?.expiresAt ?? 0;
        if (typeof token === 'string' && token.trim()) {
          return { token: token.trim(), expiresAt: Number(expiresAt) || 0, source };
        }
      } catch {
        // Fallback for truncated Keychain JSON payloads
        const tokenMatch = t.match(/"accessToken"\s*:\s*"([^"]+)"/);
        if (tokenMatch?.[1]) {
          const expMatch = t.match(/"expiresAt"\s*:\s*(\d+)/);
          return {
            token: tokenMatch[1].trim(),
            expiresAt: expMatch?.[1] ? Number(expMatch[1]) : 0,
            source,
          };
        }
      }
      return null;
    }

    if (t.startsWith('sk-ant-')) {
      return { token: t, expiresAt: 0, source };
    }
    return null;
  };

  const direct = parseText(cleaned);
  if (direct) return direct;

  // macOS `security -w` occasionally returns hex-encoded bytes
  if (cleaned.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(cleaned)) {
    const decoded = Buffer.from(cleaned, 'hex').toString('utf8');
    const fromHex = parseText(decoded);
    if (fromHex) return fromHex;
  }

  return null;
}

function readMacKeychainPassword(args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('/usr/bin/security', args, { timeout: 5000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve(null);
        return;
      }
      resolve(stdout);
    });
  });
}

async function getClaudeOAuthTokens(): Promise<ClaudeTokenCandidate[]> {
  const candidates: ClaudeTokenCandidate[] = [];

  // 1. Environment variable override
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    const c = extractTokenCandidate(process.env.CLAUDE_CODE_OAUTH_TOKEN, 'env');
    if (c) candidates.push(c);
  }

  // 2. macOS Keychain ("Claude Code-credentials") — primary store on macOS
  if (process.platform === 'darwin') {
    const username = os.userInfo().username;
    const rawByAccount = await readMacKeychainPassword([
      'find-generic-password',
      '-a',
      username,
      '-s',
      'Claude Code-credentials',
      '-w',
    ]);
    if (rawByAccount) {
      const c = extractTokenCandidate(rawByAccount, 'keychain-user');
      if (c) candidates.push(c);
    }

    const rawAny = await readMacKeychainPassword([
      'find-generic-password',
      '-s',
      'Claude Code-credentials',
      '-w',
    ]);
    if (rawAny) {
      const c = extractTokenCandidate(rawAny, 'keychain');
      if (c) candidates.push(c);
    }
  }

  // 3. Fallback plaintext credentials file (~/.claude/.credentials.json)
  try {
    const credPath = path.join(os.homedir(), '.claude', '.credentials.json');
    if (fs.existsSync(credPath)) {
      const raw = fs.readFileSync(credPath, 'utf8');
      const c = extractTokenCandidate(raw, 'credentials-file');
      if (c) candidates.push(c);
    }
  } catch {
    // ignore
  }

  // Deduplicate by token, keeping highest expiresAt first
  const byToken = new Map<string, ClaudeTokenCandidate>();
  for (const c of candidates) {
    const prev = byToken.get(c.token);
    if (!prev || c.expiresAt > prev.expiresAt) {
      byToken.set(c.token, c);
    }
  }

  return Array.from(byToken.values()).sort((a, b) => b.expiresAt - a.expiresAt);
}

async function fetchClaudeCliUsage(settings: AppSettings): Promise<AgyUsageResult> {
  const candidates = await getClaudeOAuthTokens();
  if (candidates.length === 0) {
    return {
      ok: false,
      source: 'claude-cli',
      groups: [],
      fetchedAt: Date.now(),
      error: 'Claude CLI 로그인 정보를 찾을 수 없습니다 (claude 로그인 필요)',
    };
  }

  const claudePath = findExecutable('claude', settings.claudeCliPath);
  const rawVersion = claudePath ? await getCliVersion(claudePath) : null;
  const versionMatch = rawVersion?.match(/\d+\.\d+\.\d+/);
  const claudeVersion = versionMatch ? versionMatch[0] : '2.1.0';

  let lastError = 'Claude 사용량 조회 실패';

  for (const candidate of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch('https://api.anthropic.com/api/oauth/usage', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${candidate.token}`,
          'anthropic-beta': 'oauth-2025-04-20',
          'User-Agent': `claude-code/${claudeVersion}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        let apiDetail = '';
        try {
          const errJson = (await response.json()) as {
            error?: { type?: string; message?: string };
            message?: string;
          };
          apiDetail = errJson?.error?.message || errJson?.message || '';
        } catch {
          // ignore
        }

        if (response.status === 401) {
          lastError = `Claude OAuth 인증 실패 (401${apiDetail ? `: ${apiDetail}` : ''}). 터미널에서 claude를 실행해 로그인 상태를 확인해주세요.`;
          continue; // try next candidate token if any
        }
        if (response.status === 403) {
          lastError = `Claude 사용량 API 권한 거부 (403${apiDetail ? `: ${apiDetail}` : ''})`;
          continue;
        }
        if (response.status === 429) {
          return {
            ok: false,
            source: 'claude-cli',
            groups: [],
            fetchedAt: Date.now(),
            error: '요청이 많아 잠시 제한되었습니다 (429). 잠시 후 다시 시도해주세요.',
          };
        }
        return {
          ok: false,
          source: 'claude-cli',
          groups: [],
          fetchedAt: Date.now(),
          error: `Claude 사용량 조회 실패 (HTTP ${response.status}${apiDetail ? `: ${apiDetail}` : ''})`,
        };
      }

      const data = (await response.json()) as {
        five_hour?: { utilization?: number | null; resets_at?: string | null } | null;
        seven_day?: { utilization?: number | null; resets_at?: string | null } | null;
      };

      const toRemaining = (utilization?: number | null): number => {
        if (typeof utilization !== 'number' || Number.isNaN(utilization)) return 1;
        return Math.max(0, Math.min(1, 1 - utilization / 100));
      };

      const buckets: AgyQuotaGroup['buckets'] = [];
      if (data.five_hour) {
        buckets.push({
          id: 'five_hour',
          name: '5시간 세션',
          window: '5h',
          remainingFraction: toRemaining(data.five_hour.utilization),
          resetTime: data.five_hour.resets_at || undefined,
        });
      }
      if (data.seven_day) {
        buckets.push({
          id: 'seven_day',
          name: '주간 (전체 모델)',
          window: 'weekly',
          remainingFraction: toRemaining(data.seven_day.utilization),
          resetTime: data.seven_day.resets_at || undefined,
        });
      }

      return {
        ok: true,
        source: 'claude-cli',
        groups: [
          {
            name: 'Claude CLI',
            buckets,
          },
        ],
        fetchedAt: Date.now(),
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    source: 'claude-cli',
    groups: [],
    fetchedAt: Date.now(),
    error: lastError,
  };
}

export async function fetchAgyUsage(settings: AppSettings): Promise<AgyUsageResult> {
  if (settings.provider === 'claude-cli') {
    return fetchClaudeCliUsage(settings);
  }

  const execPath = findExecutable('agy', settings.agyCliPath);
  if (!execPath) {
    return {
      ok: false,
      source: 'agy-cli',
      groups: [],
      fetchedAt: Date.now(),
      error: 'AGY CLI not found',
    };
  }

  try {
    const res = await runProcessWithStdin(execPath, ['usage', '--json'], undefined, 15_000);
    if (res.code !== 0 || !res.stdout) {
      return {
        ok: false,
        source: 'agy-cli',
        groups: [],
        fetchedAt: Date.now(),
        error: res.stderr || `Exit code ${res.code}`,
      };
    }

    const jsonStart = res.stdout.indexOf('{');
    if (jsonStart === -1) {
      return {
        ok: false,
        source: 'agy-cli',
        groups: [],
        fetchedAt: Date.now(),
        error: 'Invalid usage output',
      };
    }

    const parsed = JSON.parse(res.stdout.slice(jsonStart)) as {
      command?: {
        data?: {
          groups?: {
            name?: string;
            description?: string;
            buckets?: {
              id?: string;
              name?: string;
              window?: string;
              remaining_fraction?: number;
              reset_time?: string;
              description?: string;
            }[];
          }[];
        };
      };
    };

    const rawGroups = parsed.command?.data?.groups ?? [];
    const groups: AgyQuotaGroup[] = rawGroups.map((g) => ({
      name: g.name || '',
      description: g.description,
      buckets: (g.buckets ?? []).map((b) => ({
        id: b.id || '',
        name: b.name || '',
        window: b.window || '',
        remainingFraction:
          typeof b.remaining_fraction === 'number'
            ? Math.max(0, Math.min(1, b.remaining_fraction))
            : 0,
        resetTime: b.reset_time,
        description: b.description,
      })),
    }));

    return { ok: true, source: 'agy-cli', groups, fetchedAt: Date.now() };
  } catch (err) {
    return {
      ok: false,
      source: 'agy-cli',
      groups: [],
      fetchedAt: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function effortInstruction(effort: EffortLevel): string {
  switch (effort) {
    case 'low':
      return '분량 및 깊이: [Low] 아주 짧고 핵심만 3~5줄 이내로 답하세요. 부연 설명이나 서론/마무리 멘트 금지.';
    case 'xhigh':
      return '분량 및 깊이: [XHigh] 원리, 수식, 논리적 연결, 직관적 비유까지 깊이 있게 해설하되 중복 표현은 피하세요.';
    case 'high':
      return '분량 및 깊이: [High] 개념의 배경과 핵심 논리, 필요한 비유까지 꼼꼼하게 설명하되 장황한 반복은 피하세요.';
    case 'medium':
    default:
      return '분량 및 깊이: [Medium] 한 화면에 바로 읽히는 간결한 분량(핵심 위주 6~10줄 내외)으로 명확하게 답하세요. 서론·인사말·불필요한 반복 금지.';
  }
}

function runProcessWithStdin(
  execPath: string,
  args: string[],
  stdinText?: string,
  timeoutMs = 180_000
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const useStdin = typeof stdinText === 'string';
    const child = spawn(execPath, args, {
      cwd: os.tmpdir(),
      env: getAugmentedEnv(),
      stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill('SIGTERM');
        reject(new Error('AI 응답 시간이 초과되었습니다 (3분). 다시 시도해 주세요.'));
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
      }
    });

    if (useStdin && child.stdin) {
      // Ignore EPIPE when child exits before reading full stdin
      child.stdin.on('error', () => {});
      child.stdin.write(stdinText, 'utf-8');
      child.stdin.end();
    }
  });
}

function resolveModelInfo(settings: AppSettings): {
  targetModel: string;
  effectiveEffort: EffortLevel;
  displayLabel: string;
} {
  const preset = getModelPreset(settings.modelId);
  const custom = settings.customModelOverride.trim();
  const effectiveEffort = custom ? settings.effort : clampEffortForModel(settings.effort, preset.id);
  const isApi =
    settings.provider === 'anthropic-api' ||
    settings.provider === 'gemini-api' ||
    settings.provider === 'openai-api';

  let targetModel = custom;
  if (!targetModel) {
    if (settings.provider === 'agy-cli') {
      targetModel = `${preset.cliModel}-${effectiveEffort}`;
    } else if (isApi) {
      targetModel = preset.apiModel;
    } else {
      targetModel = preset.cliModel;
    }
  }

  const effortTag = effectiveEffort.toUpperCase();
  const displayLabel = custom
    ? `${custom} (${effortTag})`
    : `${preset.name} (${effortTag})`;

  return { targetModel, effectiveEffort, displayLabel };
}

async function runAgyCli(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[],
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const execPath = findExecutable('agy', settings.agyCliPath);
  if (!execPath) {
    return {
      ok: false,
      error:
        'Antigravity CLI(`agy`)를 찾을 수 없습니다. 우측 상단 설정(⚙️)에서 설치 상태를 확인하거나 경로를 지정해 주세요.',
    };
  }

  const { targetModel, effectiveEffort, displayLabel } = resolveModelInfo(settings);

  // Use stream-json when streaming callback is provided
  if (onDelta) {
    const args = [
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      '--model',
      targetModel,
      '--effort',
      effectiveEffort,
    ];
    if (images && images.length > 0) {
      args.push('--add-dir', getAttachmentsDir());
    }
    args.push('-p', prompt);

    return new Promise((resolve) => {
      const spec = prepareCliSpawn(execPath, args);
      const child = spawn(spec.command, spec.spawnArgs, {
        cwd: os.tmpdir(),
        env: getAugmentedEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: spec.shell,
        windowsHide: true,
      });

      let lineBuf = '';
      let accumulated = '';
      let finalResponse = '';
      let stderr = '';
      let finished = false;

      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          child.kill('SIGTERM');
          resolve({
            ok: false,
            error: 'AI 응답 시간이 초과되었습니다 (3분). 다시 시도해 주세요.',
          });
        }
      }, 180_000);

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const obj = JSON.parse(trimmed) as {
            event?: string;
            step_update?: { step_type?: string; text_delta?: string };
            result?: { response?: string; status?: string };
          };
          if (
            obj.event === 'step_update' &&
            obj.step_update?.step_type === 'agent_response' &&
            typeof obj.step_update.text_delta === 'string' &&
            obj.step_update.text_delta.length > 0
          ) {
            const delta = obj.step_update.text_delta;
            accumulated += delta;
            onDelta(delta, accumulated);
          } else if (obj.event === 'result' && typeof obj.result?.response === 'string') {
            finalResponse = obj.result.response;
          }
        } catch {
          // ignore non-JSON log lines
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        lineBuf += chunk.toString('utf-8');
        let nlIdx: number;
        while ((nlIdx = lineBuf.indexOf('\n')) !== -1) {
          const line = lineBuf.slice(0, nlIdx);
          lineBuf = lineBuf.slice(nlIdx + 1);
          handleLine(line);
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });

      child.on('error', (err) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          resolve({ ok: false, error: err.message });
        }
      });

      child.on('close', (code) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          if (lineBuf.trim()) handleLine(lineBuf);

          if (code !== 0) {
            const detail = stderr.trim() || `Exit code ${code}`;
            resolve({ ok: false, error: `AGY CLI 실행 오류:\n${detail}` });
            return;
          }
          const text = (finalResponse || accumulated).trim();
          resolve({ ok: true, text, modelLabel: displayLabel });
        }
      });
    });
  }

  const args = [
    '--output-format',
    'text',
    '--disable-slash-commands',
    '--model',
    targetModel,
    '--effort',
    effectiveEffort,
  ];

  if (images && images.length > 0) {
    args.push('--add-dir', getAttachmentsDir());
  }

  args.push('-p', prompt);

  const result = await runProcessWithStdin(execPath, args);

  if (result.code !== 0) {
    const detail = result.stderr || result.stdout || `Exit code ${result.code}`;
    return {
      ok: false,
      error: `AGY CLI 실행 오류:\n${detail}`,
    };
  }

  return {
    ok: true,
    text: result.stdout,
    modelLabel: displayLabel,
  };
}

async function runClaudeCliStream(
  execPath: string,
  args: string[],
  prompt: string,
  displayLabel: string,
  onDelta: StreamDeltaCallback
): Promise<{ ok: boolean; text?: string; modelLabel?: string; error?: string; unknownOption?: boolean }> {
  return new Promise((resolve) => {
    const spec = prepareCliSpawn(execPath, args);
    const child = spawn(spec.command, spec.spawnArgs, {
      cwd: os.tmpdir(),
      env: getAugmentedEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: spec.shell,
      windowsHide: true,
    });

    let lineBuf = '';
    let accumulated = '';
    let finalResponse = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill('SIGTERM');
        resolve({
          ok: false,
          error: 'AI 응답 시간이 초과되었습니다 (3분). 다시 시도해 주세요.',
        });
      }
    }, 180_000);

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const obj = JSON.parse(trimmed) as {
          type?: string;
          event?: {
            type?: string;
            delta?: { type?: string; text?: string };
          };
          message?: {
            content?: { type?: string; text?: string }[];
          };
          result?: string;
        };

        // Token-by-token partial stream events (--include-partial-messages)
        if (
          obj.type === 'stream_event' &&
          obj.event?.type === 'content_block_delta' &&
          obj.event.delta?.type === 'text_delta' &&
          typeof obj.event.delta.text === 'string' &&
          obj.event.delta.text.length > 0
        ) {
          const delta = obj.event.delta.text;
          accumulated += delta;
          onDelta(delta, accumulated);
        } else if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
          // Fallback if CLI only emits full assistant message blocks without partial deltas
          const blockText = obj.message.content
            .filter((b) => b.type === 'text' && typeof b.text === 'string')
            .map((b) => b.text || '')
            .join('');
          if (blockText && blockText.length > accumulated.length) {
            const delta = blockText.slice(accumulated.length);
            accumulated = blockText;
            onDelta(delta, accumulated);
          }
        } else if (obj.type === 'result' && typeof obj.result === 'string') {
          finalResponse = obj.result;
        }
      } catch {
        // ignore non-JSON lines
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      lineBuf += chunk.toString('utf-8');
      let nlIdx: number;
      while ((nlIdx = lineBuf.indexOf('\n')) !== -1) {
        const line = lineBuf.slice(0, nlIdx);
        lineBuf = lineBuf.slice(nlIdx + 1);
        handleLine(line);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve({ ok: false, error: err.message });
      }
    });

    child.on('close', (code) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        if (lineBuf.trim()) handleLine(lineBuf);

        if (code !== 0) {
          const unknownOption = /unknown option|unrecognized/i.test(stderr);
          const detail = stderr.trim() || `Exit code ${code}`;
          resolve({ ok: false, error: `Claude CLI 실행 오류:\n${detail}`, unknownOption });
          return;
        }
        const text = (finalResponse || accumulated).trim();
        resolve({ ok: true, text, modelLabel: displayLabel });
      }
    });

    if (child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.write(prompt, 'utf-8');
      child.stdin.end();
    }
  });
}

async function runClaudeCli(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[],
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const execPath = findExecutable('claude', settings.claudeCliPath);
  if (!execPath) {
    return {
      ok: false,
      error:
        'Claude CLI(`claude`)를 찾을 수 없습니다. 우측 상단 설정(⚙️)에서 설치 방법을 확인하거나 AGY CLI로 전환해 주세요.',
    };
  }

  const { targetModel, effectiveEffort, displayLabel } = resolveModelInfo(settings);
  const claudeEffort = effectiveEffort === 'xhigh' ? 'high' : effectiveEffort;

  // Streaming mode with stream-json + --verbose + --include-partial-messages
  if (onDelta) {
    const streamBaseArgs = ['-p', '--output-format', 'stream-json', '--verbose'];
    if (targetModel) {
      streamBaseArgs.push('--model', targetModel);
    }
    if (images && images.length > 0) {
      streamBaseArgs.push('--add-dir', getAttachmentsDir());
    }

    const fullArgs = [...streamBaseArgs, '--include-partial-messages', '--effort', claudeEffort];
    let streamRes = await runClaudeCliStream(execPath, fullArgs, prompt, displayLabel, onDelta);

    // Fallback if older CLI lacks --include-partial-messages or --effort
    if (!streamRes.ok && streamRes.unknownOption) {
      streamRes = await runClaudeCliStream(execPath, streamBaseArgs, prompt, displayLabel, onDelta);
    }

    if (streamRes.ok) {
      return { ok: true, text: streamRes.text, modelLabel: streamRes.modelLabel };
    }
    if (!streamRes.unknownOption) {
      return { ok: false, error: streamRes.error };
    }
    // Otherwise fall through to plain text mode
  }

  const baseArgs = ['-p', '--output-format', 'text'];
  if (targetModel) {
    baseArgs.push('--model', targetModel);
  }
  if (images && images.length > 0) {
    baseArgs.push('--add-dir', getAttachmentsDir());
  }

  const argsWithEffort = [...baseArgs, '--effort', claudeEffort];
  let result = await runProcessWithStdin(execPath, argsWithEffort, prompt);

  if (
    result.code !== 0 &&
    /unknown option.*effort|unrecognized.*effort/i.test(result.stderr)
  ) {
    result = await runProcessWithStdin(execPath, baseArgs, prompt);
  }

  if (result.code !== 0) {
    const detail = result.stderr || result.stdout || `Exit code ${result.code}`;
    return {
      ok: false,
      error: `Claude CLI 실행 오류:\n${detail}`,
    };
  }

  return {
    ok: true,
    text: result.stdout,
    modelLabel: displayLabel,
  };
}

function extractBase64(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

async function runAnthropicApi(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[]
): Promise<AiResponse> {
  const apiKey = settings.anthropicApiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'Anthropic API 키가 비어 있습니다. 설정(⚙️)에서 API 키를 입력하거나 CLI 모드로 전환해 주세요.',
    };
  }

  const { targetModel, effectiveEffort, displayLabel } = resolveModelInfo(settings);
  const maxTokens =
    effectiveEffort === 'high' || effectiveEffort === 'xhigh'
      ? 4096
      : effectiveEffort === 'low'
        ? 1200
        : 2400;

  const contentBlocks: unknown[] = [];
  for (const img of images || []) {
    const parsed = extractBase64(img.dataUrl);
    if (parsed) {
      contentBlocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: parsed.mimeType,
          data: parsed.data,
        },
      });
    }
  }
  contentBlocks.push({ type: 'text', text: prompt });

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: targetModel || 'claude-sonnet-4-6',
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: contentBlocks }],
    }),
  });

  const data = (await response.json()) as {
    content?: { type: string; text?: string }[];
    error?: { message?: string };
  };

  if (!response.ok) {
    return {
      ok: false,
      error: `Anthropic API 오류 (${response.status}): ${data.error?.message || JSON.stringify(data)}`,
    };
  }

  const text = (data.content || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text || '')
    .join('\n')
    .trim();

  return { ok: true, text, modelLabel: displayLabel };
}

async function runGeminiApi(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[]
): Promise<AiResponse> {
  const apiKey = settings.geminiApiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'Gemini API 키가 비어 있습니다. 설정(⚙️)에서 API 키를 입력하거나 AGY CLI 모드로 전환해 주세요.',
    };
  }

  const { targetModel, effectiveEffort, displayLabel } = resolveModelInfo(settings);
  const model = targetModel || 'gemini-2.5-flash';
  const thinkingBudget =
    effectiveEffort === 'high' || effectiveEffort === 'xhigh'
      ? 8192
      : effectiveEffort === 'low'
        ? 512
        : 2048;

  const parts: unknown[] = [];
  for (const img of images || []) {
    const parsed = extractBase64(img.dataUrl);
    if (parsed) {
      parts.push({
        inline_data: {
          mime_type: parsed.mimeType,
          data: parsed.data,
        },
      });
    }
  }
  parts.push({ text: prompt });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        thinkingConfig: { thinkingBudget },
      },
    }),
  });

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };

  if (!response.ok) {
    return {
      ok: false,
      error: `Gemini API 오류 (${response.status}): ${data.error?.message || JSON.stringify(data)}`,
    };
  }

  const text = (data.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('\n')
    .trim();

  return { ok: true, text, modelLabel: displayLabel };
}

async function runCodexCli(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[],
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const execPath = findExecutable('codex', settings.codexCliPath);
  if (!execPath) {
    return {
      ok: false,
      error:
        'OpenAI Codex CLI(`codex`)를 찾을 수 없습니다. 우측 상단 설정(⚙️)에서 설치 상태를 확인하거나 경로를 지정해 주세요.',
    };
  }

  const { targetModel, effectiveEffort, displayLabel } = resolveModelInfo(settings);

  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--model',
    targetModel,
    '-c',
    `model_reasoning_effort=${effectiveEffort}`,
  ];

  if (images && images.length > 0) {
    for (const img of images) {
      if (img.filePath && fs.existsSync(img.filePath)) {
        args.push('--image', img.filePath);
      }
    }
  }

  args.push('-');

  return new Promise((resolve) => {
    const spec = prepareCliSpawn(execPath, args);
    const child = spawn(spec.command, spec.spawnArgs, {
      cwd: os.tmpdir(),
      env: getAugmentedEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: spec.shell,
      windowsHide: true,
    });

    let lineBuf = '';
    let accumulated = '';
    let finalResponse = '';
    let lastJsonError = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill('SIGTERM');
        resolve({
          ok: false,
          error: 'AI 응답 시간이 초과되었습니다 (3분). 다시 시도해 주세요.',
        });
      }
    }, 180_000);

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const obj = JSON.parse(trimmed) as {
          type?: string;
          delta?: string;
          message?: string;
          error?: { message?: string };
          item?: {
            type?: string;
            text?: string;
            content?: { type?: string; text?: string }[];
          };
        };

        if (obj.type === 'error' || obj.type === 'turn.failed') {
          const msg = obj.error?.message || obj.message;
          if (msg) lastJsonError = msg;
          return;
        }

        // Handle streaming delta if emitted
        if (typeof obj.delta === 'string' && obj.delta.length > 0) {
          accumulated += obj.delta;
          onDelta?.(obj.delta, accumulated);
          return;
        }

        // Handle item.updated / item.completed for agent_message
        if (
          (obj.type === 'item.completed' || obj.type === 'item.updated') &&
          obj.item?.type === 'agent_message'
        ) {
          const text =
            typeof obj.item.text === 'string'
              ? obj.item.text
              : Array.isArray(obj.item.content)
                ? obj.item.content.map((c) => c.text || '').join('')
                : '';

          if (text) {
            if (obj.type === 'item.completed') {
              finalResponse = finalResponse ? `${finalResponse}\n\n${text}` : text;
              if (text.startsWith(accumulated)) {
                const delta = text.slice(accumulated.length);
                accumulated = text;
                if (delta) onDelta?.(delta, accumulated);
              } else if (text !== accumulated) {
                accumulated = finalResponse;
                onDelta?.(text, accumulated);
              }
            } else if (text.length > accumulated.length && text.startsWith(accumulated)) {
              const delta = text.slice(accumulated.length);
              accumulated = text;
              if (delta) onDelta?.(delta, accumulated);
            }
          }
        }
      } catch {
        // ignore non-JSON lines
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      lineBuf += chunk.toString('utf-8');
      let nlIdx: number;
      while ((nlIdx = lineBuf.indexOf('\n')) !== -1) {
        const line = lineBuf.slice(0, nlIdx);
        lineBuf = lineBuf.slice(nlIdx + 1);
        handleLine(line);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve({ ok: false, error: err.message });
      }
    });

    child.on('close', (code) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        if (lineBuf.trim()) handleLine(lineBuf);

        const text = (finalResponse || accumulated).trim();
        if (code !== 0 && !text) {
          const detail = lastJsonError || stderr.trim() || `Exit code ${code}`;
          resolve({ ok: false, error: `Codex CLI 실행 오류:\n${detail}` });
          return;
        }
        if (!text && lastJsonError) {
          resolve({ ok: false, error: `Codex CLI 실행 오류:\n${lastJsonError}` });
          return;
        }
        resolve({ ok: true, text, modelLabel: displayLabel });
      }
    });

    child.stdin?.write(prompt);
    child.stdin?.end();
  });
}

async function runOpenAiApi(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[]
): Promise<AiResponse> {
  const apiKey = settings.openaiApiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'OpenAI API 키가 비어 있습니다. 설정(⚙️)에서 API 키를 입력하거나 Codex CLI 모드로 전환해 주세요.',
    };
  }

  const { targetModel, effectiveEffort, displayLabel } = resolveModelInfo(settings);
  const model = targetModel || 'gpt-5-mini';

  const contentParts: unknown[] = [];
  for (const img of images || []) {
    if (img.dataUrl) {
      contentParts.push({
        type: 'image_url',
        image_url: { url: img.dataUrl },
      });
    }
  }
  contentParts.push({ type: 'text', text: prompt });

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      reasoning_effort: effectiveEffort === 'xhigh' ? 'high' : effectiveEffort,
      messages: [{ role: 'user', content: contentParts }],
    }),
  });

  const data = (await response.json()) as {
    choices?: { message?: { content?: string | null } }[];
    error?: { message?: string };
  };

  if (!response.ok) {
    return {
      ok: false,
      error: `OpenAI API 오류 (${response.status}): ${data.error?.message || JSON.stringify(data)}`,
    };
  }

  const text = (data.choices?.[0]?.message?.content || '').trim();
  return { ok: true, text, modelLabel: displayLabel };
}

async function dispatchPrompt(
  prompt: string,
  settings: AppSettings,
  images?: ChatImageAttachment[],
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  try {
    switch (settings.provider) {
      case 'agy-cli':
        return await runAgyCli(prompt, settings, images, onDelta);
      case 'claude-cli':
        return await runClaudeCli(prompt, settings, images, onDelta);
      case 'codex-cli':
        return await runCodexCli(prompt, settings, images, onDelta);
      case 'anthropic-api':
        return await runAnthropicApi(prompt, settings, images);
      case 'gemini-api':
        return await runGeminiApi(prompt, settings, images);
      case 'openai-api':
        return await runOpenAiApi(prompt, settings, images);
      default:
        return { ok: false, error: `지원하지 않는 프로바이더입니다: ${settings.provider}` };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function clipText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}\n…(생략)`;
}

function getSummarySettings(settings: AppSettings): AppSettings {
  if (settings.customModelOverride.trim()) {
    return settings;
  }

  const chosenSummaryId = settings.summaryModelId?.trim();
  if (!chosenSummaryId) {
    // Empty means "same as main selected model"
    return settings;
  }

  const validModels = getModelsForProvider(settings.provider);
  const matched = validModels.find((m) => m.id === chosenSummaryId);
  if (!matched) {
    return settings;
  }

  const effort = clampEffortForModel(settings.summaryEffort || 'low', matched.id);
  return {
    ...settings,
    modelId: matched.id,
    effort,
  };
}

export async function generateDocumentOverview(
  req: GenerateOverviewRequest,
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const effectiveSettings = getSummarySettings(req.settings);
  const prompt = `당신은 PDF 문서를 함께 공부하는 전문 AI 튜터입니다.
아래는 사용자가 연 PDF 문서("${req.docTitle}", 총 ${req.pageCount}쪽)의 전체 흐름을 파악하기 위해 추출한 텍스트입니다.
도구나 파일 시스템 호출 없이, 아래 제공된 텍스트만 읽고 한국어 마크다운으로 답변해 주세요.

이 문서의 **전체 개요(컨텍스트)**를 간결하게 정리해 주세요.
이 개요는 이후 각 페이지를 설명하고 Q&A에 답할 때 전체 맥락을 유지하기 위한 기준 자료로도 사용됩니다.

포함할 내용:
1. **문서 주제 및 목적** (1~2문장)
2. **전체 구성 및 핵심 흐름** (글머리 기호 4~6개)
3. **주요 핵심 개념/용어** (한 줄 요약)

---
[추출된 문서 텍스트]
${clipText(req.sampledText, 8000)}
`;
  return dispatchPrompt(prompt, effectiveSettings, undefined, onDelta);
}

export async function summarizePage(
  req: SummarizePageRequest,
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const isDetailed = Boolean(req.detailed);
  const hasPageImage = Boolean(req.pageImage);
  // Use user-configured summary model for routine auto/quick summaries;
  // keep main selected model & effort for detailed or vision explanations
  const effectiveSettings =
    !isDetailed && !hasPageImage ? getSummarySettings(req.settings) : req.settings;

  const overviewSection = req.documentOverview
    ? `[문서 전체 개요]\n${clipText(req.documentOverview, isDetailed ? 1000 : 600)}\n`
    : '';

  const prevSnippet = req.prevPageText
    ? `[이전 페이지(${req.pageNumber - 1}쪽) 끝부분 맥락]\n${req.prevPageText.slice(isDetailed ? -600 : -350)}\n`
    : '';

  const nextSnippet = req.nextPageText
    ? `[다음 페이지(${req.pageNumber + 1}쪽) 도입부 맥락]\n${req.nextPageText.slice(0, isDetailed ? 400 : 250)}\n`
    : '';

  const currentContent = req.currentPageText.trim()
    ? clipText(req.currentPageText, isDetailed ? 8000 : 5000)
    : '(이 페이지에서 추출된 텍스트가 거의 없습니다. 표지, 그림, 스캔 이미지, 혹은 빈 페이지일 수 있습니다.)';

  const visionRule = hasPageImage
    ? '첨부된 현재 페이지 화면 이미지를 반드시 직접 확인하여 그래프, 표, 도표, 수식, 시각적 구조를 정확히 읽고 설명하세요. 이미지 읽기 외의 불필요한 도구나 파일 수정은 하지 마세요.'
    : '도구나 파일 시스템 호출 없이, 아래 제공된 텍스트만 바탕으로 한국어 마크다운으로 답하세요.';
  const imageSection = hasPageImage
    ? `\n[현재 페이지(${req.pageNumber}쪽) 화면 이미지]\n- 이미지 파일: ${req.pageImage!.filePath}\n`
    : '';

  const persona = isDetailed
    ? '당신은 옆에서 전공 PDF를 1:1로 깊이 있게 강의해 주는 친절한 AI 교수님입니다.'
    : '당신은 옆에서 PDF를 함께 보며 핵심만 명쾌하게 짚어주는 AI 선생님입니다.';

  const styleRule = isDetailed
    ? `전체 문서의 흐름 속에서 **이 ${req.pageNumber}쪽의 모든 내용을 생략 없이 깊이 있고 자세하게 강의하듯 해설**해 주세요.

규칙:
- **분량 제한 없음**: 절대 짧게 요약하거나 2~4줄로 압축하지 마세요. 학생이 이 페이지의 모든 내용을 완전히 이해할 수 있도록 충분히 자세하게 풀어서 설명하세요.
- 인사말이나 뻔한 서론("이 페이지는 ~을 다룹니다")은 생략하고 바로 본론으로 들어가세요.
- 아래 구성으로 체계적으로 설명하세요:
  ### 1. 핵심 개념과 배경 맥락
  - 이 페이지가 왜 필요한지, 이전 페이지와 어떤 흐름으로 이어지는지
  ### 2. 내용별 상세 해설
  - 본문에 등장하는 개념·정의·원리·수식·알고리즘·표/그래프를 빠짐없이 하나씩 단계별로 풀어서 설명
  - 수식이 있으면 LaTeX(\`$...$\` / \`$$...$$\`)로 표기하고, 각 기호의 의미와 유도/해석까지 친절히 설명
  ### 3. 직관적 이해와 예시
  - 추상적인 개념을 직관적인 비유나 간단한 수치 예시로 이해하기 쉽게 설명
  ### 4. 꼭 기억할 포인트
  - 헷갈리기 쉬운 주의점이나 시험·실전에서 중요한 핵심 정리`
    : `전체 문서의 흐름 속에서 **이 ${req.pageNumber}쪽이 무슨 내용인지** 간결하게 정리해 주세요.

규칙:
- 서론("이 페이지는 ~을 다룹니다" 같은 뻔한 도입), 마무리 멘트, 원문 단순 반복 금지.
- 표지·목차·내용이 적은 슬라이드는 2~4줄로 아주 짧게 끝내세요.
- 일반 페이지는 아래처럼 짧고 스캔하기 쉽게 구성하세요:
  - **핵심**: 이 페이지의 요지를 한 문장으로
  - **요점**: 글머리 기호 2~4개 (각 1~2줄, 그래프·표·수식이 있다면 핵심 수치/추세와 LaTeX \`$...$\` 포함)`;

  const prompt = `${persona}
${visionRule}
${isDetailed ? '분량 및 깊이: [상세 강의 모드] 요약하지 말고 원리·수식·기호 의미·논리적 전개·직관적 예시까지 꼼꼼하고 풍부하게 설명하세요.' : effortInstruction(effectiveSettings.effort)}

사용자가 지금 **"${req.docTitle}"의 ${req.pageNumber}쪽 (전체 ${req.pageCount}쪽 중)**을 보고 있습니다.
${styleRule}

${overviewSection}
${prevSnippet}
[현재 보고 있는 페이지: ${req.pageNumber}쪽 전체 텍스트]
${currentContent}
${imageSection}
${nextSnippet}
`;
  return dispatchPrompt(
    prompt,
    effectiveSettings,
    req.pageImage ? [req.pageImage] : undefined,
    onDelta
  );
}

export async function askPageQuestion(
  req: AskPageQuestionRequest,
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const overviewSection = req.documentOverview
    ? `[문서 전체 개요]\n${clipText(req.documentOverview, 600)}\n`
    : '';

  const summarySection = req.pageSummary
    ? `[${req.pageNumber}쪽 AI 요약]\n${clipText(req.pageSummary, 700)}\n`
    : '';

  const historyText = req.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '학생' : 'AI 선생님'}: ${clipText(m.content, 800)}`)
    .join('\n\n');

  const hasImages = Boolean(req.images && req.images.length > 0);
  const imageSection = hasImages
    ? `[학생이 첨부한 이미지 파일 (${req.images!.length}장)]\n` +
      req.images!.map((img, i) => `- 이미지 ${i + 1}: ${img.filePath}`).join('\n') +
      '\n위 첨부 이미지의 시각적 내용(그래프, 도표, 수식, 표 등)을 반드시 직접 읽고 정확하게 반영해서 답변해 주세요.\n'
    : '';

  const toolRule = hasImages
    ? '첨부된 이미지 파일을 읽는 것 외의 불필요한 도구나 파일 수정은 하지 마세요.'
    : '도구나 파일 시스템 호출 없이, 아래 제공된 텍스트와 대화 기록만 바탕으로 답변하세요.';

  const prompt = `당신은 옆에서 PDF를 함께 보며 질문에 명쾌하게 답해주는 AI 선생님입니다.
${toolRule}
${effortInstruction(req.settings.effort)}

사용자는 현재 **"${req.docTitle}"의 ${req.pageNumber}쪽 (전체 ${req.pageCount}쪽 중)**을 공부하면서 질문하고 있습니다.
규칙:
- 질문한 핵심에 바로 답하세요. 불필요한 서론, 이미 알고 있는 배경 반복, 장황한 결론은 생략하세요.
- 사용자가 "자세히"를 요청한 경우가 아니라면 한눈에 읽히는 간결한 분량을 유지하세요. (수식은 LaTeX \`$...$\` / \`$$...$$\` 사용)

${overviewSection}
[현재 페이지(${req.pageNumber}쪽) 원문 텍스트]
${req.currentPageText ? clipText(req.currentPageText, 4500) : '(추출된 텍스트 없음)'}

${summarySection}
${historyText ? `[이 페이지에서의 이전 대화]\n${historyText}\n` : ''}
${imageSection}
[학생의 새 질문]
${req.question || '첨부한 이미지를 현재 페이지 내용과 연결해서 쉽게 설명해 주세요.'}
`;
  return dispatchPrompt(prompt, req.settings, req.images, onDelta);
}

export async function generateQuiz(
  req: GenerateQuizRequest,
  onDelta?: StreamDeltaCallback
): Promise<AiResponse> {
  const prompt = `당신은 대학원·전공 과목 시험 출제 전문가이자 AI 튜터입니다.
도구나 파일 시스템 호출 없이, 아래 제공된 학습 자료만 바탕으로 한국어 마크다운 형식의 **시험 대비 예상 문제 ${req.count}개**를 만들어 주세요.

- 문서: "${req.docTitle}"
- 출제 범위: ${req.scopeLabel}
- 구성: 개념 이해를 확인하는 객관식/단답형/핵심 서술형을 적절히 섞어 ${req.count}문제 출제
- 각 문제 형식:
  ### 문제 N. (주제 키워드)
  (질문 내용 — 수식이 있다면 LaTeX \`$...$\` / \`$$...$$\` 사용)

  **정답 및 해설**
  - **정답**: ...
  - **해설**: 왜 이것이 정답인지 핵심 논리를 명확히 설명

---
[출제 참고 자료]
${req.sourceText}
`;
  return dispatchPrompt(prompt, req.settings, undefined, onDelta);
}
