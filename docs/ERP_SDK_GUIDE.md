# EntryRoot 일반 ERP 제작 키트

일반 `.erp`는 순정 엔트리 블록과 편집 도구를 선언한 JSON 파일이다. **내 블록 만들기**에서 바로 만들 수 있고, 독립 SDK로 여러 기능을 한 파일에 조합할 수도 있다. 저작 스크립트는 제작자의 Node.js에서 실행된다. 설치하는 사람에게는 결과 파일만 전달한다.

이 문서의 `entryroot.erp-data` v7 확장 필드인 `presentation`과 `editor`는 EntryRoot 1.0.0부터 지원한다. 0.0.11 이하에서 새 필드가 들어간 파일을 설치하면 거부될 수 있다. 기존 v5·v6·v7 파일은 그대로 사용할 수 있다.

## 1. 첫 사용

1. 엔트리 편집기에서 **플러그인 파일 관리 (.erp)** 를 연다. 편집 도구와 기본 플러그인을 함께 쓰려면 일반 모드를 선택한다.
2. **.erp 파일 불러오기**에서 `examples/grid.erp`를 고른다. 검토 화면에서 블록·데이터·설정 목록을 확인하고 **설치**를 누른다.
3. **설치한 도구와 설정 → 모눈 이동과 기록 → 두 칸씩**을 누른다. 새 이동 블록의 거리 기본값이 32로 보이면 **설정 저장**을 누른다.
4. 모눈이동 탭에서 새 각도 이동 블록을 꺼낸다. 이미 놓은 블록의 거리와 작품에 저장한 함수 본문은 유지한다.
5. `alignment.erp`를 설치해 작품을 정지하고 편집 가능한 오브젝트 하나를 선택한다. **가로 맞추기 · 미리보기**에서 x좌표의 전후 값을 본다. 적용한 뒤에는 엔트리의 실행 취소를 사용할 수 있다.

저장소에서 읽는 경우 예제 경로의 시작은 `examples/sdk/`다. SDK 압축본에서는 `examples/`다.

| 예제 | 사용해 볼 기능 |
| --- | --- |
| `grid.erp` | 방향 선택형 블록, 각도 입력, 이름 목록, 기록과 판단, 새 블록 기본값과 프리셋 |
| `dashboard.erp` | 작품 개수 통계, 선택한 오브젝트의 원점까지 거리, 탭 앞에 오브젝트 수 표시 |
| `alignment.erp` | 좌표와 각도를 눈금에 맞추거나 크기를 바꾸기. 매번 한 속성만 확인 후 적용 |
| `dialogue.erp` | 대사와 초당 글자 수를 바꿔 새 말풍선 블록의 글·시간 기본값 계산 |
| `snap.erp` | 순정 회전 블록의 기본 옵션 옆에 15도 단위 선택지 추가 |
| `counter.erp` | 시작·일시정지 블록으로 작품 서비스의 반복 횟수 세기 |
| `ruler.erp` | 공통·개별 보정값, x좌표 입력 변환, 좌표 읽기 선택지, 다른 패키지에 공통값 제공 |
| `reading.erp` | 눈금자가 공개한 보정값을 더하고, 눈금자가 없으면 0을 더하기 |
| `shortcuts.erp` | 블록 없이 순정·플러그인 드롭다운에 다음 모양, 체크포인트, 설정 바로가기 추가 |
| `waypoints.erp` | 화면 가운데로 이동, 대각 경로, 이전 모양, 새 표지판 글자 추가 |
| `picture.erp` | 그림의 이동량과 색, 불투명도를 적은 뒤 확장 없이 재생할 사본 만들기 |

카메라와 눈금자처럼 같은 드롭다운에 선택지를 추가하는 플러그인은 함께 쓸 수 있다. 각 블록에서 원하는 항목을 바로 고른다. 블록 전체를 대체하는 기능이나 공유 값의 제공자가 겹칠 때는 관리창의 **블록과 편집 영역 선택**을 사용한다. 드롭다운을 확장하는 방법은 8절에서 다룬다.

둘 이상의 패키지가 같은 값을 제공하고 다른 패키지가 그 값을 읽으면 **공유 값** 항목이 나타난다. 예를 들어 물리에서 사용할 카메라 좌표와 시간 배율을 어느 플러그인에서 받을지 고를 수 있다. 선택하기 전에는 두 제공자 중 하나를 임의로 연결하지 않는다. 플러그인 파일이 바뀌면 해당 선택을 다시 확인한다.

같은 제공자로 채울 빈 항목이 두 개 이상이면 **아직 고르지 않은 항목 한 번에 선택**을 펼친다. 플러그인 ID와 버전, 바뀔 항목 목록을 확인한 후 **적용**을 누른다. 이미 고른 항목과 그림 편집 영역은 유지한다. 다른 탭에서 해당 항목을 먼저 골랐다면 목록을 다시 열어 확인한다.

### 그림 효과를 넣은 사본

1. `picture.erp`를 설치하고 **그림사본** 탭의 블록을 모양이 있는 오브젝트에 놓는다. 여섯 칸을 정수로 채운다. 이 블록은 사본을 만들 때 읽을 설정을 보관한다.
2. 엔트리에서 원본을 PC에 저장한다. 플러그인 관리자의 **그림 효과 사본 만들기**에서 그 `.ent`를 고른다. 목록에는 정수 여섯 개를 받는 함수도 표시될 수 있으므로 오브젝트와 모양, 블록 이름을 확인한다.
3. 작품에 PNG가 들어 있으면 그대로 읽는다. 기본 SVG 모양처럼 PNG가 없는 경우에는 대응하는 원본 PNG를 직접 선택한다. 작품에 포함된 주소로 파일을 요청하지 않는다.
4. **미리보기**를 확인하고 **사본 내려받기**를 누른다. 저장한 사본을 순정 엔트리에서 열면 선택한 모양에 효과가 이미 적용되어 있다. 다른 값을 시험할 때는 원본에서 다시 시작한다. 원본과 사본 모두 기존 블록이 남는다.

