export function readGGUF(bytes: ArrayBuffer): unknown;

export function fromGGUF(data: unknown): Promise<{
  phonemize(text: string): { ids: readonly number[]; stress: readonly number[] };
}>;
