import { getGenerativeModel, InferenceMode } from 'firebase/ai';
import type { AI, GenerativeModel } from 'firebase/ai';
import { CONFIG, DEVICE_CREATE_OPTIONS } from '../config';
import { mapError } from './mapError';
import type { HybridMode, HybridTransportRequest, HybridTransportResult, ModelTransport, Side, TransportRequest, TransportResult } from './types';

function buildModel(ai: AI, side: Side, schema: TransportRequest['schema']): GenerativeModel {
  if (side === 'nano') {
    return getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: DEVICE_CREATE_OPTIONS,
        ...(schema ? { promptOptions: { responseConstraint: schema } } : {}),
      },
    });
  }
  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: CONFIG.cloudModel,
      ...(schema ? { generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema } } : {}),
    },
  });
}

function buildHybridModel(ai: AI, mode: HybridMode, schema: TransportRequest['schema']): GenerativeModel {
  // Both parameter blocks are set, so either source answers with the same constraint and the same cloud model (ADR-0014).
  return getGenerativeModel(ai, {
    mode: mode === 'prefer_on_device' ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.PREFER_IN_CLOUD,
    onDeviceParams: {
      createOptions: DEVICE_CREATE_OPTIONS,
      ...(schema ? { promptOptions: { responseConstraint: schema } } : {}),
    },
    inCloudParams: {
      model: CONFIG.cloudModel,
      ...(schema ? { generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema } } : {}),
    },
  });
}

/**
 * The live transport: Nano on the device and Gemini in the cloud, both through the Firebase AI SDK.
 * Every failure leaves as a TransportError (see the error mapping table).
 *
 * The abort signal goes to the SDK, which stops a cloud request. The SDK does not stop an on-device
 * prompt, so an aborted Nano call settles only when the browser finishes it; the client keeps it in
 * its abandoned set until then.
 */
export function createFirebaseTransport(ai: AI): ModelTransport {
  const models = new Map<string, GenerativeModel>();

  function modelFor(side: Side, schema: TransportRequest['schema']): GenerativeModel {
    const key = `${side}:${schema ? JSON.stringify(schema) : ''}`;
    let model = models.get(key);
    if (!model) {
      model = buildModel(ai, side, schema);
      models.set(key, model);
    }
    return model;
  }

  function hybridModelFor(mode: HybridMode, schema: TransportRequest['schema']): GenerativeModel {
    const key = `hybrid:${mode}:${schema ? JSON.stringify(schema) : ''}`;
    let model = models.get(key);
    if (!model) {
      model = buildHybridModel(ai, mode, schema);
      models.set(key, model);
    }
    return model;
  }

  return {
    async call(req, signal): Promise<TransportResult> {
      try {
        const { response } = await modelFor(req.side, req.schema).generateContent(req.text, { signal });
        // The SDK always sets inferenceSource; treating a missing one as cloud makes a Nano call without it fail the client's source check.
        return { text: response.text(), source: response.inferenceSource ?? 'in_cloud' };
      } catch (err) {
        throw mapError(err);
      }
    },
    async callHybrid(req: HybridTransportRequest, signal): Promise<HybridTransportResult> {
      try {
        const { response } = await hybridModelFor(req.mode, req.schema).generateContent(req.text, { signal });
        // Unlike call, a missing source stays null: the app shows "Source unknown" instead of guessing (AC-72).
        return { text: response.text(), source: response.inferenceSource ?? null };
      } catch (err) {
        throw mapError(err);
      }
    },
  };
}
