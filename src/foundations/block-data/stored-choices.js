globalThis[Symbol.for('entryroot.stored-choices/1')] = {
    'scale': {
        'ownerKey': 'a34a99e1b296d4d8ee0dcf1c9c7873ed370b5ffa23bd9b0cbdf2281a1d4b0510',
        'capability': 'entryroot.time.scale/v1',
        'scaleIndex': 2,
        'scaleModel': {
            'id': 'ers0sa34a99e1b296d4d8ee0dcf1c0000',
            'name': 'EntryRoot 시간 배율 · 상태 묶음',
            'variableType': 'list',
            'value': 0,
            'array': [
                { 'data': 'EntryRoot 시간 배율' },
                { 'data': 1 },
                { 'data': 'EntryRoot 재개 시간 배율' },
                { 'data': 1 },
                { 'data': 'EntryRoot 흐른 시간' },
                { 'data': '0' },
                { 'data': 'EntryRoot 작품 기준 시간' },
                { 'data': '0' },
                { 'data': 'EntryRoot 시간 사용' },
                { 'data': '0' },
                { 'data': 'EntryRoot 전달 배율' },
                { 'data': 1 },
                { 'data': 'EntryRoot 배율 변경 번호' },
                { 'data': '0' },
                { 'data': 'EntryRoot 시간 명령 번호' },
                { 'data': '0' },
                { 'data': 'EntryRoot 전달 정지 상태' },
                { 'data': '0' },
                { 'data': 'EntryRoot 마지막 전체 배율(%)' },
                { 'data': -1 },
            ],
            'visible': false,
            'object': null,
        },
        'nativeBlocks': ['repeat_basic', 'repeat_inf', 'repeat_while_true', 'wait_second'],
        'forms': {
            'repeat_basic': {
                'template': '%1 번 반복하기 %3 %2',
                'options': [
                    { 'value': 'default', 'label': '기본' },
                    { 'value': 'scaled', 'label': '시간 속도' },
                ],
            },
            'repeat_inf': {
                'template': '계속 반복하기 %3 %1',
                'options': [
                    { 'value': 'default', 'label': '기본' },
                    { 'value': 'scaled', 'label': '시간 속도' },
                ],
            },
            'repeat_while_true': {
                'template': '%1 %2 반복하기 %4 %3',
                'options': [
                    { 'value': 'default', 'label': '기본' },
                    { 'value': 'scaled', 'label': '시간 속도' },
                ],
            },
            'wait_second': {
                'template': '%1 초 기다리기 %3 %2',
                'options': [
                    { 'value': 'default', 'label': '기본' },
                    { 'value': 'scaled', 'label': '시간 속도' },
                ],
            },
        },
    },
    'frames': [
        {
            'ownerKey': 'fa5424e161d089704110fdaacdeaffb1e525b8ed8c0dc58c4a2b8408c79f59e6',
            'kind': 'frame',
            'nativeBlock': 'locate_x',
            'template': 'x: %1 위치로 이동하기 %3 %2',
            'options': [
                { 'value': 'default', 'label': '기본' },
                { 'value': 'world', 'label': '카메라 기준' },
            ],
            'selected': 'world',
            'inputs': [
                {
                    'name': 'VALUE',
                    'offset': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 2 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 2,
                        },
                    },
                    'scale': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 6 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 6,
                        },
                    },
                },
            ],
        },
        {
            'ownerKey': 'fa5424e161d089704110fdaacdeaffb1e525b8ed8c0dc58c4a2b8408c79f59e6',
            'kind': 'frame',
            'nativeBlock': 'locate_y',
            'template': 'y: %1 위치로 이동하기 %3 %2',
            'options': [
                { 'value': 'default', 'label': '기본' },
                { 'value': 'world', 'label': '카메라 기준' },
            ],
            'selected': 'world',
            'inputs': [
                {
                    'name': 'VALUE',
                    'offset': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 4 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 4,
                        },
                    },
                    'scale': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 6 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 6,
                        },
                    },
                },
            ],
        },
        {
            'ownerKey': 'fa5424e161d089704110fdaacdeaffb1e525b8ed8c0dc58c4a2b8408c79f59e6',
            'kind': 'frame',
            'nativeBlock': 'locate_xy',
            'template': 'x: %1 y: %2 위치로 이동하기 %4 %3',
            'options': [
                { 'value': 'default', 'label': '기본' },
                { 'value': 'world', 'label': '카메라 기준' },
            ],
            'selected': 'world',
            'inputs': [
                {
                    'name': 'VALUE1',
                    'offset': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 2 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 2,
                        },
                    },
                    'scale': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 6 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 6,
                        },
                    },
                },
                {
                    'name': 'VALUE2',
                    'offset': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 4 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 4,
                        },
                    },
                    'scale': {
                        'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 6 },
                        'shared': {
                            'kind': 'list',
                            'entryId': 'ers0sfa5424e161d089704110fdaa0000',
                            'index': 6,
                        },
                    },
                },
            ],
        },
    ],
    'values': [
        {
            'ownerKey': 'fa5424e161d089704110fdaacdeaffb1e525b8ed8c0dc58c4a2b8408c79f59e6',
            'nativeBlock': 'coordinate_object',
            'value': 'entryroot_world_x',
            'label': '월드 x 좌푯값',
            'base': 'x',
            'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 2 },
            'shared': { 'kind': 'list', 'entryId': 'ers0sfa5424e161d089704110fdaa0000', 'index': 2 },
            'selfScale': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 6 },
            'sharedScale': { 'kind': 'list', 'entryId': 'ers0sfa5424e161d089704110fdaa0000', 'index': 6 },
        },
        {
            'ownerKey': 'fa5424e161d089704110fdaacdeaffb1e525b8ed8c0dc58c4a2b8408c79f59e6',
            'nativeBlock': 'coordinate_object',
            'value': 'entryroot_world_y',
            'label': '월드 y 좌푯값',
            'base': 'y',
            'self': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 4 },
            'shared': { 'kind': 'list', 'entryId': 'ers0sfa5424e161d089704110fdaa0000', 'index': 4 },
            'selfScale': { 'prefix': 'fa5424e161d089704110fdaa', 'suffix': '0000', 'index': 6 },
            'sharedScale': { 'kind': 'list', 'entryId': 'ers0sfa5424e161d089704110fdaa0000', 'index': 6 },
        },
    ],
};
