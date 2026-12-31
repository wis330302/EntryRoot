# 플러그인 만들기

`.erp`는 UTF-8 JSON 파일입니다. 편집기는 파일 안의 `format`과 `formatVersion`으로 처리 방법을 선택합니다. 코드 파일의 확장자만 바꾸면 형식 검사에서 거부됩니다.

## 데이터 ERP

[일반 ERP 제작 가이드](ERP_SDK_GUIDE.md)에 설정, 상태, 순정 블록 선택지와 오브젝트 편집 예제가 있습니다. 이 저장소에서는 `npm run example:sdk`로 [예제](../examples/sdk/)를 다시 만들고 `npm run plugin:check -- examples/sdk/grid.erp`로 파일을 검사하세요.

[examples/double.mjs](../examples/double.mjs)는 `src/sdk/builder.mjs`로 데이터 ERP를 만듭니다. 표시 이름, 카테고리와 함수 정의를 한 파일에서 편집할 수 있습니다.

```js
result: block('calc_basic', {
    LEFTHAND: input('number'),
    OPERATOR: choice('MULTI'),
    RIGHTHAND: literal('2'),
})
```

이 식에서 `input`은 블록의 입력값을 읽고, `choice`는 곱셈 연산을 선택합니다. `literal`에 넘기는 숫자는 문자열로 씁니다. 예제의 `'2'`를 `'3'`으로 바꾸면 입력값에 3을 곱합니다. 이때 블록 문구, 이름, 패키지 ID와 버전도 용도에 맞게 바꾸세요.

```sh
npm run example:data
```

생성된 [examples/double.erp](../examples/double.erp)를 편집기에서 불러옵니다. 처음 만든 패키지는 새 작품에서 먼저 사용해 보세요.

### 자주 쓰는 필드

| 필드 | 의미 |
| --- | --- |
| `package.id` | 제작자와 기능을 식별하는 이름. 예를 들어 `org.example.double` |
| `package.version` | 같은 ID의 배포판을 구분하는 버전. 예를 들어 `1.0.0` |
| `package.categories` | 카테고리 이름·색상·아이콘. 한국어 이름은 공백 없이 다섯 글자까지 지원 |
| `functions[].kind` | 명령 블록은 `normal`, 값 블록은 `value` |
| `functions[].visibility` | 팔레트에 표시하는 `public`과 내부에서 호출하는 `private` |
| `functions[].binding` | 패키지 전체 또는 오브젝트별로 함수를 묶는 `package`, `object` |
| `provides`, `uses` | 다른 패키지에 제공하거나 다른 패키지에서 가져오는 상태 |

새 데이터 패키지는 [definePackage](../src/sdk/builder.mjs)로 만듭니다. SDK가 형식 버전과 필요한 자원 프로필을 채웁니다. 허용하는 입력과 이름 규칙은 [파일 검사기](../src/foundation/admission.mjs)에 있습니다.

### 다른 플러그인의 상태 사용하기

제공자는 `provides`에 기능 이름과 상태 ID를 연결합니다. 소비자는 `uses`에 같은 기능 이름과 읽을 값의 종류를 선언합니다. 선택 의존성에는 제공자가 없을 때 읽는 값을 지정합니다. 이름이 겹치면 어떤 제공자를 선택할 수 있는지 확인해야 합니다. [등록·교체·제거 예제](../tests/platform.test.mjs)에서 실제 선언을 비교할 수 있습니다.

여러 자원을 한 파일로 제공하려면 [묶음 작성 도구](../src/sdk/editor-surface.mjs)를 사용합니다. [물리 플러그인](../plugins/physics/index.mjs)은 블록, 오브젝트별 편집 정보와 그림판을 함께 제공합니다.

## 코드 ERP

[편집기 탭 표시](../examples/editor-tab.erp)는 기존 ERP 불러오기 메뉴에서 설치할 수 있습니다.

### 격리 실행

새 코드 ERP의 기본 형식은 `"formatVersion": "2"`입니다. `capabilities`에 필요한 기능을 선언합니다. 빈 배열을 쓰면 두 기능 모두 제공되지 않습니다. 아래 예제는 탭 제목 앞에 `[편집]`을 붙입니다.

```json
{
  "format": "entryroot.code-plugin",
  "formatVersion": "2",
  "package": {
    "id": "org.example.editor-tab",
    "name": "편집기 탭 표시",
    "version": "2.0.0"
  },
  "capabilities": [
    "editor.tab"
  ],
  "code": "EntryRoot.setTabPrefix('[편집]');"
}
```

