'use strict';

globalThis[Symbol.for('entryroot.block-data.editor/1')].define?.('service-clock', (bindings) => {
    const {
        JSON,
        canonical,
        localizedServiceLabel,
        hostServiceIdsForScene,
        hostServiceObjectBelongsTo,
        hostScriptShape,
    } = bindings;

    const HOST_CLOCK_NOMINAL = 'nominal';
    const HOST_CLOCK_MEASURED_R3 = 'measured-r3';
    const HOST_CLOCK_MEASURED_DATE = 'measured-date';
    const HOST_CLOCK_MEASURED_DATE_FAST = 'measured-date-fast';
    const HOST_CLOCK_MEASURED_DATE_PURE = 'measured-date-pure';
    const HOST_CLOCK_MEASURED_DATE_CARRY = 'measured-date-carry';

    const HOST_CLOCK_VARIANTS = Object.freeze({
        [HOST_CLOCK_NOMINAL]: Object.freeze({ measured: false }),
        'measured-runner-k05': Object.freeze({
            measured: true,
            counterInRunner: true,
            guard: 'positive',
            extraTicks: 0.5,
            maxTickRatio: 3,
        }),
        'measured-k05': Object.freeze({
            measured: true,
            counterInRunner: false,
            guard: 'positive',
            extraTicks: 0.5,
            maxTickRatio: 3,
        }),
        [HOST_CLOCK_MEASURED_R3]: Object.freeze({
            measured: true,
            counterInRunner: false,
            guard: 'extra',
            extraTicks: 2.5,
            maxTickRatio: 3,
        }),

        [HOST_CLOCK_MEASURED_DATE]: Object.freeze({
            measured: true,
            counterInRunner: false,
            dateWindow: true,
            maxTickRatio: 4,
        }),

        [HOST_CLOCK_MEASURED_DATE_FAST]: Object.freeze({
            measured: true,
            counterInRunner: false,
            dateWindow: true,
            fastDown: true,
            maxTickRatio: 2,
        }),

        [HOST_CLOCK_MEASURED_DATE_PURE]: Object.freeze({
            measured: true,
            counterInRunner: false,
            dateWindow: true,
            pure: true,
        }),

        [HOST_CLOCK_MEASURED_DATE_CARRY]: Object.freeze({
            measured: true,
            counterInRunner: false,
            carry: true,
            stableRatio: 0.9,
            pendingMark: 0.21875,
            carryMin: 0.5,
            repay: 0.1,
            debtMax: 1,
            debtUnit: 0.2,
            maxTick: 0.3333333333,
            heldMark: 180,
        }),
    });
    const HOST_CLOCK_CURRENT = HOST_CLOCK_MEASURED_DATE_CARRY;

    const HOST_CLOCK_RETIRED_SHAPES = Object.freeze({
        'measured-date-carry@ae958a505': Object.freeze({
            controller: '73341.159fd479.f253d259',
            probe: '2318.8978a30b.e8b9dcf5',
        }),
        'measured-date-carry@74630f211': Object.freeze({
            controller: '97501.65e6ea49.b30907a4',
            probe: '2318.8978a30b.e8b9dcf5',
        }),
        'measured-date-carry@ac4471d0b': Object.freeze({
            controller: '98623.693bd4d.8759bdc0',
            probe: '1270.1a828d5b.7b79ee7',
        }),
        'measured-date-carry@cbbb764b3': Object.freeze({
            controller: '19101.365ef087.58976c10',
            probe: '1027.f5d0e4ec.75de2f20',
        }),
        'measured-date-carry@be0fbcc24': Object.freeze({
            controller: '22655.ff6daeb1.cd6aff57',
            probe: '1027.f5d0e4ec.75de2f20',
        }),
        'measured-date-carry@534fc2c94': Object.freeze({
            controller: '32535.c29f1cc9.150bfa06',
            probe: '1270.1a828d5b.7b79ee7',
        }),
        'measured-date-carry@ceea5d2f3': Object.freeze({
            controller: '27543.24392c25.21c6ca1f',
            probe: '1270.1a828d5b.7b79ee7',
        }),
        'measured-date-carry@168543e89': Object.freeze({
            controller: '41891.3f2fe7ad.5ff415a7',
            probe: '1270.1a828d5b.7b79ee7',
        }),
        'measured-date-carry@9465f506c': Object.freeze({
            controller: '46945.8bf7801.b4475ccf',
            probe: '1270.1a828d5b.7b79ee7',
        }),
        'measured-date-carry@de43478af': Object.freeze({
            controller: '54523.40484735.51758eb9',
            probe: '1270.1a828d5b.7b79ee7',
        }),
        'measured-date-carry@bd40022cb': Object.freeze({
            controller: '99951.42478031.42f5d27e',
            probe: '1270.1a828d5b.7b79ee7',
        }),
    });
    const hostClockShapeMark = (shapeText, service, ids) => {
        let text = String(shapeText);
        for (const [id, token] of [
            [service.stateEntryId, 'state'],
            [ids.controllerObjectId, 'controller'],
            [ids.probeObjectId, 'probe'],
            [ids.resetMessageId, 'reset'],
            [ids.sampleMessageId, 'sample'],
        ])
            text = text.split(JSON.stringify(String(id))).join(`"@${token}"`);
        let first = 0x811c9dc5;
        let second = 0x9e3779b9;
        for (let index = 0; index < text.length; index++) {
            const code = text.charCodeAt(index);
            first = Math.imul(first ^ code, 0x01000193);
            second = Math.imul(second + code, 0x85ebca6b) ^ (second >>> 13);
        }
        return `${text.length}.${(first >>> 0).toString(16)}.${(second >>> 0).toString(16)}`;
    };
    const HOST_CLOCK_KNOWN = Object.freeze([
        HOST_CLOCK_CURRENT,
        ...Object.keys(HOST_CLOCK_VARIANTS).filter((key) => key !== HOST_CLOCK_CURRENT),
        ...Object.keys(HOST_CLOCK_RETIRED_SHAPES),
    ]);

    const HOST_CLOCK_REPLACEABLE = Object.freeze(
        HOST_CLOCK_KNOWN.filter((variant) => variant !== HOST_CLOCK_CURRENT),
    );
    const HOST_CLOCK_WINDOW_SECONDS = 0.5;

    const serviceBlockIds = (code = null) => {
        const Entry = globalThis.Entry;
        const reserved = new Set();
        let suffix = 0;
        return (prefix = '') => {
            const base = prefix + Entry.generateHash();
            let id = base;
            while (!id || reserved.has(id) || code?.findById?.(id)) id = base + (++suffix).toString(36);
            reserved.add(id);
            return id;
        };
    };
    const hostServiceObjectModel = (
        service,
        role,
        sceneId,
        makeId = null,
        projectSampleMessageId = null,
        variant = HOST_CLOCK_CURRENT,
    ) => {
        const ids = hostServiceIdsForScene(service, sceneId);
        const sampleMessageId = projectSampleMessageId || ids.sampleMessageId;
        const label = localizedServiceLabel(service.labels);
        const nextId = makeId || serviceBlockIds();
        const rawBlock = (type, params = [], statements = [], position = null) => ({
            id: nextId(),
            type,
            params,
            statements,
            ...(position || {}),
        });
        const number = (input) => rawBlock('text', [String(input)]);
        const event = (type, params, y) => rawBlock(type, params, [], { x: 32, y });
        const spec = HOST_CLOCK_VARIANTS[variant];
        if (!spec) throw new Error('ENTRY_HOST_CLOCK_VARIANT_UNKNOWN');
        const measured = spec.measured === true;
        const coordinate = (target, axis) => rawBlock('coordinate_object', [null, target, null, axis]);
        const calc = (left, operator, right) => rawBlock('calc_basic', [left, operator, right]);
        const compare = (left, operator, right) =>
            rawBlock('boolean_basic_operator', [left, operator, right]);
        const forever = (body) =>
            rawBlock('repeat_inf', [null, compare(number(0), 'EQUAL', number(1))], [body]);
        const controllerRunner = (eventType, y) => [
            event(eventType, [null], y),
            forever([
                ...(measured && spec.counterInRunner ? [rawBlock('move_x', [number(1), null])] : []),
                rawBlock('message_cast_wait', [ids.resetMessageId, null]),
                rawBlock('message_cast', [ids.sampleMessageId, null]),
            ]),
        ];

        const controllerCounter = (eventType, y) => [
            event(eventType, [null], y),
            forever([rawBlock('move_x', [number(1), null])]),
        ];
        const ticksCounted = () => coordinate('self', 'x');
        const windowTick = () =>
            spec.dateWindow || spec.carry
                ? calc(number(1), 'DIVIDE', ticksCounted())
                : calc(
                      number(HOST_CLOCK_WINDOW_SECONDS),
                      'DIVIDE',
                      calc(ticksCounted(), 'MINUS', number(spec.extraTicks)),
                  );
        const second = () => rawBlock('get_date', [null, 'SECOND', null]);

        const dateWindow = (eventType, y) => [
            event(eventType, [null], y),
            forever([
                rawBlock(
                    '_if',
                    [
                        compare(
                            second(),
                            'NOT_EQUAL',
                            calc(coordinate('self', 'rotation'), 'MINUS', number(100)),
                        ),
                        null,
                    ],
                    [
                        [
                            rawBlock(
                                '_if',
                                [
                                    compare(coordinate('self', 'rotation'), 'GREATER_OR_EQUAL', number(100)),
                                    null,
                                ],
                                [
                                    [
                                        rawBlock(
                                            '_if',
                                            [compare(ticksCounted(), 'GREATER', number(0)), null],
                                            [[smoothedEstimate()]],
                                        ),
                                    ],
                                ],
                            ),
                            rawBlock('rotate_absolute', [calc(second(), 'PLUS', number(100)), null]),
                            rawBlock('locate_x', [number(0), null]),
                        ],
                    ],
                ),
            ]),
        ];
        const averaged = () =>
            rawBlock('locate_y', [
                calc(calc(coordinate('self', 'y'), 'PLUS', windowTick()), 'DIVIDE', number(2)),
                null,
            ]);
        const smoothedEstimate = () =>
            spec.pure
                ? rawBlock('locate_y', [windowTick(), null])
                : rawBlock(
                      'if_else',
                      [compare(coordinate('self', 'y'), 'GREATER', number(0)), null, null],
                      [
                          [
                              spec.fastDown
                                  ? rawBlock(
                                        'if_else',
                                        [compare(windowTick(), 'LESS', coordinate('self', 'y')), null, null],
                                        [[rawBlock('locate_y', [windowTick(), null])], [averaged()]],
                                    )
                                  : averaged(),
                          ],
                          [rawBlock('locate_y', [windowTick(), null])],
                      ],
                  );
        const controllerWindow = (eventType, y) =>
            spec.dateWindow
                ? dateWindow(eventType, y)
                : [
                      event(eventType, [null], y),
                      forever([
                          rawBlock('wait_second', [number(HOST_CLOCK_WINDOW_SECONDS), null]),
                          spec.guard === 'extra'
                              ? rawBlock(
                                    'if_else',
                                    [compare(ticksCounted(), 'GREATER', number(spec.extraTicks)), null, null],
                                    [[smoothedEstimate()], [rawBlock('locate_y', [number(1), null])]],
                                )
                              : rawBlock(
                                    '_if',
                                    [compare(ticksCounted(), 'GREATER', number(0)), null],
                                    [[smoothedEstimate()]],
                                ),
                          rawBlock('locate_x', [number(0), null]),
                      ]),
                  ];

        const quotient = (left, right) =>
            rawBlock('quotient_and_mod', [null, left, null, right, null, 'QUOTIENT']);
        const remainder = (left, right) =>
            rawBlock('quotient_and_mod', [null, left, null, right, null, 'MOD']);
        const selfY = () => coordinate('self', 'y');
        const limit = () => coordinate('self', 'direction');
        const limitMark = () => remainder(limit(), number(1));
        const setTick = () => rawBlock('set_variable', [service.stateEntryId, selfY(), null]);
        const plainWhole = () => calc(quotient(limit(), number(1)), 'PLUS', number(1));
        const wholeLimit = () => calc(limit(), 'PLUS', number(1));

        const measuredLimit = () => calc(ticksCounted(), 'MINUS', number(1));
        const setLimit = (base) => rawBlock('direction_absolute', [base(), null]);
        const matchedSecond = () => [setLimit(measuredLimit), rawBlock('locate_y', [windowTick(), null])];

        const recordDebt = () => [
            rawBlock(
                'if_else',
                [compare(selfY(), 'GREATER', number(0)), null, null],
                [
                    [
                        rawBlock(
                            '_if',
                            [compare(selfY(), 'GREATER', number(spec.debtMax)), null],
                            [[rawBlock('locate_y', [number(spec.debtMax), null])]],
                        ),
                        rawBlock('direction_absolute', [
                            calc(limit(), 'PLUS', calc(selfY(), 'MULTI', number(spec.debtUnit))),
                            null,
                        ]),
                    ],
                    [
                        rawBlock(
                            '_if',
                            [compare(selfY(), 'LESS', number(spec.carryMin - 1)), null],
                            [[rawBlock('locate_y', [number(spec.carryMin - 1), null])]],
                        ),
                    ],
                ],
            ),
        ];
        const payDebt = () => [
            rawBlock(
                '_if',
                [compare(selfY(), 'GREATER', number(spec.repay)), null],
                [[rawBlock('locate_y', [number(spec.repay), null])]],
            ),
            rawBlock('locate_y', [calc(calc(number(1), 'PLUS', selfY()), 'DIVIDE', plainWhole()), null]),
        ];

        const firstDip = () => calc(limit(), 'PLUS', number(0.25));
        const firstMarkedDip = () => calc(quotient(limit(), number(1)), 'PLUS', number(0.25));
        const continuedDip = () => calc(ticksCounted(), 'MINUS', number(0.75));
        const plainDebt = (prior) =>
            rawBlock('locate_y', [calc(prior, 'MINUS', calc(selfY(), 'MULTI', ticksCounted())), null]);

        const debtPart = () => remainder(remainder(limit(), number(0.25)), number(spec.pendingMark));
        const owed = () => calc(calc(debtPart(), 'DIVIDE', number(spec.debtUnit)), 'PLUS', number(1));
        const markedSecond = () => [
            plainDebt(owed()),
            rawBlock(
                'if_else',
                [compare(ticksCounted(), 'GREATER_OR_EQUAL', plainWhole()), null, null],
                [
                    [setLimit(measuredLimit)],
                    [
                        rawBlock(
                            'if_else',
                            [compare(limitMark(), 'GREATER_OR_EQUAL', number(0.25)), null, null],
                            [[setLimit(continuedDip)], [setLimit(firstMarkedDip)]],
                        ),
                    ],
                ],
            ),
        ];
        const capTick = () =>
            rawBlock(
                '_if',
                [compare(selfY(), 'GREATER', number(spec.maxTick)), null],
                [[rawBlock('locate_y', [number(spec.maxTick), null])]],
            );
        const nextSecond = () =>
            compare(
                second(),
                'EQUAL',
                remainder(calc(coordinate('self', 'rotation'), 'PLUS', number(1)), number(60)),
            );

        const floorTick = () => coordinate(ids.probeObjectId, 'y');
        const keepFloor = () =>
            rawBlock(
                '_if',
                [compare(selfY(), 'LESS', floorTick()), null],
                [[rawBlock('locate_y', [floorTick(), null])]],
            );

        const overMark = () => compare(limitMark(), 'GREATER_OR_EQUAL', number(0.5));
        const isHeld = () => compare(limit(), 'GREATER_OR_EQUAL', number(spec.heldMark));
        const overWhole = () => calc(plainWhole(), 'DIVIDE', number(2));
        const heldWhole = () =>
            calc(
                calc(quotient(calc(limit(), 'MINUS', number(spec.heldMark)), number(1)), 'PLUS', number(1)),
                'DIVIDE',
                number(2),
            );
        const halfTick = () => calc(selfY(), 'DIVIDE', number(2));
        const withOverTick = (make) =>
            rawBlock(
                'if_else',
                [compare(halfTick(), 'GREATER', floorTick()), null, null],
                [[make(halfTick())], [make(floorTick())]],
            );

        const overDebt = () => calc(debtPart(), 'DIVIDE', number(spec.debtUnit));
        const overTarget = () =>
            withOverTick((tick) =>
                rawBlock('locate_y', [
                    calc(
                        calc(
                            calc(overDebt(), 'PLUS', number(1)),
                            'MINUS',
                            calc(selfY(), 'MULTI', overWhole()),
                        ),
                        'MINUS',
                        calc(tick, 'MULTI', calc(ticksCounted(), 'MINUS', overWhole())),
                    ),
                    null,
                ]),
            );
        const heldTarget = () =>
            withOverTick((tick) =>
                rawBlock('locate_y', [
                    calc(
                        calc(
                            calc(
                                calc(overDebt(), 'PLUS', number(1)),
                                'MINUS',
                                calc(selfY(), 'MULTI', heldWhole()),
                            ),
                            'MINUS',
                            calc(tick, 'MULTI', heldWhole()),
                        ),
                        'MINUS',
                        calc(
                            floorTick(),
                            'MULTI',
                            calc(ticksCounted(), 'MINUS', calc(heldWhole(), 'MULTI', number(2))),
                        ),
                    ),
                    null,
                ]),
            );

        const coverage = (op) =>
            compare(calc(ticksCounted(), 'MULTI', selfY()), op, number(spec.stableRatio));
        const firstShortWindow = () => [
            setLimit(firstDip),
            rawBlock(
                '_if',
                [coverage('LESS'), null],
                [[plainDebt(number(1)), ...recordDebt(), ...payDebt()]],
            ),
        ];
        const settling = () =>
            rawBlock('boolean_and_or', [
                compare(debtPart(), 'EQUAL', number(0)),
                'AND',
                coverage('GREATER_OR_EQUAL'),
            ]);
        const secondDip = () =>
            rawBlock('boolean_and_or', [
                compare(limitMark(), 'EQUAL', number(0.25)),
                'AND',
                compare(ticksCounted(), 'LESS', plainWhole()),
            ]);

        const settleTick = () => [
            rawBlock(
                'if_else',
                [secondDip(), null, null],
                [
                    [setLimit(() => calc(limit(), 'PLUS', number(spec.pendingMark)))],
                    [
                        rawBlock(
                            'if_else',
                            [compare(selfY(), 'GREATER', windowTick()), null, null],
                            [[rawBlock('locate_y', [windowTick(), null])], [averaged()]],
                        ),
                        setLimit(measuredLimit),
                    ],
                ],
            ),
        ];
        const adjustTick = () => [
            rawBlock(
                'if_else',
                [overMark(), null, null],
                [
                    [
                        rawBlock('if_else', [isHeld(), null, null], [[heldTarget()], [overTarget()]]),
                        setLimit(measuredLimit),
                    ],
                    markedSecond(),
                ],
            ),
            ...recordDebt(),
            ...payDebt(),
        ];

        const rateMark = () => coordinate(ids.probeObjectId, 'rotation');
        const counted = () => calc(ticksCounted(), 'PLUS', rateMark());
        const carryGuard = () =>
            rawBlock(
                '_if',
                [compare(ticksCounted(), 'GREATER', limit()), null],
                [
                    [
                        rawBlock(
                            '_if',
                            [compare(remainder(counted(), number(1)), 'EQUAL', number(0)), null],
                            [
                                [
                                    rawBlock(
                                        'if_else',
                                        [overMark(), null, null],
                                        [
                                            [
                                                rawBlock(
                                                    '_if',
                                                    [compare(selfY(), 'GREATER', number(0)), null],
                                                    [
                                                        [
                                                            rawBlock('set_variable', [
                                                                service.stateEntryId,
                                                                floorTick(),
                                                                null,
                                                            ]),
                                                        ],
                                                    ],
                                                ),
                                                rawBlock('direction_absolute', [
                                                    calc(limit(), 'PLUS', number(spec.heldMark)),
                                                    null,
                                                ]),
                                            ],
                                            [
                                                rawBlock(
                                                    '_if',
                                                    [compare(selfY(), 'GREATER', number(0)), null],
                                                    [
                                                        [
                                                            withOverTick((tick) =>
                                                                rawBlock('set_variable', [
                                                                    service.stateEntryId,
                                                                    tick,
                                                                    null,
                                                                ]),
                                                            ),
                                                        ],
                                                    ],
                                                ),

                                                rawBlock('direction_absolute', [
                                                    calc(
                                                        calc(
                                                            calc(plainWhole(), 'MULTI', number(2)),
                                                            'MINUS',
                                                            number(0.5),
                                                        ),
                                                        'PLUS',
                                                        remainder(limit(), number(0.25)),
                                                    ),
                                                    null,
                                                ]),
                                            ],
                                        ],
                                    ),
                                ],
                            ],
                        ),
                    ],
                ],
            );
        const carryTick = (eventType, y) => [
            event(eventType, [null], y),
            forever([
                rawBlock('move_x', [number(1), null]),
                rawBlock(
                    '_if',
                    [compare(second(), 'NOT_EQUAL', coordinate('self', 'rotation')), null],
                    [
                        [
                            rawBlock('locate_x', [counted(), null]),
                            rawBlock(
                                '_if',
                                [compare(remainder(ticksCounted(), number(1)), 'NOT_EQUAL', number(0)), null],
                                [[rawBlock('locate_y', [number(-1), null])]],
                            ),
                            rawBlock(
                                'if_else',
                                [compare(selfY(), 'GREATER', number(0)), null, null],
                                [
                                    [
                                        rawBlock(
                                            'if_else',
                                            [nextSecond(), null, null],
                                            [
                                                [
                                                    rawBlock(
                                                        'if_else',
                                                        [
                                                            compare(limitMark(), 'GREATER', number(0)),
                                                            null,
                                                            null,
                                                        ],
                                                        [
                                                            [
                                                                rawBlock(
                                                                    'if_else',
                                                                    [settling(), null, null],
                                                                    [settleTick(), adjustTick()],
                                                                ),
                                                            ],
                                                            [
                                                                rawBlock(
                                                                    'if_else',
                                                                    [
                                                                        compare(
                                                                            ticksCounted(),
                                                                            'GREATER_OR_EQUAL',
                                                                            wholeLimit(),
                                                                        ),
                                                                        null,
                                                                        null,
                                                                    ],
                                                                    [matchedSecond(), firstShortWindow()],
                                                                ),
                                                            ],
                                                        ],
                                                    ),
                                                    capTick(),
                                                    keepFloor(),
                                                ],
                                                [
                                                    rawBlock(
                                                        '_if',
                                                        [overMark(), null],
                                                        [
                                                            [
                                                                rawBlock(
                                                                    'if_else',
                                                                    [isHeld(), null, null],
                                                                    [
                                                                        [
                                                                            rawBlock('direction_absolute', [
                                                                                calc(
                                                                                    calc(
                                                                                        heldWhole(),
                                                                                        'MINUS',
                                                                                        number(1.5),
                                                                                    ),
                                                                                    'PLUS',
                                                                                    limitMark(),
                                                                                ),
                                                                                null,
                                                                            ]),
                                                                        ],
                                                                        [
                                                                            rawBlock('direction_absolute', [
                                                                                calc(
                                                                                    calc(
                                                                                        overWhole(),
                                                                                        'MINUS',
                                                                                        number(1.5),
                                                                                    ),
                                                                                    'PLUS',
                                                                                    limitMark(),
                                                                                ),
                                                                                null,
                                                                            ]),
                                                                        ],
                                                                    ],
                                                                ),
                                                            ],
                                                        ],
                                                    ),
                                                ],
                                            ],
                                        ),
                                        setTick(),
                                    ],
                                    [
                                        rawBlock(
                                            'if_else',
                                            [compare(selfY(), 'LESS', number(0)), null, null],
                                            [
                                                [
                                                    rawBlock(
                                                        '_if',
                                                        [compare(floorTick(), 'GREATER', number(0)), null],
                                                        [
                                                            [
                                                                rawBlock('locate_y', [
                                                                    calc(
                                                                        coordinate(
                                                                            ids.probeObjectId,
                                                                            'direction',
                                                                        ),
                                                                        'DIVIDE',
                                                                        number(1000),
                                                                    ),
                                                                    null,
                                                                ]),
                                                                rawBlock('direction_absolute', [
                                                                    calc(
                                                                        calc(
                                                                            rateMark(),
                                                                            'MULTI',
                                                                            number(256),
                                                                        ),
                                                                        'MINUS',
                                                                        number(1),
                                                                    ),
                                                                    null,
                                                                ]),
                                                                setTick(),
                                                            ],
                                                        ],
                                                    ),
                                                ],
                                                [rawBlock('locate_y', [number(-1), null])],
                                            ],
                                        ),
                                    ],
                                ],
                            ),
                            rawBlock('rotate_absolute', [second(), null]),
                            rawBlock('locate_x', [calc(number(0), 'MINUS', rateMark()), null]),
                        ],
                    ],
                ),

                carryGuard(),
            ]),
        ];
        const estimate = () => coordinate(ids.controllerObjectId, 'y');
        const nominalTick = () => coordinate('self', 'x');
        const longest = () => calc(nominalTick(), 'MULTI', number(spec.maxTickRatio));
        const probeScripts = [
            ...(!projectSampleMessageId
                ? [
                      [
                          event('when_message_cast', [null, ids.resetMessageId], 32),
                          rawBlock('stop_object', ['thisOnly', null]),
                      ],
                  ]
                : []),
            [
                event('when_message_cast', [null, sampleMessageId], 144),
                spec.carry
                    ? rawBlock('locate_x', [number(0), null])
                    : rawBlock('locate_xy', [number(0), number(0), null]),
                rawBlock('move_xy_time', [number(1), number(1), number(0), null]),
            ],

            spec.carry
                ? [
                      event('when_message_cast', [null, sampleMessageId], 256),
                      rawBlock(
                          '_if',
                          [compare(selfY(), 'NOT_EQUAL', nominalTick()), null],
                          [
                              [
                                  rawBlock('locate_y', [nominalTick(), null]),
                                  capTick(),

                                  rawBlock('direction_absolute', [
                                      calc(selfY(), 'MULTI', number(1000)),
                                      null,
                                  ]),
                                  rawBlock('rotate_absolute', [
                                      calc(
                                          quotient(
                                              calc(calc(number(1), 'DIVIDE', selfY()), 'PLUS', number(0.5)),
                                              number(1),
                                          ),
                                          'DIVIDE',
                                          number(256),
                                      ),
                                      null,
                                  ]),
                                  setTick(),
                              ],
                          ],
                      ),
                  ]
                : [
                      event('when_message_cast', [null, sampleMessageId], 256),
                      rawBlock('set_variable', [service.stateEntryId, nominalTick(), null]),

                      ...(measured && spec.pure
                          ? [
                                rawBlock(
                                    '_if',
                                    [compare(estimate(), 'GREATER', number(0)), null],
                                    [[rawBlock('set_variable', [service.stateEntryId, estimate(), null])]],
                                ),
                            ]
                          : []),
                      ...(measured && !spec.pure && !spec.carry
                          ? [
                                rawBlock(
                                    '_if',
                                    [compare(estimate(), 'GREATER', nominalTick()), null],
                                    [
                                        [
                                            rawBlock(
                                                'if_else',
                                                [compare(estimate(), 'GREATER', longest()), null, null],
                                                [
                                                    [
                                                        rawBlock('set_variable', [
                                                            service.stateEntryId,
                                                            longest(),
                                                            null,
                                                        ]),
                                                    ],
                                                    [
                                                        rawBlock('set_variable', [
                                                            service.stateEntryId,
                                                            estimate(),
                                                            null,
                                                        ]),
                                                    ],
                                                ],
                                            ),
                                        ],
                                    ],
                                ),
                            ]
                          : []),
                  ],
        ];
        const scripts =
            role === 'controller'
                ? [
                      controllerRunner('when_run_button_click', 32),
                      controllerRunner('when_scene_start', 144),
                      ...(measured && spec.counterInRunner
                          ? [
                                controllerWindow('when_run_button_click', 256),
                                controllerWindow('when_scene_start', 368),
                            ]
                          : []),
                      ...(spec.carry
                          ? [carryTick('when_run_button_click', 256), carryTick('when_scene_start', 368)]
                          : []),
                      ...(measured && !spec.carry && !spec.counterInRunner
                          ? [
                                controllerCounter('when_run_button_click', 256),
                                controllerCounter('when_scene_start', 368),
                                controllerWindow('when_run_button_click', 480),
                                controllerWindow('when_scene_start', 592),
                            ]
                          : []),
                  ]
                : probeScripts;
        return {
            id: role === 'controller' ? ids.controllerObjectId : ids.probeObjectId,
            name: label,
            text: label,
            objectType: 'textBox',
            scene: String(sceneId),
            lock: true,
            sprite: { pictures: [], sounds: [] },
            options: {},
            entity: {
                x: 0,
                y: 0,
                regX: 0,
                regY: 0,
                scaleX: 1,
                scaleY: 1,
                rotation: 0,
                direction: 90,
                width: 1,
                height: 1,
                visible: false,
            },
            script: JSON.stringify(scripts),
        };
    };

    const clockShapeOf = (model, service, ids) => {
        const label = localizedServiceLabel(service.labels);
        if (
            model?.objectType !== 'textBox' ||
            model.lock !== true ||
            model.entity?.visible !== false ||
            model.name !== label ||
            model.text !== label
        )
            return null;

        if (Object.hasOwn(model.entity, 'text') && model.entity.text !== label) return null;
        try {
            const script = JSON.parse(model.script);
            const edited = (node) =>
                Array.isArray(node)
                    ? node.some(edited)
                    : Boolean(
                          node?.type &&
                          (node.comment ||
                              node.extensions?.length ||
                              node.disabled ||
                              edited(node.params) ||
                              edited(node.statements)),
                      );
            if (edited(script)) return null;
            return hostClockShapeMark(canonical(hostScriptShape(script)), service, ids);
        } catch {
            return null;
        }
    };
    const hostServiceObjectMatches = (
        object,
        service,
        projectSampleMessageId = null,
        variant = HOST_CLOCK_CURRENT,
    ) => {
        if (!object || object.objectType !== 'textBox' || !hostServiceObjectBelongsTo(object, service))
            return false;
        const model = object.toJSON?.();
        const sceneId = String(object.scene?.id || model?.scene || '');
        if (!model || !sceneId || String(model.scene || '') !== sceneId) return false;
        const ids = hostServiceIdsForScene(service, sceneId);
        const id = String(object.id || model.id || '');
        const role = id === ids.controllerObjectId ? 'controller' : id === ids.probeObjectId ? 'probe' : null;
        const label = localizedServiceLabel(service.labels);
        if (
            !role ||
            model.lock !== true ||
            model.text !== label ||
            model.entity?.visible !== false ||
            model.name !== label ||
            model.entity?.text !== label
        )
            return false;
        let actualScripts;
        let expectedScripts;
        const retired = HOST_CLOCK_RETIRED_SHAPES[variant];
        if (retired) {
            if (projectSampleMessageId || hostServiceObjectMatches(object, service)) return false;
            return clockShapeOf(model, service, ids) === retired[role];
        }
        try {
            actualScripts = JSON.parse(model.script);
            expectedScripts = JSON.parse(
                hostServiceObjectModel(service, role, sceneId, () => 'shape', projectSampleMessageId, variant)
                    .script,
            );
        } catch {
            return false;
        }
        return canonical(hostScriptShape(actualScripts)) === canonical(hostScriptShape(expectedScripts));
    };

    return {
        HOST_CLOCK_NOMINAL,
        HOST_CLOCK_RETIRED_SHAPES,
        HOST_CLOCK_KNOWN,
        HOST_CLOCK_REPLACEABLE,
        serviceBlockIds,
        hostServiceObjectModel,
        hostServiceObjectMatches,
        clockShapeOf,
    };
});
