/// <reference lib="webworker" />
import { buildPatch } from '../patch/build';
import { inspectSkin } from '../skin/layout';
import {
  MAX_FILE_BYTES,
  type InspectFileInput,
  type SkinInspection,
  type WorkerRequest,
  type WorkerResponse,
} from '../types';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

async function inspect(file: InspectFileInput): Promise<SkinInspection> {
  if (file.bytes.byteLength > MAX_FILE_BYTES) {
    return { ok: false, issue: { code: 'file-too-large' } };
  }
  return inspectSkin(file.bytes);
}

workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (request.type === 'inspect') {
      const results: Array<{ id: string; inspection: SkinInspection }> = [];
      const transferred: ArrayBuffer[] = [];
      for (const file of request.files) {
        const inspection = await inspect(file);
        if (inspection.ok) {
          transferred.push(inspection.skin.atlas.buffer as ArrayBuffer);
        }
        results.push({ id: file.id, inspection });
      }
      const response: WorkerResponse = { type: 'inspected', requestId: request.requestId, results };
      workerScope.postMessage(response, transferred);
      return;
    }
    if (request.type === 'generate') {
      const patch = await buildPatch(request.skins);
      const response: WorkerResponse = { type: 'generated', requestId: request.requestId, patch };
      workerScope.postMessage(response, [patch.bytes.buffer as ArrayBuffer]);
      return;
    }
    throw new Error('Unknown worker request');
  } catch (error) {
    const response: WorkerResponse = {
      type: 'error',
      requestId: request.requestId,
      message: error instanceof Error ? error.message : 'Conversion failed',
    };
    workerScope.postMessage(response);
  }
};

export {};
