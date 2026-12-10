# PDF Teacher

PDF 강의자료·논문을 페이지별로 읽으면서 AI 설명, Q&A, 퀴즈, 필기/하이라이트까지 한 번에 학습할 수 있는 데스크톱 앱입니다.

## 다운로드 및 설치 (동기용 안내)

오른쪽 **Releases** 페이지에서 본인 운영체제에 맞는 설치 파일을 다운로드하세요.

- **macOS (Apple Silicon M1/M2/M3/M4)**: `PDF-Teacher-x.x.x-mac-arm64.dmg`
- **macOS (Intel Mac)**: `PDF-Teacher-x.x.x-mac-x64.dmg`
- **Windows (64-bit)**: `PDF-Teacher-x.x.x-win-x64-setup.exe`

### 처음 실행할 때 보안 경고가 뜬다면?

개인 개발자 인증서로 서명되지 않은 앱이라 OS 보안 경고가 한 번 뜰 수 있습니다.

- **macOS**: 앱을 `응용 프로그램` 폴더로 옮긴 뒤, 처음 한 번만 **우클릭 → 열기**를 누르세요. (그래도 "손상되었기 때문에 열 수 없습니다"가 뜨면 터미널에서 아래 한 줄 실행)
  ```bash
  xattr -cr "/Applications/PDF Teacher.app"
  ```
- **Windows**: 파란색 SmartScreen 창이 뜨면 **추가 정보 → 실행**을 클릭하세요.

---

## AI 연결 방법 (택 1)

앱 우측 상단 **설정(⚙️)** 에서 아래 중 본인이 쓰는 방식 하나만 연결하면 바로 사용할 수 있습니다.

### 1. 구독 계정 CLI 연결 (추천 — 별도 API 과금 없음)
- **Claude 구독 (Claude Code CLI)**
  ```bash
  npm install -g @anthropic-ai/claude-code && claude
  ```
- **ChatGPT 구독 (OpenAI Codex CLI)**
  ```bash
  npm install -g @openai/codex && codex
  ```
- **Antigravity CLI (`agy`)**
  ```bash
  agy install && agy
  ```

### 2. 개인 API Key 입력
- 설정(⚙️) → 하단 **API 키** 입력란에 `Gemini API Key`, `Anthropic API Key`, 또는 `OpenAI API Key` 입력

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
