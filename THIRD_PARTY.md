# 외부 도구와 라이선스

EntryRoot의 소스에는 [MIT 라이선스](LICENSE)가 적용됩니다. 아래 도구는 패키지 관리자가 개발 환경에 설치하며 각 프로젝트의 라이선스가 적용됩니다.

| 도구 | 용도 | 라이선스 |
| --- | --- | --- |
| [Acorn](https://github.com/acornjs/acorn) | 물리 계산 코드의 구문 분석 | MIT |
| [esbuild](https://github.com/evanw/esbuild) | 편집기에서 실행할 물리 모듈 묶기 | MIT |
| [Playwright 및 Playwright Core](https://github.com/microsoft/playwright) | 별도 브라우저 프로필에서 설치 흐름 검사 | Apache-2.0 |
| [fsevents](https://github.com/fsevents/fsevents) | macOS에서 Playwright가 선택적으로 사용하는 파일 변경 감지 모듈 | MIT |

[EntryJS](https://github.com/entrylabs/entryjs)는 엔트리 편집기에서 제공됩니다. 이 저장소에는 EntryJS 배포 파일과 브라우저 실행 파일이 포함되지 않습니다. 의존성 버전과 무결성 정보는 [package-lock.json](package-lock.json)에 있습니다.