| 칸 | 범위 | 효과 |
|---|---|---|
| 가로, 세로 | 각각 −4096~4096 | PNG 안에서 오른쪽, 아래로 이동한다. 음수면 반대 방향이다. 그림 밖은 잘린다. |
| 빨강, 초록, 파랑 | 각각 −255~255 | 색상 채널별로 더한다. 결과는 0~255로 제한한다. |
| 불투명도 | 0~100 | 원본 알파에 백분율을 곱한다. |

사본에서는 모양 한 장이 고정된다. 실행 중 값을 바꾸거나 화면 전체에 적용하는 기능은 없다. 별도 JS 플러그인의 실행 중 미리보기 효과는 확장을 끄면 실행되지 않는다. 사본에 같은 효과를 중복 적용하지 않도록 주의한다.

변환은 브라우저에서 진행한다. 기존 작품의 다른 파일과 원본 이미지 데이터가 사본에 남을 수 있다. 공유 전에 확인한다. 압축 파일 32MiB, 압축을 푼 작품 64MiB, 그림 16MiB, 한 변 4096픽셀, 총 4194304픽셀까지 지원한다.

### 이전 작품 열기와 업데이트

작품에 저장된 블록을 새 버전으로 교체할 수 있으면 **이 작품의 이전 블록**이 표시된다. 그대로 열면 저장된 구현을 유지한다. 새 블록을 섞어 쓸 수 없다는 안내가 나오면 원본을 PC에 먼저 저장한다. 새 동작을 원하는 경우에만 **블록 업데이트**를 선택하고 확인한다. 교체하면 물리 움직임이나 실행 시점이 달라질 수 있다. 사본에서 동작을 확인하고 원본을 보관한다.

블록이 많은 작품은 순정 엔트리에서 다시 저장할 때 데이터가 커질 수 있다. PC 파일을 다시 열 때 용량 오류가 난다면 플러그인 관리에서 **작품 용량 줄이기**를 펼치고 해당 파일을 고른다. **줄인 사본 내려받기**를 눌러 다른 이름으로 보관한 뒤 엔트리에서 사본을 연다. 파일을 줄이는 과정은 브라우저 안에서만 진행한다.

이 기능은 엔트리가 채우는 기본값을 생략한 뒤 다시 채워 모든 필드가 일치하는 스크립트만 줄인다. 블록 식별자, 직접 설정한 값, 이미지와 소리는 유지한다. 압축 파일 32MiB, 압축 해제 후 64MiB, 작품 JSON 48MiB까지 처리한다. 그림이나 소리가 대부분이거나 이미 기본값이 빠진 파일은 충분히 작아지지 않을 수 있다. 순정에서 다시 저장하면 용량이 다시 커질 수 있다.

## 2. 코드 없이 만들기

**내 블록 만들기**에서 이름을 공백 없이 1~5자로 정한다. 블록을 추가하고 동작과 식을 입력한다. **.erp로 저장**은 파일을 내려받고 **검토 목록에 추가**는 설치 검토를 시작한다. 모음 이름이 같더라도 블록이나 동작이 바뀌면 별도 설치 ID가 생성될 수 있다.

| 만들 블록 | 선택할 동작 | 계산식 또는 입력 |
| --- | --- | --- |
| 거리 | 값 돌려주기 | `sqrt(x*x + y*y)` |
| 범위 안인가 | 값 돌려주기 | `x >= a && x <= b` |
| 두 점의 중간으로 이동 | 위치 정하기 | `(x + a) / 2, (y + b) / 2` |
| 자기 위치 기록 | 기록 목록에 추가하기 | `join(selfx(), join(", ", selfy()))` |
| 마지막 기록 | 값 돌려주기 | `item(items)` |
| 처음 본 기록만 추가 | 기록 목록에 추가하기 | 식은 `x`, 조건은 `!has(x)` |
| 양수만 누적 | 기억값에 더하기 | 식은 `x`, 조건은 `x > 0`. 다른 경우에 기억값 정하기 `0` 추가 |

- `x y z a b c`는 사용한 문자만 이 순서로 입력 칸이 된다. 숫자, 큰따옴표로 감싼 글자, `pi`, 괄호, 사칙연산, 나머지 `%`, 비교, `&&`, `||`, `!`를 쓴다. 논리식은 판단 블록으로 표시된다.
- 한 식은 1,024자와 토큰 128개 이내다. 여러 입력은 쉼표로 나눈다. 임의 JavaScript, 속성 접근과 동적 실행은 지원하지 않는다.
- 한 블록당 동작은 다른 경우까지 합쳐 최대 32개다. 조건이 참이면 첫 동작과 추가 동작을 순서대로 반복한다. 조건이 거짓이면 **다른 경우**의 동작을 한 번씩 실행한다. 조건 대기는 판단식을 받는다.
- `memory`와 `items`는 같은 모음의 기억값과 기록 수다. `item(순번)`은 1부터 읽고 `has(값)`은 포함 여부를 판단한다. 잘못된 순번으로 읽으면 0을 돌려주고, 끼워 넣기·바꾸기·지우기는 건너뛴다. 끼워 넣기는 마지막 다음 순번도 허용한다. 기록용 내부 함수를 포함해 모음당 256개 함수까지 만든다.
- 타이머·소리·모양·글상자 기능은 실제 작품의 대상과 준비된 자원에 따라 결과가 달라진다. 대기는 작품 실행을 멈출 수 있고 과한 반복은 작품을 느리게 한다.

