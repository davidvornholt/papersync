import { Layer } from 'effect';
import type { VisionProvider } from './vision-contract';
import { VisionProvider as VisionProviderTag } from './vision-contract';
import { createGoogleVisionProvider } from './vision-google-provider';
import { createOllamaVisionProvider } from './vision-ollama-provider';
export const makeGoogleVisionLayer = (
  apiKey: string,
): Layer.Layer<VisionProvider> =>
  Layer.succeed(VisionProviderTag, createGoogleVisionProvider(apiKey));

export const makeOllamaVisionLayer = (
  endpoint = 'http://localhost:11434',
): Layer.Layer<VisionProvider> =>
  Layer.succeed(VisionProviderTag, createOllamaVisionProvider(endpoint));
