# 기여 안내

## 작업 시작

Node.js 22.13 이상과 npm을 설치한 뒤 저장소 루트에서 실행합니다.

```sh
npm ci
npm test
```

`npm test`는 빌드한 `dist/`를 사용합니다. 빌드 결과는 커밋하지 않습니다. [파일 검사](scripts/check-files.mjs)는 매니페스트에서 스크립트와 HTML을 따라가며 누락되거나 중복된 파일을 확인합니다. [호스트 검사](tests/hosts.mjs)는 설정을 읽는 중에 플러그인이 바뀌거나 같은 버전을 다른 내용으로 다시 설치할 때 이전 실행이 남는지 확인합니다.

| 수정할 내용 | 시작 위치 |
| --- | --- |
| 불러오기와 검토 화면 | [src/entry](src/entry/) |
| ERP 형식 검사, 등록, 저장 | [src/foundation](src/foundation/) |
| 자원 종류별 편집과 실행 | [src/foundations](src/foundations/) |
| 격리 코드 전달과 실행 | [src/foundations/code](src/foundations/code/) |
| 플러그인 작성 도구 | [src/sdk](src/sdk/) |
| 시간·물리·카메라 생성 코드 | [plugins](plugins/) |
| 페이지 스크립트와 표시 자료 | [src/official](src/official/), [plugins](plugins/) |
| 패키지 및 설치 검사 | [tests](tests/) |

빌드는 `src/manifest.base.json`에 페이지 스크립트 목록을 채우고 각 ERP의 지문을 표시 자료와 묶습니다. 물리의 블록 이름과 입력은 [interface.json](plugins/physics/interface.json), 계산 코드는 [kernel.mjs](plugins/physics/kernel.mjs) 및 연결된 모듈에서 편집합니다. [확장 구조](docs/architecture.md)에서 저장 경로와 의존성을 확인할 수 있습니다.

## 검증

코드 ERP나 설치 흐름을 바꿨다면 Chromium에서 파일 선택, 격리 실행, 요약 데이터, 직접 접근 승인과 취소, Chrome 권한과 버전 전환을 확인합니다.

```sh
npx playwright install chromium
npm run test:browser
```

이 검사는 임시 프로필과 편집기 모형을 사용합니다. 웹 요청은 로컬에서 처리합니다. 검사 결과와 화면 기록은 `.cache/import/`에 남습니다. 데이터 ERP 설치 기록만으로 실제 블록 탭이 표시됐다고 판단할 수는 없습니다.

### 실제 편집기에서 블록 확인하기

1. [설치 방법](README.md)에 따라 확장을 로드합니다. 새 작품에서 시작하고 기존 작품은 복사본을 사용합니다.
2. 기본 이동 블록을 실행하고 시작 좌표와 결과를 기록합니다.
3. [double.erp](examples/double.erp)를 설치합니다. **곱셈** 탭의 **3의 두 배** 블록을 이동 거리 입력에 넣습니다.
4. 방향 90도, 시작 x 좌표 0에서 열 번 이동시키면 기대하는 x 좌표는 60입니다. 반복 블록 안에 값 블록이 연결됐는지 확인합니다.
5. 설치 목록에서 예제를 제거합니다. 기존 호출과 결과를 확인합니다. 파일로 내보내고 확장을 끈 새 프로필에서 열어 같은 결과를 확인합니다.

저장에 영향을 주는 변경은 플러그인 미사용 작품과 여러 플러그인을 함께 쓴 작품에서도 확인합니다. 설치 전후와 첫 배치 후의 함수·변수·리스트·신호가 의도한 범위만 바뀌는지 비교합니다.

## 변경 요청에 포함할 정보

- 어떤 동작이 달라지는지와 재현 단계
- 영향을 받는 파일 형식, 기존 작품과의 호환성
- 실행한 검사와 확인하지 못한 환경
- UI 변경이라면 개인 작품 정보가 보이지 않는 화면 예시

타인의 코드나 그림을 포함한다면 출처와 이용 조건을 함께 명시합니다. 보안 문제는 [보안 안내](SECURITY.md)를 먼저 확인하세요.