## 3. 독립 SDK로 만들기

설치된 Node.js에서 `crypto.subtle`과 ES 모듈을 사용할 수 있어야 한다. 외부 npm 의존성이 없다. 저장소에서는 아래 명령으로 새 폴더를 만든다. 압축본을 받았다면 폴더를 풀고 그 안에서 세 번째 줄부터 실행한다.

```powershell
node tools/create_erp_project.mjs ../my-erp dev.example.mypack "나의 도구"
Set-Location ../my-erp
npm run check
npm run build
npm run examples
npm run validate -- examples/grid.erp examples/dashboard.erp
```

- `author.mjs`가 내 패키지의 원본이다. 배포 전에 직접 소유한 고유 ID와 버전을 넣는다. 이미 배포한 ID·버전의 내용이 바뀌면 버전을 올린다.
- `npm run check`는 고정한 SDK와 검사 모듈의 파일 해시, 모듈 로딩, 두 번 빌드한 결과의 바이트 일치, 일반 ERP 문서 검사를 확인한다. 출처를 신뢰하는 저작 스크립트에서만 실행한다.
- `npm run build` 결과는 `dist/`에 생긴다. `npm run examples`는 `examples/plugins.mjs`로 예제 11개를 다시 만든다.
- 받은 **일반 데이터 파일**은 `node check.mjs 파일.erp`로 검사한다. 이 명령은 파일을 데이터로 읽고 검토 상태, 공개 블록 수, 사용한 순정 블록 종류, 편집 기능을 보여 준다. 저장소에서는 `node tools/check_erp_data.mjs 파일.erp`를 쓴다.
- `ADMITTED_FOR_REVIEW`는 형식 검사를 통과해 검토할 수 있다는 뜻이다. 대상 편집기의 블록 모양, 저장과 재실행, 작품의 성능은 별도 확인한다. 여러 리소스를 담는 bundle·코드형 파일은 해당 전용 검사 경로를 사용한다.

### 이동 명령과 판단 블록

독립 폴더의 `author.mjs` 예시다. 기본 생성기의 출력 인자를 그대로 쓴다.

```js
import fs from 'node:fs/promises';
import path from 'node:path';
import { definePackage, input, serializePackage } from './sdk/builder.mjs';
import { action } from './sdk/actions.mjs';
import { formula } from './sdk/formula.mjs';
import { category, command, parameter, reporter } from './sdk/kit.mjs';
import { checkData } from './check.mjs';

const doc = definePackage({
    package: { id: 'dev.example.walk', name: '산책', version: '1.0.0',
        categories: [category('custom', '산책')] },
    functions: [
        command('go', '가로로 {step} 이동', [parameter('step', 12)],
            [action('move_x', input('step'))]),
        reporter('right', '오른쪽에 있는가?', [], formula('selfx() > 0'), { boolean: true }),
    ],
});
const output = path.resolve(process.argv[2]);
const bytes = Buffer.from(serializePackage(doc));
await checkData(bytes);
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, bytes);
```

`command`와 `reporter`의 제목에는 모든 입력을 `{id}` 형태로 한 번씩 넣는다. 기본 카테고리 ID는 `custom`이다. `parameter('n', 10)`, `parameter('angle', 90, 'angle')`, `parameter('target', undefined, 'object')`, `parameter('mode', 'A', ['A', 'B'])`를 조합할 수 있다. 실행 중 자기 개체가 필요한 반환식은 `reporter`가 함수 본문에서 한 번 계산한다.

`formula('sqrt(a*a + b*b)', { a: input('dx'), b: input('dy') })`처럼 직접 입력을 묶는다. 세 번째 인자로 함수 이름과 같은 패키지의 값 함수 모델을 대응시키면 식에서 재사용할 수 있다. 함수 인자는 선언 순서대로 전달된다. 순정 블록을 직접 선언할 때는 `builder.mjs`의 `block(type, args, branches)`에 실제 엔트리 슬롯 이름을 넣는다.

### 편집 도구만 만드는 예시

```js
import { compute, defineEditorPackage, fact, setting } from './sdk/builder.mjs';
import { editSelected, numberField } from './sdk/kit.mjs';

const doc = defineEditorPackage(
    { id: 'dev.example.nudge', name: '한 칸 밀기', version: '1.0.0' },
    {
        fields: [numberField('step', '이동할 거리', 10, -240, 240)],
        outputs: [{ label: '현재 x좌표', value: fact('x') }],
        actions: [editSelected('move', '가로로 한 칸 밀기', 'x',
            compute('add', fact('x'), setting('step')))],
    }
);
```

`editor` 객체를 블록 패키지의 `definePackage`에도 넣을 수 있다. 도구만 있는 패키지는 빈 카테고리와 함수 배열을 쓰며 작품에 실행 블록을 심지 않는다. 블록 모음용 라이트 모드에서는 도구와 설정을 적용하지 않는다.

