import type { ModelProfile } from './model-profile';
import B738 from './models/b738.json';
import B788 from './models/b788.json';
import E170 from './models/e170.json';
import DH8D from './models/dh8d.json';
import A388 from './models/a388.json';

const models = { B738, B788, E170, DH8D, A388 };
export type ModelId = keyof typeof models;

export function modelProfile(id: ModelId): ModelProfile {
  return models[id] as ModelProfile;
}

export function modelIds(): ModelId[] {
  return Object.keys(models) as ModelId[];
}
