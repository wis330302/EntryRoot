(() => {
    'use strict';

    const KEY = Symbol.for('entryroot.palette-keep/1');
    if (globalThis[KEY]) return;
    const state = (globalThis[KEY] = {
        installed: false,
        restored: 0,
        kept: 0,
        hardwareInstalled: false,
        hardwareSkipped: 0,
    });
    const keep = (fn) => Object.defineProperty(fn, '__entryRootPaletteKeep', { value: true });

    const visibleCategory = (menu, name) => {
        const element = menu._categoryElems?.[name]?.[0];
        return Boolean(
            element?.isConnected &&
            !element.classList.contains('entryRemove') &&
            !element.classList.contains('entryRemoveCategory'),
        );
    };

    const install = () => {
        const proto = globalThis.Entry?.BlockMenu?.prototype;
        const scrollerProto = globalThis.Entry?.BlockMenuScroller?.prototype;
        if (
            !proto ||
            ['align', 'selectMenu', 'setMenu', 'scrollToType'].some(
                (name) => typeof proto[name] !== 'function',
            ) ||
            typeof scrollerProto?.scroll !== 'function'
        )
            return false;
        if (proto.align.__entryRootPaletteKeep) return true;
        const { align, selectMenu, setMenu, scrollToType } = proto;
        const { scroll } = scrollerProto;

        scrollerProto.scroll = keep(function (...args) {
            const result = Reflect.apply(scroll, this, args);
            const menu = this.board;
            if (menu)
                menu.__entryRootPaletteSeen = {
                    selector: menu.lastSelector,
                    px: (Number(this.vY) || 0) * (Number(this.vRatio) || 0),
                };
            return result;
        });

        proto.selectMenu = keep(function (selector, doNotFold, doNotAlign) {
            if (doNotFold === undefined && doNotAlign === true) this.__entryRootPaletteSeen = null;

            if (selector === 0 && this.__entryRootPaletteKeepSelector) {
                const previous = this.__entryRootPaletteKeepSelector;
                this.__entryRootPaletteKeepSelector = null;
                if (visibleCategory(this, previous)) {
                    state.kept += 1;
                    return Reflect.apply(selectMenu, this, [previous, doNotFold, doNotAlign]);
                }
            }
            return Reflect.apply(selectMenu, this, [selector, doNotFold, doNotAlign]);
        });

        proto.setMenu = keep(function (...args) {
            if (this.lastSelector && !this._selectDynamic)
                this.__entryRootPaletteKeepSelector = this.lastSelector;
            return Reflect.apply(setMenu, this, args);
        });

        proto.scrollToType = keep(function (...args) {
            this.__entryRootPaletteJump = true;
            try {
                return Reflect.apply(scrollToType, this, args);
            } finally {
                this.__entryRootPaletteJump = false;
            }
        });

        proto.align = keep(function (...args) {
            const scroller = this._scroller;
            const result = Reflect.apply(align, this, args);
            const seen = this.__entryRootPaletteSeen;
            const px = Number(seen?.px) || 0;

            if (
                this.__entryRootPaletteJump ||
                this._selectDynamic ||
                !scroller ||
                px <= 0 ||
                seen.selector !== this.lastSelector ||
                scroller.vY !== 0
            )
                return result;
            try {
                const content = this.svgBlockGroup?.getBBox?.()?.height;
                const height = this.blockMenuContainer?.height?.();
                if (!(content > 0) || !(height > 0)) return result;

                scroller.vRatio = (content + 20) / height;
                if (scroller.vRatio <= 1) return result;
                scroller.setVisible?.(true);
                scroller.scroll(px / scroller.vRatio);
                state.restored += 1;
            } catch {}
            return result;
        });
        state.installed = true;
        return true;
    };

    const hardwareKey = (hw) =>
        JSON.stringify([
            Boolean(hw.programConnected),
            hw.hwModule?.name ?? null,
            hw.hwModuleType ?? null,
            globalThis.Entry?.hwLite?.getStatus?.() ?? null,
        ]);
    const installHardware = () => {
        const proto = globalThis.Entry?.HW?.prototype;
        if (typeof proto?.refreshHardwareBlockMenu !== 'function') return false;
        if (proto.refreshHardwareBlockMenu.__entryRootPaletteKeep) return true;
        const { refreshHardwareBlockMenu } = proto;
        proto.refreshHardwareBlockMenu = keep(function (...args) {
            const menu = globalThis.Entry?.getMainWS?.()?.blockMenu;
            const key = hardwareKey(this);
            if (menu && menu.__entryRootHardwareMenuKey === key) {
                state.hardwareSkipped += 1;
                return undefined;
            }
            const result = Reflect.apply(refreshHardwareBlockMenu, this, args);
            if (menu) menu.__entryRootHardwareMenuKey = key;
            return result;
        });
        state.hardwareInstalled = true;
        return true;
    };
    const installAll = () => [install(), installHardware()].every(Boolean);

    if (installAll()) return;
    const started = Date.now();

    const timer = setInterval(() => {
        if (installAll() || Date.now() - started > 120000) clearInterval(timer);
    }, 25);
})();
