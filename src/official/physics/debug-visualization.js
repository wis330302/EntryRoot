(() => {
    'use strict';

    const PACKAGE_ID = 'org.entryroot.official-physics';
    const COLLIDER_SOURCE_IDS = new Set(['make_static', 'make_collider', 'make_trigger', 'add-collider']);
    const ROW_STRIDE = 33;
    const ROW = Object.freeze({
        enabled: 0,
        colliderKind: 2,
        x: 3,
        y: 4,
        width: 24,
        height: 25,
        colliderScaleW: 26,
        colliderScaleH: 27,
        offsetX: 28,
        offsetY: 29,
        rotation: 30,
        objectReference: 32,
        shape: 23,
    });
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const state = {
        colliders: false,
        awaitingCollider: false,
        rays: false,
        frame: 0,
        bindPending: false,
        schemaScans: 0,
        svg: null,
        host: null,
        hostPosition: null,
        canvas: null,
        colliderSnapshots: new Map(),
        savedShapeOverrides: 0,
        raysByCall: new Map(),
        observedRayFunction: '',
        observedPhysicsFunction: '',
        editorEventsBound: false,
        lifecycleBound: false,
        renderCount: 0,
        lastError: '',
    };

    const number = (value) => {
        const parsed = Number(value?.data ?? value);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    const packageState = () =>
        [
            ...(globalThis.Entry?.getMainWS?.()?.getBlockMenu?.()?.__entryRootPendingPackages?.values?.() ||
                []),
        ].find((item) => item?.plan?.package?.id === PACKAGE_ID) || null;

    const stageCanvas = () =>
        globalThis.Entry?.stage?.canvas?.canvas ||
        globalThis.Entry?.stage?.canvas?.view ||
        (globalThis.Entry?.stage?.canvas instanceof HTMLCanvasElement
            ? globalThis.Entry.stage.canvas
            : null) ||
        document.querySelector('canvas.entryCanvasWorkspace') ||
        document.getElementById('entryCanvas');

    const objectByReference = (reference) =>
        globalThis.Entry?.container?.getObject?.(String(reference || '')) || null;

    const rayActors = new WeakMap();
    const cloneKeys = new WeakMap();
    let nextCloneKey = 0;
    const objectByEntity = (entity) => {
        const parent = entity?.parent;
        if (parent?.entity === entity && entity) return parent;
        if (entity?.isClone && parent?.id) return { id: parent.id, entity, script: parent.script };
        return (
            (globalThis.Entry?.container?.getAllObjects?.() || []).find(
                (object) => object?.entity === entity,
            ) || null
        );
    };

    const entityPose = (object) => ({
        x: number(object?.entity?.getX?.()),
        y: number(object?.entity?.getY?.()),
        size: Math.abs(number(object?.entity?.getSize?.())) || 1,
        renderedWidth: Math.abs(number(object?.entity?.getWidth?.()) * number(object?.entity?.getScaleX?.())),
        renderedHeight: Math.abs(
            number(object?.entity?.getHeight?.()) * number(object?.entity?.getScaleY?.()),
        ),
        rotation: number(object?.entity?.getRotation?.()),
    });

    const worldToCanvas = (object, worldX, worldY) => {
        const entity = object?.entity;
        if (!entity) return null;
        let x = number(worldX) + number(entity._rndPosX);
        let y = -number(worldY) + number(entity._rndPosY);
        let node = entity.object?.parent || null;
        while (node) {
            x = x * number(node.scaleX || 1) + number(node.x);
            y = y * number(node.scaleY || 1) + number(node.y);
            node = node.parent;
        }
        return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    };

    const rowList = (current, id = 'physics-rows') => {
        const resource = current?.plan?.sharedState?.find((item) => item.id === id);
        return resource ? globalThis.Entry?.variableContainer?.getList?.(resource.entryId) : null;
    };

    const FRAME_CAPABILITY = Object.freeze({
        x: 'entryroot.camera.frame-x/v1',
        y: 'entryroot.camera.frame-y/v1',
        zoom: 'entryroot.camera.frame-zoom/v1',
    });

    const servedBy = (object, prefix) =>
        (object?.script?.getThreads?.() || []).some((thread) => {
            const blocks = thread?.getBlocks?.() || [];
            return (
                blocks[0]?.type === 'when_message_cast' &&
                String(blocks[0]?.params?.[1] ?? '').startsWith(`ers0m${prefix}`) &&
                [`func_ers0g${prefix}`, `func_ers0${prefix}`].some((head) =>
                    String(blocks[1]?.type ?? '').startsWith(head),
                )
            );
        }) || JSON.stringify(object?.script?.toJSON?.() ?? []).includes(`"ers0r${prefix}`);
    const servedCache = { at: -Infinity, served: new Map() };
    const servedNow = (object, prefix) => {
        const now = globalThis.performance?.now?.() ?? 0;
        if (now - servedCache.at > 250) {
            servedCache.served = new Map();
            servedCache.at = now;
        }
        const key = `${prefix}:${object?.id}`;
        if (!servedCache.served.has(key)) servedCache.served.set(key, servedBy(object, prefix));
        return servedCache.served.get(key);
    };
    const anyServed = (prefix) =>
        (globalThis.Entry?.container?.getAllObjects?.() || []).some((item) => servedNow(item, prefix));
    const pairedShared = (plan, capability) => {
        const shared = (plan.valueChoices || [])
            .flatMap((choice) => choice?.options || [])
            .map((option) =>
                option?.selfCapability === capability
                    ? option.sharedCapability
                    : option?.selfScaleCapability === capability
                      ? option.sharedScaleCapability
                      : null,
            )
            .find(Boolean);
        const found = shared
            ? (plan.provides || []).filter(
                  (item) => item?.capability === shared && item.binding === 'package',
              )
            : [];
        return found.length === 1 && Number.isInteger(found[0].index) ? found[0] : null;
    };
    const objectFrame = (object) => {
        const plans = [
            ...(globalThis.Entry?.getMainWS?.()?.getBlockMenu?.()?.__entryRootPendingPackages?.values?.() ||
                []),
        ]
            .map((item) => item?.plan)
            .filter(Boolean);
        const read = (key, fallback) => {
            const claims = plans.flatMap((plan) =>
                (plan.provides || [])
                    .filter((item) => item?.capability === FRAME_CAPABILITY[key] && item.binding === 'object')
                    .map((item) => ({ plan, item })),
            );
            const resolution = claims.length === 1 ? claims[0].item : null;
            const base = String(resolution?.entryId || '');
            const objectId = String(object?.id || '');
            if (
                !objectId ||
                !/^ers0r[0-9a-f]{24}[0-9a-z]{4}$/.test(base) ||
                !Number.isInteger(resolution.index)
            )
                return fallback;
            const prefix = base.slice(5, 29);
            const common =
                !servedNow(object, prefix) && anyServed(prefix)
                    ? pairedShared(claims[0].plan, resolution.capability)
                    : null;
            if (common) {
                const cells = globalThis.Entry?.variableContainer?.getList?.(common.entryId)?.getArray?.();
                return cells ? number(cells[common.index - 1]) : fallback;
            }
            const resources = object?.entity?.isClone
                ? object.entity.lists
                : globalThis.Entry?.variableContainer?.lists_;
            const list = (resources || []).find(
                (item) =>
                    String(item?.object_ ?? '') === objectId &&
                    String(item?.id_ || '').length === 57 &&
                    String(item.id_).startsWith(base.slice(0, 29)) &&
                    String(item.id_).endsWith(base.slice(-4)),
            );
            const cells = list?.getArray?.();
            return cells ? number(cells[resolution.index - 1]) : fallback;
        };
        const zoom = read('zoom', 1);
        return { x: read('x', 0), y: read('y', 0), zoom: zoom > 0 ? zoom : 1 };
    };

    const circleOutline = [
        'entryroot.collider-pieces/2',
        2,
        2,
        1,
        48,
        ...Array.from({ length: 48 }, (_, i) => [
            Math.cos((i * Math.PI) / 24),
            Math.sin((i * Math.PI) / 24),
        ]).flat(),
    ].join(';');

    const BODY = Object.freeze({
        solid: 1,
        style: 2,
        xsize: 14,
        ysize: 15,
        ox: 16,
        oy: 17,
        lock: 18,
        bearing: 19,
        slot: 21,
        selected: 29,
        ticket: 31,
    });

    const newCollider = (object, body) => {
        const style = number(body[BODY.style]);
        if (!style || !number(body[BODY.solid]) || number(body[BODY.ticket])) return null;
        const pose = entityPose(object);
        const values = Array(ROW_STRIDE).fill(0);
        values[ROW.enabled] = values[ROW.colliderKind] = 1;
        values[ROW.objectReference] = object.id;
        const zoom = objectFrame(object).zoom;
        values[ROW.x] = pose.x + number(body[BODY.ox]) * zoom;
        values[ROW.y] = pose.y + number(body[BODY.oy]) * zoom;
        values[ROW.width] = pose.renderedWidth * Math.abs(number(body[BODY.xsize]));
        values[ROW.height] = pose.renderedHeight * Math.abs(number(body[BODY.ysize]));
        if (!values[ROW.width] || !values[ROW.height]) return null;
        values[ROW.rotation] = number(body[BODY.lock]) ? number(body[BODY.bearing]) : pose.rotation;
        values[ROW.colliderScaleW] = values[ROW.colliderScaleH] = 1;
        values[ROW.shape] = style === 3 ? circleOutline : '';
        if (style === 1) {
            const source = globalThis[Symbol.for('entryroot.displacement.outline/1')];
            const literal = body[BODY.selected]?.data ?? body[BODY.selected];
            const packet = source?.forPicture?.(object, literal) ?? literal;
            if (!String(packet).startsWith('entryroot.collider-pieces/')) return null;
            values[ROW.shape] = packet;
        }
        return { base: 0, values, object };
    };
    const submittedEntities = (current, cells, count, fresh) => {
        const result = new Map();
        const stateId = current?.plan?.objectState?.find((item) => item.id === 'body-state')?.entryId;
        if (!stateId || !globalThis.Entry?.engine?.isState?.('run')) return result;
        const prefix = stateId.slice(0, -4),
            suffix = stateId.slice(-4);
        const matching = (list) =>
            String(list?.id_ ?? '').startsWith(prefix) && String(list.id_).endsWith(suffix);
        const bind = (actor, list) => {
            const body = list?.getArray?.();
            const row = number(body?.[BODY.slot]) - 1;
            if (body && row === -1) {
                const sample = newCollider(actor, body);
                if (sample) fresh.push(sample);
                return;
            }
            if (
                !Number.isInteger(row) ||
                row < 0 ||
                row >= count ||
                result.has(row) ||
                !actor?.entity?.getX ||
                !actor.entity.getY
            )
                return;
            if (String(cells.who[row]?.data ?? cells.who[row]) !== String(actor.id)) return;
            result.set(row, { actor, ox: number(body[BODY.ox]), oy: number(body[BODY.oy]) });
        };
        for (const list of globalThis.Entry?.variableContainer?.lists_ || []) {
            if (!matching(list)) continue;
            const object = objectByReference(list.object_ ?? list.object);
            if (!object?.entity) continue;
            bind(object, list);
            for (const entity of object.getClonedEntities?.() || []) {
                bind(
                    {
                        id: object.id,
                        entity,
                        script: object.script,
                        pictures: object.pictures ?? object.sprite?.pictures,
                    },
                    entity.lists?.find(matching),
                );
            }
        }
        return result;
    };
    const displacementRows = (current, cursor) => {
        const fields = ['who', 'pxs', 'pys', 'wide', 'tall', 'turn', 'figure'];
        const cells = Object.fromEntries(fields.map((id) => [id, rowList(current, id)?.getArray?.() || []]));
        const count = Math.min(cells.who.length, number(cursor.getArray()?.[1]));
        const fresh = [];
        const placed = submittedEntities(current, cells, count, fresh);
        const result = [];
        for (let i = 0; i < count; i++) {
            const figure = Math.abs(number(cells.figure[i]));
            const pose = placed.get(i);
            const object = pose?.actor ?? objectByReference(cells.who[i]?.data ?? cells.who[i]);
            if (!figure || !object?.entity) continue;
            const values = Array(ROW_STRIDE).fill(0);
            values[ROW.enabled] = values[ROW.colliderKind] = 1;
            values[ROW.objectReference] = object.id;

            const frame = objectFrame(object);
            values[ROW.x] = pose
                ? object.entity.getX() + pose.ox * frame.zoom
                : (number(cells.pxs[i]) - frame.x) * frame.zoom;
            values[ROW.y] = pose
                ? object.entity.getY() + pose.oy * frame.zoom
                : (number(cells.pys[i]) - frame.y) * frame.zoom;
            values[ROW.width] = number(cells.wide[i]) * frame.zoom;
            values[ROW.height] = number(cells.tall[i]) * frame.zoom;
            values[ROW.rotation] = number(cells.turn[i]);
            values[ROW.colliderScaleW] = values[ROW.colliderScaleH] = 1;
            values[ROW.shape] =
                figure === 2
                    ? ''
                    : figure === 3
                      ? circleOutline
                      : globalThis[Symbol.for('entryroot.displacement.outline/1')]?.(figure);
            result.push({ base: 0, values, object });
        }
        return result.concat(fresh);
    };
    const liveColliderRows = (current) => {
        const cursor = rowList(current, 'cursor');
        if (cursor) return displacementRows(current, cursor);
        const columns = ['physics-rows', 'physics-rows-mid', 'physics-rows-tail'].map(
            (id) => rowList(current, id)?.getArray?.() || [],
        );

        const values =
            columns[1].length && columns[2].length
                ? Array.from(
                      { length: Math.min(...columns.map((column) => Math.floor(column.length / 11))) },
                      (_, index) => columns.flatMap((column) => column.slice(index * 11, index * 11 + 11)),
                  ).flat()
                : columns[0].slice();

        const pieces = rowList(current, 'physics-shape-pieces')?.getArray?.() || [];
        const result = [];
        for (let base = 0; base + ROW_STRIDE <= values.length; base += ROW_STRIDE) {
            if (number(values[base + ROW.enabled]) <= 0 || number(values[base + ROW.colliderKind]) <= 0)
                continue;
            const object = objectByReference(values[base + ROW.objectReference]?.data);
            if (!object?.entity) continue;
            const shape = values[base + ROW.shape]?.data ?? values[base + ROW.shape];
            const table = Number(shape);
            if (shape !== '' && Number.isInteger(table) && table > 0) {
                const packet = pieces[table + 2]?.data ?? pieces[table + 2];
                if (typeof packet === 'string' && packet.startsWith('entryroot.collider-pieces/')) {
                    values[base + ROW.shape] = packet;
                }
            }

            const frame = objectFrame(object);
            values[base + ROW.x] = (number(values[base + ROW.x]) - frame.x) * frame.zoom;
            values[base + ROW.y] = (number(values[base + ROW.y]) - frame.y) * frame.zoom;
            if (frame.zoom !== 1) {
                for (const key of ['colliderScaleW', 'colliderScaleH', 'offsetX', 'offsetY']) {
                    values[base + ROW[key]] = number(values[base + ROW[key]]) * frame.zoom;
                }
            }
            result.push({ base, values, object });
        }
        return result;
    };

    const matchingBlocks = (code, matches) => {
        const pending = code?.getThreads?.().slice() || [];
        const found = [];
        while (pending.length) {
            const node = pending.pop();
            if (!node || typeof node !== 'object') continue;
            if (Array.isArray(node)) {
                pending.push(...node);
            } else if (typeof node.getBlocks === 'function') {
                pending.push(...node.getBlocks());
            } else {
                if (matches(node.type)) found.push(node);
                pending.push(...(node.params || []), ...(node.statements || []));
            }
        }
        return found;
    };

    const boundFunctionMatcher = (current, sourceIds) => {
        const menu = globalThis.Entry?.getMainWS?.()?.getBlockMenu?.();
        const plans = [current?.plan, ...(menu?.__entryRootPresentationArchivePlans || [])].filter(
            (plan) => plan?.package?.id === PACKAGE_ID,
        );
        const specs = plans.flatMap((plan) => {
            const prefix = String(plan.package.admittedDigest || '').slice(0, 24);
            return (plan.functions || [])
                .filter((model) => sourceIds.has(model.sourceId))
                .map((model) => ({ prefix, suffix: model.id.slice(-4) }));
        });
        if (!specs.length) return () => false;
        return (type) => {
            const id = String(type).startsWith('func_') ? String(type).slice(5) : '';
            return specs.some(
                ({ prefix, suffix }) =>
                    id.endsWith(suffix) &&
                    ((id.startsWith(`ers0${prefix}`) && id.length === 56) ||
                        (id.startsWith(`ers0g${prefix}`) && id.length === 57)),
            );
        };
    };

    const authoredColliderRows = (current) => {
        const managed = current?.plan?.sharedState?.some((s) => s.id === 'cursor');
        const model = current?.plan?.functions?.find((item) => item.sourceId === 'add-collider');
        const fields = (model?.template || []).filter((item) => item.input).map((item) => item.input);
        const matches = boundFunctionMatcher(current, COLLIDER_SOURCE_IDS);
        const isChoice = boundFunctionMatcher(current, new Set(['add-collider']));
        const circlePacket = managed
            ? circleOutline
            : model?.body?.[1]?.branches?.STACK?.[0]?.args?.VALUE?.value || '';
        const blockText = (block) => String(block?.params?.[0] ?? '');
        const customPacket = (object, input) => {
            const list =
                input?.type === 'value_of_index_from_list'
                    ? globalThis.Entry?.variableContainer?.getList?.(input.params?.[1])
                    : null;
            const offset = Number(blockText(input?.params?.[3])) - 1;
            const literal = input?.type === 'text' ? blockText(input) : list?.getArray?.()?.[offset]?.data;
            if (managed) {
                const source = globalThis[Symbol.for('entryroot.displacement.outline/1')];
                const shape = source?.forPicture?.(object, literal);
                if (shape !== undefined) return shape;
            }
            return typeof literal === 'string' ? literal : '';
        };
        return (globalThis.Entry?.container?.getAllObjects?.() || []).flatMap((object) => {
            if (!object?.entity) return [];
            const blocks = matchingBlocks(object.script, managed ? isChoice : matches);
            if (!blocks.length) return [];
            const pose = entityPose(object);
            return blocks.map((block) => {
                const values = Array(ROW_STRIDE).fill(0);
                values[ROW.enabled] = 1;
                values[ROW.colliderKind] = 1;
                values[ROW.x] = pose.x;
                values[ROW.y] = pose.y;
                values[ROW.width] = pose.renderedWidth;
                values[ROW.height] = pose.renderedHeight;
                values[ROW.colliderScaleW] = 1;
                values[ROW.colliderScaleH] = 1;
                values[ROW.rotation] = pose.rotation;
                values[ROW.objectReference] = object.id;
                values[ROW.shape] = '';
                let known = isChoice(block.type);
                if (known) {
                    const start = block.type.startsWith('func_ers0g') ? 1 : 0;
                    const input = (name) => block.params?.[start + fields.indexOf(name)];
                    const shape = blockText(input('shape'));
                    if (shape === '커스텀') values[ROW.shape] = customPacket(object, input('shape-data'));
                    if (shape === '원형') values[ROW.shape] = circlePacket;
                    known = shape === '사각' || !!values[ROW.shape];
                }
                return { base: 0, values, object, known };
            });
        });
    };

    const drawnShape = (packet) =>
        String(packet ?? '')
            .split('|', 1)[0]
            .split(';sdf/1;', 1)[0]
            .split(';outline/1;', 1)[0];

    const withSavedShapes = (current, snapshots) => {
        const saved = new Map();
        for (const row of authoredColliderRows(current)) {
            const id = String(row.object.id || '');
            saved.set(id, [...(saved.get(id) || []), row]);
        }
        const grouped = new Map();
        for (const row of snapshots) grouped.set(row.objectId, [...(grouped.get(row.objectId) || []), row]);
        let overrides = 0;
        const result = [...grouped].flatMap(([id, rows]) => {
            const authored = saved.get(id);
            if (!authored?.length || authored.length !== rows.length || !authored.every((row) => row.known))
                return rows;

            const wanted = authored.map((row) => drawnShape(row.values[ROW.shape]));
            const baked = rows.map((row) => drawnShape(row.values[ROW.shape]));
            if (baked.every((shape, index) => shape === wanted[index])) return rows;

            const sortedWanted = [...wanted].sort();
            if ([...baked].sort().every((shape, index) => shape === sortedWanted[index])) return rows;
            overrides += 1;

            return rows.map((row, index) => {
                if (baked[index] === wanted[index]) return row;
                const values = row.values.slice();
                values[ROW.shape] = authored[index].values[ROW.shape];
                return { ...row, values };
            });
        });

        state.savedShapeOverrides = overrides;
        for (const [id, rows] of saved) if (!grouped.has(id)) result.push(...rows);
        return result;
    };

    const colliderRows = (current) => {
        state.savedShapeOverrides = 0;
        const live = liveColliderRows(current);
        if (live.length) {
            state.colliderSnapshots = new Map(
                live
                    .filter((row) => !row.object.entity.isClone)
                    .map(({ base, values, object }) => {
                        const objectId = String(object.id || '');
                        return [
                            `${objectId}:${base}`,
                            {
                                base: 0,
                                values: values
                                    .slice(base, base + ROW_STRIDE)
                                    .map((item) => item?.data ?? item),
                                objectId,
                                source: new WeakSet([object]),
                            },
                        ];
                    })
                    .filter(([objectId]) => objectId),
            );
        }
        if (globalThis.Entry?.engine?.isState?.('run') && live.length) return live;

        const snapshots = [...state.colliderSnapshots.values()]
            .map((snapshot) => {
                const object = objectByReference(snapshot.objectId);
                if (!object?.entity || !snapshot.source.has(object)) return null;
                const pose = entityPose(object);
                const values = snapshot.values.slice();
                values[ROW.x] = pose.x;
                values[ROW.y] = pose.y;

                values[ROW.width] = pose.renderedWidth;
                values[ROW.height] = pose.renderedHeight;
                values[ROW.rotation] = pose.rotation;
                return { ...snapshot, values, object };
            })
            .filter(Boolean);
        return snapshots.length ? withSavedShapes(current, snapshots) : authoredColliderRows(current);
    };

    const corners = ({ base, values }) => {
        const centerX = number(values[base + ROW.x]) + number(values[base + ROW.offsetX]);
        const centerY = number(values[base + ROW.y]) + number(values[base + ROW.offsetY]);
        const halfWidth =
            (number(values[base + ROW.width]) * Math.abs(number(values[base + ROW.colliderScaleW]))) / 2;
        const halfHeight =
            (number(values[base + ROW.height]) * Math.abs(number(values[base + ROW.colliderScaleH]))) / 2;
        const angle = (-number(values[base + ROW.rotation]) * Math.PI) / 180;
        const cosine = Math.cos(angle);
        const sine = Math.sin(angle);
        return [
            [-halfWidth, -halfHeight],
            [halfWidth, -halfHeight],
            [halfWidth, halfHeight],
            [-halfWidth, halfHeight],
        ].map(([x, y]) => ({
            x: centerX + x * cosine - y * sine,
            y: centerY + x * sine + y * cosine,
        }));
    };

    const shapeCache = new Map();
    const shapeOutline = (packet) => {
        const source = String(packet || '')
            .split('|', 1)[0]
            .split(';sdf/1;', 1)[0]
            .split(';outline/1;', 1)[0];
        if (!source || source.length > 262144) return null;
        if (shapeCache.has(source)) return shapeCache.get(source);
        const tokens = source.split(';');
        const grouped = tokens[0] === 'entryroot.collider-pieces/3';
        const scaled = grouped || tokens[0] === 'entryroot.collider-pieces/2';
        if (!scaled && tokens[0] !== 'entryroot.collider-pieces/1') return null;
        let cursor = scaled ? 3 : 1;
        const sourceWidth = scaled ? Number(tokens[1]) : null;
        const sourceHeight = scaled ? Number(tokens[2]) : null;
        const count = Number(tokens[cursor++]);
        if (
            !Number.isSafeInteger(count) ||
            count < 1 ||
            count > 4096 ||
            (scaled && (!(sourceWidth > 0) || !(sourceHeight > 0)))
        )
            return null;
        const pieces = [];
        for (let index = 0; index < count; index += 1) {
            const length = Number(tokens[cursor++]);
            if (grouped && length === 0) {
                cursor += 5;
                continue;
            }
            if (
                !Number.isInteger(length) ||
                length < 3 ||
                length > 4096 ||
                cursor + 2 * length > tokens.length
            )
                return null;
            const piece = [];
            for (let vertex = 0; vertex < length; vertex += 1) {
                const x = Number(tokens[cursor++]),
                    y = Number(tokens[cursor++]);
                if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
                piece.push({ x, y });
            }
            pieces.push(piece);
        }
        if (cursor !== tokens.length) return null;
        const vertices = pieces.flat();
        const span = Math.max(1, ...vertices.map((point) => Math.max(Math.abs(point.x), Math.abs(point.y))));
        const tolerance = span * 1e-8;
        const inside = (point) =>
            pieces.some((piece) => {
                let sign = 0;
                for (let index = 0; index < piece.length; index += 1) {
                    const a = piece[index],
                        b = piece[(index + 1) % piece.length];
                    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
                    if (Math.abs(cross) <= tolerance) continue;
                    if (sign && sign !== Math.sign(cross)) return false;
                    sign = Math.sign(cross);
                }
                return true;
            });
        const segments = [];
        const seen = new Set();
        for (const piece of pieces)
            for (let index = 0; index < piece.length; index += 1) {
                const start = piece[index],
                    end = piece[(index + 1) % piece.length];
                const dx = end.x - start.x,
                    dy = end.y - start.y;
                const squared = dx * dx + dy * dy;
                if (!squared) continue;
                const cuts = [0, 1];
                for (const point of vertices) {
                    const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / squared;
                    if (t <= tolerance || t >= 1 - tolerance) continue;
                    if (Math.abs(dx * (point.y - start.y) - dy * (point.x - start.x)) <= tolerance)
                        cuts.push(t);
                }
                cuts.sort((a, b) => a - b);
                for (let cut = 1; cut < cuts.length; cut += 1) {
                    const from = cuts[cut - 1],
                        to = cuts[cut];
                    if (to - from <= tolerance) continue;
                    const a = { x: start.x + dx * from, y: start.y + dy * from };
                    const b = { x: start.x + dx * to, y: start.y + dy * to };
                    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                    const distance = Math.sqrt(squared);
                    const normal = {
                        x: (-dy / distance) * tolerance * 100,
                        y: (dx / distance) * tolerance * 100,
                    };
                    if (
                        inside({ x: midpoint.x + normal.x, y: midpoint.y + normal.y }) ===
                        inside({ x: midpoint.x - normal.x, y: midpoint.y - normal.y })
                    )
                        continue;
                    const key = [a, b]
                        .map((point) => `${point.x.toFixed(6)},${point.y.toFixed(6)}`)
                        .sort()
                        .join(':');
                    if (!seen.has(key)) {
                        seen.add(key);
                        segments.push([a, b]);
                    }
                }
            }
        const outline = { sourceWidth, sourceHeight, segments };
        if (shapeCache.size >= 16) shapeCache.clear();
        shapeCache.set(source, outline);
        return outline;
    };

    const shapeSegments = (row) => {
        const { base, values, object } = row;
        const outline = shapeOutline(values[base + ROW.shape]?.data ?? values[base + ROW.shape]);
        if (!outline?.segments.length) return null;
        const width = number(values[base + ROW.width]);
        const height = number(values[base + ROW.height]);
        const scaleX =
            (width * Math.abs(number(values[base + ROW.colliderScaleW]))) / (outline.sourceWidth || width);
        const scaleY =
            (height * Math.abs(number(values[base + ROW.colliderScaleH]))) / (outline.sourceHeight || height);
        const angle = (-number(values[base + ROW.rotation]) * Math.PI) / 180;
        const cosine = Math.cos(angle),
            sine = Math.sin(angle);
        const centerX = number(values[base + ROW.x]) + number(values[base + ROW.offsetX]);
        const centerY = number(values[base + ROW.y]) + number(values[base + ROW.offsetY]);
        const project = (point) => {
            const x = point.x * scaleX,
                y = point.y * scaleY;
            return worldToCanvas(object, centerX + x * cosine - y * sine, centerY + x * sine + y * cosine);
        };
        return outline.segments.map(([a, b]) => [project(a), project(b)]).filter(([a, b]) => a && b);
    };

    const unmount = () => {
        if (state.svg?.parentNode) state.svg.parentNode.removeChild(state.svg);
        if (state.host && state.hostPosition !== null) {
            state.host.style.position = state.hostPosition;
        }
        state.svg = null;
        state.host = null;
        state.hostPosition = null;
        state.canvas = null;
    };

    const mount = () => {
        const canvas = stageCanvas();
        if (!canvas?.parentElement) return null;
        if (state.svg && state.canvas === canvas && state.svg.isConnected) return state.svg;
        unmount();
        const host = canvas.parentElement;
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.dataset.entryrootPhysicsVisualization = 'true';
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.style.cssText = 'position:absolute;pointer-events:none;';
        const style = getComputedStyle(host);
        if (style.position === 'static') {
            state.hostPosition = host.style.position;
            host.style.position = 'relative';
        }
        host.appendChild(svg);
        state.svg = svg;
        state.host = host;
        state.canvas = canvas;
        return svg;
    };

    const syncFrame = (svg) => {
        const canvas = state.canvas;
        const host = state.host;
        if (!canvas || !host) return false;
        const canvasRect = canvas.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        if (!(canvasRect.width > 0 && canvasRect.height > 0)) return false;
        svg.setAttribute('viewBox', `0 0 ${canvas.width} ${canvas.height}`);
        svg.style.left = `${canvasRect.left - hostRect.left}px`;
        svg.style.top = `${canvasRect.top - hostRect.top}px`;
        svg.style.width = `${canvasRect.width}px`;
        svg.style.height = `${canvasRect.height}px`;
        return true;
    };

    const strokeColors = (current) => {
        const categories = current?.plan?.package?.categories || [];
        const physics = categories.find((item) => item.id === 'physics')?.appearance || {};
        const collider = categories.find((item) => item.id === 'collider')?.appearance || {};
        return {
            collider: collider.blockColor || collider.selectedColor || 'currentColor',
            ray: physics.blockColor || physics.selectedColor || 'currentColor',
        };
    };

    const polygon = (svg, points, stroke, kind) => {
        const node = document.createElementNS(SVG_NS, 'polygon');
        node.dataset.entryrootPhysicsShape = kind;
        node.setAttribute('points', points.map((point) => `${point.x},${point.y}`).join(' '));
        node.setAttribute('fill', 'none');
        node.setAttribute('stroke', stroke);
        node.setAttribute('stroke-width', '5');
        node.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(node);
    };

    const outlinePath = (svg, segments, stroke) => {
        const node = document.createElementNS(SVG_NS, 'path');
        node.dataset.entryrootPhysicsShape = 'collider';
        node.setAttribute('d', segments.map(([a, b]) => `M${a.x},${a.y}L${b.x},${b.y}`).join(''));
        node.setAttribute('fill', 'none');
        node.setAttribute('stroke', stroke);
        node.setAttribute('stroke-width', '5');
        node.setAttribute('stroke-linejoin', 'round');
        node.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(node);
    };

    const line = (svg, start, end, stroke) => {
        const node = document.createElementNS(SVG_NS, 'line');
        node.dataset.entryrootPhysicsShape = 'ray';
        node.setAttribute('x1', start.x);
        node.setAttribute('y1', start.y);
        node.setAttribute('x2', end.x);
        node.setAttribute('y2', end.y);
        node.setAttribute('stroke', stroke);
        node.setAttribute('stroke-width', '5');
        node.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(node);
    };

    const render = () => {
        const current = packageState();
        const svg = mount();
        if (!current || !svg || !syncFrame(svg)) return;
        svg.replaceChildren();
        const colors = strokeColors(current);
        if (state.colliders) {
            if (state.lastError === 'COLLIDER_OUTLINE_UNAVAILABLE') state.lastError = '';
            for (const row of colliderRows(current)) {
                const packet = String(
                    row.values[row.base + ROW.shape]?.data ?? row.values[row.base + ROW.shape] ?? '',
                );
                const shaped = shapeSegments(row);
                if (packet) {
                    if (shaped?.length) outlinePath(svg, shaped, colors.collider);
                    else state.lastError = 'COLLIDER_OUTLINE_UNAVAILABLE';
                    continue;
                }
                const points = corners(row)
                    .map((point) => worldToCanvas(row.object, point.x, point.y))
                    .filter(Boolean);
                if (points.length === 4) polygon(svg, points, colors.collider, 'collider');
            }
        }
        if (state.rays) {
            const alive = new Map();
            for (const [key, ray] of state.raysByCall) {
                const owner = objectByReference(ray.objectId);
                const entity = rayActors.get(ray);
                if (entity && owner && !alive.has(owner))
                    alive.set(owner, new Set(owner.getClonedEntities?.() || []));
                if (!owner || (entity && !alive.get(owner)?.has(entity))) {
                    state.raysByCall.delete(key);
                    continue;
                }
                const object = entity ? { id: owner.id, entity, script: owner.script } : owner;
                const pose = entityPose(object);

                const zoom = number(ray.frame?.zoom) || 1;
                const screen = (x, y) =>
                    worldToCanvas(
                        object,
                        (x - number(ray.frame?.x)) * zoom + pose.x - ray.pose.x,
                        (y - number(ray.frame?.y)) * zoom + pose.y - ray.pose.y,
                    );
                const start = screen(ray.originX, ray.originY);
                const end = screen(ray.endX, ray.endY);
                if (start && end) line(svg, start, end, colors.ray);
            }
        }
        state.awaitingCollider =
            state.colliders && !svg.querySelector('[data-entryroot-physics-shape="collider"]');
        state.renderCount += 1;
    };

    const schedule = (refreshOnly) => {
        if (!state.colliders && !state.rays) return;
        if (refreshOnly !== true) state.bindPending = true;
        if (state.frame) return;
        state.frame = requestAnimationFrame(() => {
            state.frame = 0;
            try {
                if (state.bindPending) {
                    state.bindPending = false;
                    if (state.rays) installRayObserver();
                    installPhysicsObserver();
                    installEditorObservers();
                }
                render();

                if (
                    (state.colliders || (state.rays && state.raysByCall.size)) &&
                    globalThis.Entry?.engine?.isState?.('run')
                )
                    schedule(true);
            } catch (error) {
                state.lastError = String(error?.message || error);
            }
        });
    };

    const stopFrameIfIdle = () => {
        if (state.colliders || state.rays) return;
        if (state.frame) {
            cancelAnimationFrame(state.frame);
            state.frame = 0;
        }
        unmount();
    };

    const localValue = (model, executor, id) => {
        const entryId = model.locals.find((item) => item.id === id)?.entryId;
        return executor?.localVariables?.find((item) => item.id === entryId)?.value;
    };

    const RAY_LIST = 'physics-ray-carry';
    const RAY_SLOT = { best: 5 };
    const rayFromInputs = (input, hit) => {
        const originX = number(input['origin-x']);
        const originY = number(input['origin-y']);
        const radians = (number(input.direction) * Math.PI) / 180;
        const dirX = Math.sin(radians);
        const dirY = Math.cos(radians);
        const rayDistance = Math.abs(number(input.distance));
        let distance = rayDistance;
        if (hit) {
            const cells = rowList(packageState(), RAY_LIST)?.getArray?.() || [];
            const measured = number(cells[RAY_SLOT.best - 1]);
            if (Number.isFinite(measured) && measured >= 0 && measured <= rayDistance + 0.001) {
                distance = measured;
            } else {
                state.lastError = 'RAY_HIT_POINT_UNAVAILABLE';
            }
        }
        return {
            originX,
            originY,
            endX: originX + dirX * distance,
            endY: originY + dirY * distance,
        };
    };

    function installRayObserver() {
        const current = packageState();
        const rays = current?.plan?.functions?.filter((item) =>
            ['collider-raycast-hit', 'collider-raycast-result', 'world-distance'].includes(item.sourceId),
        );
        if (rays?.length && current.plan.sharedState?.some((s) => s.id === 'cursor')) {
            const prefix = current.plan.package.admittedDigest.slice(0, 24);
            const bySlot = new Map(rays.map((model) => [model.id.slice(-4), model]));
            let installed = false;
            state.schemaScans++;
            for (const [type, schema] of Object.entries(globalThis.Entry?.block || {})) {
                if (!type.startsWith('func_ers0' + prefix) && !type.startsWith('func_ers0g' + prefix))
                    continue;
                const model = bySlot.get(type.slice(-4));
                if (!model || typeof schema?.func !== 'function') continue;
                installed = observeRay(model, schema, type.slice(5)) || installed;
            }
            return installed;
        }
        const model = current?.plan?.functions?.find((item) => item.sourceId === 'physics-raycast-query');
        const schema = model && globalThis.Entry?.block?.[`func_${model.id}`];
        return observeRay(model, schema);
    }

    function rayFraction(model, executor, boundId) {
        const index = model.locals.findIndex((item) => item.id === 'win');
        if (index >= 0) {
            const value = executor.localVariables?.find(
                (item) => item.id === boundId + '_' + index.toString(36) || item.name === 'win',
            )?.value;
            return Number(value ?? localValue(model, executor, 'win'));
        }
        const result = model.result;
        const read = result?.args?.LEFTHAND;
        if (
            model.sourceId !== 'collider-raycast-hit' ||
            result?.type !== 'boolean_basic_operator' ||
            result.args?.OPERATOR?.value !== 'LESS_OR_EQUAL' ||
            result.args.RIGHTHAND?.value !== '1' ||
            read?.type !== 'value_of_index_from_list' ||
            read.args?.LIST?.state !== 'cursor' ||
            read.args.INDEX?.kind !== 'literal'
        )
            return NaN;
        const slot = Number(read.args.INDEX.value);
        if (!Number.isInteger(slot) || slot < 1) return NaN;
        const cell = rowList(packageState(), 'cursor')?.getArray?.()?.[slot - 1];
        const value = cell?.data ?? cell;
        return value == null || value === '' ? NaN : Number(value);
    }

    function observeRay(model, schema, boundId) {
        if (!schema?.func || schema.__entryRootPhysicsRayObserver === model.id) return Boolean(schema);
        const original = schema.func;
        schema.func = function (...args) {
            const result = Reflect.apply(original, this, args);
            const capture = () => {
                if (!state.rays || !this.funcExecutor?.isEnd?.()) return;
                const executor = this.funcExecutor;
                const shift = boundId?.startsWith('ers0g') ? 1 : 0;
                const input = Object.fromEntries(
                    model.inputs.map((item, index) => [item.id, this.values?.[index + shift]]),
                );
                const fraction = boundId ? rayFraction(model, executor, boundId) : null;
                if (boundId && (!Number.isFinite(fraction) || fraction < 0)) return;
                const hit = boundId ? fraction <= 1 : number(localValue(model, executor, 'hit')) > 0;

                const legacyPoint = ['best-x', 'best-y'].every((id) =>
                    model.locals.some((item) => item.id === id),
                );
                let originX;
                let originY;
                let endX;
                let endY;
                if (boundId) {
                    const distance = Math.abs(number(input.distance)) * (hit ? fraction : 1);
                    ({ originX, originY, endX, endY } = rayFromInputs(
                        {
                            'origin-x': input.x,
                            'origin-y': input.y,
                            direction: input.direction,
                            distance,
                        },
                        false,
                    ));
                } else if (legacyPoint) {
                    originX = number(localValue(model, executor, 'origin-x'));
                    originY = number(localValue(model, executor, 'origin-y'));
                    endX = hit
                        ? number(localValue(model, executor, 'best-x'))
                        : originX +
                          number(localValue(model, executor, 'dir-x')) *
                              number(localValue(model, executor, 'ray-distance'));
                    endY = hit
                        ? number(localValue(model, executor, 'best-y'))
                        : originY +
                          number(localValue(model, executor, 'dir-y')) *
                              number(localValue(model, executor, 'ray-distance'));
                } else {
                    ({ originX, originY, endX, endY } = rayFromInputs(input, hit));
                }
                const object = objectByEntity(this.entity);
                const objectId = String(object?.id || '');
                if (!objectId || ![originX, originY, endX, endY].every(Number.isFinite)) return;
                let owner = this.executor;
                const callIds = [];
                while (owner) {
                    const id = owner.parentScope?.block?.id;
                    if (id) callIds.push(id);
                    owner = owner.parentExecutor;
                }
                const ray = {
                    objectId,
                    originX,
                    originY,
                    endX,
                    endY,
                    hit,
                    direction: number(input.direction),
                    distance: number(input.distance),
                    pose: entityPose(object),

                    frame: objectFrame(object),
                };
                let key = objectId;
                if (object.entity.isClone) {
                    if (!cloneKeys.has(object.entity)) cloneKeys.set(object.entity, ++nextCloneKey);
                    key += '#' + cloneKeys.get(object.entity);
                    rayActors.set(ray, object.entity);
                }
                state.raysByCall.set(`${key}:${callIds.join(':') || this.block?.id || ''}`, ray);
                schedule(true);
            };
            if (result instanceof Promise)
                return result.then((value) => {
                    capture();
                    return value;
                });
            capture();
            return result;
        };
        Object.defineProperties(schema, {
            __entryRootPhysicsRayObserver: { configurable: true, value: model.id },
            __entryRootPhysicsRayOriginal: { configurable: true, value: original },
        });
        state.observedRayFunction = model.id;
        return true;
    }

    function installPhysicsObserver() {
        const current = packageState();
        const legacy = current?.plan?.functions?.find((item) => item.sourceId === 'physics-apply');
        const model = legacy || current?.plan?.functions?.find((item) => item.sourceId === 'commit');
        if (!model) return false;
        if (state.observedPhysicsFunction === model.id) return true;
        const matches = legacy
            ? boundFunctionMatcher(current, new Set(['physics-apply']))
            : boundFunctionMatcher(current, new Set(['commit']));
        const schemas = Object.entries(globalThis.Entry?.block || {}).filter(
            ([type, schema]) =>
                (type === `func_${model.id}` || matches(type)) && typeof schema?.func === 'function',
        );
        for (const [, schema] of schemas) {
            if (schema.__entryRootPhysicsVisualObserver === model.id) continue;
            const original = schema.func;
            schema.func = function (...args) {
                const result = Reflect.apply(original, this, args);
                const refresh = () => schedule(true);
                if (result instanceof Promise)
                    return result.then((value) => {
                        refresh();
                        return value;
                    });
                refresh();
                return result;
            };
            Object.defineProperty(schema, '__entryRootPhysicsVisualObserver', {
                configurable: true,
                value: model.id,
            });
        }
        const bound = schemas.some(([type]) => matches(type));
        state.observedPhysicsFunction = bound ? model.id : '';
        return schemas.length > 0;
    }

    function installEditorObservers() {
        if (state.editorEventsBound) return true;
        const changed = globalThis.Entry?.commander?.doEvent;
        const resized = globalThis.Entry?.windowResized;
        if (!changed?.attach || !resized?.attach) return false;
        changed.attach(state, () => {
            state.observedPhysicsFunction = '';
            schedule();
        });

        resized.attach(state, schedule);
        window.addEventListener(
            'pointermove',
            (event) => {
                if (
                    event.buttons &&
                    event.target === stageCanvas() &&
                    globalThis.Entry?.engine?.isState?.('stop')
                )
                    schedule();
            },
            { passive: true },
        );
        state.editorEventsBound = true;
        return true;
    }

    const toggle = (key) => {
        state[key] = !state[key];
        if (key === 'colliders') state.awaitingCollider = state.colliders;
        if (key === 'rays' && state.rays) installRayObserver();
        if (!state[key] && key === 'rays') state.raysByCall.clear();
        if (state.colliders || state.rays) schedule();
        else stopFrameIfIdle();
        return state[key];
    };

    const showMenu = (button) => {
        const menu = globalThis.Entry?.ContextMenu;
        if (!menu?.show) return;
        const rect = button.getBoundingClientRect();
        menu.show(
            [
                {
                    text: `콜라이더 범위: ${state.colliders ? 'ON' : 'OFF'}`,
                    enable: true,
                    callback: () => toggle('colliders'),
                },
                {
                    text: `레이캐스트 선: ${state.rays ? 'ON' : 'OFF'}`,
                    enable: true,
                    callback: () => toggle('rays'),
                },
            ],
            'workspace-contextmenu',
            { x: rect.left, y: rect.bottom },
        );
    };

    const onRun = () => {
        state.raysByCall.clear();
        state.observedPhysicsFunction = '';
        if (state.rays) installRayObserver();
        if (state.colliders || state.rays) installPhysicsObserver();
        schedule(true);
        queueMicrotask(waitForButton);
    };

    const onStop = () => schedule();

    const onProjectLoad = () => {
        state.raysByCall.clear();
        state.colliderSnapshots.clear();
        state.awaitingCollider = state.colliders;
        state.observedPhysicsFunction = '';
        schedule();
        queueMicrotask(waitForButton);
    };

    const bindLifecycleEvents = () => {
        if (state.lifecycleBound || !globalThis.Entry?.addEventListener) {
            return state.lifecycleBound;
        }
        Entry.addEventListener('loadProject', onProjectLoad);
        Entry.addEventListener('run', onRun);
        Entry.addEventListener('stop', onStop);
        state.lifecycleBound = true;
        return true;
    };

    const ensureButton = () => {
        if (document.getElementById('entryroot-physics-view-button')) {
            bindLifecycleEvents();
            return true;
        }
        const anchor = document.querySelector('.entryStopButtonWorkspace_w, .entryRunButtonWorkspace_w');
        const wrapper = anchor?.parentElement;
        if (!anchor || !wrapper) return false;

        const button = document.createElement('button');
        button.id = 'entryroot-physics-view-button';
        button.type = 'button';
        button.className = [...anchor.classList]
            .filter((name) => name !== 'entryRunButtonWorkspace_w' && name !== 'entryStopButtonWorkspace_w')
            .join(' ');
        const anchorStyle = getComputedStyle(anchor);
        for (const property of [
            'flex',
            'position',
            'height',
            'padding',
            'margin-left',
            'border',
            'border-radius',
            'background-color',
            'font-size',
            'font-weight',
            'color',
            'text-align',
            'line-height',
            'letter-spacing',
        ])
            button.style.setProperty(property, anchorStyle.getPropertyValue(property));
        button.style.whiteSpace = 'nowrap';
        button.textContent = '물리 보기';
        button.setAttribute('aria-haspopup', 'menu');
        button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            showMenu(button);
        });
        wrapper.appendChild(button);
        bindLifecycleEvents();
        installEditorObservers();
        return true;
    };

    let observer = null;
    const waitForButton = () => {
        ensureButton();
        if (observer || !document.documentElement) return;

        observer = new MutationObserver((mutations) => {
            if (!document.getElementById('entryroot-physics-view-button')) ensureButton();
            if (
                state.awaitingCollider &&
                mutations.some(({ target }) => target !== state.svg && !state.svg?.contains(target))
            )
                schedule();
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
    };

    waitForButton();

    globalThis.__entryRootPhysicsVisualization = Object.freeze({
        toggleColliders: () => toggle('colliders'),
        toggleRays: () => toggle('rays'),
        isRayEnabled: () => state.rays,
        refresh: render,
        diagnostics: () => ({
            colliders: state.colliders,
            rays: state.rays,
            rayCount: state.raysByCall.size,
            raySamples: [...state.raysByCall.values()].map((item) => ({ ...item })),
            colliderRowCount: colliderRows(packageState()).length,
            colliderSnapshotCount: state.colliderSnapshots.size,
            savedShapeOverrides: state.savedShapeOverrides,
            observedRayFunction: state.observedRayFunction,
            schemaScans: state.schemaScans,
            observedPhysicsFunction: state.observedPhysicsFunction,
            frameActive: Boolean(state.frame),
            mounted: Boolean(state.svg?.isConnected),
            editorEventsBound: state.editorEventsBound,
            renderCount: state.renderCount,
            lifecycleBound: state.lifecycleBound,
            lastError: state.lastError,
        }),
    });
})();
