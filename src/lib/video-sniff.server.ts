function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end));
}

function bytesAt(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (bytes.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

/** Detect the real video container from a small R2 prefix. */
export function sniffVideoMime(prefix: Uint8Array): string | null {
  if (prefix.length < 4) return null;

  // ISO Base Media File Format (MP4, MOV, M4V, 3GP, 3G2). Exclude image/audio
  // brands that share the same `ftyp` box (HEIF/AVIF, M4A, etc.).
  if (prefix.length >= 12 && ascii(prefix, 4, 8) === "ftyp") {
    const brand = ascii(prefix, 8, 12);
    const normalized = brand.trim().toLowerCase();
    if (brand === "qt  ") return "video/quicktime";
    if (normalized.startsWith("3gp")) return "video/3gpp";
    if (normalized.startsWith("3g2")) return "video/3gpp2";
    if (
      normalized === "avif" ||
      normalized === "avis" ||
      normalized === "heic" ||
      normalized === "heix" ||
      normalized === "hevc" ||
      normalized === "hevx" ||
      normalized === "heim" ||
      normalized === "heis" ||
      normalized === "hevm" ||
      normalized === "hevs" ||
      normalized === "mif1" ||
      normalized === "msf1" ||
      normalized.startsWith("m4a") ||
      normalized.startsWith("m4b") ||
      normalized.startsWith("m4p") ||
      normalized.startsWith("f4a") ||
      normalized.startsWith("f4b")
    ) {
      return null;
    }
    return "video/mp4";
  }
  if (
    prefix.length >= 8 &&
    ["moov", "mdat", "wide", "free", "skip"].includes(ascii(prefix, 4, 8))
  ) {
    return "video/quicktime";
  }

  // WebM / Matroska (EBML).
  if (bytesAt(prefix, 0, [0x1a, 0x45, 0xdf, 0xa3]) && prefix.length >= 8) {
    const head = ascii(prefix, 0, Math.min(prefix.length, 512)).toLowerCase();
    if (head.includes("webm")) return "video/webm";
    if (head.includes("matroska")) return "video/x-matroska";
  }

  // AVI (RIFF container).
  if (
    prefix.length >= 12 &&
    ascii(prefix, 0, 4) === "RIFF" &&
    (ascii(prefix, 8, 12) === "AVI " || ascii(prefix, 8, 12) === "AVIX")
  ) {
    return "video/x-msvideo";
  }

  // ASF / WMV / WMA.
  if (
    bytesAt(
      prefix,
      0,
      [
        0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce,
        0x6c,
      ],
    )
  ) {
    return "video/x-ms-wmv";
  }

  // FLV.
  if (prefix.length >= 4 && ascii(prefix, 0, 3) === "FLV" && prefix[3] === 0x01) {
    return "video/x-flv";
  }

  // Ogg with a video codec (Theora/Dirac/Daala); reject audio-only Ogg.
  if (ascii(prefix, 0, 4) === "OggS") {
    const head = ascii(prefix, 0, Math.min(prefix.length, 512)).toLowerCase();
    if (
      head.includes("theora") ||
      head.includes("daala") ||
      head.includes("dirac") ||
      head.includes("oggm")
    ) {
      return "video/ogg";
    }
    return null;
  }

  // MPEG transport streams (188/192/204-byte packets with 0x47 sync bytes).
  if (
    prefix.length >= 189 &&
    prefix[0] === 0x47 &&
    prefix[188] === 0x47 &&
    (prefix.length < 377 || prefix[376] === 0x47)
  ) {
    return "video/mp2t";
  }
  if (prefix.length >= 197 && prefix[4] === 0x47 && prefix[196] === 0x47) {
    return "video/mp2t";
  }
  if (prefix.length >= 205 && prefix[0] === 0x47 && prefix[204] === 0x47) {
    return "video/mp2t";
  }

  // MPEG program stream / elementary video stream.
  if (
    bytesAt(prefix, 0, [0x00, 0x00, 0x01, 0xba]) ||
    bytesAt(prefix, 0, [0x00, 0x00, 0x01, 0xb3])
  ) {
    return "video/mpeg";
  }

  // RealMedia.
  if (ascii(prefix, 0, 3) === ".RMF") return "application/vnd.rn-realmedia";

  // MXF (SMPTE key prefix).
  if (bytesAt(prefix, 0, [0x06, 0x0e, 0x2b, 0x34])) return "video/mxf";

  // IVF (AV1/VP8/VP9 raw container).
  if (ascii(prefix, 0, 4) === "DKIF") return "video/x-ivf";

  // YUV4MPEG2.
  if (ascii(prefix, 0, 9) === "YUV4MPEG2") return "video/x-yuv4mpeg";

  return null;
}
