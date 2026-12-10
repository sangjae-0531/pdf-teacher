# PDF Teacher

PDF 강의자료·논문을 페이지별로 읽으면서 AI 핵심 설명, 수식/개념 Q&A, 필기·하이라이트, 연습 퀴즈까지 한 번에 학습할 수 있는 데스크톱 앱입니다.

![PDF Teacher 메인 학습 화면](docs/screenshots/01-main-study.png)

---

## 다운로드 및 설치

오른쪽 **[Releases](https://github.com/sangjae-0531/pdf-teacher/releases)** 페이지에서 본인 운영체제에 맞는 설치 파일을 다운로드하세요.

- **macOS (Apple Silicon M1/M2/M3/M4)**: `PDF-Teacher-x.x.x-mac-arm64.dmg`
- **macOS (Intel Mac)**: `PDF-Teacher-x.x.x-mac-x64.dmg`
- **Windows (64-bit)**: `PDF-Teacher-x.x.x-win-x64-setup.exe`

### 처음 실행할 때 보안 경고가 뜬다면?

개인 개발자 인증서로 서명되지 않은 앱이라 OS 보안 경고가 한 번 뜰 수 있습니다.

- **macOS**: 앱을 `응용 프로그램` 폴더로 옮긴 뒤 실행하세요. 보안 경고가 뜨면 **시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기**를 누르거나, 터미널에서 아래 한 줄을 실행하세요.
  ```bash
  xattr -cr "/Applications/PDF Teacher.app"
  ```
- **Windows**: 파란색 SmartScreen 창이 뜨면 **추가 정보 → 실행**을 클릭하세요.

---

## 기본 사용법

### 1. AI 엔진 연결 (설정 ⚙️)

앱 우측 상단의 **설정(⚙️)** 버튼을 열어 아래 중 본인이 사용하는 방식 하나만 연결하면 됩니다. 연결된 CLI/API만 상단 엔진 목록에 자동으로 표시됩니다.

![AI 연결 및 학습 설정 화면](docs/screenshots/03-settings.png)

#### 방법 A: 구독 계정 CLI 연결 (추천 — 별도 API 과금 없음)

터미널(macOS) 또는 PowerShell(Windows)에서 설치 후 로그인하세요.

- **Claude 구독 (Claude Code CLI)**
  - macOS / Linux:
    ```bash
    curl -fsSL https://claude.ai/install.sh | bash
    ```
  - Windows (PowerShell):
    ```powershell
    irm https://claude.ai/install.ps1 | iex
    ```
  - 설치 후 새 터미널에서 `claude` 실행하여 로그인

- **ChatGPT 구독 (OpenAI Codex CLI)**
  - macOS / Windows (Node.js 필요):
    ```bash
    npm install -g @openai/codex
    ```
  - macOS (Homebrew):
    ```bash
    brew install --cask codex
    ```
  - 설치 후 `codex` 실행하여 ChatGPT 계정 로그인

- **Antigravity CLI (`agy`)**
  - macOS / Linux:
    ```bash
    curl -fsSL https://antigravity.google/cli/install.sh | bash
    ```
  - Windows (PowerShell):
    ```powershell
    irm https://antigravity.google/cli/install.ps1 | iex
    ```
  - 설치 후 새 터미널에서 `agy` 실행하여 Google 계정 로그인

> 설치와 로그인을 마친 뒤 앱의 **설정(⚙️) → 다시 확인** 버튼을 누르면 즉시 연결됩니다.

#### 방법 B: 개인 API Key 입력
- 설정(⚙️) 하단의 **API 키** 입력란에 `Gemini API Key`, `Anthropic API Key`, 또는 `OpenAI API Key` 입력

---

### 2. PDF 열기 & 과목별 정리
- 좌측 사이드바에서 **과목 폴더**를 만들고 PDF를 드래그 앤 드롭하거나 상단 **열기** 버튼으로 문서를 불러옵니다. (`⌘B` / `Ctrl+B`로 사이드바 토글)
- 여러 PDF를 상단 탭으로 동시에 열어두고 오갈 수 있습니다.

### 3. 페이지별 AI 학습 & 필기
- 페이지를 넘기면 우측 패널에서 **핵심 설명**이 자동으로 생성됩니다. (수식은 KaTeX로 깔끔하게 렌더링)
- 이해가 안 되는 부분은 하단 채팅창에 바로 질문하거나, PDF 위 **영역 캡처** 버튼으로 그래프·수식을 잘라 첨부해 물어볼 수 있습니다.
- 상단 툴바의 **필기** 기능으로 형광펜·펜·텍스트 메모를 남기고, **내보내기**로 필기가 합쳐진 PDF나 마크다운 노트로 저장할 수 있습니다.
- 우측 상단 **퀴즈** 버튼으로 공부한 페이지 기반 연습 문제를 생성해 복습할 수 있습니다.

### 4. 모델·추론 깊이 선택 & 실시간 사용량 확인
- 상단 바에서 **엔진 → 모델 → 추론 깊이(`Low` / `Medium` / `High` / `XHigh`)**를 바로 바꿀 수 있습니다.
- `AGY CLI` / `Claude CLI` 사용 시 우측 할당량 링(`5h` / `1w`)에 **마우스를 올리면 남은 비율과 초기화까지 남은 시간**이 표시되며, 클릭하면 즉시 새로고침됩니다.

![상단 모델 선택 및 할당량 초기화 카운트다운](docs/screenshots/02-quota-popover.png)

---

## 개발 및 배포 (관리자용)

### 로컬 실행
```bash
npm install
npm run dev
```

### 로컬에서 설치 파일 빌드
```bash
# macOS (.dmg)
npm run dist:mac

# Windows (.exe) — Windows 환경에서 실행
npm run dist:win
```

### GitHub Releases 자동 배포 (macOS + Windows 동시 빌드)
버전 태그(`v*`)를 푸시하면 GitHub Actions가 macOS(`.dmg`)와 Windows(`.exe`) 설치 파일을 자동으로 빌드해 Releases에 업로드합니다.

```bash
git tag v0.1.0
git push origin v0.1.0
```
