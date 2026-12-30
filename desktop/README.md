# 단어 세관 — Steam 데스크톱 패키징 가이드

웹 빌드(`index.html`, `css/`, `js/`, `stages/`, `assets/`)를 수정 없이 그대로 오프라인 Steam 앱으로 감싸는 Electron + `steamworks.js` 래퍼입니다.

## 구성 파일
- `main.js`: 로컬 루프백(`127.0.0.1`) 정적 서버로 ES 모듈·JSON `fetch()`를 오프라인 지원하고, `steamworks.js`가 설치된 경우 업적 IPC(`steam:unlock`, `steam:syncAll`)를 처리합니다.
- `preload.js`: `window.wordCustomsSteam` 브리지를 노출하며, 게임 부팅 시 `js/main.js`가 이를 감지해 `registerAchievementBackend()`에 자동 연결합니다.
- `steam-achievements-map.json`: 게임 내 업적 30종(`A01`~`A30`)과 Steamworks API 이름(`ACH_01_FIRST_STAMP`~`ACH_30_ALL_ENDINGS`) 1:1 매핑표입니다.

## 실행 및 빌드
```bash
cd desktop
npm install
npm run fonts      # (선택) 오프라인용 OFL 한글 폰트 assets/fonts/ 다운로드
npm start          # 로컬 Electron 실행
npm run dist:win   # Windows 빌드 (mac: dist:mac, linux: dist:linux)
```

Steamworks 파트너 포털에서 발급받은 App ID가 확정되면 `steam-achievements-map.json`의 `appIdPlaceholder` 또는 실행 환경 변수 `STEAM_APP_ID`를 교체하세요.