| 항목 | 범위와 동작 |
| --- | --- |
| `fields` | 최대 24개. `numberField`, `choiceField`, `toggleField`, `textField`. 글자는 1~64자, 선택지는 최대 32개 |
| `presets` | 최대 12개. 전체 설정의 값을 `{ label, values }`로 지정한다. 선택한 뒤 설정 저장을 눌러야 유지된다 |
| `outputs` | 최대 24개. `{ label, value }`로 선언하고 정지된 작품에서 값을 새로 읽는다 |
| `tabPrefix` | 설정과 개수 통계로 탭 제목 앞에 최대 48자 표시. 빈 글자는 해제 |
| `defaults` | 최대 64개. `defaultFor(함수ID, 입력ID, 식)`은 새 공개 블록의 일반 문자열 입력만 바꾼다. 묶은 선택형 함수·전용 위젯·숨은 입력 제외 |
| `actions` | 최대 12개. `editSelected`는 현재 선택한 원본 오브젝트의 숫자 속성 하나를 변경한다 |
| `setting(id)` | 해당 패키지의 설정값을 사용한다. 숫자 설정과 숫자 상수는 JSON 안에서 문자열이고 토글은 참·거짓이다 |
| `fact(name)` | `objects scenes functions variables lists messages`는 편집기에서 집계한 수다. 내부 항목이 포함될 수 있다. `x y rotation direction size`는 선택한 개체의 숫자이며 출력·명령에서만 쓴다 |

개수는 작품의 모든 장면을 합산하며, 엔트리루트가 편집기에서 숨긴 실행용 오브젝트, 함수, 변수, 리스트, 신호는 제외한다. 실행용 오브젝트는 선택해도 수치를 읽거나 고칠 수 없다.

`compute(연산명, ...인자)`는 등록된 연산만 해석한다. 문자열로 표현한 식이나 JavaScript를 실행하지 않는다. 전체 256개 노드, 깊이 10 이내로 작성한다. `join`은 인자 1~12개다. 잘못된 계산이나 빈 선택은 표시에서 비워 두며 필요한 값이 없는 명령은 적용할 수 없다.

- 수치 연산은 `add sub mul div mod min max pow hypot atan2`, `clamp(값, 하한, 상한)`, `round floor ceil sqrt abs sign trunc log ln sin cos tan asin acos atan`이다. 각도는 도 단위다.
- 조건은 `eq lt gt not and or if`다. `if`에는 판단값과 참일 때·거짓일 때의 결과가 필요하다. `eq`는 글자로 비교한다.
- 글자 처리는 `join length trim upper lower reverse contains startsWith endsWith slice replace`다. `slice`는 1부터 시작하고 끝 순번도 포함한다. `replace`는 일치하는 모든 글자를 바꾼다.

편집 명령은 **미리보기 → 실제 속성과 전후 값 확인 → 적용**으로 진행한다. 정지한 편집기, 잠금 해제된 개체, 지원되는 순정 명령과 실행 취소 기능이 필요하다. 미리보기는 1분 동안 한 번만 사용할 수 있다. 선택·관련 수치·실행 취소 기록·플러그인 설정이 달라진 경우 다시 미리 본다. x·y의 절댓값은 1,000,000 이하, 크기는 1~10,000이고 각도는 0 이상 360 미만으로 정리한다. 회전각은 자유 회전에서만 바꾸며 방향 변경으로 뒤집힐 수 있는 회전 방식은 제외한다. 명령은 현재 입력값으로 계산하고, **설정 저장**은 별도로 한다. 결과를 확인할 수 없다는 안내를 받으면 재실행 전에 작품의 값을 직접 확인한다.

## 4. 블록 표현과 플러그인 연결

| 제작 API | 역할 |
| --- | --- |
| `presentation.palette` | 공개할 함수 ID와 순서를 정한다. 빠진 함수는 팔레트에서 숨는다 |
| `dropdown`, `dropdownOption` | 이미 있는 순정·플러그인 드롭다운에 여러 패키지가 항목을 보탠다. 8절 참조 |
| `functionChoice` | 입력·기본값·종류·대상이 같은 공개 함수들을 한 블록의 드롭다운에 묶는다. 대표 함수만 팔레트에 넣는다 |
| `nameCollection`, `nameInput` | 속성 탭의 이름 목록과 블록 입력을 연결한다. 모음 16개, 모음별 최대 256개, 초기 이름 최대 16개 |
| `adapterChoice` | 명시한 순정 명령에 기본과 사용자 동작을 제공한다. 대상은 비공개·오브젝트 결합 명령이고 슬롯 이름과 입력 순서가 맞아야 한다 |
| `scaleChoice` | `wait_second repeat_basic repeat_inf repeat_while_true`에 공유 배율 선택지를 붙인다 |
| `transformChoice` | 순정 명령의 입력에 (입력 − 기준값) × 배율을 적용하는 선택지를 붙인다. 일반 명령의 숫자 입력이 대상이다 |
| `coordinateChoice`, `coordinateChoices` | 순정 오브젝트의 x·y 읽기 선택지를 만든다. 개별값과 공통값을 제공해야 하며, 필요하면 역배율도 함께 쓴다 |
| `provide`, `useVariable`, `imported` | 선언한 변수를 버전이 있는 이름으로 공유한다. 선택 소비자는 제공자가 없을 때 쓸 대체값을 지정한다 |
| `projectService` | `start step sample apply clone` 단계의 내부 함수를 만든다. 실행 횟수·시뮬레이션처럼 반복 처리가 필요한 경우에만 쓴다 |

`grid`, `snap`, `ruler`, `reading`, `counter`의 전체 소스는 `examples/plugins.mjs`에 있다. `adapterChoice`는 `nativeAdapters`와 `presentation.flowChoices`를 함께 돌려준다. 기존 표시 설정과 함께 쓸 때는 두 배열을 각각 합친다. 선택지의 표시 문구를 생략하면 대상 편집기에서 순정 블록 문구를 읽어 붙인다. 엔트리 버전에서 제공되지 않는 블록이나 맞지 않는 입력은 사용할 수 없다.

