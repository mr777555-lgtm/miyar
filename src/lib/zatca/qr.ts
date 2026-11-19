import QRCode from "qrcode";

const OPTIONS: QRCode.QRCodeToDataURLOptions = {
  errorCorrectionLevel: "M",
  margin: 1,
  width: 320,
  color: { dark: "#000000ff", light: "#ffffffff" },
};

/** محتوى QR هو نص الـ Base64 الناتج عن ترميز TLV مباشرةً */
export async function generateQRDataURL(tlvBase64: string): Promise<string> {
  return QRCode.toDataURL(tlvBase64, OPTIONS);
}

export async function generateQRBuffer(tlvBase64: string): Promise<Buffer> {
  return QRCode.toBuffer(tlvBase64, {
    ...OPTIONS,
    type: "png",
  } as QRCode.QRCodeToBufferOptions);
}
