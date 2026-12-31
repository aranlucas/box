import { encodeD30, type D30Job } from './encode';
import { renderLabel, type LabelInput } from './render';

export function buildJob(input: LabelInput): D30Job {
  return encodeD30(renderLabel(input));
}