`variable`과 `list`는 작품 공용 `sharedState`나 오브젝트별 `objectState`를 선언한다. 상태 연산은 `get set change setLocal append at contains count insert replace remove`다. SDK의 목록 연산은 순정 블록을 바로 만든다. 계산으로 순번을 정한다면 범위를 먼저 확인한다. `when(조건, 참일 때 배열, 거짓일 때 배열)`, `repeat(횟수, 동작 배열)`, `waitUntil(조건)`을 써서 흐름을 구성한다. 기본적인 동작만 필요하면 `action`으로 작성한다.

## 5. 일반 데이터의 권한 범위

공식과 직접 설치한 일반 ERP는 같은 블록·표시·편집 명세를 사용한다. 일반 ERP로 설치한 코드가 임의로 페이지의 DOM·네트워크·쿠키·Chrome API 또는 작품 원문에 접근하는 기능은 제공하지 않는다. 설치 확인, 공식 ID, 확장에 포함된 파일 경로, 과거 작품 복원 자료, 제품의 전용 JavaScript는 확장이 관리한다. 별도의 코드 플러그인과 격리 편집 리소스에는 각각의 설치·권한 계약이 적용된다.

설정은 브라우저의 해당 패키지 설치 기록에 저장된다. 민감한 글자를 입력하지 않는다. 탭 앞 문구는 다른 사람에게 보일 수 있고, 새 블록에 넣은 기본값과 적용한 좌표 등은 작품을 저장할 때 함께 남을 수 있다. 제거하면 설치된 도구와 해당 설정을 정리한다. 이미 작품에 놓은 블록과 명령으로 반영한 편집은 작품에 남는다. 확장 권한의 설계 원칙은 [Chrome 확장 최소 권한 지침](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure#request-minimal-permissions)을 참고했다.

## 6. 계산 함수와 동작 목록

계산식은 `함수명(인자)`로 쓴다. 인자가 없을 때도 괄호를 붙인다. `clicked pressed isnumber touchscreen`은 판단식을 만든다. `item`과 `has`는 내 블록 만들기에서 제공하는 모음 전용 함수다.

| 인자 수 | SDK 계산 함수 |
| --- | --- |
| 0 | `mousex` · `mousey` · `selfx` · `selfy` · `selfrotation` · `selfdirection` · `selfsize` · `selfpicture_index` · `selfpicture_name` · `timer` · `volume` · `speed` · `year` · `month` · `day` · `day_of_week` · `hour` · `minute` · `second` · `clicked` · `pressed` · `touchscreen` |
| 1 | `abs` · `square` · `sqrt` · `floor` · `ceil` · `round` · `sin` · `cos` · `tan` · `asin` · `acos` · `atan` · `log` · `ln` · `fraction` · `length` · `reverse` · `upper` · `lower` · `red` · `green` · `blue` · `isnumber` |
| 2 | `random` · `quotient` · `mod` · `join` · `char` · `matches` · `find` |
| 3 | `slice` · `replace` · `rgb` |

`action('locate_xy', 10, 20)`처럼 동작 ID 다음에 필요한 값을 넣는다. 아래 72개는 제작 화면과 SDK에서 공통으로 쓴다. 제작 화면은 여기에 값 반환, 기억값 지정·더하기, 기록 추가·끼워 넣기·변경·삭제, 조건 대기를 더해 80개를 제공한다.

| 동작 ID | 인자 수 | 하는 일과 입력 순서 |
| --- | --- | --- |
| `move_direction` | 1 | 이동 방향으로 움직이기 |
| `move_x` | 1 | x 좌표에 더하기 |
| `move_y` | 1 | y 좌표에 더하기 |
| `rotate_relative` | 1 | 회전하기 |
| `locate_x` | 1 | x 좌표 정하기 |
| `locate_y` | 1 | y 좌표 정하기 |
| `locate_xy` | 2 | 위치 정하기 (x, y) |
| `move_to_angle` | 2 | 각도로 움직이기 (각도, 거리) |
| `move_xy_time` | 3 | 시간 동안 움직이기 (초, x, y) |
| `locate_xy_time` | 3 | 시간 동안 이동하기 (초, x, y) |
| `rotate_by_time` | 2 | 시간 동안 회전하기 (초, 각도) |
| `direction_relative_duration` | 2 | 이동 방향 돌리기 (초, 각도) |
| `rotate_absolute` | 1 | 방향 정하기 |
| `direction_relative` | 1 | 이동 방향 바꾸기 |
| `direction_absolute` | 1 | 이동 방향 정하기 |
| `bounce_wall` | 0 | 화면 끝에서 튕기기 |
| `wait_second` | 1 | 초 기다리기 |
| `show` | 0 | 모양 보이기 |
| `hide` | 0 | 모양 숨기기 |
| `change_to_some_shape` | 1 | 모양 바꾸기 |
| `next_shape` | 0 | 다음 모양 |
| `previous_shape` | 0 | 이전 모양 |
| `set_scale_size` | 1 | 크기 정하기 |
| `change_scale_size` | 1 | 크기 바꾸기 |
| `reset_scale_size` | 0 | 원래 크기로 되돌리기 |
| `stretch_x` | 1 | 가로 늘이기 |
| `stretch_y` | 1 | 세로 늘이기 |
| `flip_x` | 0 | 상하 뒤집기 |
| `flip_y` | 0 | 좌우 뒤집기 |
| `set_color_effect` | 1 | 색깔 효과 정하기 |
| `add_color_effect` | 1 | 색깔 효과 바꾸기 |
| `set_brightness_effect` | 1 | 밝기 효과 정하기 |
| `add_brightness_effect` | 1 | 밝기 효과 바꾸기 |
| `set_transparency_effect` | 1 | 투명도 효과 정하기 |
| `add_transparency_effect` | 1 | 투명도 효과 바꾸기 |
| `erase_all_effects` | 0 | 효과 모두 지우기 |
| `layer_front` | 0 | 맨 앞으로 보내기 |
| `layer_forward` | 0 | 한 칸 앞으로 보내기 |
| `layer_backward` | 0 | 한 칸 뒤로 보내기 |
| `layer_back` | 0 | 맨 뒤로 보내기 |
| `speak` | 1 | 말하기 |
| `speak_time` | 2 | 말하기 (내용, 초) |
| `think` | 1 | 생각하기 |
| `think_time` | 2 | 생각하기 (내용, 초) |
| `remove_dialog` | 0 | 말풍선 지우기 |
| `text_write` | 1 | 글상자에 쓰기 |
| `text_append` | 1 | 글상자 뒤에 추가하기 |
| `text_prepend` | 1 | 글상자 앞에 추가하기 |
| `text_flush` | 0 | 글상자 지우기 |
| `brush_stamp` | 0 | 도장 찍기 |
| `start_drawing` | 0 | 그리기 시작하기 |
| `stop_drawing` | 0 | 그리기 멈추기 |
| `start_fill` | 0 | 채우기 시작하기 |
| `stop_fill` | 0 | 채우기 멈추기 |
| `set_color` | 1 | 붓 색 정하기 |
| `set_fill_color` | 1 | 채우기 색 정하기 |
| `set_thickness` | 1 | 붓 굵기 정하기 |
| `change_thickness` | 1 | 붓 굵기 바꾸기 |
| `set_brush_tranparency` | 1 | 붓 투명도 정하기 |
| `change_brush_transparency` | 1 | 붓 투명도 바꾸기 |
| `brush_erase_all` | 0 | 모든 붓 지우기 |
| `sound_something_with_block` | 1 | 소리 재생하기 |
| `sound_something_wait_with_block` | 1 | 소리 끝까지 재생하기 |
| `sound_something_second_with_block` | 2 | 소리 재생하기 (소리, 초) |
| `sound_volume_set` | 1 | 소리 크기 정하기 |
| `sound_volume_change` | 1 | 소리 크기 바꾸기 |
| `sound_speed_set` | 1 | 소리 빠르기 정하기 |
| `sound_speed_change` | 1 | 소리 빠르기 바꾸기 |
| `stop_sound` | 0 | 자신의 소리 멈추기 |
| `timer_start` | 0 | 초시계 시작하기 |
| `timer_stop` | 0 | 초시계 멈추기 |
| `timer_reset` | 0 | 초시계 초기화하기 |

## 7. 저장한 작품에서 플러그인 코드 구분하기

엔트리루트는 확장이 없는 곳에서도 실행되도록 플러그인 구현을 일반 엔트리 블록으로 저장한다.
작품의 작성 분량이나 코드 구조를 분석할 때는 원본 전체와 자동 생성 부분을 구분한 결과를 함께 표시한다.
플러그인 창의 **작품 코드 구분표**에서 PC에 저장한 `.ent` 파일을 선택한다.
**구분표 내려받기**는 자동 생성으로 구분한 위치와 근거를, **검토용 JSON 내려받기**는 검토할 코드와 작품 데이터를 내보낸다.
두 파일은 같은 원본 지문으로 연결된다. 검토본에는 대사와 목록 값 등 작품 내용이 들어가므로 공유 전에 내용을 확인한다.
작품 파일, 편집 중인 코드와 플러그인 설치 상태는 그대로 유지된다.

다른 도구에서는 SDK의 `code-origin.mjs` 모듈을 직접 불러온다. 플러그인 코드 실행이나 엔트리 접속이 필요 없다.
`project`에는 해당 파일에서 읽은 프로젝트 JSON을, `file`에는 압축을 풀기 전 원본 File 또는 Blob을 전달한다.

```js
import { partitionEntryProject, bindOriginMap } from './sdk/code-origin.mjs';

export async function compareProject(project, file, analyze) {
    const { map, review } = partitionEntryProject(project);
    const report = await bindOriginMap(map, file);
    return {
        original: analyze(project),
        reviewed: analyze(review),
        report
    };
}
```

- `review`는 분석용 메모리 사본이다. 내부 함수 정의가 빠질 수 있어 실행하거나 다시 저장하면 안 된다.
  직접 배치한 호출과 입력은 남는다. 반복 보조 함수에 들어간 본문은 원래 호출을 한 곳으로 좁힐 수 있을 때만 그 위치에서 한 번 센다.
- `originReport(project, file)`은 구분표만 반환한다. `schema`는 `entryroot.code-origin/1`이고 `source`는 원본의 SHA-256과 바이트 수다.
  구분표를 전달할 때는 프로젝트 본문과 점수가 포함되지 않는다. 같은 파일을 확인할 수 있는 파일 지문과 패키지 식별 정보는 포함된다.
- `reviewEntryFile(project, file)`은 구분표 `report`와 내려받을 검토본 `review`를 함께 반환한다.
  `review.entryRootReview`에는 `schema: "entryroot.review/1"`, `executable: false`, 원본 지문과 블록 수, 미확인 위치가 들어 있다.
  그 옆에는 오브젝트·장면·함수·변수·신호·테이블·실행 속도만 복사한다. 계정과 공개 설정은 복사하지 않는다.
- `summary`의 전체 블록 수는 `reviewBlocks`와 `generatedBlocks`의 합이다. `objects`, `functions`, `variables`, `messages`, `tables`는 구분된 자료의 건수다.
- `components`의 `collection`과 `index`가 원본 배열 위치다. 각 `ranges` 항목은 `[시작 번호, 블록 수, 구분 근거]`다.
  번호는 0부터 시작한다. 각 오브젝트의 `script`와 함수의 `content`에서 매번 새로 세며 블록 자신, 입력, 내부 문장 순으로 순회한다.
  `mixed`에서는 구간에 표시된 블록만 구분한다. 본문을 옮긴 함수도 구간 밖의 코드를 유지한다.
- `links`의 `call`은 호출 위치와 함수 번호를 연결하고 `moved-body`는 원본 함수의 본문 위치와 호출 위치를 연결한다.
  `unresolved`에는 중복 식별자나 모호한 구조 등 주의할 위치가 담긴다. 형식을 해석할 수 없으면 원본 결과만 표시한다.
- 공식 플러그인과 외부 플러그인에 같은 규칙을 적용한다. 함수 선언과 본문의 생성 규칙, 호출, 소유자와 상태 참조, 반복문 경계를 확인한다.
  표시 이름, 가운뎃점, ID 길이, 플러그인이 직접 작성한 표시만으로 코드를 구분하지 않는다.

구분표는 저장 구조로 추정한 결과다. 예전 형식이나 직접 수정된 코드에는 오차가 있을 수 있다.
누가 작성했는지 또는 AI를 사용했는지 증명할 수 없다. 다른 곳에서 받은 구분표는 원본으로 다시 계산해 대조한다.

### 구버전 작품의 저장 형식 바꾸기

1. 플러그인 창에서 **구버전 작품 업그레이드**를 열고 PC 작품 파일을 선택한다.
2. **업그레이드 사본 내려받기**로 새 파일을 받는다. 편집 정보로 다시 복원한 `project.json`이 원본과 일치할 때만 사본을 만든다.
3. 구버전 확장에서 편집해야 할 때는 같은 메뉴에서 새 파일을 선택하고 **이전 형식 사본 내려받기**를 누른다.

원본을 보관한다. 이 작업은 플러그인 버전과 작품의 실행 코드를 유지한다. 설치한 플러그인 버전으로 블록을 바꿀 때는 편집기의 블록 업데이트를 따로 사용한다.
이 기기에서 파일을 읽고 사본을 만든다. 지원 한도는 압축 파일 32MB, 압축 해제 후 64MB, 작품 JSON 48MB다.
프로젝트 형식이나 복원 결과를 확인할 수 없으면 다운로드를 제공하지 않는다.

새 확장으로 작품을 저장할 때도 같은 형식을 사용한다. 자동 복구본과 편집 중인 블록은 편집기 식별자를 유지한다.
순정 실행에 필요한 서비스와 함수는 `.ent`에 남는다. 분석할 때는 실행 파일과 검토본의 블록 수를 구별한다.

- `upgradeEntryProject(project)`는 저장 직전의 순정 프로젝트를 받아 `{ status, project, summary }`를 반환한다.
  `upgraded`는 새 사본, `current`는 이미 변환된 입력, `unchanged`는 바꿀 대상을 확인하지 못한 입력을 뜻한다.
- `restoreEntryProject(project)`는 확장이 쓰는 식별자를 복원한다. 대응표가 없는 입력은 그대로 돌려주고 손상된 대응표는 오류로 알린다.
- 저장 형식 `entryroot.saved-source/1`은 편집 정보 목록에 역변환 자료를 남긴다. 순정 호출과 참조 칸만 함께 옮긴다.
  직접 작성한 이름, 글자 블록 속 ID, 본문 입력값은 유지한다. 저장한 순서나 이름만으로 생성 코드를 판별하지 않는다.
- `partitionEntryProject`는 구버전과 새 형식을 모두 읽는다. 새 형식이면 `map.storage`에 옮긴 ID와 이름의 수를 표시한다.
  내부 ID 일부가 길거나 미확인 항목이 남아도 작성 방식의 증거가 되지 않는다.
해당 형식을 지원하지 않는 분석 도구는 계속 원본 전체를 읽는다.

## 8. 다른 블록의 드롭다운에 함께 항목 넣기

드롭다운 항목을 추가하는 `dropdowns` 선언은 EntryRoot 1.1.0부터 지원한다. 같은 릴리스의 SDK로 제작한다. 먼저 `grid.erp`, `shortcuts.erp`, `waypoints.erp`를 설치한다. **모눈이동**의 가로 이동 블록을 꺼내 방향을 열면 기존 가로·세로와 두 플러그인의 항목이 함께 보인다. 이동량을 10으로 두고 ‘대각 경로’를 고르면 x와 y를 각각 10만큼 바꾼다. 작품에는 일반 엔트리 함수 호출이 들어가므로 확장을 끈 상태로도 실행할 수 있다.

### 블록을 만들지 않고 선택지 추가하기

독립 SDK 폴더에서 아래 내용을 `author.mjs`에 넣고 빌드한다. 자기 패키지 ID는 기존 파일과 겹치지 않게 정한다.

```js
import fs from 'node:fs/promises';
import path from 'node:path';
import { checkData } from './check.mjs';
import { defineDropdownPackage, serializePackage } from './sdk/builder.mjs';
import { blockDropdown, dropdown, dropdownOption, menuDropdown, pluginDropdown } from './sdk/kit.mjs';

const document = defineDropdownPackage({
    id: 'dev.example.mymenus', name: '모양과 이동 도우미', version: '1.0.0',
}, [
    dropdown(menuDropdown('pictures'),
        dropdownOption('next', '다음 모양', { shift: 1 }),
        dropdownOption('last', '마지막 모양', { index: -1 })),
    dropdown(blockDropdown('locate', 'VALUE'),
        dropdownOption('cursor', '커서 위치', 'mouse')),
    dropdown(pluginDropdown('dev.example.grid', 'horizontal', '@choice'),
        dropdownOption('up', '위아래 방향', 'vertical')),
]);
const output = process.argv[2];
const bytes = Buffer.from(serializePackage(document));
await checkData(bytes);
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, bytes);
```

블록이나 설정이 이미 있으면 `definePackage({ package: metadata, functions, dropdowns })`로 같은 배열을 함께 넣는다. `dropdown(target, ...options)`의 옵션은 `dropdownOption(id, label, action)`으로 만든다. ID는 같은 대상 안에서 고유해야 한다. 한 ERP에 대상 선언은 최대 256개, 항목은 모두 합쳐 최대 512개다.

### 대상 찾기

| 원하는 대상 | 지정 방법 |
| --- | --- |
| 블록의 특정 칸 | `blockDropdown('locate', 'VALUE')`. 칸 이름이 없다면 `blockDropdown('locate', 1)`처럼 1부터 세는 입력 번호를 쓴다. |
| 같은 목록을 쓰는 모든 블록 | `menuDropdown('pictures')`. 메뉴를 열 때 현재 오브젝트의 목록을 읽는다. |
| 플러그인 공개 함수의 선택 칸 | `pluginDropdown('dev.example.waypoints', 'sign', 'word')` |
| 여러 동작을 묶은 선택 칸 | `pluginDropdown('dev.example.grid', 'horizontal', '@choice')`. 대표 함수 ID를 사용한다. |
| 기본·추가 동작을 고르는 칸 | `pluginDropdown('dev.example.snap', 'rotate_absolute', '@mode')`. 합쳐진 전체 목록은 `blockDropdown('rotate_absolute', '@mode')`로 지정한다. |
| 플러그인 이름 모음 | `collectionDropdown('dev.example.grid', 'landmarks')` |
| 플러그인 설정의 선택 칸 | `settingDropdown('dev.example.grid', 'multiplier')`. 원래 설정의 허용값과 저장 절차를 따른다. |

`kit.mjs`의 `listPluginDropdowns(document)`는 일반 ERP나 번들의 데이터에서 대상 목록을 뽑는다. `listBlockDropdowns(Entry.block)`는 엔트리 개발 환경에서 블록별 입력 키와 순번을 확인하는 함수다. 목록을 만들 때 동적 메뉴 함수를 실행하지 않는다. 일반 ERP에 자바스크립트를 넣을 필요가 없다.

- 칸·블록·메뉴·플러그인·함수 ID 등에서 `*`는 그 종류의 모든 대상을 뜻한다. `blockDropdown('*', 'VALUE')`는 이름이 VALUE인 드롭다운, `pluginDropdown('*', '*', '@choice')`는 설치된 함수 묶음의 선택 칸을 가리킨다. 대상이 없을 때는 항목을 표시하지 않는다.
- 엔트리의 일반·동적·추가 드롭다운과 키보드 목록, 이를 사용하는 플러그인 필드가 대상이다. 별도 화면을 직접 그리는 도구의 임의 HTML이나 색상 선택기는 이 계약의 대상에서 빠진다.

### 선택하면 무슨 일이 일어나는가

| 동작 | 예시와 결과 |
| --- | --- |
| 기존 값 선택 | `'mouse'`, `32`, `{ value: 'x' }`는 해당 원래 값을 선택한다. `{ label: '출발' }`은 현재 이름으로 찾는다. 값이나 이름이 두 항목에 걸치면 이 선택지는 표시하지 않는다. |
| 순서와 이동 | `{ index: 1 }`은 처음, `{ index: -1 }`은 끝, `{ shift: -1 }`은 현재 값에서 이전 항목이다. 이동은 양 끝을 이어 순환한다. `prefix`, `suffix`, `contains`로 이름을 먼저 거를 수 있다. |
| 새 글자 | `{ text: '귀환' }`은 일반 ERP의 이름·글자 선택 칸에 실제 글자 값을 넣는다. 작품의 오브젝트·모양·변수 ID나 다른 플러그인의 설정값을 새로 만들지 않는다. |
| 새 동작 | `{ call: 'center' }`는 이 선택지를 제공하는 패키지의 공개 함수를 사용한다. `{ call: 'convert', retain: true }`는 선택 전 칸의 원래 값도 함수에 넘긴다. |

`call`은 결과 종류가 같고 남는 입력의 개수·순서·판단값 여부가 맞는 경우에만 보인다. 동작을 바꿀 때 나머지 입력 블록을 보존한다. 이벤트나 안쪽 실행문이 달린 블록 전체를 이 방식으로 교체할 수는 없다. 실행 중이거나 읽기 전용인 경우에도 교체하지 않는다. 기다리기와 반복 안의 코드를 유지하며 배율을 바꾸려면 `scaleChoice`를 쓴다.

기존 `@choice` 묶음 하나를 정확히 지정하고 호출 대상의 입력이 호환되면 그 묶음의 메뉴를 이어 쓸 수 있다. 다른 경우에는 **블록 전환**으로 표시하며, 실행 취소로 원래 블록으로 돌아간다. `examples/plugins.mjs`의 `waypoints()`가 두 가지를 모두 보여 준다.

항목은 원래 목록에 이어 표시한다. 블록에서는 탭이나 패키지의 이름을 붙여 출처를 구분하며 설정에서는 패키지 ID를 보여 준다. 두 패키지가 같은 글자나 같은 내부 값을 써도 다른 패키지의 선언을 덮어쓰지 않는다. 표시용 식별자는 파일에 저장하지 않는다. 위치·배율 선택의 주인이 불명확한 이전 저장본은 순정 계산을 유지한다.
