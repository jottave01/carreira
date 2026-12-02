export async function gzipJson(data: unknown): Promise<Uint8Array> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(data));
  const stream = new Blob([jsonBytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gunzipJson<T = unknown>(
  compressed: ArrayBuffer | Uint8Array
): Promise<T> {
  const bytes =
    compressed instanceof Uint8Array
      ? new Uint8Array(compressed)
      : new Uint8Array(compressed);
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(stream).text();
  return JSON.parse(text) as T;
}
