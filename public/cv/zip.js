// A Word file is a ZIP. The browser already has the decompressor, so no library is needed.

const MAX_ENTRY_BYTES = 20_000_000;
const MAX_TOTAL_BYTES = 60_000_000;

/** @param {Uint8Array<ArrayBuffer>} data */
const inflate = async (data) => {
  const reader = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  /** @type {Uint8Array<ArrayBuffer>[]} */
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    // A tiny file can expand to gigabytes: stop long before that.
    if (size > MAX_ENTRY_BYTES) {
      await reader.cancel();
      throw new Error("ZIP entry too large");
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
};

/**
 * Reads the entries whose name passes the filter.
 * @param {ArrayBuffer} buffer
 * @param {(name: string) => boolean} [wanted]
 */
export const readZip = async (buffer, wanted = () => true) => {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("Not a ZIP file");

  /** @type {Map<string, Uint8Array>} */
  const entries = new Map();
  let total = 0;
  let position = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(position, true) !== 0x02014b50) throw new Error("Damaged ZIP file");
    const method = view.getUint16(position + 10, true);
    const size = view.getUint32(position + 20, true);
    const nameLength = view.getUint16(position + 28, true);
    const local = view.getUint32(position + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(position + 46, position + 46 + nameLength),
    );
    if (wanted(name)) {
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(start, start + size);
      const content = method === 0 ? data : await inflate(data);
      total += content.length;
      if (total > MAX_TOTAL_BYTES) throw new Error("ZIP file too large");
      entries.set(name, content);
    }
    position +=
      46 + nameLength + view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
  }
  return entries;
};

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

/** @param {Uint8Array} bytes */
const crc32 = (bytes) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
};

/**
 * Writes an uncompressed ZIP. Its dates are fixed, so the file does not reveal when it was made.
 * @param {Record<string, string | Uint8Array>} files
 * @returns {Uint8Array<ArrayBuffer>}
 */
export const writeZip = (files) => {
  const encoder = new TextEncoder();
  /** @type {Uint8Array[]} */
  const parts = [];
  /** @type {Uint8Array[]} */
  const directory = [];
  let offset = 0;

  for (const [path, content] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = typeof content === "string" ? encoder.encode(content) : content;
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true); // version needed
    common.setUint16(2, 0x0800, true); // names are UTF-8
    common.setUint16(8, 0x21, true); // 1 January 1980
    common.setUint32(10, crc32(data), true);
    common.setUint32(14, data.length, true);
    common.setUint32(18, data.length, true);
    common.setUint16(22, name.length, true);
    const shared = new Uint8Array(common.buffer);

    const local = new Uint8Array(30 + name.length);
    local.set([0x50, 0x4b, 3, 4]);
    local.set(shared, 4);
    local.set(name, 30);
    parts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    central.set([0x50, 0x4b, 1, 2, 20, 0]);
    central.set(shared, 6);
    new DataView(central.buffer).setUint32(42, offset, true);
    central.set(name, 46);
    directory.push(central);
    offset += local.length + data.length;
  }

  const directorySize = directory.reduce((sum, entry) => sum + entry.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, directory.length, true);
  end.setUint16(10, directory.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);

  const output = new Uint8Array(offset + directorySize + 22);
  let position = 0;
  for (const part of [...parts, ...directory, new Uint8Array(end.buffer)]) {
    output.set(part, position);
    position += part.length;
  }
  return output;
};
