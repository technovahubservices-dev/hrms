import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import fs from "node:fs/promises";
import sharp from "sharp";
import { PDFDocument, PDFName } from "pdf-lib";
import { ok, text } from "./people.js";

const root = new URL("../.private/", import.meta.url);
const key = () => {
  const b = Buffer.from(process.env.EMPLOYEE_PRIVATE_KEY || "", "base64");
  ok(b.length === 32, "Private storage is unavailable.", 503);
  return b;
};
export function seal(data, context) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  const bytes = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
}
export function open(data, context) {
  const d = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([d.update(data.subarray(28)), d.final()]);
}
export const fields = [
  "holder",
  "bank",
  "account",
  "ifsc",
  "branch",
  "method",
  "pan",
  "uan",
  "esi",
  "other",
];
export function finance(body) {
  const data = Object.fromEntries(fields.map((k) => [k, text(body[k], 100)]));
  const patterns = {
    account: /^\d{6,24}$/,
    ifsc: /^[A-Z]{4}0[A-Z0-9]{6}$/,
    pan: /^[A-Z]{5}\d{4}[A-Z]$/,
    uan: /^\d{12}$/,
    esi: /^\d{10}$/,
  };
  for (const [k, re] of Object.entries(patterns))
    if (data[k]) ok(re.test(data[k]), "Check " + k.toUpperCase() + " format.");
  return data;
}
export const mask = (data) =>
  Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      k,
      v ? "••••" + (v.length > 5 ? v.slice(-4) : "") : "",
    ]),
  );
export async function validateFile(data, type, photo = false) {
  ok(
    Buffer.isBuffer(data) &&
      data.length &&
      data.length <= (photo ? 1048576 : 5242880),
    "Choose a file within the size limit.",
  );
  try {
    if (
      type === "application/pdf" &&
      !photo &&
      data.subarray(0, 5).toString() === "%PDF-"
    ) {
      const pdf = await PDFDocument.load(data, {
        updateMetadata: false,
        throwOnInvalidObject: true,
      });
      if (!pdf.getPageCount() || pdf.getPageCount() > 100) throw Error();
      for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
        const dict = obj.dict || obj;
        if (
          typeof dict.keys === "function" &&
          [
            "JavaScript",
            "JS",
            "OpenAction",
            "Launch",
            "EmbeddedFiles",
            "AA",
            "AcroForm",
            "RichMedia",
            "XFA",
          ].some((k) => dict.has(PDFName.of(k)))
        )
          throw Error();
      }
      return Buffer.from(await pdf.save());
    }
    const image = sharp(data, {
      limitInputPixels: 16000000,
      failOn: "warning",
    });
    const { format } = await image.metadata();
    if (!["png", "jpeg"].includes(format) || type !== "image/" + format)
      throw Error();
    if (photo) image.resize(320, 320, { fit: "cover" });
    return await image.rotate().toFormat(format).toBuffer();
  } catch {
    ok(false, "Choose a valid PNG, JPEG or simple PDF. Photos must be images.");
  }
}
function location(id) {
  ok(/^[0-9a-f-]{36}$/.test(id), "Invalid file ID.");
  return new URL(id + ".bin", root);
}
export async function storePrivate(id, employeeId, bytes) {
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  await fs.writeFile(location(id), seal(bytes, employeeId + ":" + id), {
    flag: "wx",
    mode: 0o600,
  });
}
export async function readPrivate(id, employeeId) {
  return open(await fs.readFile(location(id)), employeeId + ":" + id);
}
