'use strict';

import { createFoundationProvider as createEditorSurfaceProvider } from '../foundations/editor-surface/provider.mjs';
import { createFoundationProvider as createAssetDocumentProvider } from '../foundations/asset-document/provider.mjs';
import { createFoundationProvider as createAuthoredDataProvider } from '../foundations/authored-data/provider.mjs';
import { createFoundationProvider as createBlockDataProvider } from '../foundations/block-data/provider.mjs';
import { createFoundationProvider as createBlockRuntimeProvider } from '../foundations/block-runtime/provider.mjs';
import { createFoundationProvider as createBlockAuthoringProvider } from '../foundations/block-authoring/provider.mjs';

export const OFFICIAL_FOUNDATIONS = Object.freeze([
    Object.freeze({
        descriptorPath: 'foundations/block-authoring/foundation.json',
        descriptorDigest: '7587944a9e65c982178eef6ec3df6b184799b8bb4677ade8ccaf7e47ab5ffc47',
        modulePath: 'foundations/block-authoring/provider.mjs',
        createProvider: createBlockAuthoringProvider,
    }),
    Object.freeze({
        descriptorPath: 'foundations/block-runtime/foundation.json',
        descriptorDigest: 'c22f63bf32c20e56a1561f9b43b0326b0e711cf8a693e255df39cb3ea7a3996f',
        modulePath: 'foundations/block-runtime/provider.mjs',
        createProvider: createBlockRuntimeProvider,
    }),
    Object.freeze({
        descriptorPath: 'foundations/block-data/foundation.json',
        descriptorDigest: 'eeaef5c03f6d47fbec6ceb4321b19208e22f615c1e18cd6db8a41ac4258c6f4e',
        modulePath: 'foundations/block-data/provider.mjs',
        createProvider: createBlockDataProvider,
    }),
    Object.freeze({
        descriptorPath: 'foundations/editor-surface/foundation.json',
        descriptorDigest: '9280407d9c9609bc7a95b4acdf812872184296dd10743f2bc5f5031a1c75165a',
        modulePath: 'foundations/editor-surface/provider.mjs',
        createProvider: createEditorSurfaceProvider,
    }),
    Object.freeze({
        descriptorPath: 'foundations/asset-document/foundation.json',
        descriptorDigest: 'b4ef2c7ccb1c79e595f9119d6902f310a086af57f3243f9d48e995030d7aa790',
        modulePath: 'foundations/asset-document/provider.mjs',
        createProvider: createAssetDocumentProvider,
    }),
    Object.freeze({
        descriptorPath: 'foundations/authored-data/foundation.json',
        descriptorDigest: 'd2dbb674b71d0b5d55dc2e2536d755cd76df6a7d20ac3343d5381807270559c3',
        modulePath: 'foundations/authored-data/provider.mjs',
        createProvider: createAuthoredDataProvider,
    }),
]);
