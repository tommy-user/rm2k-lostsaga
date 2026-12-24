# EasyRPG Player 웹 빌드

EasyRPG Player 0.8.1.1(GPLv3, 소스 https://github.com/EasyRPG/Player/tree/0.8.1.1)에 `status-api.patch` 를 더해 직접 빌드한 것이다.
패치는 `src/platform/emscripten/interface.{h,cpp}` 에 읽기 전용 함수 셋과 빠른저장 함수 하나를 더하고,
`src/scene_save.{h,cpp}`·`src/player.cpp` 에 지금 쓰는 슬롯 번호(`Scene_Save::session_slot`)를 더한다. 그 밖의 게임 진행에는 손대지 않는다.

| 함수 | 돌려주는 것 | 쓰는 곳 |
|---|---|---|
| `api.getStatus()` | JSON: 장면, 전투 여부, 파티·적의 HP/MP·능력치(효과 전 값 포함)·상태이상 | `../status.js` 상태창 |
| `api.readVars("v12,s34")` | 변수·스위치 값을 쉼표로 | `../status.js` 효과 남은 시간 |
| `api.getLocation()` | `"맵,x,y"`, 타이틀에선 빈 문자열 | `../minimap.js` 지도 (없으면 옛 힙 스캔) |
| `api.quickSave()` | 지금 슬롯에 저장하고 결과를 숫자로: 슬롯 번호 = 저장함, 0 = 쓰던 슬롯이 없어 저장 창을 엶(새 게임), -1 = 지금은 안 됨(맵이 아님, 대화·이벤트·장면 전환 중), -2 = 저장 금지, -3 = 쓰기 실패 | `../app.js` 빠른저장 |

저장은 게임의 저장 창과 같은 `Scene_Save::Save()` 로 한다. 세이브 안의 슬롯 번호(`save_slot`)는 새 게임도 1 이고 파일을 다른 슬롯으로 옮기면 틀리므로,
불러온 슬롯·마지막으로 저장한 슬롯을 `session_slot` 에 따로 둔다 (새 게임은 0).

## 빌드

1. https://github.com/EasyRPG/buildscripts (e94cc54) 의 `emscripten` 을 emsdk 3.1.74 로 돌려 의존 라이브러리를 만든다.
   - libsndfile 은 `CFLAGS="-std=gnu17"` 이 필요하다(C23 bool 충돌).
   - 스크립트는 빈 폴더에서 돌린다. 내려받기가 느리면 예비 주소로 넘어가다 실패하니, 압축 파일을 미리 받아 `EASYRPG_PATH_DOWNLOADCACHE` 로 넘긴다.
   - 상위 폴더 package.json 이 `"type":"module"` 이면 ICU configure 가 실패하니, 빌드 폴더에 `{"type":"commonjs"}` package.json 을 둔다.
2. Player 0.8.1.1 에 패치를 적용한다: `git apply status-api.patch`. liblcf 는 0.8.1 태그를 `lib/liblcf` 에 받아 둔다(없으면 CMake 가 master 를 받는다).
3. `EASYRPG_BUILDSCRIPTS=<buildscripts>` 를 두고 `cmake --preset emscripten-release -DPLAYER_BUILD_LIBLCF=ON -DSDL2_DIR=<lib>/cmake/SDL2 …` → `cmake --build --preset emscripten-release`.
4. `easyrpg-player.js` 안의 `easyrpg-player.wasm` 을 `index.wasm` 으로 바꿔 `index.js` 로, wasm 은 `index.wasm` 으로 둔다.

| 파일 | sha256 |
|---|---|
| index.js | 1ce1be360424… |
| index.wasm | 194d50dc4a43… |
| status-api.patch | 7904dfa3c76a… |

버전을 바꾸면 `../index.html` 의 소스 링크도 같은 태그로 바꾼다.
