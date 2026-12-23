# 확장 구조

EntryRoot는 엔트리 편집기에서 동작하는 Manifest V3 확장입니다. 소스에서 빌드할 때 공식 ERP와 주입 스크립트 목록을 만들고, 편집기에서 플러그인을 추가할 때 파일을 읽고 검토한 뒤 설치합니다. 작품에 어떤 동작이 남는지는 플러그인 종류에 따라 다릅니다.

```mermaid
flowchart TD
  User["선택한 .erp 파일"] --> Panel["목록과 검토 화면"]
  Panel --> Worker["서비스 워커"]
  Worker --> Registry["제공자 등록부"]
  Registry --> Data["데이터 ERP"]
  Registry --> Bundle["자원 묶음"]
  Registry --> Code["코드 ERP"]
  Data --> Store["승인한 설치본 · IndexedDB"]
  Bundle --> Store
  Code --> Store
  Builtin["동봉 ERP와 표시 자료"] --> Presentation["블록과 편집 영역 표시"]
  Store -->|데이터와 자원| Presentation
  Store -->|격리 실행 승인| Sandbox["문서별 격리 워커"]
  Sandbox -->|허용된 결과만 반영| Tab["탭 제목"]
  Store -->|직접 접근 승인과 Chrome 허용| Main["편집기 페이지에서 코드 실행"]
  Presentation -->|블록 사용| Project["작품 안의 함수와 상태"]
```

## 편집기와 확장 사이

| 위치 | 역할 | 코드 |
| --- | --- | --- |
| 편집기 페이지 | 엔트리 객체와 화면, 작품 변환 | [스크립트 순서](../src/official/page-scripts.mjs), [변환기](../src/foundation/artifact-compiler.js) |
| 격리된 콘텐츠 스크립트 | 관리 버튼, 편집기와 워커 사이의 통신 | [host.js](../src/entry/host.js) |
| 확장 문서 | 파일 선택, 설치 전 검토, 켜기·끄기와 제거 | [목록](../src/entry/index.js), [검토](../src/entry/review.js) |
| 서비스 워커 | 발신 문서 확인, 파일 검증, 설치 상태, 페이지 호출 | [bootstrap.js](../src/foundation/bootstrap.js) |

편집기를 열면 `document_start`에서 공통 변환기와 [시작 스크립트](../src/entry/start.js)가 먼저 실행됩니다. 워커는 [모드 설정](../src/foundation/editor-mode.mjs)을 읽고 [스크립트 목록](../src/official/page-scripts.mjs)의 순서대로 해당 문서에 필요한 파일을 연결합니다. 예를 들어 일반 모드의 [시간과 이동 연동](../src/official/time/physics-clock.js)은 공통 변환기에 처리 단계를 등록합니다. `document_idle`에 연결되는 호스트는 워커에 다시 연결할 때도 처음 선택한 모드를 유지합니다.

기본값은 일반 모드입니다. 라이트 모드는 블록 데이터와 블록 데이터로만 구성된 묶음을 사용합니다. 동봉 ERP와 이전 버전의 표시 자료를 읽거나 코드 플러그인을 실행하지 않습니다. 두 모드는 같은 설치 목록을 사용하며 모드를 바꿔도 이미 열린 문서와 설치 정보는 유지됩니다.

## ERP의 세 가지 경로

[등록부](../src/foundation/provider-registry.mjs)는 입력에 맞는 제공자가 정확히 한 개인지 확인합니다. 서로 다른 제공자가 같은 문서를 처리하겠다고 응답하면 거부합니다.

| 파일 형식 | 제공자 | 편집기에서 하는 일 |
| --- | --- | --- |
| `entryroot.erp-data` | [블록](../src/foundation/block-provider.mjs) | 함수와 상태 선언을 읽어 블록을 구성 |
| `entryroot.plugin-bundle` | [묶음](../src/foundation/bundle-provider.mjs) | 선언한 기반의 버전을 확인하고 자원별로 검사 |
| `entryroot.code-plugin` | [코드](../src/foundation/code-plugins.mjs) | 2형식은 워커에서 실행하고 1형식은 직접 접근 승인과 브라우저 설정을 재확인 |

[동봉 기반 목록](../src/official/foundations.mjs)은 자산 문서, 작성 데이터, 블록 편집, 블록 데이터, 블록 실행, 편집 영역을 등록합니다. 설명서의 SHA-256, API 버전, 의존성 순환을 확인하고 초기화가 끝난 뒤 등록 결과를 공개합니다. 한 기반의 초기화 실패로 전체 기반 등록이 보류될 수 있습니다.

## 설치와 첫 사용

[워커](../src/foundation/bootstrap.js)에서 함수 이름을 검색하면 각 단계를 찾을 수 있습니다.

