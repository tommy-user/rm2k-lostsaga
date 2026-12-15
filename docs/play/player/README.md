# EasyRPG Player 웹 빌드

EasyRPG Player 0.8.1.1(GPLv3, 소스 https://github.com/EasyRPG/Player/tree/0.8.1.1)에 `status-api.patch` 를 더해 직접 빌드한 것이다.
패치는 `src/platform/emscripten/interface.{h,cpp}` 에 읽기 전용 함수 셋만 더한다. 게임 진행에는 손대지 않는다.

| 함수 | 돌려주는 것 | 쓰는 곳 |
|---|---|---|
| `api.getStatus()` | JSON: 장면, 전투 여부, 파티·적의 HP/MP·능력치(효과 전 값 포함)·상태이상 | `../status.js` 상태창 |
| `api.readVars("v12,s34")` | 변수·스위치 값을 쉼표로 | `../status.js` 효과 남은 시간 |
| `api.getLocation()` | `"맵,x,y"`, 타이틀에선 빈 문자열 | `../minimap.js` 지도 (없으면 옛 힙 스캔) |

## 빌드

1. https://github.com/EasyRPG/buildscripts (e94cc54) 의 `emscripten` 을 emsdk 3.1.74 로 돌려 의존 라이브러리를 만든다.
   - libsndfile 은 `CFLAGS="-std=gnu17"` 이 필요하다(C23 bool 충돌).
   - 상위 폴더 package.json 이 `"type":"module"` 이면 ICU configure 가 실패하니, 빌드 폴더에 `{"type":"commonjs"}` package.json 을 둔다.
2. Player 0.8.1.1 에 패치를 적용한다: `git apply status-api.patch`.
3. `EASYRPG_BUILDSCRIPTS=<buildscripts>` 를 두고 `cmake --preset emscripten-release -DPLAYER_BUILD_LIBLCF=ON -DSDL2_DIR=<lib>/cmake/SDL2 …` → `cmake --build --preset emscripten-release`.
4. `easyrpg-player.js` 안의 `easyrpg-player.wasm` 을 `index.wasm` 으로 바꿔 `index.js` 로, wasm 은 `index.wasm` 으로 둔다.

| 파일 | sha256 |
|---|---|
| index.js | 09679c81b3cc… |
| index.wasm | b72f2d06f8c0… |
| status-api.patch | 9f1e1bdb4a66… |

버전을 바꾸면 `../index.html` 의 소스 링크도 같은 태그로 바꾼다.
