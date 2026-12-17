(() => {
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const fileList = document.getElementById("fileList");
  const emptyState = document.getElementById("emptyState");
  const downloadAllBtn = document.getElementById("downloadAllBtn");
  const clearBtn = document.getElementById("clearBtn");
  const globalCheckboxes = Array.from(document.querySelectorAll("[data-global-cat]"));
  const statFiles = document.getElementById("statFiles");
  const statSaved = document.getElementById("statSaved");
  const themeToggle = document.getElementById("themeToggle");
  const windowDropOverlay = document.getElementById("windowDropOverlay");

  const items = [];
  const textDecoder = new TextDecoder("utf-8", { fatal: false });
  const latin1Decoder = new TextDecoder("latin1");

  const SUN_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
  const MOON_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    themeToggle.innerHTML = theme === "light" ? MOON_ICON : SUN_ICON;
    localStorage.setItem("onlyexif-theme", theme);
  }

  applyTheme(localStorage.getItem("onlyexif-theme") || "dark");
  themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "light" ? "dark" : "light");
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatBytes(bytes) {
    if (bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function concatChunks(chunks) {
    const totalLen = chunks.reduce((acc, part) => acc + part.length, 0);
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const part of chunks) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }

  // --- TIFF / EXIF Parser ---
  function parseExifTiff(tiffBytes) {
    const exifFields = [];
    const gpsFields = [];
    let hasGps = false;
    let gpsMeta = null;

    if (tiffBytes.length < 8) return { exifFields, gpsFields, hasGps, gpsMeta };
    const le = tiffBytes[0] === 0x49 && tiffBytes[1] === 0x49;
    const be = tiffBytes[0] === 0x4d && tiffBytes[1] === 0x4d;
    if (!le && !be) return { exifFields, gpsFields, hasGps, gpsMeta };

    const u16 = (off) =>
      off + 2 <= tiffBytes.length
        ? le
          ? tiffBytes[off] | (tiffBytes[off + 1] << 8)
          : (tiffBytes[off] << 8) | tiffBytes[off + 1]
        : 0;

    const u32 = (off) =>
      off + 4 <= tiffBytes.length
        ? le
          ? (tiffBytes[off] | (tiffBytes[off + 1] << 8) | (tiffBytes[off + 2] << 16) | (tiffBytes[off + 3] << 24)) >>> 0
          : ((tiffBytes[off] << 24) | (tiffBytes[off + 1] << 16) | (tiffBytes[off + 2] << 8) | tiffBytes[off + 3]) >>> 0
        : 0;

    if (u16(2) !== 42) return { exifFields, gpsFields, hasGps, gpsMeta };
    const ifd0Offset = u32(4);

    const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

    function readValue(entryOff) {
      const type = u16(entryOff + 2);
      const count = u32(entryOff + 4);
      const unitSize = typeSizes[type] || 1;
      const totalBytes = count * unitSize;
      const valOff = totalBytes <= 4 ? entryOff + 8 : u32(entryOff + 8);
      if (valOff + totalBytes > tiffBytes.length) return null;

      if (type === 2) {
        return latin1Decoder.decode(tiffBytes.slice(valOff, valOff + totalBytes)).replace(/\0+$/, "").trim();
      }
      if (type === 3) {
        if (count === 1) return u16(valOff);
        const arr = [];
        for (let i = 0; i < Math.min(count, 8); i++) arr.push(u16(valOff + i * 2));
        return arr;
      }
      if (type === 4) {
        if (count === 1) return u32(valOff);
        const arr = [];
        for (let i = 0; i < Math.min(count, 8); i++) arr.push(u32(valOff + i * 4));
        return arr;
      }
      if (type === 5 || type === 10) {
        const readRat = (o) => {
          let num = u32(o);
          let den = u32(o + 4);
          if (type === 10) {
            num = num | 0;
            den = den | 0;
          }
          return den === 0 ? 0 : num / den;
        };
        if (count === 1) return { num: u32(valOff), den: u32(valOff + 4), val: readRat(valOff) };
        const arr = [];
        for (let i = 0; i < Math.min(count, 8); i++) arr.push(readRat(valOff + i * 8));
        return arr;
      }
      return null;
    }

    const ifd0TagNames = {
      0x010e: "Description",
      0x010f: "Make",
      0x0110: "Model",
      0x0112: "Orientation",
      0x0131: "Software",
      0x0132: "Date/Time",
      0x013b: "Artist",
      0x8298: "Copyright"
    };

    const exifTagNames = {
      0x829a: "Exposure",
      0x829d: "Aperture",
      0x8827: "ISO",
      0x9003: "Date Taken",
      0x9004: "Digitized",
      0x920a: "Focal Length",
      0xa434: "Lens"
    };

    let exifIfdOff = 0;
    let gpsIfdOff = 0;
    let gpsEntryIdx = -1;

    function scanIfd(off, tagMap, targetList, isIfd0) {
      if (!off || off + 2 > tiffBytes.length) return;
      const count = u16(off);
      if (off + 2 + count * 12 > tiffBytes.length) return;

      for (let i = 0; i < count; i++) {
        const eOff = off + 2 + i * 12;
        const tag = u16(eOff);
        if (isIfd0 && tag === 0x8769) {
          exifIfdOff = u32(eOff + 8);
          continue;
        }
        if (isIfd0 && tag === 0x8825) {
          gpsIfdOff = u32(eOff + 8);
          gpsEntryIdx = i;
          continue;
        }
        const label = tagMap[tag];
        if (!label) continue;
        const val = readValue(eOff);
        if (val === null || val === "") continue;

        let formatted = val;
        if (tag === 0x829a && typeof val === "object" && val.val) {
          formatted = val.val < 1 ? `1/${Math.round(1 / val.val)}s` : `${val.val.toFixed(1)}s`;
        } else if (tag === 0x829d && typeof val === "object" && val.val) {
          formatted = `f/${Number(val.val.toFixed(1))}`;
        } else if (tag === 0x920a && typeof val === "object" && val.val) {
          formatted = `${Number(val.val.toFixed(1))} mm`;
        } else if (Array.isArray(val)) {
          formatted = val.join(", ");
        } else if (typeof val === "object" && "val" in val) {
          formatted = String(Number(val.val.toFixed(2)));
        }
        targetList.push({ k: label, v: String(formatted) });
      }
    }

    scanIfd(ifd0Offset, ifd0TagNames, exifFields, true);
    if (exifIfdOff) scanIfd(exifIfdOff, exifTagNames, exifFields, false);

    if (gpsIfdOff && gpsIfdOff + 2 <= tiffBytes.length) {
      const gCount = u16(gpsIfdOff);
      if (gpsIfdOff + 2 + gCount * 12 <= tiffBytes.length) {
        hasGps = true;
        const rangesToWipe = [[gpsIfdOff, gpsIfdOff + 2 + gCount * 12 + 4]];
        const gpsRaw = {};

        for (let i = 0; i < gCount; i++) {
          const eOff = gpsIfdOff + 2 + i * 12;
          const tag = u16(eOff);
          const type = u16(eOff + 2);
          const count = u32(eOff + 4);
          const totalBytes = count * (typeSizes[type] || 1);
          if (totalBytes > 4) {
            const vOff = u32(eOff + 8);
            if (vOff + totalBytes <= tiffBytes.length) {
              rangesToWipe.push([vOff, vOff + totalBytes]);
            }
          }
          gpsRaw[tag] = readValue(eOff);
        }

        if (Array.isArray(gpsRaw[2]) && gpsRaw[2].length === 3) {
          const deg = gpsRaw[2][0] + gpsRaw[2][1] / 60 + gpsRaw[2][2] / 3600;
          const ref = gpsRaw[1] || "N";
          gpsFields.push({ k: "Latitude", v: `${deg.toFixed(5)}° ${ref}` });
        }
        if (Array.isArray(gpsRaw[4]) && gpsRaw[4].length === 3) {
          const deg = gpsRaw[4][0] + gpsRaw[4][1] / 60 + gpsRaw[4][2] / 3600;
          const ref = gpsRaw[3] || "E";
          gpsFields.push({ k: "Longitude", v: `${deg.toFixed(5)}° ${ref}` });
        }
        if (gpsRaw[6] && typeof gpsRaw[6] === "object" && "val" in gpsRaw[6]) {
          gpsFields.push({ k: "Altitude", v: `${gpsRaw[6].val.toFixed(1)} m` });
        }
        if (gpsRaw[0x001d]) {
          gpsFields.push({ k: "GPS Date", v: String(gpsRaw[0x001d]) });
        }
        if (gpsFields.length === 0) {
          gpsFields.push({ k: "GPS IFD", v: `${gCount} GPS tag(s) present` });
        }

        gpsMeta = { ifd0Offset, gpsEntryIdx, le, rangesToWipe };
      }
    }

    return { exifFields, gpsFields, hasGps, gpsMeta };
  }

  function wipeGpsFromTiff(tiffBytes, gpsMeta) {
    const out = new Uint8Array(tiffBytes);
    const { ifd0Offset, gpsEntryIdx, le, rangesToWipe } = gpsMeta;
    const u16 = (off) => (le ? out[off] | (out[off + 1] << 8) : (out[off] << 8) | out[off + 1]);
    const w16 = (off, val) => {
      if (le) {
        out[off] = val & 0xff;
        out[off + 1] = (val >> 8) & 0xff;
      } else {
        out[off] = (val >> 8) & 0xff;
        out[off + 1] = val & 0xff;
      }
    };

    const count = u16(ifd0Offset);
    if (gpsEntryIdx >= 0 && gpsEntryIdx < count) {
      const removeStart = ifd0Offset + 2 + gpsEntryIdx * 12;
      const tableEnd = ifd0Offset + 2 + count * 12 + 4;
      for (let p = removeStart; p < tableEnd - 12; p++) {
        out[p] = out[p + 12];
      }
      for (let p = tableEnd - 12; p < tableEnd; p++) {
        out[p] = 0;
      }
      w16(ifd0Offset, count - 1);
    }

    for (const [start, end] of rangesToWipe) {
      const safeEnd = Math.min(end, out.length);
      for (let p = start; p < safeEnd; p++) out[p] = 0;
    }
    return out;
  }

  function parseXmpSummary(xmlStr) {
    const fields = [];
    const patterns = [
      ["Creator Tool", /xmp:CreatorTool>([^<]+)</],
      ["Software", /tiff:Software>([^<]+)</],
      ["Create Date", /xmp:CreateDate>([^<]+)</],
      ["Modify Date", /xmp:ModifyDate>([^<]+)</],
      ["Creator", /dc:creator>[\s\S]*?<rdf:li[^>]*>([^<]+)</],
      ["Description", /dc:description>[\s\S]*?<rdf:li[^>]*>([^<]+)</],
      ["Lens", /aux:Lens>([^<]+)</]
    ];
    for (const [label, re] of patterns) {
      const m = xmlStr.match(re);
      if (m && m[1].trim()) fields.push({ k: label, v: m[1].trim() });
    }
    if (fields.length === 0) {
      fields.push({ k: "XMP XML", v: `${xmlStr.length} chars of XML metadata` });
    }
    return fields;
  }

  // --- Format Analyzers & Builders ---
  function analyzeJpeg(bytes, keepIcc) {
    const parts = [];
    const controls = [];
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return { parts: [{ type: "raw", data: bytes }], controls };
    }

    parts.push({ type: "raw", data: bytes.slice(0, 2) });
    let pos = 2;

    while (pos < bytes.length - 1) {
      if (bytes[pos] !== 0xff) {
        parts.push({ type: "raw", data: bytes.slice(pos) });
        break;
      }
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;

      const marker = bytes[pos];
      pos++;

      if (marker === 0xd9) {
        parts.push({ type: "raw", data: new Uint8Array([0xff, 0xd9]) });
        break;
      }
      if (marker === 0xda) {
        parts.push({ type: "raw", data: new Uint8Array([0xff, 0xda]) });
        parts.push({ type: "raw", data: bytes.slice(pos) });
        break;
      }
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
        parts.push({ type: "raw", data: new Uint8Array([0xff, marker]) });
        continue;
      }

      if (pos + 2 > bytes.length) break;
      const len = (bytes[pos] << 8) | bytes[pos + 1];
      const segEnd = pos + len;
      if (segEnd > bytes.length) break;

      const payload = bytes.slice(pos + 2, segEnd);
      const fullSeg = concatChunks([new Uint8Array([0xff, marker]), bytes.slice(pos, segEnd)]);
      const partIndex = parts.length;

      if (marker === 0xe1) {
        const header6 = latin1Decoder.decode(payload.slice(0, 6));
        const header29 = latin1Decoder.decode(payload.slice(0, 29));

        if (header6 === "Exif\0\0") {
          const tiffBytes = payload.slice(6);
          const parsed = parseExifTiff(tiffBytes);
          const exifId = `seg-${partIndex}-exif`;
          const gpsId = `seg-${partIndex}-gps`;

          parts.push({
            type: "jpeg-exif",
            data: fullSeg,
            tiffBytes,
            gpsMeta: parsed.gpsMeta,
            exifId,
            gpsId
          });

          controls.push({
            id: exifId,
            label: "EXIF Camera & Photo Info",
            shortLabel: "EXIF",
            size: fullSeg.length,
            strip: true,
            category: "exif",
            fields: parsed.exifFields.length ? parsed.exifFields : [{ k: "EXIF Block", v: `${formatBytes(tiffBytes.length)} TIFF data` }]
          });

          if (parsed.hasGps) {
            controls.push({
              id: gpsId,
              label: "GPS Location Data",
              shortLabel: "GPS",
              size: 0,
              strip: true,
              category: "gps",
              fields: parsed.gpsFields
            });
          }
        } else if (header29.startsWith("http://ns.adobe.com/xap/1.0/")) {
          const xmlStr = textDecoder.decode(payload.slice(29));
          const id = `seg-${partIndex}-xmp`;
          parts.push({ type: "meta", id, data: fullSeg });
          controls.push({
            id,
            label: "XMP Metadata",
            shortLabel: "XMP",
            size: fullSeg.length,
            strip: true,
            category: "xmp",
            fields: parseXmpSummary(xmlStr)
          });
        } else {
          const id = `seg-${partIndex}-app1`;
          parts.push({ type: "meta", id, data: fullSeg });
          controls.push({
            id,
            label: "APP1 Metadata",
            shortLabel: "APP1",
            size: fullSeg.length,
            strip: true,
            category: "meta",
            fields: [{ k: "Segment", v: `${formatBytes(payload.length)} payload` }]
          });
        }
      } else if (marker === 0xed) {
        const id = `seg-${partIndex}-iptc`;
        parts.push({ type: "meta", id, data: fullSeg });
        controls.push({
          id,
          label: "IPTC / Photoshop Metadata",
          shortLabel: "IPTC",
          size: fullSeg.length,
          strip: true,
          category: "iptc",
          fields: [{ k: "APP13", v: `${formatBytes(payload.length)} IPTC/IRB data` }]
        });
      } else if (marker === 0xfe) {
        const id = `seg-${partIndex}-com`;
        const commentText = textDecoder.decode(payload).replace(/\0+$/, "").trim();
        parts.push({ type: "meta", id, data: fullSeg });
        controls.push({
          id,
          label: "JPEG Comment",
          shortLabel: "Comment",
          size: fullSeg.length,
          strip: true,
          category: "comment",
          fields: [{ k: "Text", v: commentText || "(empty comment)" }]
        });
      } else if (marker === 0xe2 && latin1Decoder.decode(payload.slice(0, 12)) === "ICC_PROFILE\0") {
        const id = `seg-${partIndex}-icc`;
        parts.push({ type: "meta", id, data: fullSeg });
        controls.push({
          id,
          label: "ICC Color Profile",
          shortLabel: "ICC",
          size: fullSeg.length,
          strip: !keepIcc,
          category: "icc",
          fields: [{ k: "Color Profile", v: `${formatBytes(payload.length)} embedded ICC` }]
        });
      } else {
        parts.push({ type: "raw", data: fullSeg });
      }

      pos = segEnd;
    }

    return { parts, controls };
  }

  function analyzePng(bytes, keepIcc) {
    const parts = [];
    const controls = [];
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < 8 || !sig.every((b, i) => bytes[i] === b)) {
      return { parts: [{ type: "raw", data: bytes }], controls };
    }

    parts.push({ type: "raw", data: bytes.slice(0, 8) });
    const metaTypes = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP"]);

    let pos = 8;
    while (pos + 12 <= bytes.length) {
      const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      const chunkEnd = pos + 12 + len;
      if (chunkEnd > bytes.length) break;

      const fullChunk = bytes.slice(pos, chunkEnd);
      const data = bytes.slice(pos + 8, pos + 8 + len);

      if (metaTypes.has(type)) {
        const id = `png-${parts.length}-${type}`;
        let label = `PNG ${type}`;
        let fields = [];
        let category = "text";

        if (type === "tEXt") {
          const nul = data.indexOf(0);
          const key = nul !== -1 ? latin1Decoder.decode(data.slice(0, nul)) : "Text";
          const val = nul !== -1 ? latin1Decoder.decode(data.slice(nul + 1)) : latin1Decoder.decode(data);
          label = `Text Chunk (${key})`;
          fields = [{ k: key, v: val.slice(0, 140) || "(empty)" }];
        } else if (type === "iTXt") {
          const nul = data.indexOf(0);
          const key = nul !== -1 ? latin1Decoder.decode(data.slice(0, nul)) : "iTXt";
          const val = textDecoder.decode(data.slice(Math.max(0, nul + 1))).replace(/\0/g, " ").trim();
          label = `International Text (${key})`;
          fields = key.includes("xmp")
            ? parseXmpSummary(val)
            : [{ k: key, v: val.slice(0, 140) || "(compressed/empty)" }];
        } else if (type === "zTXt") {
          const nul = data.indexOf(0);
          const key = nul !== -1 ? latin1Decoder.decode(data.slice(0, nul)) : "zTXt";
          label = `Compressed Text (${key})`;
          fields = [{ k: key, v: `${formatBytes(len)} zlib-compressed text` }];
        } else if (type === "tIME" && data.length >= 7) {
          const yr = (data[0] << 8) | data[1];
          const mo = String(data[2]).padStart(2, "0");
          const dy = String(data[3]).padStart(2, "0");
          const hr = String(data[4]).padStart(2, "0");
          const mn = String(data[5]).padStart(2, "0");
          const sc = String(data[6]).padStart(2, "0");
          label = "Modification Timestamp";
          fields = [{ k: "tIME", v: `${yr}-${mo}-${dy} ${hr}:${mn}:${sc}` }];
        } else if (type === "iCCP") {
          category = "icc";
          const nul = data.indexOf(0);
          const name = nul !== -1 ? latin1Decoder.decode(data.slice(0, nul)) : "ICC Profile";
          label = "ICC Color Profile";
          fields = [{ k: "Profile", v: name }];
        } else if (type === "eXIf") {
          category = "exif";
          const parsed = parseExifTiff(data);
          label = "PNG EXIF Chunk";
          fields = [...parsed.exifFields, ...parsed.gpsFields];
          if (!fields.length) fields = [{ k: "eXIf", v: `${formatBytes(len)} EXIF data` }];
        }

        parts.push({ type: "meta", id, data: fullChunk });
        controls.push({
          id,
          label,
          shortLabel: type,
          size: fullChunk.length,
          strip: category === "icc" ? !keepIcc : true,
          category,
          fields
        });
      } else {
        parts.push({ type: "raw", data: fullChunk });
      }

      pos = chunkEnd;
      if (type === "IEND") break;
    }

    return { parts, controls };
  }

  function analyzeWebp(bytes, keepIcc) {
    const parts = [];
    const controls = [];
    if (bytes.length < 12) return { parts: [{ type: "raw", data: bytes }], controls };
    const riff = String.fromCharCode(...bytes.slice(0, 4));
    const webp = String.fromCharCode(...bytes.slice(8, 12));
    if (riff !== "RIFF" || webp !== "WEBP") {
      return { parts: [{ type: "raw", data: bytes }], controls };
    }

    parts.push({ type: "raw", data: bytes.slice(0, 12) });
    const metaTypes = new Set(["EXIF", "XMP ", "ICCP"]);
    let pos = 12;

    while (pos + 8 <= bytes.length) {
      const type = String.fromCharCode(...bytes.slice(pos, pos + 4));
      const size = (bytes[pos + 4] | (bytes[pos + 5] << 8) | (bytes[pos + 6] << 16) | (bytes[pos + 7] << 24)) >>> 0;
      const paddedSize = size + (size % 2);
      const chunkEnd = pos + 8 + paddedSize;
      if (chunkEnd > bytes.length) break;

      const fullChunk = bytes.slice(pos, chunkEnd);
      const payload = bytes.slice(pos + 8, pos + 8 + size);

      if (metaTypes.has(type)) {
        const id = `webp-${parts.length}-${type.trim()}`;
        let label = `WebP ${type.trim()}`;
        let fields = [];
        let category = "meta";

        if (type === "EXIF") {
          category = "exif";
          const tiffStart = latin1Decoder.decode(payload.slice(0, 6)) === "Exif\0\0" ? 6 : 0;
          const parsed = parseExifTiff(payload.slice(tiffStart));
          fields = [...parsed.exifFields, ...parsed.gpsFields];
          if (!fields.length) fields = [{ k: "EXIF", v: `${formatBytes(size)} EXIF data` }];
        } else if (type === "XMP ") {
          category = "xmp";
          fields = parseXmpSummary(textDecoder.decode(payload));
        } else if (type === "ICCP") {
          category = "icc";
          label = "ICC Color Profile";
          fields = [{ k: "Color Profile", v: `${formatBytes(size)} embedded ICC` }];
        }

        parts.push({ type: "meta", id, data: fullChunk });
        controls.push({
          id,
          label,
          shortLabel: type.trim(),
          size: fullChunk.length,
          strip: category === "icc" ? !keepIcc : true,
          category,
          fields
        });
      } else {
        parts.push({ type: "raw", data: fullChunk });
      }

      pos = chunkEnd;
    }

    return { parts, controls, isWebp: true };
  }

  function rebuildCleanBytes(item) {
    const stripMap = new Map(item.controls.map((c) => [c.id, c.strip]));
    const out = [];

    for (const part of item.parts) {
      if (part.type === "raw") {
        out.push(part.data);
      } else if (part.type === "meta") {
        if (!stripMap.get(part.id)) out.push(part.data);
      } else if (part.type === "jpeg-exif") {
        const stripExif = stripMap.get(part.exifId);
        const stripGps = part.gpsMeta ? stripMap.get(part.gpsId) : false;

        if (stripExif && (!part.gpsMeta || stripGps)) {
          continue;
        } else if (!stripExif && stripGps && part.gpsMeta) {
          const cleanTiff = wipeGpsFromTiff(part.tiffBytes, part.gpsMeta);
          const payloadLen = 6 + cleanTiff.length + 2;
          const header = new Uint8Array([
            0xff,
            0xe1,
            (payloadLen >> 8) & 0xff,
            payloadLen & 0xff,
            0x45,
            0x78,
            0x69,
            0x66,
            0x00,
            0x00
          ]);
          out.push(concatChunks([header, cleanTiff]));
        } else {
          out.push(part.data);
        }
      }
    }

    const clean = concatChunks(out);
    if (item.isWebp && clean.length >= 12) {
      const riffSize = clean.length - 8;
      clean[4] = riffSize & 0xff;
      clean[5] = (riffSize >> 8) & 0xff;
      clean[6] = (riffSize >> 16) & 0xff;
      clean[7] = (riffSize >> 24) & 0xff;
    }
    item.cleanBytes = clean;
  }

  function cleanFilename(name) {
    const dot = name.lastIndexOf(".");
    if (dot === -1) return `${name}-clean`;
    return `${name.slice(0, dot)}-clean${name.slice(dot)}`;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getGlobalRules() {
    const rules = {};
    for (const cb of globalCheckboxes) {
      rules[cb.getAttribute("data-global-cat")] = cb.checked;
    }
    return rules;
  }

  function mapCategoryToGlobalKey(category) {
    if (category === "gps") return "gps";
    if (category === "exif") return "exif";
    if (category === "text") return "text";
    if (category === "icc") return "icc";
    return "xmp_iptc_comment";
  }

  function shouldStripCategory(category, rules) {
    const key = mapCategoryToGlobalKey(category);
    return key in rules ? rules[key] : true;
  }

  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function buildZip(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const usedNames = new Set();

    for (const entry of entries) {
      let name = entry.name;
      let suffix = 1;
      while (usedNames.has(name)) {
        const dot = entry.name.lastIndexOf(".");
        name = dot === -1 ? `${entry.name}-${suffix++}` : `${entry.name.slice(0, dot)}-${suffix++}${entry.name.slice(dot)}`;
      }
      usedNames.add(name);

      const nameBytes = encoder.encode(name);
      const data = entry.data;
      const crc = crc32(data);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralDir = concatChunks(centralParts);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralDir.length, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, centralDir, eocd], { type: "application/zip" });
  }

  function updateSummary() {
    const hasItems = items.length > 0;
    emptyState.hidden = hasItems;
    fileList.hidden = !hasItems;
    downloadAllBtn.disabled = !hasItems;
    clearBtn.disabled = !hasItems;
    downloadAllBtn.textContent = items.length > 1 ? "Download ZIP" : "Download All";

    let totalSaved = 0;
    for (const item of items) {
      totalSaved += Math.max(0, item.originalSize - item.cleanBytes.length);
    }
    statFiles.textContent = String(items.length);
    statSaved.textContent = formatBytes(totalSaved);
  }

  function updateCard(item) {
    const card = item.cardEl;
    if (!card) return;

    card.classList.toggle("is-expanded", item.expanded);

    const saved = Math.max(0, item.originalSize - item.cleanBytes.length);
    card.querySelector(".file-meta").innerHTML = `${formatBytes(item.originalSize)} &rarr; ${formatBytes(item.cleanBytes.length)} (${saved > 0 ? `-${formatBytes(saved)}` : "0 B"})`;

    const strippedControls = item.controls.filter((c) => c.strip);
    const keptControls = item.controls.filter((c) => !c.strip);
    const hasGps = item.controls.some((c) => c.category === "gps");

    let badgeHtml = `<span class="badge badge-clean">Clean</span>`;
    if (strippedControls.length > 0) {
      badgeHtml = `<span class="badge badge-warn">${strippedControls.length} stripped</span>`;
    } else if (keptControls.length > 0) {
      badgeHtml = `<span class="badge badge-kept">${keptControls.length} kept</span>`;
    }

    const gpsBadgeHtml = hasGps ? `<span class="badge badge-gps" title="Contains GPS coordinates">GPS</span>` : "";
    card.querySelector(".file-badges").innerHTML = `${gpsBadgeHtml}${badgeHtml}`;

    const inspectBtn = card.querySelector('[data-action="inspect"]');
    if (inspectBtn) {
      inspectBtn.textContent = item.expanded ? "Hide Data" : "Inspect Data";
    }

    const tagsHtml = item.controls.length > 0
      ? item.controls
          .map(
            (c) => `
              <span class="meta-tag-wrap">
                <span class="meta-tag ${c.strip ? "" : "is-kept"} ${c.category === "gps" ? "is-gps" : ""}">${c.strip ? "Strip" : "Keep"} <strong>${escapeHtml(c.shortLabel)}</strong></span>
                <div class="meta-tooltip">
                  ${c.fields
                    .map(
                      (f) => `<div class="meta-tooltip-row"><span class="meta-tooltip-k">${escapeHtml(f.k)}:</span><span class="meta-tooltip-v">${escapeHtml(f.v)}</span></div>`
                    )
                    .join("")}
                </div>
              </span>
            `
          )
          .join("")
      : `<span class="meta-tag">No metadata chunks found</span>`;

    card.querySelector(".meta-tags").innerHTML = tagsHtml;

    const inspectorSlot = card.querySelector(".inspector-slot");
    if (item.expanded && item.controls.length > 0) {
      let panel = inspectorSlot.querySelector(".inspector-panel");
      if (!panel) {
        inspectorSlot.innerHTML = `
          <div class="inspector-panel">
            <div class="inspector-header">
              <span>Click any item below to toggle Strip vs Keep:</span>
              <div class="inspector-quick-actions">
                <button class="btn btn-sm" data-action="strip-all" type="button">Strip All</button>
                <button class="btn btn-sm" data-action="keep-all" type="button">Keep All</button>
              </div>
            </div>
            ${item.controls
              .map(
                (c) => `
                <div class="seg-item">
                  <div class="seg-top">
                    <div class="seg-title-wrap">
                      <span class="seg-name">${escapeHtml(c.label)}</span>
                      ${c.size > 0 ? `<span class="seg-size">${formatBytes(c.size)}</span>` : ""}
                    </div>
                    <button class="seg-toggle ${c.strip ? "strip-on" : "keep-on"}" data-seg-id="${escapeHtml(c.id)}" type="button">
                      ${c.strip ? "Stripping" : "Keeping"}
                    </button>
                  </div>
                  <div class="seg-fields">
                    ${c.fields
                      .map(
                        (f) =>
                          `<div class="seg-field"><span class="seg-field-k">${escapeHtml(f.k)}:</span><span class="seg-field-v" title="${escapeHtml(f.v)}">${escapeHtml(f.v)}</span></div>`
                      )
                      .join("")}
                  </div>
                </div>
              `
              )
              .join("")}
          </div>
        `;

        inspectorSlot.querySelector('[data-action="strip-all"]').addEventListener("click", () => {
          item.controls.forEach((c) => { c.strip = true; });
          rebuildCleanBytes(item);
          updateCard(item);
          updateSummary();
        });

        inspectorSlot.querySelector('[data-action="keep-all"]').addEventListener("click", () => {
          item.controls.forEach((c) => { c.strip = false; });
          rebuildCleanBytes(item);
          updateCard(item);
          updateSummary();
        });

        inspectorSlot.querySelectorAll(".seg-toggle").forEach((btn) => {
          btn.addEventListener("click", () => {
            const segId = btn.getAttribute("data-seg-id");
            const ctrl = item.controls.find((c) => c.id === segId);
            if (ctrl) {
              ctrl.strip = !ctrl.strip;
              rebuildCleanBytes(item);
              updateCard(item);
              updateSummary();
            }
          });
        });
      } else {
        panel.querySelectorAll(".seg-toggle").forEach((btn) => {
          const segId = btn.getAttribute("data-seg-id");
          const ctrl = item.controls.find((c) => c.id === segId);
          if (ctrl) {
            btn.className = `seg-toggle ${ctrl.strip ? "strip-on" : "keep-on"}`;
            btn.textContent = ctrl.strip ? "Stripping" : "Keeping";
          }
        });
      }
    } else {
      inspectorSlot.innerHTML = "";
    }
  }

  function createCard(item) {
    const card = document.createElement("div");
    card.className = "file-card";
    card.innerHTML = `
      <div class="file-header">
        <div class="file-info">
          <img class="file-thumb" src="${item.thumbUrl}" alt="">
          <div style="min-width:0">
            <div class="file-name">${escapeHtml(item.name)}</div>
            <div class="file-meta"></div>
          </div>
        </div>
        <div class="file-actions">
          <span class="file-badges" style="display:inline-flex;gap:0.35rem;align-items:center;"></span>
          ${
            item.controls.length > 0
              ? `<button class="btn btn-sm" data-action="inspect" type="button">Inspect Data</button>`
              : ""
          }
          <button class="btn btn-primary btn-sm" data-action="download" type="button">Download</button>
          <button class="btn-remove" data-action="remove" type="button" aria-label="Remove file" title="Remove">&times;</button>
        </div>
      </div>
      <div class="meta-tags"></div>
      <div class="inspector-slot"></div>
    `;

    card.querySelector('[data-action="download"]').addEventListener("click", () => {
      const blob = new Blob([item.cleanBytes], { type: item.mime });
      downloadBlob(blob, cleanFilename(item.name));
    });

    const inspectBtn = card.querySelector('[data-action="inspect"]');
    if (inspectBtn) {
      inspectBtn.addEventListener("click", () => {
        item.expanded = !item.expanded;
        updateCard(item);
      });
    }

    card.querySelector('[data-action="remove"]').addEventListener("click", () => {
      const idx = items.indexOf(item);
      if (idx !== -1) items.splice(idx, 1);
      URL.revokeObjectURL(item.thumbUrl);
      card.remove();
      updateSummary();
    });

    item.cardEl = card;
    updateCard(item);
    return card;
  }

  let pasteCounter = 1;
  async function handleFiles(fileListInput) {
    const rules = getGlobalRules();
    const keepIcc = !rules.icc;
    for (const file of fileListInput) {
      const name = file.name || `pasted-image-${pasteCounter++}.png`;
      const lower = name.toLowerCase();
      const mime =
        file.type ||
        (lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg" : "");
      if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) continue;

      const buf = await file.arrayBuffer();
      const rawBytes = new Uint8Array(buf);
      if (items.some((it) => it.name === name && it.originalSize === rawBytes.length)) continue;

      let analyzed;
      if (mime === "image/jpeg") analyzed = analyzeJpeg(rawBytes, keepIcc);
      else if (mime === "image/png") analyzed = analyzePng(rawBytes, keepIcc);
      else analyzed = analyzeWebp(rawBytes, keepIcc);

      for (const ctrl of analyzed.controls) {
        ctrl.strip = shouldStripCategory(ctrl.category, rules);
      }

      const thumbUrl = URL.createObjectURL(new Blob([rawBytes], { type: mime }));
      const item = {
        name,
        mime,
        originalSize: rawBytes.length,
        parts: analyzed.parts,
        controls: analyzed.controls,
        isWebp: Boolean(analyzed.isWebp),
        cleanBytes: rawBytes,
        thumbUrl,
        expanded: false,
        cardEl: null
      };
      rebuildCleanBytes(item);
      items.push(item);
      fileList.appendChild(createCard(item));
    }
    updateSummary();
  }

  for (const cb of globalCheckboxes) {
    cb.addEventListener("change", () => {
      const rules = getGlobalRules();
      for (const item of items) {
        for (const ctrl of item.controls) {
          ctrl.strip = shouldStripCategory(ctrl.category, rules);
        }
        rebuildCleanBytes(item);
        updateCard(item);
      }
      updateSummary();
    });
  }

  downloadAllBtn.addEventListener("click", () => {
    if (items.length === 1) {
      const item = items[0];
      downloadBlob(new Blob([item.cleanBytes], { type: item.mime }), cleanFilename(item.name));
      return;
    }
    if (items.length > 1) {
      const zipBlob = buildZip(
        items.map((item) => ({
          name: cleanFilename(item.name),
          data: item.cleanBytes
        }))
      );
      downloadBlob(zipBlob, "onlyexif-clean.zip");
    }
  });

  clearBtn.addEventListener("click", () => {
    for (const item of items) URL.revokeObjectURL(item.thumbUrl);
    items.length = 0;
    fileList.innerHTML = "";
    fileInput.value = "";
    updateSummary();
  });

  window.addEventListener("paste", (e) => {
    if (!e.clipboardData) return;
    const files = [];
    for (const item of e.clipboardData.items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      handleFiles(files);
    }
  });

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length) handleFiles(fileInput.files);
  });

  // Full-window drag-and-drop
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      dragDepth++;
      windowDropOverlay.hidden = false;
      dropzone.classList.add("drag-over");
    }
  });

  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
    }
  });

  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      windowDropOverlay.hidden = true;
      dropzone.classList.remove("drag-over");
    }
  });

  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    windowDropOverlay.hidden = true;
    dropzone.classList.remove("drag-over");
    if (e.dataTransfer && e.dataTransfer.files.length) {
      handleFiles(e.dataTransfer.files);
    }
  });
})();

(() => {
  const btn = document.getElementById("smokeBtn");
  const pop = document.getElementById("smokePopover");
  const closeBtn = document.getElementById("smokeCloseBtn");
  const qrTrigger = document.getElementById("smokeQrTrigger");
  const lb = document.getElementById("smokeLightbox");
  const lbClose = document.getElementById("smokeLightboxCloseBtn");
  if (!btn || !pop) return;
  const setOpen = (o) => { pop.hidden = !o; btn.setAttribute("aria-expanded", String(o)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(pop.hidden); });
  closeBtn?.addEventListener("click", () => setOpen(false));
  qrTrigger?.addEventListener("click", () => { setOpen(false); if (lb) lb.hidden = false; });
  lbClose?.addEventListener("click", () => { if (lb) lb.hidden = true; });
  lb?.addEventListener("click", (e) => { if (e.target === lb) lb.hidden = true; });
  document.addEventListener("click", (e) => { if (!pop.hidden && !e.target.closest(".smoke-wrap")) setOpen(false); });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (lb && !lb.hidden) lb.hidden = true; else if (!pop.hidden) setOpen(false); } });
})();