1. `establishPort`가 발신 탭과 프레임, 문서를 확인합니다. `importPackage`가 파일을 검사하고 `scanLibrary`가 검토 후보를 만듭니다.
2. `openReview`가 검토할 파일과 작품을 기록합니다. `assertReviewSource`와 `confirmReview`가 검토 대상이 같은지 확인하고 [설치 기록](../src/foundation/package-store.mjs)을 갱신합니다.
3. `presentApprovedCategories`가 편집기에 블록을 표시합니다. 설치와 탭 표시의 성공 여부는 따로 확인합니다.
4. `entryRootMainBridge`가 미리 등록된 [편집기 모듈](../src/foundations/block-data/editor/assembly.js)로 요청을 보냅니다. [요청 처리기](../src/foundations/block-data/editor/transport.js)는 같은 문서의 표시 작업을 차례대로 처리하고 최근 표시 자료 두 개를 지문으로 찾습니다. 워커에서 받은 함수가 호출될 때마다 편집기 코드를 다시 보내지 않습니다.
5. [표시 처리](../src/foundations/block-data/editor/presentation.js)가 블록 탭을 만들고, [첫 사용 처리](../src/foundations/block-data/editor/first-use.js)가 블록을 배치할 때 필요한 함수와 상태를 준비합니다. 설치한 패키지나 복원할 호출이 없는 빈 작품에는 팔레트와 복제 처리를 연결하지 않습니다.
6. [복제](../src/foundations/block-data/editor/cloning.js)는 새 오브젝트에 속하는 자료를 분리합니다. [실행 준비](../src/foundations/block-data/editor/adapter-lifecycle.js)와 [작품 변환](../src/foundation/artifact-compiler.js)은 같은 패키지 선언을 사용합니다.

## 작품에 남는 것

데이터 ERP의 블록을 사용하면 프로젝트 안에 엔트리 함수와 상태가 생길 수 있습니다. [저장 변환기](../src/foundation/artifact-compiler.js)와 [저장 식별자 처리](../src/foundations/block-data/saved-identity.js)가 편집용 표현과 엔트리에서 읽을 표현을 연결합니다. 플러그인 목록에서 제거해도 이미 넣은 함수는 작품에 남습니다.

[화면 갱신 처리](../src/foundations/block-data/visible-frame.js)는 저장할 스크립트와 함수의 호출 관계를 살핍니다. 계산식만 읽는 값 함수는 순정 이동 블록의 갱신을 그대로 사용합니다. 실행 중인 서비스나 위치를 바꾸는 생성 함수가 있는 장면에는 갱신용 글상자를 두고 함수 한 개를 공유합니다. 판별할 수 없는 생성 블록은 갱신 대상으로 남깁니다. 저장 크기는 `objects[].script`와 `functions[].content`를 함께 세어 비교하세요.

## 코드 실행과 권한

[코드 제공자](../src/foundation/code-plugins.mjs)는 파일 원본과 실행 범위를 묶어 승인 여부를 확인합니다. 스크립트를 끄거나 제거하면 실행을 기다리던 요청을 취소합니다.

- 격리 코드는 [콘텐츠 스크립트](../src/foundations/code/host.js)가 전용 통신 포트를 통해 [샌드박스](../src/foundations/code/sandbox.js)로 보냅니다. 각 워커는 승인된 기능만 전달받습니다. 작품 요약이 필요하면 여섯 가지 개수만 보냅니다. 탭 제목을 바꾸기 전에 설치본의 승인과 켜짐 상태를 다시 확인합니다.
- 직접 접근 코드는 Chrome의 `userScripts` 설정과 파일별 승인이 모두 필요합니다. 이미 페이지에서 시작한 코드는 승인을 철회해도 새로고침할 때까지 동작할 수 있습니다. 코드가 바꾼 작품 내용도 자동으로 복구되지 않습니다. 상세한 동작과 중지 방법은 [권한 안내](../SECURITY.md)를 참고하세요.

## 기능을 어디에 추가할까

- 기존 형식의 블록이나 편집 도구는 [ERP 예제](../examples/)처럼 파일로 추가합니다. 확장 코드를 바꾸거나 다시 빌드할 필요가 없습니다.
- [기능 연결](../src/foundation/catalog.mjs)은 `provides`와 `uses`를 비교합니다. 물리 플러그인은 카메라가 없으면 화면 위치 보정값 0과 배율 1을 사용하며, 오브젝트 시간 기능이 없으면 배율 1을 사용합니다.
- 새로운 파일 형식이나 기반이 필요하면 해당 제공자와 등록 코드도 필요합니다. 형식 검증, 권한 안내, 저장·제거 동작과 실패 시 영향을 함께 정의합니다.
- 동봉할 플러그인은 [빌드 스크립트](../scripts/build.mjs)에 연결합니다. 편집기 시작 시 필요한 스크립트만 주입 목록에 추가합니다.