| 기능 | 사용할 수 있는 값과 동작 |
| --- | --- |
| `editor.tab` | `EntryRoot.setTabPrefix(text)`로 탭 제목의 접두어를 정합니다. 최대 48자이며 제어 문자와 방향 제어 문자는 허용하지 않습니다. |
| `project.summary` | `EntryRoot.summary`로 오브젝트, 장면, 함수, 변수, 리스트, 신호의 개수를 읽습니다. 속성은 `objects`, `scenes`, `functions`, `variables`, `lists`, `messages`입니다. |

작품의 오브젝트 수를 탭에 표시하려면 두 기능을 모두 선언하고 아래 코드를 사용하세요.

```js
EntryRoot.setTabPrefix('[오브젝트 ' + EntryRoot.summary.objects + '개]');
```

편집기 문서를 열 때마다 별도의 워커에서 한 번 실행합니다. `document`, `Entry`, Chrome 확장 API를 제공하지 않습니다. 네트워크 연결이 차단되며 실행 제한은 2초입니다. 비동기 처리는 완료를 나타내는 Promise를 반환하세요. 작품 요약은 읽은 시점의 개수입니다. 이후의 작품 변경을 구독하지 않습니다.

JS 파일을 ERP로 포장할 때 도구는 입력 코드를 실행하지 않습니다. 이미 있는 출력 파일은 덮어쓰지 않습니다.

```sh
npm run plugin:pack -- --input tool.js --output tool.erp --id org.example.tool --name "편집 도구" --version 1.0.0 --capabilities editor.tab,project.summary
```

### 페이지 직접 접근

편집기 페이지의 `document`나 `Entry`를 사용하는 기존 도구는 `"formatVersion": "1"`을 사용합니다. 이 형식에서는 `capabilities`를 지정할 수 없습니다. 포장 명령의 `--capabilities`와 그 값을 빼고 `--page`를 넣으면 이 형식이 생성됩니다.

**직접 접근 코드는 작품을 읽거나 바꾸고 외부로 보낼 수 있습니다.** 해당 브라우저 프로필에서 여는 모든 `https://playentry.org/ws/*` 최상위 문서에 적용됩니다. 제작자와 소스를 확인하고 **직접 접근 검토 → 직접 접근 허용**을 누르세요. Chrome에서 **사용자 스크립트 허용**도 켜야 실행됩니다. 설치한 시점에 이미 열려 있던 편집기는 작업을 저장한 뒤 새로 고치세요.

### 버전 전환과 중지

- 파일 내용이 달라지면 새 버전 번호를 사용하세요. 같은 ID와 버전에 다른 원본이 들어오면 설치를 거부합니다.
- 같은 ID에서 한 버전만 켤 수 있습니다. 다른 버전의 **켜기**를 누르면 현재 버전은 꺼집니다.
- 예전 설치본에 현재 파일과 권한에 대한 승인이 없으면 **검토 필요**로 표시합니다. 꺼 두었던 설치본은 다시 승인해도 꺼진 상태를 유지합니다.
- **끄기**와 **제거**는 다음 실행을 막습니다. 격리 코드가 붙인 접두어는 열려 있는 탭에서도 지웁니다. 페이지 직접 접근 코드는 편집기를 새로 고칠 때까지 동작할 수 있고, 이미 저장한 작품 내용은 자동으로 복원되지 않습니다.

### 직접 접근 코드에서 쓰는 페이지 API

[EntryRoot](../src/foundation/page-api.js)는 편집기 문서에 등록된 모듈을 찾는 API입니다.

```js
const modules = EntryRoot.list();
const compiler = EntryRoot.get('artifact-compiler/1');
EntryRoot.whenReady('palette-keep/1', 5000)
    .then(palette => console.log(Object.keys(palette)))
    .catch(error => console.warn(error.message));
```

`list()`는 현재 등록된 이름을 반환합니다. `get()`은 등록되지 않은 이름에 대해 `undefined`를 반환합니다. `whenReady()`는 지정한 모듈이 등록될 때까지 기다리며, 제한 시간 안에 등록되지 않으면 거절됩니다. 기본 제한 시간은 10초입니다. 모듈 내부 메서드는 버전에 따라 바뀔 수 있습니다.

코드 ERP는 편집기에서 실행됩니다. 확장이 없는 환경에서 작품을 재생하려면 필요한 동작을 엔트리 프로젝트 안에 남기는 방법을 별도로 설계하고 확인하세요.
